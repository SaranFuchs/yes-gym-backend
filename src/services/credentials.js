import bcrypt from 'bcrypt'
import { User,Session,AccountToken,PendingRegistration,Invitation,DeletionLedger,FitnessProfile,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate,Exercise,Gym,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,WorkoutDraft,WorkoutSession,GymDeletion,IdempotencyKey } from '../models/index.js'
import { transaction } from '../lib/db.js'
import { createToken,tokenHash } from '../lib/tokens.js'
import { ApiError,unauthorized,forbidden } from '../lib/errors.js'
import { publicLimit,rateLimit } from '../lib/rate-limit.js'
import { revokeSessions } from '../repositories/accounts.js'
const HOUR=3600000
const invalidToken=()=>new ApiError(400,'TOKEN_INVALID','This link is unavailable or has expired.')
const wrongPassword=()=>new ApiError(403,'PASSWORD_INVALID','Current password is incorrect.')
const now=()=>new Date()
async function reauthenticate(auth,password) {
  // Validate UTF-8 byte length before bcrypt; do not allow truncated passwords.
  if(Buffer.byteLength(password,'utf8')>72)throw wrongPassword()
  const user=await User.findOne({_id:auth.user._id,status:'active',credentialVersion:auth.session.credentialVersion}).select('+passwordHash').lean()
  if(!user||!await bcrypt.compare(password,user.passwordHash))throw wrongPassword()
  return user
}
async function issueToken(user,kind,raw,pendingEmail=null) {
  await transaction(async session=>{
    // A write serializes two token creations even when there is no preceding token.
    const locked=await User.findOneAndUpdate({_id:user._id,status:'active',credentialVersion:user.credentialVersion},{$inc:{securitySequence:1}},{session,returnDocument:'after'}).lean()
    if(!locked)throw unauthorized()
    await AccountToken.updateMany({ownerId:user._id,kind,consumedAt:null},{$set:{consumedAt:now()}},{session})
    await AccountToken.create([{ownerId:user._id,kind,tokenHash:tokenHash(raw),pendingEmail,credentialVersion:user.credentialVersion,expiresAt:new Date(Date.now()+(kind==='reset'?HOUR/2:24*HOUR))}],{session})
  })
}
export async function forgotPassword(config,email,mailer) {
  await publicLimit(config)
  await rateLimit(config,'forgot-email',email,3,HOUR)
  const user=await User.findOne({emailNormalized:email,status:'active'}).lean()
  if(user){
    const raw=createToken()
    try{await issueToken(user,'reset',raw);await mailer.send('reset',email,raw)}catch{/* generic response */}
  }
  return {received:true}
}
async function mutatePassword(userId,credentialVersion,passwordHash,session) {
  const updated=await User.updateOne({_id:userId,status:'active',credentialVersion},{$set:{passwordHash},$inc:{credentialVersion:1,securitySequence:1,version:1}},{session})
  if(updated.modifiedCount!==1)throw invalidToken()
  await AccountToken.updateMany({ownerId:userId,consumedAt:null},{$set:{consumedAt:now()}},{session})
  await revokeSessions(userId,null,session)
}
export async function resetPassword(config,input) {
  await publicLimit(config)
  await rateLimit(config,'reset-token',input.token,10,15*60000)
  const passwordHash=await bcrypt.hash(input.newPassword,12)
  await transaction(async session=>{
    const token=await AccountToken.findOne({kind:'reset',tokenHash:tokenHash(input.token),expiresAt:{$gt:now()},consumedAt:null}).session(session).lean()
    if(!token)throw invalidToken()
    await mutatePassword(token.ownerId,token.credentialVersion,passwordHash,session)
  })
  return {changed:true,signInRequired:true}
}
export async function changePassword(auth,input) {
  const user=await reauthenticate(auth,input.currentPassword)
  const passwordHash=await bcrypt.hash(input.newPassword,12)
  await transaction(session=>mutatePassword(user._id,user.credentialVersion,passwordHash,session))
  return {changed:true,signInRequired:true}
}
export async function changeEmail(auth,input,mailer) {
  const user=await reauthenticate(auth,input.currentPassword)
  if(input.newEmail===user.emailNormalized)throw new ApiError(400,'VALIDATION_ERROR','Enter a different email address.')
  if(await User.exists({emailNormalized:input.newEmail}))return {received:true}
  const raw=createToken()
  await issueToken(user,'emailChange',raw,input.newEmail)
  try{await mailer.send('emailChange',input.newEmail,raw)}catch{/* generic response */}
  return {received:true}
}
export async function deleteAccount(auth,input) {
  const user=await reauthenticate(auth,input.currentPassword)
  await transaction(async session=>{
    const updated=await User.updateOne({_id:user._id,status:'active',credentialVersion:user.credentialVersion},{$set:{status:'deleting'}},{session})
    if(updated.modifiedCount!==1)throw unauthorized()
    await DeletionLedger.create([{scope:'account',ownerId:user._id,objectId:user._id,deletedAt:now(),expiresAt:new Date(Date.now()+31*24*HOUR)}],{session})
    await Session.deleteMany({ownerId:user._id},{session})
    await AccountToken.deleteMany({ownerId:user._id},{session})
    await PendingRegistration.deleteMany({emailNormalized:user.emailNormalized},{session})
    await Invitation.updateMany({consumedUserId:user._id},{$set:{consumedUserId:null}},{session})
    for(const Model of [FitnessProfile,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate,Exercise,WorkoutDraft,WorkoutSession,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan,Gym,GymDeletion,IdempotencyKey])await Model.deleteMany({ownerId:user._id},{session})
    await User.deleteOne({_id:user._id,status:'deleting'},{session})
  })
  return {deleted:true}
}

export async function deleteTrackingHistory(auth,input){
  const user=await reauthenticate(auth,input.currentPassword)
  if(user.capabilityBand!=='adult'||user.age<18)throw forbidden()
  await transaction(async session=>{
    const updated=await User.updateOne({_id:user._id,status:'active',credentialVersion:user.credentialVersion},{$set:{suitability:'declined',suitabilityConfirmedAt:new Date()},$inc:{version:1,securitySequence:1}},{session})
    if(updated.modifiedCount!==1)throw unauthorized()
    await DeletionLedger.updateOne({scope:'tracking',ownerId:user._id,objectId:user._id},{$set:{deletedAt:now(),expiresAt:new Date(Date.now()+31*24*HOUR)}},{session,upsert:true})
    for(const Model of [FitnessProfile,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate])await Model.deleteMany({ownerId:user._id},{session})
    await IdempotencyKey.deleteMany({ownerId:user._id,path:{$regex:/^\/me\/(?:nutrition(?:\/|$)|bodyweight(?:\/|$))/}},{session})
  })
  return {deleted:true}
}

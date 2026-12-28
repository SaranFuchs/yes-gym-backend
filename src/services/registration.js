import bcrypt from 'bcrypt'
import mongoose from 'mongoose'
import { User,Invitation,PendingRegistration,AccountToken } from '../models/index.js'
import { transaction } from '../lib/db.js'
import { createToken,tokenHash } from '../lib/tokens.js'
import { ApiError,unavailable } from '../lib/errors.js'
import { publicLimit,rateLimit } from '../lib/rate-limit.js'
import { revokeSessions } from '../repositories/accounts.js'
const HOUR=3600000
const received={received:true}
const invalidInvite=()=>new ApiError(400,'INVITATION_UNAVAILABLE','This invitation is unavailable. Ask the owner for a new one.')
const invalidVerification=()=>new ApiError(400,'TOKEN_INVALID','This verification link is unavailable or has expired.')
export function allowedAge(age,invite,config,guardianPermission) {
  return Number.isInteger(age)&&age>=13&&age<=120&&(age>=18||invite.allowMinor&&config.ENABLE_MINOR_INVITES&&guardianPermission===true)
}
async function sendGeneric(mailer,kind,email,token) {
  // Public success means received, not delivery. Do not disclose whether an account exists.
  try { await mailer.send(kind,email,token) } catch { /* provider diagnostics are separate from the public response */ }
}
export async function register(config,input,mailer) {
  await publicLimit(config)
  await rateLimit(config,'register-invite',input.invitationToken,5,HOUR)
  const invite=await Invitation.findOne({tokenHash:tokenHash(input.invitationToken),state:'unused',expiresAt:{$gt:new Date()}}).lean()
  if(!invite||!allowedAge(input.age,invite,config,input.guardianPermission)) throw invalidInvite()
  const passwordHash=await bcrypt.hash(input.password,12)
  if(await User.exists({emailNormalized:input.email})) return received
  const raw=createToken()
  await PendingRegistration.create({invitationId:invite._id,emailNormalized:input.email,name:input.name,passwordHash,age:input.age,noticeVersion:input.noticeVersion,guardianPermission:input.guardianPermission===true,tokenHash:tokenHash(raw),expiresAt:new Date(Date.now()+24*HOUR)})
  await sendGeneric(mailer,'verification',input.email,raw)
  return received
}
export async function resendVerification(config,input,mailer) {
  await publicLimit(config)
  await rateLimit(config,'resend-email',input.email,3,HOUR)
  const invite=await Invitation.findOne({tokenHash:tokenHash(input.invitationToken),state:'unused',expiresAt:{$gt:new Date()}}).lean()
  if(!invite) return received
  const raw=createToken(),now=new Date()
  const pending=await transaction(async session=>{
    const row=await PendingRegistration.findOne({invitationId:invite._id,emailNormalized:input.email,expiresAt:{$gt:now}}).sort({createdAt:-1}).session(session).lean()
    if(!row||await User.exists({emailNormalized:input.email}).session(session))return null
    await PendingRegistration.deleteMany({invitationId:invite._id,emailNormalized:input.email,_id:{$ne:row._id}},{session})
    return PendingRegistration.findOneAndUpdate({_id:row._id,invitationId:invite._id},{$set:{tokenHash:tokenHash(raw),expiresAt:new Date(Date.now()+24*HOUR)}},{returnDocument:'after',session}).lean()
  })
  if(pending)await sendGeneric(mailer,'verification',input.email,raw)
  return received
}
export async function verifyEmail(config,raw,mailer) {
  await publicLimit(config)
  await rateLimit(config,'verify-token',raw,10,15*60000)
  const hash=tokenHash(raw)
  let notification
  try {
    await transaction(async session=>{
      notification=null
      const now=new Date()
      const pending=await PendingRegistration.findOne({tokenHash:hash,expiresAt:{$gt:now}}).select('+passwordHash').session(session).lean()
      if(pending) {
        const invite=await Invitation.findOne({_id:pending.invitationId,state:'unused',expiresAt:{$gt:now}}).session(session).lean()
        if(!invite||!allowedAge(pending.age,invite,config,pending.guardianPermission)) throw invalidVerification()
        if(await User.exists({emailNormalized:pending.emailNormalized}).session(session)) throw invalidVerification()
        const ownerId=new mongoose.Types.ObjectId()
        const consumed=await Invitation.updateOne({_id:invite._id,state:'unused',expiresAt:{$gt:now}},{$set:{state:'used',usedAt:now,consumedUserId:ownerId}},{session})
        if(consumed.modifiedCount!==1)throw invalidVerification()
        await User.create([{_id:ownerId,emailNormalized:pending.emailNormalized,name:pending.name,passwordHash:pending.passwordHash,age:pending.age,capabilityBand:pending.age>=18?'adult':'minor',noticeVersion:pending.noticeVersion,noticeAcceptedAt:pending.createdAt,guardianPermission:pending.guardianPermission}],{session})
        await PendingRegistration.deleteMany({invitationId:invite._id},{session})
        return
      }
      const row=await AccountToken.findOne({tokenHash:hash,kind:'emailChange',consumedAt:null,expiresAt:{$gt:now}}).session(session).lean()
      if(!row)throw invalidVerification()
      const user=await User.findOne({_id:row.ownerId,status:'active',credentialVersion:row.credentialVersion}).session(session).lean()
      if(!user||!row.pendingEmail||await User.exists({emailNormalized:row.pendingEmail}).session(session))throw invalidVerification()
      const changed=await User.updateOne({_id:user._id,status:'active',credentialVersion:row.credentialVersion},{$set:{emailNormalized:row.pendingEmail},$inc:{credentialVersion:1,version:1,securitySequence:1}},{session})
      if(changed.modifiedCount!==1)throw invalidVerification()
      await AccountToken.updateMany({ownerId:user._id,consumedAt:null},{$set:{consumedAt:now}},{session})
      await revokeSessions(user._id,null,session)
      notification=user.emailNormalized
    })
  }catch(error){
    if(error?.code===11000)throw invalidVerification()
    if(error instanceof ApiError)throw error
    throw unavailable()
  }
  if(notification&&mailer)await sendGeneric(mailer,'emailChanged',notification)
  return {verified:true,signInRequired:true}
}

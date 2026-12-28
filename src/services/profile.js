import { User,FitnessProfile,Bodyweight,TargetEvent } from '../models/index.js'
import { transaction } from '../lib/db.js'
import { lockOwner } from '../repositories/domain.js'
import { localDate,validDate } from '../lib/time.js'
import { capabilitiesFor,onboardingFor } from '../domain/capabilities.js'
import { maintenanceEstimate,suggestionEnvelope,suggestions,validCalorieTarget,validProteinTarget } from '../domain/fitness.js'
import { hmac,equalSecret } from '../lib/tokens.js'
import { ApiError,forbidden } from '../lib/errors.js'
const kinds=['maintenance','calories','protein','goal']
const stale=()=>new ApiError(409,'VERSION_CONFLICT','Your profile or target values changed. Review the latest values before saving.')
const invalid=message=>new ApiError(400,'VALIDATION_ERROR',message)
const tracking=user=>capabilitiesFor(user).nutrition
async function latestEvents(ownerId,session,date) {
  const events={}
  for(const kind of kinds)events[kind]=await TargetEvent.findOne({ownerId,kind,...(date?{effectiveDate:{$lte:date}}:{})}).sort({effectiveDate:-1,acceptedAt:-1,revision:-1}).session(session||null).lean()
  return events
}
async function state(user,session,config,{cutConfirmed=false}={}) {
  if(!tracking(user))return {user,profile:null,weight:null,events:{},estimate:null,summary:null}
  const profile=await FitnessProfile.findOne({ownerId:user._id}).session(session||null).lean()
  const weight=await Bodyweight.findOne({ownerId:user._id}).sort({logDate:-1}).session(session||null).lean()
  const events=await latestEvents(user._id,session,localDate(user.timeZone))
  const estimate=maintenanceEstimate(user,profile,weight)
  const values={maintenance:events.maintenance?.value??null,calories:events.calories?.value??null,proteinGrams:events.protein?.value??null,goal:events.goal?.value??null,effectiveDates:Object.fromEntries(kinds.map(k=>[k,events[k]?.effectiveDate??null]))}
  const basis=hmac(config.CSRF_SECRET,JSON.stringify(['fitness-v1',String(user._id),user.version,profile?.version??0,String(weight?._id??''),weight?.version??0,...kinds.map(k=>events[k]?.revision??0)]))
  const preview=estimate?{candidateId:hmac(config.CSRF_SECRET,'maintenance:'+basis),expectedInputsVersion:basis,current:values.maintenance,candidate:estimate.maintenance,bmr:estimate.bmr,changed:estimate.maintenance!==values.maintenance}:null
  return {user,profile,weight,events,estimate,summary:{...values,targetEntryAvailable:suggestionEnvelope(estimate)&&Number.isInteger(values.maintenance)&&values.maintenance>0,basisRevision:basis,maintenancePreview:preview,suggestions:suggestions(estimate,values.maintenance,values.goal,cutConfirmed)}}
}
function publicProfile(s){
  return {profile:s.profile?{heightCm:s.profile.heightCm,sexParameter:s.profile.sexParameter,activityLevel:s.profile.activityLevel,version:s.profile.version}:null,
    latestWeight:s.weight?{id:String(s.weight._id),logDate:s.weight.logDate,weightKg:s.weight.weightKg,version:s.weight.version}:null,
    suitability:s.user.suitability,capabilities:capabilitiesFor(s.user),onboarding:onboardingFor(s.user),age:s.user.age,version:s.profile?.version??0,summary:s.summary}
}
async function append(user,kind,value,source,session,snapshot=null) {
  const effectiveDate=localDate(user.timeZone)
  const previous=await TargetEvent.findOne({ownerId:user._id,kind}).sort({revision:-1}).session(session).lean()
  const active=await TargetEvent.findOne({ownerId:user._id,kind,effectiveDate:{$lte:effectiveDate}}).sort({effectiveDate:-1,acceptedAt:-1,revision:-1}).session(session).lean()
  if(active&&active.value===value)return
  await TargetEvent.create([{ownerId:user._id,kind,value,source,effectiveDate,acceptedAt:new Date(),revision:(previous?.revision??0)+1,calculationSnapshot:snapshot}],{session})
}
async function disableUnsafe(s,session,cutConfirmed=false) {
  if(!s.summary)return
  if(!validCalorieTarget(s.summary.calories,s.estimate,s.summary.maintenance,cutConfirmed))await append(s.user,'calories',null,'safetyDisabled',session)
  if(!validProteinTarget(s.summary.proteinGrams,s.estimate))await append(s.user,'protein',null,'safetyDisabled',session)
}
export async function getProfile(auth,config){return publicProfile(await state(auth.user,null,config))}
export async function setSuitability(auth,config,input,existingSession=null){
  return transaction(async session=>{
    const owner=await lockOwner(auth,session)
    if(owner.capabilityBand!=='adult'||owner.age<18){if(input.status==='eligible')throw forbidden();return publicProfile(await state(owner,session,config))}
    const updated=await User.findOneAndUpdate({_id:owner._id},{$set:{suitability:input.status,suitabilityConfirmedAt:new Date()},$inc:{version:1}},{session,returnDocument:'after'}).lean()
    if(input.status!=='eligible'){
      await append(updated,'calories',null,'safetyDisabled',session)
      await append(updated,'protein',null,'safetyDisabled',session)
    }
    return publicProfile(await state(updated,session,config))
  },existingSession)
}
export async function saveProfile(auth,config,input,version,existingSession=null){
  return transaction(async session=>{
    let owner=await lockOwner(auth,session)
    const allowed=tracking(owner)
    const healthFields=['heightCm','sexParameter','activityLevel','initialWeightKg']
    if(!allowed&&healthFields.some(key=>input[key]!==undefined))throw forbidden()
    if(input.age!==undefined&&(owner.capabilityBand==='minor'||input.age<18))throw forbidden()
    const existing=await FitnessProfile.findOne({ownerId:owner._id}).session(session).lean()
    if(allowed&&version!==(existing?.version??0))throw stale()
    if(allowed){
      if(!owner.profileCompletedAt&&(!input.heightCm||!input.activityLevel||input.initialWeightKg===undefined))throw invalid('Enter the initial profile measurements or choose workout-only mode.')
      const patch=Object.fromEntries(healthFields.slice(0,3).filter(k=>input[k]!==undefined).map(k=>[k,input[k]]))
      if(existing)await FitnessProfile.updateOne({_id:existing._id,ownerId:owner._id},{$set:patch,$inc:{version:1}},{session,runValidators:true})
      else await FitnessProfile.create([{ownerId:owner._id,...patch}],{session})
      if(input.initialWeightKg!==undefined){
        if(owner.profileCompletedAt||await Bodyweight.exists({ownerId:owner._id}).session(session))throw invalid('Initial measurement already recorded.')
        await Bodyweight.create([{ownerId:owner._id,logDate:localDate(owner.timeZone),zone:owner.timeZone,weightKg:input.initialWeightKg}],{session})
      }
    } else if(owner.capabilityBand==='adult'&&owner.suitability==='unknown')throw invalid('Choose whether to enable tracking or use workout-only mode.')
    owner=await User.findOneAndUpdate({_id:owner._id},{$set:{profileCompletedAt:owner.profileCompletedAt??new Date(),...(input.age!==undefined?{age:input.age}:{})},$inc:{version:1}},{session,returnDocument:'after'}).lean()
    let s=await state(owner,session,config)
    await disableUnsafe(s,session)
    s=await state(owner,session,config)
    return publicProfile(s)
  },existingSession)
}
export async function targetsAsOf(user,date,session=null) {
  if(!tracking(user))throw forbidden()
  const today=localDate(user.timeZone)
  if(!validDate(date)||date>today)throw invalid('Invalid date.')
  const events=await latestEvents(user._id,session,date)
  return {maintenance:events.maintenance?.value??null,calories:events.calories?.value??null,proteinGrams:events.protein?.value??null,goal:events.goal?.value??null,effectiveDates:Object.fromEntries(kinds.map(k=>[k,events[k]?.effectiveDate??null]))}
}
export async function weightChangeReview(user,config,session,previousWeightKg,{showPreview=true,includeExistingPreview=false}={}) {
  const before=await state(user,session,config)
  const changed=(before.weight?.weightKg??null)!==previousWeightKg
  if(changed)await disableUnsafe(before,session)
  const after=changed?await state(user,session,config):before
  const profile=publicProfile(after)
  return {latest:profile.latestWeight,
    maintenancePreview:(changed||includeExistingPreview)&&showPreview&&after.summary.maintenancePreview?.changed?after.summary.maintenancePreview:null,
    maintenanceStale:after.summary.maintenance!==null&&(!after.estimate||after.summary.maintenance!==after.estimate.maintenance),
    disabledTargets:changed&&((before.summary.calories!==null&&after.summary.calories===null)||(before.summary.proteinGrams!==null&&after.summary.proteinGrams===null)),
  }
}
export async function getTargets(auth,config,date) {
  if(!tracking(auth.user))throw forbidden()
  const today=localDate(auth.user.timeZone)
  if(date&&(!validDate(date)||date>today))throw invalid('Invalid date.')
  const s=await state(auth.user,null,config)
  if(!date||date===today)return s.summary
  const events=await latestEvents(auth.user._id,null,date)
  return {maintenance:events.maintenance?.value??null,calories:events.calories?.value??null,proteinGrams:events.protein?.value??null,goal:events.goal?.value??null,effectiveDates:Object.fromEntries(kinds.map(k=>[k,events[k]?.effectiveDate??null]))}
}
export async function acceptMaintenance(auth,config,input,existingSession=null) {
  return transaction(async session=>{
    const user=await lockOwner(auth,session)
    if(!tracking(user))throw forbidden()
    const s=await state(user,session,config),p=s.summary.maintenancePreview
    if(!p||!equalSecret(input.candidateId,p.candidateId)||!equalSecret(input.expectedInputsVersion,p.expectedInputsVersion))throw stale()
    await append(user,'maintenance',p.candidate,'userConfirmed',session,s.estimate)
    const updated=await state(user,session,config)
    await disableUnsafe(updated,session)
    return publicProfile(await state(user,session,config))
  },existingSession)
}
export async function changeGoal(auth,config,input,existingSession=null){
  return transaction(async session=>{
    const user=await lockOwner(auth,session)
    if(!tracking(user))throw forbidden()
    await append(user,'goal',input.goal,'userConfirmed',session)
    const s=await state(user,session,config,{cutConfirmed:input.cutSuitabilityConfirmed===true})
    await disableUnsafe(s,session,input.cutSuitabilityConfirmed===true)
    return publicProfile(await state(user,session,config,{cutConfirmed:input.cutSuitabilityConfirmed===true}))
  },existingSession)
}
export async function saveTargets(auth,config,input,existingSession=null){
  return transaction(async session=>{
    const user=await lockOwner(auth,session)
    if(!tracking(user))throw forbidden()
    const confirmed=input.cutSuitabilityConfirmed===true
    const s=await state(user,session,config,{cutConfirmed:confirmed})
    if(!equalSecret(input.basisRevision,s.summary.basisRevision))throw stale()
    const {calorieTarget,proteinTarget}=input
    if(calorieTarget!==undefined&&!validCalorieTarget(calorieTarget,s.estimate,s.summary.maintenance,confirmed)||proteinTarget!==undefined&&!validProteinTarget(proteinTarget,s.estimate))throw invalid('Target is unavailable within this tool’s suitability limits. Review with a qualified professional.')
    if(input.source==='suggested'&&(calorieTarget!==undefined&&calorieTarget!==s.summary.suggestions.calorieTarget||proteinTarget!==undefined&&proteinTarget!==s.summary.suggestions.proteinTarget))throw stale()
    if(calorieTarget!==undefined)await append(user,'calories',calorieTarget,calorieTarget===null?'cleared':input.source==='suggested'?'userConfirmed':'manual',session,s.estimate)
    if(proteinTarget!==undefined)await append(user,'protein',proteinTarget,proteinTarget===null?'cleared':input.source==='suggested'?'userConfirmed':'manual',session,s.estimate)
    return publicProfile(await state(user,session,config,{cutConfirmed:confirmed}))
  },existingSession)
}

export async function targetHistory(auth,params){
  if(!tracking(auth.user))throw forbidden()
  const limit=Number(params.get('limit')??25),kind=params.get('kind'),cursor=params.get('cursor')
  if(!Number.isInteger(limit)||limit<1||limit>100||kind&&!kinds.includes(kind))throw invalid('Invalid history filter.')
  const filter={ownerId:auth.user._id,...(kind?{kind}:{})}
  if(cursor){
    if(!/^[0-9a-f]{24}$/i.test(cursor)||!await TargetEvent.exists({...filter,_id:cursor}))throw invalid('Invalid history cursor.')
    filter._id={$lt:cursor}
  }
  const items=await TargetEvent.find(filter).sort({_id:-1}).limit(limit+1).lean()
  const more=items.length>limit
  if(more)items.pop()
  return {items:items.map(e=>({id:String(e._id),kind:e.kind,value:e.value,effectiveDate:e.effectiveDate,acceptedAt:e.acceptedAt,revision:e.revision,source:e.source})),nextCursor:more?String(items.at(-1)._id):null}
}

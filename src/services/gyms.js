import mongoose from 'mongoose'
import { User,Gym,Exercise,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,WorkoutDraft,WorkoutSession,DeletionLedger,GymDeletion } from '../models/index.js'
import { transaction } from '../lib/db.js'
import { ApiError,notFound } from '../lib/errors.js'
import { lockOwner,idempotencyLookup,saveIdempotency } from '../repositories/domain.js'
import { normalizeName,structureSignature,planSignature,cycleState } from '../domain/workout-plan.js'
import { attemptGymDeletion,pendingGymDeletions } from './gym-deletions.js'
import { latestIndicators } from './workouts.js'
import { getNutritionDay } from './nutrition.js'
import { capabilitiesFor } from '../domain/capabilities.js'
import { objectId } from '../lib/validation.js'
const newId=()=>new mongoose.Types.ObjectId()
const invalid=message=>new ApiError(400,'VALIDATION_ERROR',message)
const conflict=()=>new ApiError(409,'VERSION_CONFLICT','This item changed. Reload before saving.')
const duplicate=()=>new ApiError(409,'GYM_NAME_TAKEN','You already have a gym with that name.')
const assertId=id=>{if(!objectId.safeParse(id).success)throw notFound()}
const same=(a,b)=>String(a)===String(b)
const owned=(ownerId,id)=>({ownerId,_id:id})
const usable=owner=>{if(!owner.profileCompletedAt)throw new ApiError(403,'ONBOARDING_REQUIRED','Complete your profile first.')}
function publicExercise(row){return {id:String(row._id),displayName:row.displayName,type:row.type,loadConvention:row.loadConvention,archived:row.archived,version:row.version}}
async function gymById(ownerId,gymId,session=null,write=false){
  assertId(gymId)
  const filter={...owned(ownerId,gymId),status:{$in:['active','archived']}}
  const gym=write?await Gym.findOneAndUpdate(filter,{$inc:{writeSequence:1}},{session,returnDocument:'after'}).lean():await Gym.findOne(filter).session(session).lean()
  if(!gym)throw notFound()
  return gym
}
async function fetchPlan(ownerId,gymId,session=null){
  const plan=await WorkoutPlan.findOne({ownerId,gymId}).session(session).lean()
  if(!plan)throw notFound()
  return plan
}
async function fetchCycle(plan,session=null){
  const cycle=await WorkoutCycle.findOne({ownerId:plan.ownerId,gymId:plan.gymId,structureVersion:plan.structureVersion,cycleNumber:plan.cycleNumber,status:'open'}).session(session).lean()
  if(!cycle)throw notFound()
  return cycle
}
async function summary(gym,session=null){
  const plan=await fetchPlan(gym.ownerId,gym._id,session)
  const cycle=await fetchCycle(plan,session)
  const filter={ownerId:gym.ownerId,gymId:gym._id}
  const sessionCount=await WorkoutSession.countDocuments(filter).session(session)
  const hasDraft=Boolean(await WorkoutDraft.exists(filter).session(session))
  return {id:String(gym._id),name:gym.name,status:gym.status,version:gym.version,dayCount:plan.days.length,...cycleState(plan,cycle),sessionCount,hasDraft}
}
async function page(Model,filter,searchParams){
  const limit=Number(searchParams.get('limit')??25),cursor=searchParams.get('cursor')
  if(!Number.isInteger(limit)||limit<1||limit>100)throw invalid('Invalid page limit.')
  if(cursor){assertId(cursor);if(!await Model.exists({...filter,_id:cursor}))throw notFound();filter={...filter,_id:{$gt:cursor}}}
  const items=await Model.find(filter).sort({_id:1}).limit(limit+1).lean()
  const more=items.length>limit
  if(more)items.pop()
  return {items,nextCursor:more?String(items.at(-1)._id):null}
}
export async function listExercises(auth,params){
  const filter={ownerId:auth.user._id}
  if(params.get('includeArchived')!=='true')filter.archived=false
  if(params.get('search')){
    const text=normalizeName(params.get('search'))
    if(text.length>120)throw invalid('Search too long.')
    filter.normalizedName={$regex:text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}
  }
  const result=await page(Exercise,filter,params)
  return {...result,items:result.items.map(publicExercise)}
}
export async function createExercise(auth,input,requestId,existingSession=null){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);usable(user)
    const path='/me/exercises',ownerId=user._id
    const {row,requestHash}=await idempotencyLookup(ownerId,path,requestId,input,session)
    if(row){const exercise=await Exercise.findOne(owned(ownerId,row.resultId)).session(session).lean();if(!exercise)throw conflict();return publicExercise(exercise)}
    const normalizedName=normalizeName(input.displayName)
    const matching=await Exercise.findOne({ownerId,normalizedName,type:input.type,loadConvention:input.loadConvention}).session(session).lean()
    if(matching)throw new ApiError(409,'EXERCISE_EXISTS','Select your existing exercise.',{existingId:String(matching._id)})
    const [exercise]=await Exercise.create([{ownerId,normalizedName,...input}],{session})
    await saveIdempotency(ownerId,path,requestId,requestHash,exercise._id,session)
    return publicExercise(exercise)
  },existingSession)
}
export async function editExercise(auth,id,input,version){
  assertId(id)
  return transaction(async session=>{
    const user=await lockOwner(auth,session);usable(user)
    const row=await Exercise.findOne(owned(user._id,id)).session(session).lean()
    if(!row)throw notFound();if(row.version!==version)throw conflict()
    const patch={...input}
    if(input.displayName!==undefined)patch.normalizedName=normalizeName(input.displayName)
    const updated=await Exercise.findOneAndUpdate(owned(user._id,id),{$set:patch,$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    return publicExercise(updated)
  })
}
async function makeDays(ownerId,days,session,oldPlan=null){
  const ids=[...new Set(days.flatMap(d=>d.exercises.map(e=>e.exerciseId)))]
  const library=await Exercise.find({ownerId,_id:{$in:ids}}).session(session).lean()
  if(library.length!==ids.length)throw notFound()
  const map=new Map(library.map(e=>[String(e._id),e])),seenDays=new Set(),seenSlots=new Set()
  return days.map((d,index)=>{
    const prior=d.dayId?oldPlan?.days.find(x=>same(x.dayId,d.dayId)):null
    if(d.dayId&&(!prior||seenDays.has(d.dayId)))throw invalid('Invalid day identity.')
    if(d.dayId)seenDays.add(d.dayId)
    return {dayId:prior?.dayId??newId(),dayNumber:index+1,name:d.name,exercises:d.exercises.map(slot=>{
      const exercise=map.get(slot.exerciseId)
      const previous=slot.slotId?prior?.exercises.find(x=>same(x.slotId,slot.slotId)&&same(x.exerciseId,slot.exerciseId)):null
      if(slot.slotId&&(!previous||seenSlots.has(slot.slotId)))throw invalid('Invalid exercise slot identity.')
      if(slot.slotId)seenSlots.add(slot.slotId)
      if(exercise.archived&&!previous)throw invalid('Restore this exercise before adding it to a plan.')
      if(exercise.type==='bodyweight'&&slot.targetLoadKg!==null)throw invalid('Bodyweight-only exercise cannot have a load target.')
      return {...slot,slotId:previous?.slotId??newId(),exerciseId:exercise._id}
    })}
  })
}
async function recordRevision(plan,session){
  await WorkoutPlanRevision.create([{ownerId:plan.ownerId,gymId:plan.gymId,planRevision:plan.revision,structureVersion:plan.structureVersion,days:plan.days}],{session})
}
async function openCycle(plan,session){
  await WorkoutCycle.create([{ownerId:plan.ownerId,gymId:plan.gymId,structureVersion:plan.structureVersion,cycleNumber:plan.cycleNumber,status:'open',requiredDayIds:plan.days.map(d=>d.dayId),completedDayIds:[]}],{session})
}
export async function listGyms(auth,params){
  const status=params.get('status')??'active'
  if(!['active','archived','all'].includes(status))throw invalid('Invalid gym status.')
  const result=await page(Gym,{ownerId:auth.user._id,status:status==='all'?{$in:['active','archived']}:status},params)
  const items=await Promise.all(result.items.map(g=>summary(g)))
  return {items,deletions:await pendingGymDeletions(auth),nextCursor:result.nextCursor,lastGymId:auth.user.lastGymId?String(auth.user.lastGymId):null}
}
export async function createGym(auth,input,requestId,existingSession=null){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);usable(user)
    const ownerId=user._id,path='/me/gyms'
    const {row,requestHash}=await idempotencyLookup(ownerId,path,requestId,input,session)
    if(row)return summary(await gymById(ownerId,String(row.resultId),session),session)
    const normalizedName=normalizeName(input.name)
    if(await Gym.exists({ownerId,normalizedName}).session(session))throw duplicate()
    const days=await makeDays(ownerId,input.plan.days,session)
    const [gym]=await Gym.create([{ownerId,name:input.name,normalizedName}],{session})
    const [plan]=await WorkoutPlan.create([{ownerId,gymId:gym._id,revision:1,structureVersion:1,cycleNumber:1,days}],{session})
    await recordRevision(plan,session);await openCycle(plan,session)
    await User.updateOne({_id:ownerId},{$set:{lastGymId:gym._id,firstPlanCompletedAt:user.firstPlanCompletedAt??new Date()},$inc:{version:1}},{session})
    await saveIdempotency(ownerId,path,requestId,requestHash,gym._id,session)
    return summary(gym,session)
  },existingSession)
}
export async function getGym(auth,id){return summary(await gymById(auth.user._id,id))}
export async function selectGym(auth,id,existingSession=null){
  return transaction(async session=>{
    const user=await lockOwner(auth,session),gym=await gymById(user._id,id,session,true)
    if(gym.status!=='active')throw new ApiError(409,'GYM_ARCHIVED','Restore this gym before selecting it.')
    await User.updateOne({_id:user._id},{$set:{lastGymId:gym._id},$inc:{version:1}},{session})
    return {gymId:String(gym._id)}
  },existingSession)
}
export async function editGym(auth,id,input,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session),gym=await gymById(user._id,id,session,true)
    if(gym.version!==version)throw conflict()
    const patch={}
    if(input.name!==undefined){
      patch.name=input.name;patch.normalizedName=normalizeName(input.name)
      if(await Gym.exists({ownerId:user._id,normalizedName:patch.normalizedName,_id:{$ne:gym._id}}).session(session))throw duplicate()
    }
    if(input.status!==undefined&&input.status!==gym.status){
      if(input.status==='archived'&&input.confirm!==true)throw invalid('Confirm archiving this gym.')
      patch.status=input.status;patch.archivedAt=input.status==='archived'?new Date():null
      if(input.status==='archived')await User.updateOne({_id:user._id,lastGymId:gym._id},{$set:{lastGymId:null},$inc:{version:1}},{session})
    }
    const updated=await Gym.findOneAndUpdate(owned(user._id,gym._id),{$set:patch,$inc:{version:1}},{session,returnDocument:'after'}).lean()
    return summary(updated,session)
  })
}
export async function deleteGym(auth,id,input,version){
  const operation=await transaction(async session=>{
    const owner=await lockOwner(auth,session),gym=await gymById(owner._id,id,session,true)
    if(version!==gym.version)throw conflict()
    if(input.confirm!==true||input.confirmationName!==gym.name)throw invalid('Type the exact gym name and confirm deletion.')
    await DeletionLedger.create([{scope:'gym',ownerId:owner._id,objectId:gym._id,deletedAt:new Date(),expiresAt:null}],{session})
    const [op]=await GymDeletion.create([{ownerId:owner._id,gymId:gym._id}],{session})
    await Gym.updateOne({ownerId:owner._id,_id:gym._id},{$set:{status:'deleting'},$inc:{version:1}},{session})
    await User.updateOne({_id:owner._id,lastGymId:gym._id},{$set:{lastGymId:null},$inc:{version:1}},{session})
    return op.toObject()
  })
  return attemptGymDeletion(operation.ownerId,operation.gymId,operation._id)
}
async function planResponse(gym,plan,user,session=null){
  const cycle=await fetchCycle(plan,session)
  const library=await Exercise.find({ownerId:gym.ownerId,_id:{$in:plan.days.flatMap(d=>d.exercises.map(s=>s.exerciseId))}}).session(session).lean()
  const lookup=new Map(library.map(e=>[String(e._id),publicExercise(e)]))
  const indicators=capabilitiesFor(user).adultProgression?await latestIndicators(gym.ownerId,gym._id,library.map(e=>e._id),session):null
  return {gymId:String(gym._id),gymName:gym.name,status:gym.status,revision:plan.revision,structureVersion:plan.structureVersion,version:plan.version,...cycleState(plan,cycle),
    days:plan.days.map(day=>({dayId:String(day.dayId),dayNumber:day.dayNumber,name:day.name,exercises:day.exercises.map(s=>({slotId:String(s.slotId),exerciseId:String(s.exerciseId),targetSets:s.targetSets,targetReps:s.targetReps,targetLoadKg:s.targetLoadKg,notes:s.notes,exercise:lookup.get(String(s.exerciseId)),...(indicators?.[String(s.exerciseId)]?{indicator:indicators[String(s.exerciseId)]}:{})}))}))}
}
export async function getPlan(auth,id){
  const gym=await gymById(auth.user._id,id)
  return planResponse(gym,await fetchPlan(auth.user._id,gym._id),auth.user)
}
export async function editPlan(auth,id,input,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);usable(user)
    const gym=await gymById(user._id,id,session,true)
    if(gym.status!=='active')throw new ApiError(409,'GYM_ARCHIVED','Restore this gym before editing.')
    const old=await fetchPlan(user._id,gym._id,session)
    if(old.version!==version)throw conflict()
    const days=await makeDays(user._id,input.days,session,old)
    if(planSignature(old.days)===planSignature(days))return planResponse(gym,old,user,session)
    const structural=structureSignature(old.days)!==structureSignature(days)
    if(structural)await WorkoutCycle.updateOne({ownerId:user._id,gymId:gym._id,status:'open'},{$set:{status:'abandoned',closedAt:new Date()}},{session})
    const next=await WorkoutPlan.findOneAndUpdate({ownerId:user._id,gymId:gym._id},{$set:{days,structureVersion:old.structureVersion+(structural?1:0),cycleNumber:structural?1:old.cycleNumber},$inc:{revision:1,version:1}},{session,returnDocument:'after'}).lean()
    await recordRevision(next,session)
    if(structural)await openCycle(next,session)
    return planResponse(gym,next,user,session)
  })
}
export async function dashboard(auth){
  const gym=auth.user.lastGymId?await Gym.findOne({_id:auth.user.lastGymId,ownerId:auth.user._id,status:'active'}).lean():null
  const day=capabilitiesFor(auth.user).nutrition?await getNutritionDay(auth):null
  const nutrition=day?{date:day.date,totals:day.totals,targets:day.targets,complete:day.complete}:null
  const result=gym?await summary(gym):null
  const plan=gym?await fetchPlan(auth.user._id,gym._id):null
  return {gym:result?{...result,gymId:String(gym._id),suggestedDayName:plan.days.find(d=>String(d.dayId)===result.suggestedDayId)?.name??null}:null,nutrition}
}

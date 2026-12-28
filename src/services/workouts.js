import { Gym,Exercise,WorkoutPlan,WorkoutCycle,WorkoutDraft,WorkoutSession } from '../models/index.js'
import { transaction } from '../lib/db.js'
import { lockOwner,idempotencyLookup,saveIdempotency } from '../repositories/domain.js'
import { ApiError,notFound } from '../lib/errors.js'
import { objectId } from '../lib/validation.js'
import { localDate,validDate,addDays } from '../lib/time.js'
import { capabilitiesFor } from '../domain/capabilities.js'
import { progressionStatus,validCompletedResults,prefillSets,cycleCompletion } from '../domain/workout-record.js'

const invalid=message=>new ApiError(400,'VALIDATION_ERROR',message)
const conflict=()=>new ApiError(409,'VERSION_CONFLICT','This workout changed on another device. Review the latest version before saving.')
const missingDraft=()=>new ApiError(409,'DRAFT_UNAVAILABLE','This draft has been completed or discarded.')
const same=(a,b)=>String(a)===String(b)
const assertId=id=>{if(!objectId.safeParse(id).success)throw notFound()}
const assertDate=(user,date)=>{if(!validDate(date)||date>localDate(user.timeZone))throw invalid('Enter a valid completion date, not in the future.')}
const scope=(ownerId,gymId)=>({ownerId,gymId})
const assertSetup=user=>{if(!user.profileCompletedAt||!user.firstPlanCompletedAt)throw new ApiError(403,'ONBOARDING_REQUIRED','Complete your profile and first gym.')}
async function gymFor(ownerId,gymId,session=null,write=false){
  assertId(gymId)
  const filter={ownerId,_id:gymId,status:{$in:['active','archived']}}
  const gym=write?await Gym.findOneAndUpdate(filter,{$inc:{writeSequence:1}},{session,returnDocument:'after'}).lean():await Gym.findOne(filter).session(session).lean()
  if(!gym)throw notFound()
  if(write&&gym.status==='archived')throw new ApiError(409,'GYM_ARCHIVED','Restore this gym before recording or editing workouts.')
  return gym
}
async function planFor(ownerId,gymId,session=null){
  const plan=await WorkoutPlan.findOne(scope(ownerId,gymId)).session(session).lean()
  if(!plan)throw notFound()
  return plan
}
function setRows(sets){return sets.map((s,i)=>({setNumber:i+1,reps:s.reps,loadKg:s.loadKg}))}
function snapshot(exercise,slot=null,previous=null){
  const t=slot?{targetSets:slot.targetSets??null,targetReps:slot.targetReps??null,targetLoadKg:slot.targetLoadKg??null,notes:slot.notes??''}:{targetSets:null,targetReps:null,targetLoadKg:null,notes:''}
  return {exerciseId:exercise._id,slotId:slot?.slotId??null,exerciseName:exercise.displayName,type:exercise.type,loadConvention:exercise.loadConvention,targetSnapshot:t,sets:slot?prefillSets(slot,previous,exercise.type):[],notes:'',previous}
}
function publicResult(result,user,draft){
  const data={exerciseId:String(result.exerciseId),slotId:result.slotId?String(result.slotId):null,exerciseName:result.exerciseName,type:result.type,loadConvention:result.loadConvention,
    targetSnapshot:result.targetSnapshot,sets:result.sets.map(s=>({setNumber:s.setNumber,reps:s.reps,loadKg:s.loadKg})),notes:result.notes??''}
  if(draft)data.previous=result.previous?{...result.previous,sessionId:String(result.previous.sessionId)}:null
  else if(capabilitiesFor(user).adultProgression)data.progressionStatus=progressionStatus(result)
  return data
}
function publicWorkout(row,user,gym,draft=false,plan=null,cycle=null){
  return {id:String(row._id),...(draft?{draftId:String(row._id),staleStructure:Boolean(plan&&plan.structureVersion!==row.structureVersion)}:{}),
    gymId:String(gym._id),gymName:gym.name,gymStatus:gym.status,dayId:String(row.dayId),dayName:row.dayName,dayNumber:row.dayNumber,
    planRevision:row.planRevision,structureVersion:row.structureVersion,cycleNumber:row.cycleNumber,
    completionDate:row.completionDate,zone:row.zone,version:row.version,createdAt:row.createdAt,updatedAt:row.updatedAt,
    notes:row.notes??'',exercises:row.exercises.map(e=>publicResult(e,user,draft)),...(cycle?{cycleStatus:cycle.status,cycleCorrected:Boolean(cycle.correctedAt)}:{})}
}
async function findPrevious(ownerId,gymId,exerciseIds,session=null){
  if(!exerciseIds.length)return new Map()
  // Filter account + gym first, then select latest successful occurrence per shared library identity.
  const rows=await WorkoutSession.aggregate([
    {$match:{ownerId,gymId,'exercises.exerciseId':{$in:exerciseIds}}},
    {$sort:{completionDate:-1,createdAt:-1,_id:-1}},
    {$unwind:'$exercises'},
    {$match:{'exercises.exerciseId':{$in:exerciseIds},'exercises.sets.reps':{$gt:0}}},
    {$group:{_id:'$exercises.exerciseId',sessionId:{$first:'$_id'},completionDate:{$first:'$completionDate'},sets:{$first:'$exercises.sets'}}},
  ]).session(session)
  return new Map(rows.map(r=>[String(r._id),{sessionId:r.sessionId,completionDate:r.completionDate,sets:r.sets}]))
}
export async function getDraft(auth,gymId){
  const gym=await gymFor(auth.user._id,gymId)
  const row=await WorkoutDraft.findOne(scope(auth.user._id,gym._id)).lean()
  const plan=row?await planFor(auth.user._id,gym._id):null
  return {gymId:String(gym._id),gymName:gym.name,status:gym.status,draft:row?publicWorkout(row,auth.user,gym,true,plan):null}
}
export async function startDraft(auth,gymId,input,requestId){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);assertSetup(user);assertDate(user,input.completionDate)
    const gym=await gymFor(user._id,gymId,session,true),filter=scope(user._id,gym._id)
    const path='/me/gyms/'+gym._id+'/workout-draft'
    const idem=requestId?await idempotencyLookup(user._id,path,requestId,input,session):null
    const plan=await planFor(user._id,gym._id,session)
    if(idem?.row){
      const existing=await WorkoutDraft.findOne({...filter,_id:idem.row.resultId}).session(session).lean()
      if(!existing)throw missingDraft()
      return publicWorkout(existing,user,gym,true,plan)
    }
    if(await WorkoutDraft.exists(filter).session(session))throw new ApiError(409,'DRAFT_EXISTS','A workout is already unfinished at this gym. Resume or discard it first.')
    const day=plan.days.find(d=>same(d.dayId,input.workoutDayId))
    if(!day)throw notFound()
    const exerciseIds=day.exercises.map(e=>e.exerciseId)
    const library=await Exercise.find({ownerId:user._id,_id:{$in:exerciseIds}}).session(session).lean()
    const lookup=new Map(library.map(e=>[String(e._id),e]))
    if(library.length!==exerciseIds.length)throw notFound()
    const previous=await findPrevious(user._id,gym._id,exerciseIds,session)
    const exercises=day.exercises.map(slot=>snapshot(lookup.get(String(slot.exerciseId)),slot,previous.get(String(slot.exerciseId))??null))
    const [draft]=await WorkoutDraft.create([{...filter,dayId:day.dayId,dayName:day.name,dayNumber:day.dayNumber,planRevision:plan.revision,structureVersion:plan.structureVersion,cycleNumber:plan.cycleNumber,completionDate:input.completionDate,zone:user.timeZone,exercises}],{session})
    if(idem)await saveIdempotency(user._id,path,requestId,idem.requestHash,draft._id,session)
    return publicWorkout(draft.toObject(),user,gym,true,plan)
  })
}
async function resultEdits(user,gym,row,inputs,session,draft){
  const old=new Map(row.exercises.map(e=>[String(e.exerciseId),e]))
  if(new Set(inputs.map(e=>e.exerciseId)).size!==inputs.length)throw invalid('Each exercise can appear only once.')
  const newIds=inputs.filter(e=>!old.has(e.exerciseId)).map(e=>e.exerciseId)
  const library=await Exercise.find({ownerId:user._id,_id:{$in:newIds},archived:false}).session(session).lean()
  if(library.length!==newIds.length)throw notFound()
  const additions=new Map(library.map(e=>[String(e._id),e]))
  const previous=draft?await findPrevious(user._id,gym._id,library.map(e=>e._id),session):new Map()
  const submitted=new Map(inputs.map(e=>[e.exerciseId,e]))
  const results=[]
  function edit(result,input){
    if(!input)return {...result,sets:[],notes:''}
    if((result.slotId?String(result.slotId):null)!==(input.slotId??null))throw invalid('Exercise slot does not belong to this workout.')
    if(result.type==='bodyweight'&&input.sets.some(s=>s.loadKg!==null))throw invalid('Bodyweight-only sets do not have load.')
    return {...result,sets:setRows(input.sets),notes:input.notes??''}
  }
  // Preserve original plan targets and order, including planned exercises skipped in a submitted result.
  for(const result of row.exercises){
    const input=submitted.get(String(result.exerciseId))
    if(result.slotId||input)results.push(edit(result,input))
  }
  for(const input of inputs){
    if(old.has(input.exerciseId))continue
    if(input.slotId)throw invalid('Extra exercises cannot claim a planned slot.')
    const result=snapshot(additions.get(input.exerciseId),null,previous.get(input.exerciseId)??null)
    results.push(edit(result,input))
  }
  if(results.length>40)throw invalid('A workout supports at most 40 exercises.')
  return results
}
export async function saveDraft(auth,gymId,input,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);assertDate(user,input.completionDate)
    const gym=await gymFor(user._id,gymId,session,true),filter=scope(user._id,gym._id)
    const row=await WorkoutDraft.findOne(filter).session(session).lean()
    if(!row||!same(row._id,input.draftId))throw missingDraft()
    if(row.version!==version)throw conflict()
    const exercises=await resultEdits(user,gym,row,input.exercises,session,true)
    const updated=await WorkoutDraft.findOneAndUpdate({...filter,_id:row._id,version},{$set:{completionDate:input.completionDate,zone:input.completionDate===row.completionDate?row.zone:user.timeZone,exercises,notes:input.notes??''},$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict()
    return publicWorkout(updated,user,gym,true,await planFor(user._id,gym._id,session))
  })
}
export async function discardDraft(auth,gymId,draftId,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session),gym=await gymFor(user._id,gymId,session,true),filter=scope(user._id,gym._id)
    const row=await WorkoutDraft.findOne(filter).session(session).lean()
    if(!row||!same(row._id,draftId))throw missingDraft()
    if(row.version!==version)throw conflict()
    await WorkoutDraft.deleteOne({...filter,_id:row._id,version},{session})
    return {gymId:String(gym._id),deleted:true}
  })
}
async function cycleFor(row,session=null){
  const cycle=await WorkoutCycle.findOne({...scope(row.ownerId,row.gymId),structureVersion:row.structureVersion,cycleNumber:row.cycleNumber}).session(session).lean()
  if(!cycle)throw notFound()
  return cycle
}
async function addCycleCredit(plan,dayId,session){
  const cycle=await cycleFor(plan,session)
  if(cycle.status!=='open')throw conflict()
  const result=cycleCompletion(cycle.requiredDayIds,cycle.completedDayIds,dayId)
  await WorkoutCycle.updateOne({_id:cycle._id,ownerId:plan.ownerId,gymId:plan.gymId,status:'open'},{$set:{completedDayIds:result.completedDayIds,...(result.complete?{status:'closed',closedAt:new Date()}:{})},$inc:{version:1}},{session})
  if(result.complete){
    await WorkoutPlan.updateOne({_id:plan._id,ownerId:plan.ownerId,gymId:plan.gymId},{$inc:{cycleNumber:1}},{session})
    await WorkoutCycle.create([{...scope(plan.ownerId,plan.gymId),structureVersion:plan.structureVersion,cycleNumber:plan.cycleNumber+1,status:'open',requiredDayIds:plan.days.map(d=>d.dayId),completedDayIds:[]}],{session})
  }
}
export async function completeDraft(auth,gymId,input,requestId){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);assertSetup(user)
    const gym=await gymFor(user._id,gymId,session,true),filter=scope(user._id,gym._id)
    const path='/me/gyms/'+gym._id+'/workout-draft/complete'
    const {row:idem,requestHash}=await idempotencyLookup(user._id,path,requestId,input,session)
    if(idem){
      const existing=await WorkoutSession.findOne({...filter,_id:idem.resultId}).session(session).lean()
      if(!existing)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','The previously completed workout was deleted.')
      return publicWorkout(existing,user,gym,false,null,await cycleFor(existing,session))
    }
    const draft=await WorkoutDraft.findOne(filter).session(session).lean()
    if(!draft||!same(draft._id,input.draftId))throw missingDraft()
    if(draft.version!==input.expectedDraftVersion)throw conflict()
    assertDate(user,draft.completionDate)
    if(!validCompletedResults(draft.exercises))throw invalid('Record at least one performed set or an explicit exercise note. Complete or remove every blank set.')
    const plan=await planFor(user._id,gym._id,session)
    const stale=draft.structureVersion!==plan.structureVersion
    if(stale&&input.allowHistoricalSnapshot!==true)throw new ApiError(409,'STALE_PLAN','The plan structure changed. Confirm historical recording or discard this draft.')
    const assignedCycle=stale?draft.cycleNumber:plan.cycleNumber
    const [record]=await WorkoutSession.create([{...filter,dayId:draft.dayId,dayName:draft.dayName,dayNumber:draft.dayNumber,planRevision:draft.planRevision,structureVersion:draft.structureVersion,cycleNumber:assignedCycle,completionDate:draft.completionDate,zone:draft.zone,notes:draft.notes,
      exercises:draft.exercises.map(e=>({...e,previous:null}))}],{session})
    if(!stale)await addCycleCredit(plan,draft.dayId,session)
    await WorkoutDraft.deleteOne({...filter,_id:draft._id,version:draft.version},{session})
    await saveIdempotency(user._id,path,requestId,requestHash,record._id,session)
    const result=record.toObject()
    return publicWorkout(result,user,gym,false,null,await cycleFor(result,session))
  })
}
const ranges={'7d':7,'30d':30,'90d':90,'1y':365}
export function workoutDateFilter(user,range){
  if(range===null||range==='all')return {}
  if(!Object.hasOwn(ranges,range))throw invalid('Invalid history range.')
  const today=localDate(user.timeZone)
  return {completionDate:{$gte:addDays(today,-ranges[range]+1),$lte:today}}
}
export async function listWorkouts(auth,gymId,params){
  const gym=await gymFor(auth.user._id,gymId)
  let filter={...scope(auth.user._id,gym._id),...workoutDateFilter(auth.user,params.get('range'))}
  const exerciseId=params.get('exerciseId')
  if(exerciseId){assertId(exerciseId);if(!await Exercise.exists({ownerId:auth.user._id,_id:exerciseId}))throw notFound();filter['exercises.exerciseId']=exerciseId}
  const cursor=params.get('cursor'),limit=Number(params.get('limit')??25)
  if(!Number.isInteger(limit)||limit<1||limit>100)throw invalid('Invalid page limit.')
  if(cursor){
    assertId(cursor)
    const last=await WorkoutSession.findOne({...filter,_id:cursor}).lean()
    if(!last)throw notFound()
    filter={...filter,$or:[{completionDate:{$lt:last.completionDate}},{completionDate:last.completionDate,createdAt:{$lt:last.createdAt}},{completionDate:last.completionDate,createdAt:last.createdAt,_id:{$lt:last._id}}]}
  }
  const rows=await WorkoutSession.find(filter).sort({completionDate:-1,createdAt:-1,_id:-1}).limit(limit+1).lean()
  const more=rows.length>limit
  if(more)rows.pop()
  const cycles=rows.length?await WorkoutCycle.find({...scope(auth.user._id,gym._id),$or:rows.map(row=>({structureVersion:row.structureVersion,cycleNumber:row.cycleNumber}))}).select('structureVersion cycleNumber status correctedAt').lean():[]
  const cycleMap=new Map(cycles.map(c=>[c.structureVersion+':'+c.cycleNumber,c]))
  return {gymId:String(gym._id),gymName:gym.name,status:gym.status,items:rows.map(row=>publicWorkout(row,auth.user,gym,false,null,cycleMap.get(row.structureVersion+':'+row.cycleNumber))),nextCursor:more?String(rows.at(-1)._id):null}
}
async function recordFor(ownerId,gymId,recordId,session=null){
  assertId(recordId)
  const row=await WorkoutSession.findOne({...scope(ownerId,gymId),_id:recordId}).session(session).lean()
  if(!row)throw notFound()
  return row
}
export async function getWorkout(auth,gymId,recordId){
  const gym=await gymFor(auth.user._id,gymId),row=await recordFor(auth.user._id,gym._id,recordId)
  return publicWorkout(row,auth.user,gym,false,null,await cycleFor(row))
}
async function correctCycle(row,session){
  const cycle=await cycleFor(row,session)
  if(cycle.status==='open'){
    const dayIds=await WorkoutSession.distinct('dayId',{...scope(row.ownerId,row.gymId),structureVersion:row.structureVersion,cycleNumber:row.cycleNumber}).session(session)
    await WorkoutCycle.updateOne({_id:cycle._id,ownerId:row.ownerId,gymId:row.gymId},{$set:{completedDayIds:cycle.requiredDayIds.filter(id=>dayIds.some(day=>same(id,day)) )},$inc:{version:1}},{session})
  }else await WorkoutCycle.updateOne({_id:cycle._id,ownerId:row.ownerId,gymId:row.gymId},{$set:{correctedAt:new Date()},$inc:{version:1}},{session})
}
export async function editWorkout(auth,gymId,recordId,input,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session);assertDate(user,input.completionDate)
    const gym=await gymFor(user._id,gymId,session,true),row=await recordFor(user._id,gym._id,recordId,session)
    if(row.version!==version)throw conflict()
    const exercises=await resultEdits(user,gym,row,input.exercises,session,false)
    if(!validCompletedResults(exercises))throw invalid('Record at least one performed set or an explicit exercise note. Complete or remove every blank set.')
    const updated=await WorkoutSession.findOneAndUpdate({...scope(user._id,gym._id),_id:row._id,version},{$set:{completionDate:input.completionDate,zone:input.completionDate===row.completionDate?row.zone:user.timeZone,exercises,notes:input.notes??''},$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict()
    await correctCycle(updated,session)
    return publicWorkout(updated,user,gym,false,null,await cycleFor(updated,session))
  })
}
export async function deleteWorkout(auth,gymId,recordId,version){
  return transaction(async session=>{
    const user=await lockOwner(auth,session),gym=await gymFor(user._id,gymId,session,true),row=await recordFor(user._id,gym._id,recordId,session)
    if(row.version!==version)throw conflict()
    await WorkoutSession.deleteOne({...scope(user._id,gym._id),_id:row._id,version},{session})
    await correctCycle(row,session)
    return {gymId:String(gym._id),deleted:true}
  })
}
export async function latestIndicators(ownerId,gymId,exerciseIds,session=null){
  if(!exerciseIds.length)return {}
  const rows=await WorkoutSession.aggregate([
    {$match:{ownerId,gymId,'exercises.exerciseId':{$in:exerciseIds}}},
    {$sort:{completionDate:-1,createdAt:-1,_id:-1}},{$unwind:'$exercises'},
    {$match:{'exercises.exerciseId':{$in:exerciseIds},'exercises.slotId':{$ne:null},'exercises.sets.0':{$exists:true},'exercises.targetSnapshot.targetSets':{$gt:0},'exercises.targetSnapshot.targetReps':{$gt:0},$or:[{'exercises.type':'bodyweight'},{'exercises.targetSnapshot.targetLoadKg':{$type:'number'}}]}},
    {$group:{_id:'$exercises.exerciseId',sessionId:{$first:'$_id'},completionDate:{$first:'$completionDate'},result:{$first:'$exercises'}}},
  ]).session(session)
  return Object.fromEntries(rows.map(row=>[String(row._id),{status:progressionStatus(row.result),sessionId:String(row.sessionId),completionDate:row.completionDate,targetSnapshot:row.result.targetSnapshot}]))
}

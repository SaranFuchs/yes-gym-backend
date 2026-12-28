import {Gym,GymDeletion,WorkoutDraft,WorkoutSession,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan,DeletionLedger} from '../models/index.js'
import {transaction} from '../lib/db.js'
import {notFound} from '../lib/errors.js'
import {objectId} from '../lib/validation.js'

const stages=[WorkoutDraft,WorkoutSession,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan]
const BATCH=100
const publicOperation=op=>({operationId:String(op._id),gymId:String(op.gymId),status:op.status})
export async function gymDeletionStatus(auth,operationId){
  if(!objectId.safeParse(operationId).success)throw notFound()
  const op=await GymDeletion.findOne({ownerId:auth.user._id,_id:operationId}).lean()
  if(!op)throw notFound()
  return publicOperation(op)
}
export async function pendingGymDeletions(auth){
  const operations=await GymDeletion.find({ownerId:auth.user._id,status:{$in:['deleting','retrying']}}).sort({_id:1}).limit(100).lean()
  return operations.map(publicOperation)
}
// Each stage commits at most 100 child records (or a stage change).
// The inaccessible gym and tombstone survive interruption until all stages finish.
export async function resumeGymDeletion(ownerId,gymId,operationId,maxBatches=12){
  const query={ownerId,gymId,_id:operationId}
  for(let i=0;i<maxBatches;i++){
    const result=await transaction(async session=>{
      const op=await GymDeletion.findOneAndUpdate(query,{$inc:{sequence:1}},{session,returnDocument:'after'}).lean()
      if(!op||op.status==='deleted')return {deleted:true}
      const gym=await Gym.findOne({ownerId,_id:gymId,status:'deleting'}).session(session).lean()
      if(!gym)throw notFound()
      const filter={ownerId,gymId}
      if(op.stage<stages.length){
        const Model=stages[op.stage]
        const items=await Model.find(filter).select('_id').limit(BATCH).session(session).lean()
        if(items.length)await Model.deleteMany({...filter,_id:{$in:items.map(row=>row._id)}},{session})
        await GymDeletion.updateOne(query,{$set:{status:'deleting'},...(items.length<BATCH?{$inc:{stage:1}}:{})},{session})
        return {deleting:true}
      }
      const expiresAt=new Date(Date.now()+31*86400000)
      await DeletionLedger.updateOne({scope:'gym',ownerId,objectId:gymId},{$set:{expiresAt},$setOnInsert:{deletedAt:new Date()}},{session,upsert:true})
      await Gym.deleteOne({ownerId,_id:gymId,status:'deleting'},{session})
      await GymDeletion.updateOne(query,{$set:{status:'deleted',expiresAt}},{session})
      return {deleted:true}
    })
    if(result.deleted)return result
  }
  return {deleting:true,operationId:String(operationId)}
}
export async function attemptGymDeletion(ownerId,gymId,operationId){
  try{return await resumeGymDeletion(ownerId,gymId,operationId)}
  catch{
    await GymDeletion.updateOne({ownerId,gymId,_id:operationId,status:{$ne:'deleted'}},{$set:{status:'retrying'}}).catch(()=>{})
    return {deleting:true,operationId:String(operationId)}
  }
}

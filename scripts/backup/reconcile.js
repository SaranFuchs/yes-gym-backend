import mongoose from 'mongoose'
import {BackupError} from './diagnostics.js'
const {ObjectId}=mongoose.Types
export const durableCollections=['users','fitnessProfiles','bodyweights','targetEvents','exercises','gyms','workoutPlans','workoutPlanRevisions','workoutCycles','workoutDrafts','workoutSessions','gymDeletions','nutritionEntries','nutritionDays','nutritionTemplates']
const ownerCollections=durableCollections.filter(name=>name!=='users')
const gymCollections=['workoutPlans','workoutPlanRevisions','workoutCycles','workoutDrafts','workoutSessions','gymDeletions']
const trackingCollections=['fitnessProfiles','bodyweights','targetEvents','nutritionEntries','nutritionDays','nutritionTemplates']
const transient=['sessions','invitations','pendingRegistrations','accountTokens','rateLimits','idempotencyKeys','sampleUserFixtures']
const id=value=>{
  if(!/^[0-9a-f]{24}$/i.test(String(value)))throw new BackupError('Invalid deletion reference.')
  return new ObjectId(String(value))
}
const timestamp=value=>{
  const d=new Date(value)
  if(value==null||!Number.isFinite(d.getTime()))throw new BackupError('Invalid deletion time.')
  return d
}
export function validateLedger(ledger,manifest,now=new Date()){
  if(ledger?.format!==1||ledger.sourceDb!==manifest.sourceDb||ledger.sourceEnvironment!==manifest.sourceEnvironment||!Array.isArray(ledger.entries))throw new BackupError('Deletion ledger does not match the source.')
  const captured=timestamp(ledger.capturedAt),created=timestamp(manifest.createdAt)
  if(captured<created||captured>now||now-captured>24*3600000||now-created>30*86400000)throw new BackupError('Archive or deletion ledger is stale.')
  return ledger.entries.map(e=>{
    if(!['account','gym','tracking'].includes(e.scope))throw new BackupError('Unknown deletion scope.')
    const ownerId=id(e.ownerId),objectId=id(e.objectId),deletedAt=timestamp(e.deletedAt)
    if(e.scope!=='gym'&&!ownerId.equals(objectId)||deletedAt>captured)throw new BackupError('Invalid deletion decision.')
    return {scope:e.scope,ownerId,objectId,deletedAt,expiresAt:e.expiresAt==null?null:timestamp(e.expiresAt)}
  })
}
export async function counts(db){
  const out={}
  for(const name of durableCollections)out[name]=await db.collection(name).countDocuments()
  return out
}
export async function checkCounts(db,expected){
  const actual=await counts(db)
  for(const name of durableCollections)if(!Number.isSafeInteger(expected?.[name])||actual[name]!==expected[name])throw new BackupError('Durable collection count mismatch: '+name+'.')
}
export async function reconcileRestore(db,external,createdAt){
  // Only a quarantine database may be modified by this helper.
  const marker=await db.collection('environment').findOne({_id:'yesgym'})
  if(!/^yesgym_restore_test(?:_[0-9a-f]+)?$/.test(db.databaseName)||marker?.environment!=='restore-test'||marker?.status!=='quarantined')throw new BackupError('Restore quarantine required.')
  const ledger=db.collection('deletionLedger')
  const merged=new Map()
  for(const entry of [...await ledger.find().toArray(),...external]){
    const key=[entry.scope,entry.ownerId,entry.objectId].join(':')
    if(!merged.has(key)||entry.deletedAt>merged.get(key).deletedAt)merged.set(key,entry)
  }
  // Partially deleted entities are inaccessible, so complete their removal here.
  for await(const row of db.collection('users').find({status:'deleting'}))merged.set('account:'+row._id+':'+row._id,{scope:'account',ownerId:row._id,objectId:row._id,deletedAt:new Date(),expiresAt:new Date(Date.now()+31*86400000)})
  for await(const row of db.collection('gyms').find({status:'deleting'}))merged.set('gym:'+row.ownerId+':'+row._id,{scope:'gym',ownerId:row.ownerId,objectId:row._id,deletedAt:new Date(),expiresAt:new Date(Date.now()+31*86400000)})
  for(const entry of merged.values()){
    const {scope,ownerId,objectId,deletedAt,expiresAt}=entry
    if(scope==='account'){
      for(const name of ownerCollections)await db.collection(name).deleteMany({ownerId})
      await db.collection('users').deleteOne({_id:ownerId})
    }else if(scope==='gym'){
      for(const name of gymCollections)await db.collection(name).deleteMany({ownerId,gymId:objectId})
      await db.collection('gyms').deleteOne({ownerId,_id:objectId})
    }else if(scope==='tracking'){
      if(deletedAt>=new Date(createdAt)){
        for(const name of trackingCollections)await db.collection(name).deleteMany({ownerId})
        await db.collection('users').updateOne({_id:ownerId},{$set:{suitability:'declined',suitabilityConfirmedAt:deletedAt}})
      }
    }else throw new BackupError('Unknown restored deletion scope.')
    const filter={scope,ownerId,objectId}
    await ledger.updateOne(filter,{$set:{deletedAt,expiresAt:expiresAt??null}},{upsert:true})
  }
  for(const name of transient)await db.collection(name).deleteMany({})
  for await(const user of db.collection('users').find({lastGymId:{$exists:true,$ne:null}},{projection:{lastGymId:1}})){
    if(!await db.collection('gyms').findOne({_id:user.lastGymId,ownerId:user._id,status:'active'}))await db.collection('users').updateOne({_id:user._id},{$set:{lastGymId:null}})
  }
  // Validate all owner and gym relationships, rather than promoting questionable data.
  for(const name of ownerCollections){
    const invalid=await db.collection(name).aggregate([
      {$lookup:{from:'users',localField:'ownerId',foreignField:'_id',as:'owner'}},{$match:{owner:{$size:0}}},{$limit:1}
    ]).hasNext()
    if(invalid)throw new BackupError('Orphaned restored owner data.')
  }
  for(const name of gymCollections.filter(n=>n!=='gymDeletions')){
    const invalid=await db.collection(name).aggregate([
      {$lookup:{from:'gyms',let:{g:'$gymId',o:'$ownerId'},pipeline:[{$match:{$expr:{$and:[{$eq:['$_id','$$g']},{$eq:['$ownerId','$$o']}]}}}],as:'gym'}},{$match:{gym:{$size:0}}},{$limit:1}
    ]).hasNext()
    if(invalid)throw new BackupError('Orphaned restored gym data.')
  }
  for(const name of transient)if(await db.collection(name).countDocuments())throw new BackupError('Transient authentication data remains.')
  return counts(db)
}

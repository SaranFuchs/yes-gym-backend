import {randomBytes,randomUUID} from 'node:crypto'
import bcrypt from 'bcrypt'
import {User,Invitation,DeletionLedger,models} from '../../src/models/index.js'
import {connectDatabase,transaction} from '../../src/lib/db.js'
import {exerciseInput,gymInput,password,profileInput,suitabilityInput,candidateInput,goalInput,targetsInput} from '../../src/lib/validation.js'
import {setSuitability,saveProfile,acceptMaintenance,changeGoal,saveTargets} from '../../src/services/profile.js'
import {createExercise,createGym,selectGym} from '../../src/services/gyms.js'
import {SampleFixture} from './model.js'
import {generateSamplePlans,generatorVersion} from './plans.js'
import {assertSampleMarker,sampleScope} from './guard.js'

// Only normal verified user records are created, in the test DB. No special login or role.
const baseline={name:'Sample User',age:25,capabilityBand:'adult',units:'metric',timeZone:'Asia/Bangkok',status:'active',suitability:'unknown',suitabilityConfirmedAt:null,noticeVersion:'1.1',guardianPermission:false,profileCompletedAt:null,firstPlanCompletedAt:null,lastGymId:null}
const identity=fixture=>({fixtureId:String(fixture._id),ownerId:String(fixture.ownerId),operationVersion:fixture.operationVersion})
async function ready(config,options){
  sampleScope(config,options)
  await connectDatabase(config)
  return assertSampleMarker(config,options)
}
async function lookup(emailNormalized,session=null){
  const fixture=await SampleFixture.findOne({emailNormalized}).session(session).lean()
  const byEmail=await User.findOne({emailNormalized}).session(session).lean()
  if(byEmail&&(!fixture||String(byEmail._id)!==String(fixture.ownerId)))throw new Error('Sample email belongs to an unrelated account. Refusing.')
  const owner=fixture?await User.findById(fixture.ownerId).session(session).lean():null
  return {fixture,owner}
}
export async function inspectSample(config,options){
  const {emailNormalized}=await ready(config,options)
  const {fixture,owner}=await lookup(emailNormalized)
  return fixture?{...identity(fixture),configuredEmail:emailNormalized,currentEmail:owner?.emailNormalized??null,exists:!!owner}:null
}
function validateDefinition(definition){
  if(definition?.version!==generatorVersion||JSON.stringify(definition)!==JSON.stringify(generateSamplePlans(definition.seeds)))throw new Error('Sample fixture generation version or content is invalid.')
}
async function populate(owner,definition,config,session){
  validateDefinition(definition)
  const auth={user:owner,session:{credentialVersion:owner.credentialVersion}}
  await setSuitability(auth,config,suitabilityInput.parse({status:'eligible',noticeVersion:'1.1'}),session)
  const profile=await saveProfile(auth,config,profileInput.parse({heightCm:175,sexParameter:'male',activityLevel:'moderate',initialWeightKg:75}),0,session)
  const {candidateId,expectedInputsVersion}=profile.summary.maintenancePreview
  await acceptMaintenance(auth,config,candidateInput.parse({candidateId,expectedInputsVersion}),session)
  const goal=await changeGoal(auth,config,goalInput.parse({goal:'maintain'}),session)
  const {calorieTarget,proteinTarget}=goal.summary.suggestions
  if(calorieTarget===null||proteinTarget===null)throw new Error('Fixture profile is outside the normal suggestion envelope.')
  await saveTargets(auth,config,targetsInput.parse({calorieTarget,proteinTarget,basisRevision:goal.summary.basisRevision,source:'suggested'}),session)
  const library=new Map()
  for(const row of definition.gyms[0].days.flatMap(day=>day.exercises)){
    if(library.has(row.displayName))continue
    const exercise=await createExercise(auth,exerciseInput.parse({displayName:row.displayName,type:row.type,loadConvention:row.loadConvention}),randomUUID(),session)
    library.set(row.displayName,exercise.id)
  }
  let firstGymId=null
  for(const gym of definition.gyms){
    const days=gym.days.map(day=>({name:day.name,exercises:day.exercises.map(row=>({
      exerciseId:library.get(row.displayName),targetSets:row.targetSets,targetReps:row.targetReps,targetLoadKg:row.targetLoadKg,notes:row.notes,
    }))}))
    const result=await createGym(auth,gymInput.parse({name:gym.name,plan:{days}}),randomUUID(),session)
    firstGymId??=result.id
  }
  await selectGym(auth,firstGymId,session)
}
const freshSeeds=()=>({gym2:randomBytes(4).readUInt32LE(),gym3:randomBytes(4).readUInt32LE()})
async function lockedFixture(emailNormalized,expected,session){
  const {fixture,owner}=await lookup(emailNormalized,session)
  if(!fixture||!expected||String(fixture._id)!==expected.fixtureId||String(fixture.ownerId)!==expected.ownerId||fixture.operationVersion!==expected.operationVersion)throw new Error('Sample identity changed. Inspect and confirm again.')
  const updated=await SampleFixture.updateOne({_id:fixture._id,ownerId:fixture.ownerId,operationVersion:fixture.operationVersion},{$inc:{operationVersion:1}},{session})
  if(updated.modifiedCount!==1)throw new Error('Sample identity changed. Inspect and confirm again.')
  return {fixture,owner}
}
async function purgeOwned(ownerId,session){
  // All registered owner-scoped application collections, including future workout/
  // tracking collections, plus any invitation reference to this exact owner.
  // Keep opaque deletion ledger records for restore reconciliation.
  for(const Model of models){
    if(Model!==DeletionLedger&&Model.schema.path('ownerId'))await Model.deleteMany({ownerId},{session})
  }
  await Invitation.updateMany({consumedUserId:ownerId},{$set:{consumedUserId:null}},{session})
}
export async function createSample(config,options,{rawPassword,seeds=freshSeeds()}){
  const {emailNormalized}=await ready(config,options)
  // Do not mutate an existing account, even if its profile or email was edited.
  const previous=await lookup(emailNormalized)
  if(previous.fixture){
    if(!previous.owner)throw new Error('The fixture owner no longer exists. Remove the orphaned fixture before recreating.')
    return {status:'existing',...identity(previous.fixture),email:previous.owner.emailNormalized}
  }
  const passwordHash=await bcrypt.hash(password.parse(rawPassword),12)
  const definition=generateSamplePlans(seeds)
  try{
    return await transaction(async session=>{
      await assertSampleMarker(config,options,session)
      const current=await lookup(emailNormalized,session)
      if(current.fixture){
        if(!current.owner)throw new Error('The fixture owner no longer exists.')
        return {status:'existing',...identity(current.fixture),email:current.owner.emailNormalized}
      }
      const [owner]=await User.create([{...baseline,emailNormalized,passwordHash,noticeAcceptedAt:new Date()}],{session})
      const [fixture]=await SampleFixture.create([{emailNormalized,ownerId:owner._id,definition}],{session})
      await populate(owner.toObject(),definition,config,session)
      return {status:'created',...identity(fixture),email:emailNormalized}
    })
  }catch(error){
    // Two simultaneous creates may race on either unique index. Only a genuine
    // committed fixture for the same owner is considered an idempotent success.
    if(error?.code!==11000)throw error
    const current=await lookup(emailNormalized)
    if(!current.fixture||!current.owner)throw error
    return {status:'existing',...identity(current.fixture),email:current.owner.emailNormalized}
  }
}
export async function resetSample(config,options,{rawPassword,expected,confirmation}){
  if(confirmation!=='RESET')throw new Error('Reset cancelled.')
  const {emailNormalized}=await ready(config,options)
  const passwordHash=await bcrypt.hash(password.parse(rawPassword),12)
  return transaction(async session=>{
    await assertSampleMarker(config,options,session)
    const {fixture,owner}=await lockedFixture(emailNormalized,expected,session)
    if(!owner)throw new Error('The fixture owner no longer exists.')
    validateDefinition(fixture.definition)
    // This write serializes reset with API changes and invalidates every old credential.
    const updated=await User.findOneAndUpdate({_id:fixture.ownerId,credentialVersion:owner.credentialVersion},
      {$set:{...baseline,emailNormalized,passwordHash,noticeAcceptedAt:new Date()},$inc:{credentialVersion:1,securitySequence:1,version:1}},
      {session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw new Error('Sample account changed. Inspect and confirm again.')
    await purgeOwned(fixture.ownerId,session)
    await populate(updated,fixture.definition,config,session)
    return {status:'reset',...identity(fixture),operationVersion:fixture.operationVersion+1,email:emailNormalized}
  })
}
export async function removeSample(config,options,{expected,confirmation}){
  if(confirmation!=='REMOVE')throw new Error('Removal cancelled.')
  const {emailNormalized}=await ready(config,options)
  return transaction(async session=>{
    await assertSampleMarker(config,options,session)
    const current=await lookup(emailNormalized,session)
    if(!current.fixture&&!expected)return {status:'missing'}
    const {fixture,owner}=await lockedFixture(emailNormalized,expected,session)
    if(owner){
      const locked=await User.updateOne({_id:fixture.ownerId,credentialVersion:owner.credentialVersion},{$set:{status:'deleting'},$inc:{credentialVersion:1,securitySequence:1}},{session})
      if(locked.modifiedCount!==1)throw new Error('Sample account changed. Inspect and confirm again.')
      await DeletionLedger.updateOne({scope:'account',ownerId:fixture.ownerId,objectId:fixture.ownerId},
        {$setOnInsert:{deletedAt:new Date(),expiresAt:new Date(Date.now()+31*86400000)}},{session,upsert:true})
    }
    await purgeOwned(fixture.ownerId,session)
    await User.deleteOne({_id:fixture.ownerId,status:'deleting'},{session})
    await SampleFixture.deleteOne({_id:fixture._id,ownerId:fixture.ownerId},{session})
    return {status:'removed'}
  })
}

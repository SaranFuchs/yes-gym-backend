import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import {randomBytes,randomUUID} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,FitnessProfile,Bodyweight,TargetEvent,Exercise,Gym,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,IdempotencyKey,GymDeletion,DeletionLedger} from '../../src/models/index.js'
import {setSuitability,saveProfile,acceptMaintenance,changeGoal,saveTargets,getTargets,getProfile} from '../../src/services/profile.js'
import {createExercise,createGym,getPlan,editPlan,editGym,deleteGym,listGyms,selectGym,dashboard} from '../../src/services/gyms.js'
let config,adult,other,minor
const owners=[]
const suffix=randomBytes(8).toString('hex')
const models=[FitnessProfile,Bodyweight,TargetEvent,Exercise,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan,Gym,IdempotencyKey,GymDeletion,DeletionLedger]
async function fixture(label,age,capabilityBand){
  const user=await User.create({name:'Synthetic '+label,emailNormalized:label+'-'+suffix+'@example.test',passwordHash:await bcrypt.hash(randomBytes(24).toString('base64url'),12),age,capabilityBand,noticeVersion:'1.1',noticeAcceptedAt:new Date()})
  owners.push(user._id)
  return {user:user.toObject(),session:{credentialVersion:user.credentialVersion}}
}
async function reload(auth){auth.user=await User.findById(auth.user._id).lean()}
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI))throw new Error('Local marked test database required.')
  await connectDatabase(config)
  adult=await fixture('profile-adult',30,'adult');other=await fixture('profile-other',25,'adult');minor=await fixture('profile-minor',17,'minor')
},15000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  for(const model of models)await model.deleteMany({ownerId:{$in:owners}})
  await User.deleteMany({_id:{$in:owners}})
  await mongoose.disconnect()
})
it('P01-P05 / A14: opt in, initial weigh-in, explicit maintenance/target acceptance, restricted minor',async()=>{
  await setSuitability(adult,config,{status:'eligible',noticeVersion:'1.1'})
  await reload(adult)
  const result=await saveProfile(adult,config,{heightCm:175,sexParameter:'male',activityLevel:'moderate',initialWeightKg:75},0)
  expect(result.summary.maintenance).toBeNull()
  expect(result.summary.maintenancePreview.candidate).toBe(2633)
  expect(await Bodyweight.countDocuments({ownerId:adult.user._id})).toBe(1)
  await reload(adult)
  const preview=(await getProfile(adult,config)).summary.maintenancePreview
  const accepted=await acceptMaintenance(adult,config,preview)
  expect(accepted.summary.maintenance).toBe(2633)
  expect(accepted.summary.calories).toBeNull()
  const goal=await changeGoal(adult,config,{goal:'maintain'})
  await saveTargets(adult,config,{calorieTarget:goal.summary.suggestions.calorieTarget,source:'suggested',basisRevision:goal.summary.basisRevision})
  expect((await getTargets(adult,config)).calories).toBe(2633)
  await expect(setSuitability(minor,config,{status:'eligible',noticeVersion:'1.1'})).rejects.toMatchObject({status:403})
  await expect(saveProfile(minor,config,{initialWeightKg:75},0)).rejects.toMatchObject({status:403})
  expect((await saveProfile(minor,config,{},0)).onboarding.profileComplete).toBe(true)
  await expect(getTargets(minor,config)).rejects.toMatchObject({status:403})
},15000)
it('M01/M04/M05/M08/M09/M11: shared exercise, distinct gym plans, structure edits, archive and owner isolation',async()=>{
  await reload(adult)
  await setSuitability(other,config,{status:'declined',noticeVersion:'1.1'})
  await reload(other);await saveProfile(other,config,{},0);await reload(other)
  const ex=await createExercise(adult,{displayName:'Synthetic press',type:'weighted',loadConvention:'barbell_total'},randomUUID())
  const ownedSlot=load=>({exerciseId:ex.id,targetSets:3,targetReps:8,targetLoadKg:load,notes:''})
  const day=load=>({name:'Day 1',exercises:[ownedSlot(load)]})
  const input={name:'Gym 1',plan:{days:[day(42.5),{...day(50),name:'Day 2'}]}}
  const key=randomUUID()
  const first=await createGym(adult,input,key)
  expect((await createGym(adult,input,key)).id).toBe(first.id)
  const second=await createGym(adult,{name:'Gym 2',plan:{days:[day(35)]}},randomUUID())
  await expect(createGym(other,{name:'Foreign',plan:{days:[day(42.5)]}},randomUUID())).rejects.toMatchObject({status:404})
  await expect(getPlan(other,first.id)).rejects.toMatchObject({status:404})
  const plan1=await getPlan(adult,first.id)
  const plan2=await getPlan(adult,second.id)
  expect(plan1.days[0].exercises[0].exerciseId).toBe(plan2.days[0].exercises[0].exerciseId)
  expect(plan1.days[0].exercises[0].targetLoadKg).toBe(42.5);expect(plan2.days[0].exercises[0].targetLoadKg).toBe(35)
  const edit=plan1.days.map(d=>({dayId:d.dayId,name:d.name,exercises:d.exercises.map(({exercise,...slot})=>slot)}))
  edit[0].exercises[0].targetLoadKg=45
  const targetEdit=await editPlan(adult,first.id,{days:edit},plan1.version)
  expect(targetEdit.structureVersion).toBe(1);expect(targetEdit.revision).toBe(2)
  const structural=await editPlan(adult,first.id,{days:[...edit].reverse()},targetEdit.version)
  expect(structural.structureVersion).toBe(2);expect(structural.cycleNumber).toBe(1)
  expect((await getPlan(adult,second.id)).revision).toBe(1)
  const selected=await selectGym(adult,first.id);expect(selected.gymId).toBe(first.id)
  await reload(adult);expect((await dashboard(adult)).gym.gymId).toBe(first.id)
  const archived=await editGym(adult,first.id,{status:'archived',confirm:true},first.version)
  await expect(editPlan(adult,first.id,{days:edit},structural.version)).rejects.toMatchObject({code:'GYM_ARCHIVED'})
  expect((await getPlan(adult,first.id)).status).toBe('archived')
  const restored=await editGym(adult,first.id,{status:'active'},archived.version)
  await expect(deleteGym(adult,first.id,{confirm:true,confirmationName:'wrong'},restored.version)).rejects.toMatchObject({status:400})
  await deleteGym(adult,first.id,{confirm:true,confirmationName:'Gym 1'},restored.version)
  await expect(getPlan(adult,first.id)).rejects.toMatchObject({status:404})
  expect((await getPlan(adult,second.id)).days[0].exercises[0].targetLoadKg).toBe(35)
  expect(await Exercise.countDocuments({ownerId:adult.user._id})).toBe(1)
  expect((await listGyms(adult,new URLSearchParams('status=all'))).items).toHaveLength(1)
},15000)

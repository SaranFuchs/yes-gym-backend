import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import {randomBytes,randomUUID} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,FitnessProfile,Bodyweight,TargetEvent,Exercise,Gym,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,WorkoutDraft,WorkoutSession,IdempotencyKey,DeletionLedger,GymDeletion} from '../../src/models/index.js'
import {createExercise,createGym,getPlan,editPlan,editGym,deleteGym,getGym} from '../../src/services/gyms.js'
import {getDraft,startDraft,saveDraft,completeDraft,discardDraft,listWorkouts,getWorkout,editWorkout,deleteWorkout} from '../../src/services/workouts.js'
import {gymDeletionStatus,resumeGymDeletion} from '../../src/services/gym-deletions.js'
const owners=[],suffix=randomBytes(8).toString('hex')
const models=[FitnessProfile,Bodyweight,TargetEvent,Exercise,WorkoutDraft,WorkoutSession,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan,Gym,IdempotencyKey,GymDeletion,DeletionLedger]
let adult,other,minor
const date='2026-01-01'
async function fixture(label,age,capabilityBand){
  const user=await User.create({name:'Synthetic '+label,emailNormalized:label+'-'+suffix+'@example.test',passwordHash:await bcrypt.hash(randomBytes(24).toString('base64url'),12),age,capabilityBand,noticeVersion:'1.1',noticeAcceptedAt:new Date(),profileCompletedAt:new Date()})
  owners.push(user._id)
  return {user:user.toObject(),session:{credentialVersion:user.credentialVersion}}
}
async function setup(auth,label){
  const ex=await createExercise(auth,{displayName:label+' press',type:'weighted',loadConvention:'barbell_total'},randomUUID())
  const day=(name,load)=>({name,exercises:[{exerciseId:ex.id,targetSets:2,targetReps:8,targetLoadKg:load,notes:''}]})
  const gym1=await createGym(auth,{name:label+' gym 1',plan:{days:[day('One',40),day('Two',50),day('Three',60)]}},randomUUID())
  const gym2=await createGym(auth,{name:label+' gym 2',plan:{days:[day('One',20)]}},randomUUID())
  auth.user=await User.findById(auth.user._id).lean()
  return {gym1,gym2,ex,plan1:await getPlan(auth,gym1.id),plan2:await getPlan(auth,gym2.id)}
}
const start=(auth,gym,day)=>startDraft(auth,gym.id,{workoutDayId:day.dayId,completionDate:date},randomUUID())
const edit=(draft,load=30)=>({draftId:draft.id,completionDate:date,notes:'',exercises:draft.exercises.map(e=>({exerciseId:e.exerciseId,slotId:e.slotId,sets:[{reps:8,loadKg:load},{reps:8,loadKg:load}],notes:''}))})
const finish=(draft,extra={})=>({draftId:draft.id,expectedDraftVersion:draft.version,confirm:true,...extra})
const planInput=plan=>plan.days.map(d=>({dayId:d.dayId,name:d.name,exercises:d.exercises.map(({exercise,indicator,...slot})=>slot)}))
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  const config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI))throw new Error('Local marked test database required.')
  await connectDatabase(config)
  adult=await fixture('workout-adult',30,'adult');other=await fixture('workout-other',25,'adult');minor=await fixture('workout-minor',17,'minor')
},15000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  for(const model of models)await model.deleteMany({ownerId:{$in:owners}})
  await User.deleteMany({_id:{$in:owners}})
  await mongoose.disconnect()
})
it('WR/M06-M10: independent drafts, optimistic versions, prior performance, idempotent completion, distinct cycle days and corrections',async()=>{
  const {gym1,gym2,plan1,plan2,ex}=await setup(adult,'Independent')
  const first=await start(adult,gym1,plan1.days[2]),second=await start(adult,gym2,plan2.days[0])
  expect(first.exercises[0].sets[0].loadKg).toBe(60)
  expect(second.exercises[0].sets[0].loadKg).toBe(20)
  await expect(start(adult,gym1,plan1.days[0])).rejects.toMatchObject({code:'DRAFT_EXISTS'})
  await expect(getDraft(other,gym1.id)).rejects.toMatchObject({status:404})
  await expect(saveDraft(adult,gym2.id,edit(first),second.version)).rejects.toMatchObject({code:'DRAFT_UNAVAILABLE'})
  const saved=await saveDraft(adult,gym1.id,edit(first,65),first.version)
  await expect(saveDraft(adult,gym1.id,edit(first),first.version)).rejects.toMatchObject({code:'VERSION_CONFLICT'})
  const key=randomUUID(),input=finish(saved)
  const completed=await Promise.all([completeDraft(adult,gym1.id,input,key),completeDraft(adult,gym1.id,input,key)])
  expect(completed[0].id).toBe(completed[1].id)
  expect(completed[0].exercises[0].progressionStatus).toBe('READY_TO_PROGRESS')
  expect((await getPlan(adult,gym1.id)).completedDayIds).toEqual([plan1.days[2].dayId])
  expect((await getPlan(adult,gym2.id)).completedDayIds).toEqual([])
  expect((await getDraft(adult,gym2.id)).draft.id).toBe(second.id)
  await expect(getWorkout(adult,gym2.id,completed[0].id)).rejects.toMatchObject({status:404})
  await expect(getWorkout(other,gym1.id,completed[0].id)).rejects.toMatchObject({status:404})
  await discardDraft(adult,gym2.id,second.id,second.version)
  const independent=await start(adult,gym2,plan2.days[0])
  expect(independent.exercises[0].previous).toBeNull()
  expect(independent.exercises[0].sets[0].loadKg).toBe(20)
  await discardDraft(adult,gym2.id,independent.id,independent.version)
  const one=await start(adult,gym1,plan1.days[0])
  expect(one.exercises[0].previous.sessionId).toBe(completed[0].id)
  expect(one.exercises[0].targetSnapshot.targetLoadKg).toBe(40)
  expect(one.exercises[0].sets[0].loadKg).toBe(65)
  const recordOne=await completeDraft(adult,gym1.id,finish(one),randomUUID())
  const repeat=await start(adult,gym1,plan1.days[0])
  const recordRepeat=await completeDraft(adult,gym1.id,finish(repeat),randomUUID())
  await deleteWorkout(adult,gym1.id,recordOne.id,recordOne.version)
  expect((await getPlan(adult,gym1.id)).completedDayIds).toHaveLength(2)
  const last=await start(adult,gym1,plan1.days[1])
  await completeDraft(adult,gym1.id,finish(last),randomUUID())
  expect((await getPlan(adult,gym1.id)).cycleNumber).toBe(2)
  expect((await getPlan(adult,gym2.id)).cycleNumber).toBe(1)
  const correction=edit(recordRepeat,45);delete correction.draftId
  const corrected=await editWorkout(adult,gym1.id,recordRepeat.id,{...correction,completionDate:'2025-12-31',confirm:true},recordRepeat.version)
  expect(corrected.cycleNumber).toBe(1)
  expect(corrected.cycleCorrected).toBe(true)
  expect(corrected.exercises[0].targetSnapshot.targetLoadKg).toBe(40)
  const params=new URLSearchParams({limit:'1',exerciseId:ex.id})
  const page=await listWorkouts(adult,gym1.id,params)
  expect(page.items).toHaveLength(1);expect(page.nextCursor).toBeTruthy()
  params.set('cursor',page.nextCursor);expect((await listWorkouts(adult,gym1.id,params)).items[0].id).not.toBe(page.items[0].id)
  expect((await listWorkouts(adult,gym2.id,new URLSearchParams())).items).toEqual([])
},20000)
it('WR-04/WP-05/GYM-06: stale snapshots, archived write refusal, gym deletion and sibling preservation',async()=>{
  const {gym1,gym2,plan1}=await setup(adult,'Stale')
  const draft=await start(adult,gym1,plan1.days[0])
  const revised=await editPlan(adult,gym1.id,{days:planInput(plan1).reverse()},plan1.version)
  expect(revised.structureVersion).toBe(2)
  expect((await getDraft(adult,gym1.id)).draft.staleStructure).toBe(true)
  await expect(completeDraft(adult,gym1.id,finish(draft),randomUUID())).rejects.toMatchObject({code:'STALE_PLAN'})
  const record=await completeDraft(adult,gym1.id,finish(draft,{allowHistoricalSnapshot:true}),randomUUID())
  expect(record.structureVersion).toBe(1);expect(record.cycleStatus).toBe('abandoned')
  expect((await getPlan(adult,gym1.id)).completedDayIds).toEqual([])
  const current=await getGym(adult,gym1.id)
  const archived=await editGym(adult,gym1.id,{status:'archived',confirm:true},current.version)
  await expect(deleteWorkout(adult,gym1.id,record.id,record.version)).rejects.toMatchObject({code:'GYM_ARCHIVED'})
  expect((await getWorkout(adult,gym1.id,record.id)).gymStatus).toBe('archived')
  const deletion=await deleteGym(adult,gym1.id,{confirm:true,confirmationName:current.name},archived.version)
  expect(deletion.deleted||deletion.deleting).toBe(true)
  const op=await GymDeletion.findOne({ownerId:adult.user._id,gymId:gym1.id}).lean()
  if(deletion.deleting)await resumeGymDeletion(op.ownerId,op.gymId,op._id,20)
  expect((await gymDeletionStatus(adult,String(op._id))).status).toBe('deleted')
  await expect(gymDeletionStatus(other,String(op._id))).rejects.toMatchObject({status:404})
  expect(await WorkoutSession.countDocuments({ownerId:adult.user._id,gymId:gym1.id})).toBe(0)
  await expect(getWorkout(adult,gym1.id,record.id)).rejects.toMatchObject({status:404})
  expect((await getGym(adult,gym2.id)).id).toBe(gym2.id)
},20000)
it('WR-08: minors receive neutral actual records only',async()=>{
  const {gym1,plan1}=await setup(minor,'Minor')
  const draft=await start(minor,gym1,plan1.days[0])
  const record=await completeDraft(minor,gym1.id,finish(draft),randomUUID())
  expect(record.exercises[0]).not.toHaveProperty('progressionStatus')
  expect((await getPlan(minor,gym1.id)).days[0].exercises[0]).not.toHaveProperty('indicator')
},15000)

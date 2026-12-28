import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import {randomBytes,randomUUID} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,Session,FitnessProfile,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate,Exercise,Gym,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,WorkoutDraft,WorkoutSession,IdempotencyKey,DeletionLedger,GymDeletion} from '../../src/models/index.js'
import {login} from '../../src/services/accounts.js'
import {authenticate,cookieName} from '../../src/lib/session.js'
import {getProfile} from '../../src/services/profile.js'
import {listGyms,getPlan,getGym,editPlan,deleteGym} from '../../src/services/gyms.js'
import {startDraft,getDraft,saveDraft,completeDraft,editWorkout,listWorkouts} from '../../src/services/workouts.js'
import {createSample,inspectSample,resetSample,removeSample} from '../../scripts/sample/service.js'
import {SampleFixture} from '../../scripts/sample/model.js'
import {expectedFixedDays} from '../helpers/sample-spec.js'
import {addNutritionEntry,addNutritionTemplate,getNutritionDay} from '../../src/services/nutrition.js'
import {exerciseProgress,trackingProgress} from '../../src/services/progress.js'
import {localDate} from '../../src/lib/time.js'
const suffix=randomBytes(12).toString('hex'),emailAddress='sample-it-'+suffix+'@example.test',otherEmail='unrelated-'+suffix+'@example.test'
const seeds={gym2:123,gym3:456},password=()=>randomBytes(32).toString('base64url')
let config,options,otherId,ownerId,credentials,originalDefinition
const models=[Session,FitnessProfile,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate,Exercise,WorkoutPlanRevision,WorkoutCycle,WorkoutPlan,Gym,WorkoutDraft,WorkoutSession,IdempotencyKey,GymDeletion,DeletionLedger]
const authFor=async(token)=>authenticate(new Request(config.APP_ORIGIN,{headers:{cookie:cookieName(config)+'='+token}}),config)
const identity=async()=>inspectSample(config,options)
const viewPlan=plan=>({name:plan.gymName,days:plan.days.map(day=>({name:day.name,exercises:day.exercises.map(row=>({
  displayName:row.exercise.displayName,type:row.exercise.type,loadConvention:row.exercise.loadConvention,targetSets:row.targetSets,targetReps:row.targetReps,targetLoadKg:row.targetLoadKg,notes:row.notes,
}))}))})
const plansFor=async auth=>{
  const list=await listGyms(auth,new URLSearchParams('status=all'))
  const gyms=list.items.sort((a,b)=>a.name.localeCompare(b.name))
  const plans=[]
  for(const gym of gyms)plans.push(await getPlan(auth,gym.id))
  return {list,gyms,plans}
}
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI))throw new Error('Local marked test database required.')
  options={environment:'test',host:config.MONGODB_URI.split('/')[2],emailAddress}
  await connectDatabase(config)
  const other=await User.create({name:'Unrelated synthetic',emailNormalized:otherEmail,passwordHash:await bcrypt.hash(password(),12),age:30,capabilityBand:'adult',noticeVersion:'1.1',noticeAcceptedAt:new Date()})
  otherId=other._id
},15000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  // Only fixture-generated test identities for this execution; never touch owner's sample.
  const fixture=await SampleFixture.findOne({emailNormalized:emailAddress}).lean()
  const ids=[ownerId,fixture?.ownerId,otherId].filter(Boolean)
  for(const model of models)await model.deleteMany({ownerId:{$in:ids}})
  await User.deleteMany({_id:{$in:ids}})
  if(fixture)await SampleFixture.deleteOne({_id:fixture._id,ownerId:fixture.ownerId})
  await mongoose.disconnect()
})
it('SU-01–09,11–13: concurrent creation, normal login, exact fixed data, deterministic separate targets and blank histories',async()=>{
  const passwords=[password(),password()]
  const results=await Promise.all(passwords.map(rawPassword=>createSample(config,options,{rawPassword,seeds})))
  expect(results.map(x=>x.status).sort()).toEqual(['created','existing'])
  expect(results[0].ownerId).toBe(results[1].ownerId)
  ownerId=results[0].ownerId
  credentials=passwords[results.findIndex(x=>x.status==='created')]
  const signed=await login(config,{email:emailAddress,password:credentials})
  expect(signed.payload.onboarding.complete).toBe(true)
  expect(signed.payload.capabilities.nutrition).toBe(true)
  expect(signed.payload.user).toMatchObject({name:'Sample User',age:25,units:'metric',timeZone:'Asia/Bangkok'})
  const auth=await authFor(signed.token),profile=await getProfile(auth,config)
  expect(profile.profile).toMatchObject({heightCm:175,sexParameter:'male',activityLevel:'moderate'})
  expect(profile.latestWeight).toMatchObject({weightKg:75,logDate:localDate('Asia/Bangkok')})
  expect(profile.summary).toMatchObject({maintenance:2672,calories:2672,proteinGrams:105,goal:'maintain'})
  const {list,gyms,plans}=await plansFor(auth)
  expect(gyms.map(g=>g.dayCount)).toEqual([3,4,2])
  expect(list.lastGymId).toBe(gyms[0].id)
  expect(plans[0].days.map(d=>d.exercises.length)).toEqual([10,9,10])
  expect(viewPlan(plans[0]).days).toEqual(expectedFixedDays())
  const first=plans[0].days.flatMap(d=>d.exercises)
  expect(new Set(first.map(e=>e.exerciseId)).size).toBe(28)
  expect(first.filter(e=>e.exercise.displayName==='Shoulder warm up').map(e=>e.exerciseId)).toEqual([first[0].exerciseId,first[0].exerciseId])
  const benches=plans.map(p=>p.days[0].exercises.find(e=>e.exercise.displayName==='Incline bench press'))
  expect(new Set(benches.map(e=>e.exerciseId)).size).toBe(1)
  expect(benches.map(e=>e.targetLoadKg)).toEqual([42.5,35,40])
  for(let i=0;i<gyms.length;i++){
    const progress=await exerciseProgress(auth,gyms[i].id,benches[i].exerciseId,'all')
    expect(progress.points).toEqual([]);expect(progress.personalRecords).toEqual({})
  }
  const weight=await trackingProgress(auth,'30d','bodyweight'),calories=await trackingProgress(auth,'30d','calories')
  expect(weight.points.filter(p=>p.weightKg!==null)).toHaveLength(1)
  expect(weight.summary.changeKg).toBeNull();expect(calories.points.every(p=>p.actualKcal===null)).toBe(true)
  const allDays=plans.flatMap(p=>p.days)
  expect(new Set(allDays.map(d=>d.dayId)).size).toBe(9)
  const slots=allDays.flatMap(d=>d.exercises)
  expect(new Set(slots.map(e=>e.slotId)).size).toBe(53)
  for(const gym of gyms){expect(gym).toMatchObject({cycleNumber:1,completedDayIds:[],sessionCount:0,hasDraft:false});expect(gym.status).toBe('active')}
  for(const plan of plans){expect(plan).toMatchObject({revision:1,structureVersion:1,cycleNumber:1,suggestedDayId:plan.days[0].dayId})}
  expect(await Exercise.countDocuments({ownerId})).toBe(28)
  expect(await Gym.countDocuments({ownerId})).toBe(3)
  expect(await WorkoutPlan.countDocuments({ownerId})).toBe(3)
  expect(await Bodyweight.countDocuments({ownerId})).toBe(1)
  expect(await WorkoutSession.countDocuments({ownerId})).toBe(0)
  expect(await WorkoutDraft.countDocuments({ownerId})).toBe(0)
  expect(await NutritionEntry.countDocuments({ownerId})).toBe(0)
  expect(await NutritionTemplate.countDocuments({ownerId})).toBe(0)
  expect((await getNutritionDay(auth,localDate('Asia/Bangkok'))).totals).toBeNull()
  const fixture=await SampleFixture.findOne({ownerId}).lean()
  originalDefinition=fixture.definition
  expect(plans.map(viewPlan)).toEqual(originalDefinition.gyms)
  expect(fixture).not.toHaveProperty('passwordHash')
},45000)
it('SU-10,12–15: draft isolation, preserves changes on create, reset original values and revoke credentials, remove only tagged identity',async()=>{
  const signed=await login(config,{email:emailAddress,password:credentials}),auth=await authFor(signed.token)
  const {gyms,plans}=await plansFor(auth)
  const edit=plans[1].days.map(d=>({dayId:d.dayId,name:d.name,exercises:d.exercises.map(({exercise,indicator,...slot})=>slot)}))
  edit[0].exercises[0].targetLoadKg=37
  const revised=await editPlan(auth,gyms[1].id,{days:edit},plans[1].version)
  expect(revised.revision).toBe(2)
  const today=localDate('Asia/Bangkok'),drafts=[]
  for(const [i,gym] of gyms.entries())drafts.push(await startDraft(auth,gym.id,{completionDate:today,workoutDayId:plans[i].days[0].dayId},randomUUID()))
  const bench=drafts[1].exercises[0]
  const payload={draftId:drafts[1].id,completionDate:today,notes:'',exercises:[{exerciseId:bench.exerciseId,slotId:bench.slotId,sets:[{reps:10,loadKg:38}],notes:''}]}
  const saved=await saveDraft(auth,gyms[1].id,payload,drafts[1].version)
  const record=await completeDraft(auth,gyms[1].id,{draftId:saved.id,expectedDraftVersion:saved.version,confirm:true},randomUUID())
  const {draftId,...editResult}=payload
  editResult.exercises[0].sets[0].loadKg=39
  await editWorkout(auth,gyms[1].id,record.id,{...editResult,confirm:true},record.version)
  const next=await startDraft(auth,gyms[1].id,{completionDate:today,workoutDayId:plans[1].days[0].dayId},randomUUID())
  expect(next.exercises[0].sets[0].loadKg).toBe(39)
  expect((await getDraft(auth,gyms[0].id)).draft.id).toBe(drafts[0].id)
  expect((await getDraft(auth,gyms[2].id)).draft.id).toBe(drafts[2].id)
  expect((await listWorkouts(auth,gyms[0].id,new URLSearchParams())).items).toEqual([])
  expect((await listWorkouts(auth,gyms[2].id,new URLSearchParams())).items).toEqual([])
  const current=await getGym(auth,gyms[2].id)
  await deleteGym(auth,gyms[2].id,{confirmationName:'Gym 3',confirm:true},current.version)
  expect((await createSample(config,options,{rawPassword:password(),seeds:{gym2:99,gym3:88}})).status).toBe('existing')
  expect((await getPlan(auth,gyms[1].id)).days[0].exercises[0].targetLoadKg).toBe(37)
  expect(await Gym.countDocuments({ownerId,status:'active'})).toBe(2)
  await addNutritionEntry(auth,{logDate:today,foodName:'Synthetic sample log',calories:100,proteinGrams:1,notes:''},randomUUID())
  await addNutritionTemplate(auth,{name:'Synthetic sample template',calories:100,proteinGrams:1,notes:''},randomUUID())
  const expected=await identity(),replacement=password()
  await expect(resetSample(config,options,{expected,rawPassword:replacement,confirmation:'CANCEL'})).rejects.toThrow()
  expect(await WorkoutSession.countDocuments({ownerId})).toBe(1)
  const reset=await resetSample(config,options,{expected,rawPassword:replacement,confirmation:'RESET'})
  expect(reset.ownerId).toBe(ownerId)
  expect(await Session.countDocuments({ownerId})).toBe(0)
  await expect(authFor(signed.token)).rejects.toMatchObject({status:401})
  await expect(login(config,{email:emailAddress,password:credentials})).rejects.toMatchObject({status:401})
  const newSigned=await login(config,{email:emailAddress,password:replacement})
  const newAuth=await authFor(newSigned.token)
  const restored=await plansFor(newAuth)
  expect(restored.plans.map(viewPlan)).toEqual(originalDefinition.gyms)
  expect(restored.list.lastGymId).toBe(restored.gyms[0].id)
  expect(await Bodyweight.countDocuments({ownerId})).toBe(1)
  expect(await WorkoutDraft.countDocuments({ownerId})).toBe(0)
  expect(await WorkoutSession.countDocuments({ownerId})).toBe(0)
  expect(await NutritionEntry.countDocuments({ownerId})).toBe(0)
  expect(await NutritionDay.countDocuments({ownerId})).toBe(0)
  expect(await NutritionTemplate.countDocuments({ownerId})).toBe(0)
  expect(await Exercise.countDocuments({ownerId})).toBe(28)
  const collision={...options,emailAddress:otherEmail}
  await expect(createSample(config,collision,{rawPassword:password(),seeds})).rejects.toThrow(/unrelated/)
  await expect(resetSample(config,collision,{rawPassword:password(),expected,confirmation:'RESET'})).rejects.toThrow(/unrelated/)
  await expect(removeSample(config,collision,{expected,confirmation:'REMOVE'})).rejects.toThrow(/unrelated/)
  expect(await User.exists({_id:otherId})).toBeTruthy()
  await expect(removeSample(config,options,{expected,confirmation:'REMOVE'})).rejects.toThrow(/changed/)
  const refreshed=await identity()
  await expect(removeSample(config,options,{expected:refreshed,confirmation:'CANCEL'})).rejects.toThrow()
  expect(await User.exists({_id:ownerId})).toBeTruthy()
  expect((await removeSample(config,options,{expected:refreshed,confirmation:'REMOVE'})).status).toBe('removed')
  expect(await User.exists({_id:ownerId})).toBeNull()
  expect(await SampleFixture.exists({ownerId})).toBeNull()
  for(const model of models.filter(m=>m!==DeletionLedger))expect(await model.countDocuments({ownerId})).toBe(0)
  expect(await User.exists({_id:otherId})).toBeTruthy()
  expect((await removeSample(config,options,{expected:null,confirmation:'REMOVE'})).status).toBe('missing')
},45000)
it('SU-16: public fixture services reject mismatched environment before any write',async()=>{
  const wrong={...options,environment:'production'}
  const count=await SampleFixture.countDocuments({emailNormalized:emailAddress})
  await expect(createSample(config,wrong,{rawPassword:password(),seeds})).rejects.toThrow()
  await expect(resetSample(config,wrong,{rawPassword:password(),expected:null,confirmation:'RESET'})).rejects.toThrow()
  await expect(removeSample(config,wrong,{expected:null,confirmation:'REMOVE'})).rejects.toThrow()
  expect(await SampleFixture.countDocuments({emailNormalized:emailAddress})).toBe(count)
})

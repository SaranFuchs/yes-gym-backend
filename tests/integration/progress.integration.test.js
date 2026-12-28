import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import {randomBytes,randomUUID} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,models,Bodyweight,TargetEvent,NutritionEntry,NutritionDay,WorkoutSession,Gym} from '../../src/models/index.js'
import {createExercise,createGym,getPlan,editGym,dashboard} from '../../src/services/gyms.js'
import {startDraft,saveDraft,completeDraft,editWorkout,deleteWorkout} from '../../src/services/workouts.js'
import {trackingProgress,exerciseProgress} from '../../src/services/progress.js'
import {exportData} from '../../src/services/export.js'
import {localDate,addDays} from '../../src/lib/time.js'
const owners=[],suffix=randomBytes(10).toString('hex')
let adult,other,minor,declined,today,first,setup,minorSetup
async function fixture(label,age,band,suitability){
  const user=await User.create({name:'Synthetic '+label,emailNormalized:label+'-'+suffix+'@example.test',passwordHash:await bcrypt.hash(randomBytes(32).toString('hex'),12),age,capabilityBand:band,noticeVersion:'1.1',noticeAcceptedAt:new Date(),profileCompletedAt:new Date(),timeZone:'Asia/Bangkok',suitability})
  owners.push(user._id)
  return {user:user.toObject(),session:{credentialVersion:user.credentialVersion}}
}
async function gyms(auth){
  const ex=await createExercise(auth,{displayName:'Synthetic paired press',type:'weighted',loadConvention:'dumbbell_pair'},randomUUID())
  const plan={days:[{name:'Synthetic day',exercises:[{exerciseId:ex.id,targetSets:1,targetReps:8,targetLoadKg:20,notes:''}]}]}
  const gym1=await createGym(auth,{name:'Synthetic primary',plan},randomUUID())
  const gym2=await createGym(auth,{name:'Synthetic other',plan},randomUUID())
  auth.user=await User.findById(auth.user._id).lean()
  return {ex,gym1,gym2,plan1:await getPlan(auth,gym1.id),plan2:await getPlan(auth,gym2.id)}
}
async function finish(auth,gym,plan,date,load,reps=8,notes=''){
  const draft=await startDraft(auth,gym.id,{workoutDayId:plan.days[0].dayId,completionDate:date},randomUUID())
  const saved=await saveDraft(auth,gym.id,{draftId:draft.id,completionDate:date,notes:'',exercises:draft.exercises.map(e=>({exerciseId:e.exerciseId,slotId:e.slotId,sets:[{reps,loadKg:load}],notes}))},draft.version)
  return completeDraft(auth,gym.id,{draftId:saved.id,expectedDraftVersion:saved.version,confirm:true},randomUUID())
}
function unzip(buffer){
  const files={};let offset=0
  while(buffer.readUInt32LE(offset)===0x04034b50){
    const size=buffer.readUInt32LE(offset+18),n=buffer.readUInt16LE(offset+26),extra=buffer.readUInt16LE(offset+28)
    const name=buffer.subarray(offset+30,offset+30+n).toString(),start=offset+30+n+extra
    files[name]=buffer.subarray(start,start+size).toString('utf8');offset=start+size
  }
  expect(buffer.readUInt32LE(offset)).toBe(0x02014b50);return files
}
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  const config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI))throw new Error('Local marked test database required.')
  await connectDatabase(config)
  adult=await fixture('graphs-adult',30,'adult','eligible');other=await fixture('graphs-other',30,'adult','eligible')
  minor=await fixture('graphs-minor',17,'minor','declined');declined=await fixture('graphs-declined',30,'adult','declined')
  today=localDate(adult.user.timeZone);first=addDays(today,-30)
  setup=await gyms(adult);minorSetup=await gyms(minor)
},20000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  for(const model of models)if(model.schema.path('ownerId')&&owners.length)await model.deleteMany({ownerId:{$in:owners}})
  if(owners.length)await User.deleteMany({_id:{$in:owners}})
  await mongoose.disconnect()
})
it('G01-G04/M09-M12: gym/exercise scope, tie order, edits/deletion, archive, neutral minor metrics',async()=>{
  const {ex,gym1,gym2,plan1,plan2}=setup
  const old=await finish(adult,gym1,plan1,first,50),one=await finish(adult,gym1,plan1,today,20,8,'=formula'),two=await finish(adult,gym1,plan1,today,20)
  await finish(adult,gym2,plan2,today,100)
  await finish(minor,minorSetup.gym1,minorSetup.plan1,today,15)
  let progress=await exerciseProgress(adult,gym1.id,ex.id,'7d')
  expect(progress.points.map(p=>p.sessionId)).toEqual([one.id,two.id])
  expect(progress.personalRecords.maxLoadKg).toMatchObject({value:50,sessionId:old.id})
  expect(progress.points[0].volumeKgReps).toBe(320)
  await expect(exerciseProgress(other,gym1.id,ex.id,'all')).rejects.toMatchObject({status:404})
  await expect(exerciseProgress(adult,gym1.id,minorSetup.ex.id,'all')).rejects.toMatchObject({status:404})
  const neutral=await exerciseProgress(minor,minorSetup.gym1.id,minorSetup.ex.id,'all')
  expect(neutral).not.toHaveProperty('personalRecords');expect(neutral.points[0]).not.toHaveProperty('estimated1RMKg')
  const corrected=await editWorkout(adult,gym1.id,old.id,{completionDate:first,confirm:true,notes:'',exercises:old.exercises.map(e=>({exerciseId:e.exerciseId,slotId:e.slotId,sets:[{reps:8,loadKg:10}],notes:''}))},old.version)
  progress=await exerciseProgress(adult,gym1.id,ex.id,'all')
  expect(progress.personalRecords.maxLoadKg.sessionId).toBe(one.id)
  await deleteWorkout(adult,gym1.id,one.id,one.version)
  expect((await exerciseProgress(adult,gym1.id,ex.id,'all')).personalRecords.maxLoadKg.sessionId).toBe(two.id)
  expect(corrected.exercises[0].sets[0].loadKg).toBe(10)
  const gym=await Gym.findById(gym2.id).lean()
  await editGym(adult,gym2.id,{status:'archived',confirm:true},gym.version)
  expect((await exerciseProgress(adult,gym2.id,ex.id,'all')).personalRecords.maxLoadKg.value).toBe(100)
})
it('B05/G03/DASH: pre-range mean, actual gaps, historic target steps, complete average, foreign and declined isolation',async()=>{
  const start=addDays(today,-6),ownerId=adult.user._id,zone=adult.user.timeZone
  await Bodyweight.create([{ownerId,zone,logDate:addDays(start,-1),weightKg:70},{ownerId,zone,logDate:addDays(start,1),weightKg:72},{ownerId,zone,logDate:today,weightKg:74},{ownerId:other.user._id,zone,logDate:today,weightKg:120}])
  await NutritionEntry.create([{ownerId,zone,logDate:start,foodName:'Synthetic zero',calories:0,proteinGrams:0},{ownerId,zone,logDate:today,foodName:'Synthetic partial',calories:100,proteinGrams:3.5},{ownerId:other.user._id,zone,logDate:today,foodName:'FOREIGN_PRIVATE',calories:900,proteinGrams:100}])
  await NutritionDay.create({ownerId,logDate:start,complete:true})
  await TargetEvent.create([{ownerId,kind:'calories',value:2000,source:'manual',effectiveDate:addDays(start,-2),revision:1,acceptedAt:new Date()},{ownerId,kind:'calories',value:2100,source:'manual',effectiveDate:today,revision:2,acceptedAt:new Date()}])
  const w=await trackingProgress(adult,'7d','bodyweight'),c=await trackingProgress(adult,'7d','calories')
  expect(w.points.map(p=>p.date)).toEqual(c.points.map(p=>p.date))
  expect(w.points[0]).toMatchObject({weightKg:null,rollingMeanKg:70,rollingCount:1})
  expect(w.points.at(-1)).toMatchObject({weightKg:74,rollingCount:2,rollingMeanKg:73})
  expect(c.points[0]).toMatchObject({actualKcal:0,complete:true,targetKcal:2000})
  expect(c.points[1].actualKcal).toBeNull()
  expect(c.points.at(-1)).toMatchObject({actualKcal:100,complete:false,targetKcal:2100})
  expect(c.summary).toEqual({completeDays:1,averageKcal:0})
  const dash=await dashboard(adult);expect(dash.nutrition.totals.calories).toBe(100);expect(dash).not.toHaveProperty('bodyweight')
  for(const restricted of [minor,declined]){
    expect((await dashboard(restricted)).nutrition).toBeNull()
    await expect(trackingProgress(restricted,'7d','calories')).rejects.toMatchObject({status:403})
    await expect(trackingProgress(restricted,'7d','bodyweight')).rejects.toMatchObject({status:403})
  }
})
it('G05: private linked CSVs, archived gyms, no deleting draft/foreign rows, formula safeguards, neutral restricted export',async()=>{
  const zone=adult.user.timeZone,ownerId=adult.user._id
  await NutritionEntry.create({ownerId,zone,logDate:today,foodName:'=formula, ไทย',calories:1,proteinGrams:0,notes:'"quoted"'})
  await Bodyweight.create({ownerId:declined.user._id,zone,logDate:today,weightKg:80})
  const response=await exportData(adult)
  expect(response.headers.get('cache-control')).toBe('private, no-store')
  expect(response.headers.get('content-type')).toBe('application/zip')
  const files=unzip(Buffer.from(await response.arrayBuffer()))
  expect(Object.keys(files)).toHaveLength(7)
  expect(files['workouts.csv']).toContain('archived')
  expect(files['nutrition_entries.csv']).toContain('"\'=formula, ไทย"')
  expect(files['nutrition_entries.csv']).not.toContain('FOREIGN_PRIVATE')
  expect(files['nutrition_days.csv']).toContain(today+',false,101,3.5,2100,,')
  expect(JSON.stringify(files)).not.toContain(adult.user.emailNormalized)
  const minorFiles=unzip(Buffer.from(await (await exportData(minor)).arrayBuffer()))
  expect(Object.keys(minorFiles)).toEqual(['workouts.csv','workout_exercises.csv','workout_sets.csv'])
  expect(minorFiles['workout_exercises.csv']).not.toContain('READY_TO_PROGRESS')
  const restricted=unzip(Buffer.from(await (await exportData(declined)).arrayBuffer()))
  expect(restricted['bodyweight.csv']).toContain(today)
  // A deleting gym is immediately inaccessible, including export, before background cleanup.
  await Gym.updateOne({_id:setup.gym2.id,ownerId},{$set:{status:'deleting'}})
  expect(await WorkoutSession.countDocuments({ownerId,gymId:setup.gym2.id})).toBeGreaterThan(0)
  expect(unzip(Buffer.from(await (await exportData(adult)).arrayBuffer()))['workouts.csv']).not.toContain(setup.gym2.id)
  await expect(exerciseProgress(adult,setup.gym2.id,setup.ex.id,'all')).rejects.toMatchObject({status:404})
})

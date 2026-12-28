import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import bcrypt from 'bcrypt'
import {randomBytes,randomUUID} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,models,DeletionLedger,Bodyweight,FitnessProfile,TargetEvent,NutritionEntry,NutritionDay,NutritionTemplate,Exercise} from '../../src/models/index.js'
import {setSuitability,saveProfile,acceptMaintenance,changeGoal,saveTargets,getProfile} from '../../src/services/profile.js'
import {createExercise,createGym} from '../../src/services/gyms.js'
import {getNutritionDay,addNutritionEntry,editNutritionEntry,deleteNutritionEntry,copyNutritionEntry,completeNutritionDay,listNutritionTemplates,addNutritionTemplate,editNutritionTemplate,deleteNutritionTemplate,logNutritionTemplate} from '../../src/services/nutrition.js'
import {listBodyweight,addBodyweight,editBodyweight,replaceBodyweight,deleteBodyweight} from '../../src/services/bodyweight.js'
import {deleteTrackingHistory,deleteAccount} from '../../src/services/credentials.js'
import {localDate,addDays} from '../../src/lib/time.js'
let config,adult,other,minor,declined,today,yesterday,earlier
const owners=[],suffix=randomBytes(12).toString('hex'),rawPassword=randomBytes(32).toString('base64url')
const query=(values={})=>new URLSearchParams(values)
async function fixture(label,age,capabilityBand,suitability){
  const user=await User.create({name:'Synthetic '+label,emailNormalized:label+'-'+suffix+'@example.test',passwordHash:await bcrypt.hash(rawPassword,12),age,capabilityBand,noticeVersion:'1.1',noticeAcceptedAt:new Date(),timeZone:'Asia/Bangkok',suitability})
  owners.push(user._id)
  return {user:user.toObject(),session:{credentialVersion:user.credentialVersion}}
}
async function reload(auth){auth.user=await User.findById(auth.user._id).lean()}
async function initialize(auth){
  await saveProfile(auth,config,{heightCm:175,sexParameter:'male',activityLevel:'moderate',initialWeightKg:75},0)
  await reload(auth)
  const preview=(await getProfile(auth,config)).summary.maintenancePreview
  await acceptMaintenance(auth,config,{candidateId:preview.candidateId,expectedInputsVersion:preview.expectedInputsVersion})
  const goal=await changeGoal(auth,config,{goal:'maintain'})
  await saveTargets(auth,config,{...goal.summary.suggestions,basisRevision:goal.summary.basisRevision,source:'suggested'})
}
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI))throw new Error('Local marked test database required.')
  await connectDatabase(config)
  adult=await fixture('tracking-adult',30,'adult','eligible')
  other=await fixture('tracking-other',30,'adult','eligible')
  minor=await fixture('tracking-minor',17,'minor','declined')
  declined=await fixture('tracking-declined',30,'adult','declined')
  today=localDate('Asia/Bangkok');yesterday=addDays(today,-1);earlier=addDays(today,-3)
  await initialize(adult);await initialize(other)
},20000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  for(const model of models.filter(m=>m.schema.path('ownerId')))await model.deleteMany({ownerId:{$in:owners}})
  await User.deleteMany({_id:{$in:owners}})
  await mongoose.disconnect()
})
const food=(date,overrides={})=>({logDate:date,foodName:'Synthetic food',calories:120,proteinGrams:2.3,notes:'',...overrides})
const weight=(date,weightKg)=>({logDate:date,weightKg,note:''})

it('N01/N02/N03/P05: historical targets, accurate totals, completion revisions, templates, independent copies and owner scoping',async()=>{
  const empty=await getNutritionDay(adult,yesterday)
  expect(empty.totals).toBeNull()
  expect(empty.targets.calories).toBeNull()
  expect(empty.dayRevision).toBe(0)
  await expect(completeNutritionDay(adult,yesterday,{complete:true,dayRevision:0})).rejects.toMatchObject({status:400})
  const key=randomUUID(),a=await addNutritionEntry(adult,food(yesterday),key)
  expect((await addNutritionEntry(adult,food(yesterday),key)).id).toBe(a.id)
  await expect(addNutritionEntry(adult,food(yesterday,{calories:200}),key)).rejects.toMatchObject({code:'IDEMPOTENCY_CONFLICT'})
  const zero=await addNutritionEntry(adult,food(yesterday,{calories:0,proteinGrams:0}),randomUUID())
  const b=await addNutritionEntry(adult,food(yesterday,{calories:100,proteinGrams:0.1}),randomUUID())
  const day=await getNutritionDay(adult,yesterday)
  expect(day.totals).toEqual({calories:220,proteinGrams:2.4})
  expect(day.entries).toHaveLength(3)
  expect(day.complete).toBe(false)
  expect(day.targets.calories).toBeNull()
  expect((await getNutritionDay(adult,today)).targets.calories).toBe(2633)
  // An older synthetic accepted event does not get overwritten by today's event.
  await TargetEvent.create({ownerId:adult.user._id,kind:'calories',effectiveDate:earlier,acceptedAt:new Date(Date.now()-3*86400000),value:2600,source:'userConfirmed',revision:99})
  expect((await getNutritionDay(adult,earlier)).targets.calories).toBe(2600)
  expect((await getNutritionDay(adult,today)).targets.calories).toBe(2633)
  const duplicate=await addNutritionEntry(adult,food(today),randomUUID())
  const duplicate2=await addNutritionEntry(adult,food(today),randomUUID())
  expect(duplicate2.id).not.toBe(duplicate.id)
  await deleteNutritionEntry(adult,duplicate.id,duplicate.version)
  await deleteNutritionEntry(adult,duplicate2.id,duplicate2.version)
  const completed=await completeNutritionDay(adult,yesterday,{complete:true,dayRevision:day.dayRevision})
  expect(completed.complete).toBe(true)
  const template=await addNutritionTemplate(adult,{fromEntryId:a.id},randomUUID())
  const t=await editNutritionTemplate(adult,template.id,{name:'Reviewed template',calories:250},template.version)
  expect((await getNutritionDay(adult,yesterday)).entries.find(x=>x.id===a.id).calories).toBe(120)
  const log=await logNutritionTemplate(adult,t.id,{date:today,foodName:'Independent template copy',calories:200},randomUUID())
  expect(log.id).not.toBe(a.id)
  expect(log.calories).toBe(200)
  const c=await copyNutritionEntry(adult,a.id,{targetDate:today},randomUUID())
  expect(c.id).not.toBe(a.id)
  expect(c.calories).toBe(120)
  const target=await getNutritionDay(adult,today)
  await completeNutritionDay(adult,today,{complete:true,dayRevision:target.dayRevision})
  const moved=await editNutritionEntry(adult,b.id,{logDate:today},b.version)
  expect(moved.logDate).toBe(today)
  expect((await getNutritionDay(adult,yesterday)).complete).toBe(false)
  expect((await getNutritionDay(adult,today)).complete).toBe(false)
  await expect(completeNutritionDay(adult,yesterday,{complete:true,dayRevision:completed.dayRevision})).rejects.toMatchObject({code:'VERSION_CONFLICT'})
  const current=await getNutritionDay(adult,today)
  const concurrent=await Promise.allSettled([completeNutritionDay(adult,today,{complete:true,dayRevision:current.dayRevision}),addNutritionEntry(adult,food(today),randomUUID())])
  expect(concurrent[1].status).toBe('fulfilled')
  expect((await getNutritionDay(adult,today)).complete).toBe(false)
  await expect(editNutritionEntry(other,a.id,{calories:1},a.version)).rejects.toMatchObject({status:404})
  await expect(addNutritionTemplate(other,{fromEntryId:a.id},randomUUID())).rejects.toMatchObject({status:404})
  await expect(logNutritionTemplate(other,t.id,{date:today},randomUUID())).rejects.toMatchObject({status:404})
  expect((await listNutritionTemplates(other,query())).items).toEqual([])
  expect((await listNutritionTemplates(adult,query({search:'reviewed'}))).items).toHaveLength(1)
  await deleteNutritionTemplate(adult,t.id,t.version)
  expect((await getNutritionDay(adult,today)).entries.some(x=>x.id===log.id)).toBe(true)
  await deleteNutritionEntry(adult,a.id,a.version)
  await deleteNutritionEntry(adult,zero.id,zero.version)
  expect((await getNutritionDay(adult,yesterday)).totals).toBeNull()
  await expect(addNutritionEntry(adult,food(addDays(today,1)),randomUUID())).rejects.toMatchObject({status:400})
  expect((await getNutritionDay(other,today)).totals).toBeNull()
},20000)
it('B01/B02/P03: confirmed duplicate replacement, older correction ignores estimates, latest change review, stale candidate and deletion',async()=>{
  const first=(await listBodyweight(adult,query())).latest
  expect(first.weightKg).toBe(75)
  await expect(addBodyweight(adult,config,weight(today,76),randomUUID())).rejects.toMatchObject({code:'WEIGHT_DATE_EXISTS',fields:{existingId:first.id,existingVersion:first.version}})
  const old=await addBodyweight(adult,config,weight(earlier,74),randomUUID())
  expect(old.maintenancePreview).toBeNull()
  expect(old.latest.id).toBe(first.id)
  const replaced=await replaceBodyweight(adult,config,today,{existingId:first.id,expectedVersion:first.version,weightKg:76,note:'',confirmation:true})
  expect(replaced.measurement.id).toBe(first.id)
  expect(replaced.maintenancePreview.changed).toBe(true)
  expect(replaced.maintenancePreview.current).toBe(2633)
  expect((await getProfile(adult,config)).summary.maintenance).toBe(2633)
  await expect(replaceBodyweight(adult,config,today,{existingId:first.id,expectedVersion:first.version,weightKg:76,note:'',confirmation:true})).rejects.toMatchObject({code:'VERSION_CONFLICT'})
  const corrected=await editBodyweight(adult,config,old.measurement.id,{weightKg:73},old.measurement.version)
  expect(corrected.maintenancePreview).toBeNull()
  await expect(editBodyweight(adult,config,old.measurement.id,{logDate:today},corrected.measurement.version)).rejects.toMatchObject({code:'WEIGHT_DATE_EXISTS'})
  const moved=await replaceBodyweight(adult,config,today,{existingId:first.id,expectedVersion:replaced.measurement.version,sourceId:old.measurement.id,sourceVersion:corrected.measurement.version,weightKg:77,note:'Moved',confirmation:true})
  expect((await listBodyweight(adult,query())).items).toHaveLength(1)
  expect(moved.latest.weightKg).toBe(77)
  await expect(acceptMaintenance(adult,config,{candidateId:replaced.maintenancePreview.candidateId,expectedInputsVersion:replaced.maintenancePreview.expectedInputsVersion})).rejects.toMatchObject({code:'VERSION_CONFLICT'})
  const accepted=await acceptMaintenance(adult,config,{candidateId:moved.maintenancePreview.candidateId,expectedInputsVersion:moved.maintenancePreview.expectedInputsVersion})
  expect(accepted.summary.maintenance).toBe(moved.maintenancePreview.candidate)
  // No target is silently replaced with the estimate.
  expect(accepted.summary.calories===2633||accepted.summary.calories===null).toBe(true)
  await expect(editBodyweight(other,config,first.id,{weightKg:80},moved.measurement.version)).rejects.toMatchObject({status:404})
  const deleted=await deleteBodyweight(adult,config,first.id,moved.measurement.version)
  expect(deleted.latest).toBeNull()
  expect(deleted.maintenancePreview).toBeNull()
  expect(deleted.maintenanceStale).toBe(true)
  const profile=await getProfile(adult,config)
  expect(profile.summary.maintenance).toBe(accepted.summary.maintenance)
  expect(profile.summary.suggestions).toEqual({calorieTarget:null,proteinTarget:null})
  expect(profile.summary.calories).toBeNull()
  expect(profile.summary.proteinGrams).toBeNull()
  expect((await getNutritionDay(adult,today)).targets.calories).toBeNull()
},20000)
it('N05/A14: restricted routes, declined access immediately revoked, explicit tracking deletion preserves workouts, account deletion purges tracking',async()=>{
  const day=await getNutritionDay(adult,today),entry=day.entries[0]
  const template=await addNutritionTemplate(adult,{name:'Synthetic reusable',calories:100,proteinGrams:1,notes:''},randomUUID())
  const weightRow=(await listBodyweight(other,query())).latest
  for(const auth of [minor,declined]){
    const functions=[
      ()=>getNutritionDay(auth,today),()=>addNutritionEntry(auth,food(today),randomUUID()),
      ()=>editNutritionEntry(auth,entry.id,{calories:100},entry.version),()=>deleteNutritionEntry(auth,entry.id,entry.version),
      ()=>copyNutritionEntry(auth,entry.id,{targetDate:today},randomUUID()),()=>completeNutritionDay(auth,today,{complete:false,dayRevision:0}),
      ()=>listNutritionTemplates(auth,query()),()=>addNutritionTemplate(auth,{fromEntryId:entry.id},randomUUID()),
      ()=>editNutritionTemplate(auth,template.id,{name:'No'},template.version),()=>deleteNutritionTemplate(auth,template.id,template.version),
      ()=>logNutritionTemplate(auth,template.id,{date:today},randomUUID()),()=>listBodyweight(auth,query()),
      ()=>addBodyweight(auth,config,weight(today,75),randomUUID()),()=>editBodyweight(auth,config,weightRow.id,{weightKg:75},weightRow.version),
      ()=>replaceBodyweight(auth,config,today,{existingId:weightRow.id,expectedVersion:weightRow.version,weightKg:75,confirmation:true}),
      ()=>deleteBodyweight(auth,config,weightRow.id,weightRow.version),
    ]
    for(const call of functions)await expect(call()).rejects.toMatchObject({status:403})
  }
  const exercise=await createExercise(adult,{displayName:'Synthetic check',type:'weighted',loadConvention:'machine_display'},randomUUID())
  await createGym(adult,{name:'Workout retained',plan:{days:[{name:'Day 1',exercises:[{exerciseId:exercise.id,targetSets:2,targetReps:8,targetLoadKg:20,notes:''}]}]}},randomUUID())
  await setSuitability(adult,config,{status:'declined',noticeVersion:'1.1'});await reload(adult)
  await expect(getNutritionDay(adult,today)).rejects.toMatchObject({status:403})
  await expect(listBodyweight(adult,query())).rejects.toMatchObject({status:403})
  expect(await NutritionEntry.countDocuments({ownerId:adult.user._id})).toBeGreaterThan(0)
  await deleteTrackingHistory(adult,{currentPassword:rawPassword,confirmation:'DELETE TRACKING DATA'})
  expect(await DeletionLedger.exists({scope:'tracking',ownerId:adult.user._id,objectId:adult.user._id})).toBeTruthy()
  for(const model of [NutritionEntry,NutritionDay,NutritionTemplate,Bodyweight,FitnessProfile,TargetEvent])expect(await model.countDocuments({ownerId:adult.user._id})).toBe(0)
  expect(await Exercise.countDocuments({ownerId:adult.user._id})).toBe(1)
  await addNutritionEntry(other,food(today),randomUUID())
  await addNutritionTemplate(other,{name:'Test',calories:100,proteinGrams:2,notes:''},randomUUID())
  await deleteAccount(other,{currentPassword:rawPassword,confirmation:'DELETE'})
  for(const model of [NutritionEntry,NutritionDay,NutritionTemplate,Bodyweight,FitnessProfile,TargetEvent])expect(await model.countDocuments({ownerId:other.user._id})).toBe(0)
  expect(await User.exists({_id:adult.user._id})).toBeTruthy()
},25000)

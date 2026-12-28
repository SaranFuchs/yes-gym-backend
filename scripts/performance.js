// U07: ten disposable, fully onboarded test accounts with three years of
// synthetic history. Never use the owner's sample identity or a remote DB.
import {spawn} from 'node:child_process'
import {randomUUID,randomBytes} from 'node:crypto'
import {createServer} from 'node:net'
import {access} from 'node:fs/promises'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {platform,arch,availableParallelism,totalmem} from 'node:os'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {readConfig} from '../src/lib/config.js'
import {transaction} from '../src/lib/db.js'
import {localDate,addDays} from '../src/lib/time.js'
import {WorkoutPlan,WorkoutCycle,WorkoutSession,Exercise,Bodyweight,NutritionEntry,NutritionDay} from '../src/models/index.js'
import {createSample,inspectSample,removeSample} from './sample/service.js'
const origin='http://localhost:5173',host='127.0.0.1',port=3011
const base='http://'+host+':'+port+'/api/v1',zone='Asia/Bangkok'
const today=localDate(zone),fixtures=[],results=new Map()
const serverFile='.next/standalone/server.js'
let config,server,serverExited=false,stage='configuration',interrupted=false
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{interrupted=true;server?.kill()})
function checkInterrupt(){if(interrupted)throw new Error('Interrupted.')}
async function checkPort(){
  const listener=createServer()
  await new Promise((resolve,reject)=>{
    listener.once('error',reject)
    listener.listen({host,port,exclusive:true},resolve)
  })
  await new Promise((resolve,reject)=>listener.close(error=>error?reject(error):resolve()))
}
async function seed(fixture){
  const ownerId=new mongoose.Types.ObjectId(fixture.ownerId)
  const seeded=await transaction(async session=>{
    let workoutCount=0
    const plans=await WorkoutPlan.find({ownerId}).session(session).lean()
    const exercises=new Map((await Exercise.find({ownerId}).session(session).lean()).map(e=>[String(e._id),e]))
    assert.equal(plans.length,3)
    for(const [gymIndex,plan] of plans.entries()){
      const cycles=[],workouts=[],requiredDayIds=plan.days.map(d=>d.dayId)
      for(let i=1;i<=52;i++){
        const cycleDate=addDays(today,-(53-i)*21+gymIndex*5)
        for(const [dayIndex,day] of plan.days.entries()){
          const completionDate=addDays(cycleDate,dayIndex),createdAt=new Date(completionDate+'T12:00:00Z')
          workouts.push({ownerId,gymId:plan.gymId,dayId:day.dayId,dayNumber:day.dayNumber,dayName:day.name,
            planRevision:plan.revision,structureVersion:plan.structureVersion,cycleNumber:i,completionDate,zone,createdAt,updatedAt:createdAt,
            notes:'Synthetic benchmark',exercises:day.exercises.map(slot=>{
              const e=exercises.get(String(slot.exerciseId))
              return {exerciseId:slot.exerciseId,slotId:slot.slotId,exerciseName:e.displayName,type:e.type,loadConvention:e.loadConvention,
                targetSnapshot:{targetSets:slot.targetSets,targetReps:slot.targetReps,targetLoadKg:slot.targetLoadKg,notes:slot.notes},
                sets:Array.from({length:Math.min(slot.targetSets??3,5)},(_,index)=>({setNumber:index+1,reps:slot.targetReps??8,loadKg:e.type==='bodyweight'?null:slot.targetLoadKg??20})),notes:''}
            })})
        }
        cycles.push({ownerId,gymId:plan.gymId,structureVersion:plan.structureVersion,cycleNumber:i,status:'closed',requiredDayIds,completedDayIds:requiredDayIds,closedAt:new Date(addDays(cycleDate,plan.days.length-1)+'T12:00:00Z')})
      }
      const scope={ownerId,gymId:plan.gymId,cycleNumber:plan.cycleNumber}
      assert.equal((await WorkoutCycle.updateOne({...scope,status:'open'},{$set:{cycleNumber:53}},{session})).modifiedCount,1)
      assert.equal((await WorkoutPlan.updateOne({...scope,_id:plan._id},{$set:{cycleNumber:53}},{session})).modifiedCount,1)
      await WorkoutCycle.insertMany(cycles,{session})
      await WorkoutSession.insertMany(workouts,{session})
      workoutCount+=workouts.length
    }
    const weights=[],foods=[],days=[]
    for(let n=1;n<=1095;n++){
      const logDate=addDays(today,-n)
      if(n%7===0)weights.push({ownerId,logDate,zone,weightKg:75+(n%9)/10})
      if(n%3===0){
        foods.push({ownerId,logDate,zone,foodName:'Synthetic benchmark entry',calories:200,proteinGrams:10})
        days.push({ownerId,logDate,complete:n%6===0,dayRevision:1})
      }
    }
    await Bodyweight.insertMany(weights,{session})
    await NutritionEntry.insertMany(foods,{session})
    await NutritionDay.insertMany(days,{session})
    return {workoutCount,gymId:String(plans[0].gymId),exerciseId:String(plans[0].days[0].exercises[0].exerciseId)}
  })
  Object.assign(fixture,seeded)
}
function append(label,ms){if(!results.has(label))results.set(label,[]);results.get(label).push(ms)}
async function request(path,{method='GET',body,fixture,label}={}){
  checkInterrupt()
  const headers={}
  if(fixture?.cookie)headers.Cookie=fixture.cookie
  if(method!=='GET'){
    headers.Origin=origin;headers['Content-Type']='application/json'
    if(fixture?.csrf){headers['X-CSRF-Token']=fixture.csrf;headers['Idempotency-Key']=randomUUID()}
  }
  const start=performance.now()
  const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'})
  const payload=await response.json()
  if(!response.ok||!payload.data)throw new Error('HTTP '+response.status+' '+(label??'health'))
  if(label)append(label,performance.now()-start)
  return {data:payload.data,cookie:response.headers.get('set-cookie')?.split(';')[0]}
}
async function login(fixture){
  const {data,cookie}=await request('/auth/login',{method:'POST',body:{email:fixture.options.emailAddress,password:fixture.password},label:'login'})
  assert.equal(data.user.id,fixture.ownerId)
  assert.ok(cookie&&data.csrfToken)
  fixture.cookie=cookie;fixture.csrf=data.csrfToken
}
async function workload(fixture){
  const gym='/me/gyms/'+fixture.gymId,history=gym+'/workouts?range=all&limit=25'
  for(let i=0;i<3;i++){
    const dashboard=(await request('/me/dashboard',{fixture,label:'dashboard'})).data
    assert.ok(dashboard.gym&&dashboard.nutrition)
    const page=(await request(history,{fixture,label:'history page'})).data
    assert.equal(page.gymId,fixture.gymId);assert.equal(page.items.length,25);assert.ok(page.nextCursor)
    const next=(await request(history+'&cursor='+page.nextCursor,{fixture,label:'history next page'})).data
    assert.equal(next.items.length,25)
    assert.ok(next.items.every(row=>!page.items.some(first=>first.id===row.id)))
    const exercise=(await request(gym+'/progress/exercises/'+fixture.exerciseId+'?range=all',{fixture,label:'exercise progress'})).data
    assert.equal(exercise.gymId,fixture.gymId);assert.ok(exercise.points.length>=52)
    for(const type of ['bodyweight','calories']){
      const graph=(await request('/me/progress/'+type+'?range=all',{fixture,label:type+' progress'})).data
      assert.ok(graph.points.length>150)
    }
    await request('/me/nutrition/entries',{fixture,method:'POST',label:'entry write',body:{logDate:today,foodName:'Synthetic benchmark',calories:200,proteinGrams:10,notes:''}})
  }
}
async function concurrent(action){
  const settled=await Promise.allSettled(fixtures.map(action))
  const failed=settled.find(r=>r.status==='rejected')
  if(failed)throw failed.reason
}
function p95(values){return [...values].sort((a,b)=>a-b)[Math.ceil(values.length*.95)-1]}
try{
  // Only the exact local compose test URI is allowed; explicit replica name,
  // database and direct connection prevent accidental cluster expansion.
  process.loadEnvFile('.env.integration.local')
  config=readConfig()
  const match=config.MONGODB_URI.match(/^mongodb:\/\/((?:localhost|127\.0\.0\.1):27018)\/yesgym_test\?replicaSet=yesgym-test-rs&directConnection=true$/)
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!match||config.APP_ORIGIN!==origin||config.MAINTENANCE_MODE)throw new Error('Isolated test configuration required.')
  stage='standalone build / localhost port'
  await access(serverFile);await checkPort()
  stage='synthetic fixtures'
  for(let n=0;n<10;n++){
    checkInterrupt()
    const options={environment:'test',host:match[1],emailAddress:'perf-'+randomUUID()+'@example.test'}
    const password=randomBytes(32).toString('base64url')
    const result=await createSample(config,options,{rawPassword:password})
    assert.equal(result.status,'created')
    const fixture={options,password,ownerId:result.ownerId}
    fixtures.push(fixture)
    await seed(fixture)
    console.log('Prepared isolated synthetic account '+(n+1)+'/10.')
  }
  stage='history pagination index plan'
  const first=fixtures[0]
  const explanation=await WorkoutSession.find({ownerId:first.ownerId,gymId:first.gymId}).sort({completionDate:-1,createdAt:-1,_id:-1}).limit(26).explain('executionStats')
  const examined=explanation.executionStats.totalDocsExamined
  assert.ok(examined<=30&&explanation.executionStats.nReturned===26)
  console.log('History first page index plan: '+examined+' documents examined for 26 rows (25 + lookahead).')
  stage='cold server startup'
  const start=performance.now()
  server=spawn(process.execPath,[serverFile],{env:{...process.env,...Object.fromEntries(Object.entries(config).filter(([,v])=>typeof v==='string')),HOSTNAME:host,PORT:String(port),NODE_ENV:'production'},stdio:'ignore'})
  server.once('error',()=>{serverExited=true})
  server.once('exit',()=>{serverExited=true})
  let ready=false
  while(performance.now()-start<30000&&!serverExited&&!interrupted){
    try{const {data}=await request('/health');if(data.status==='ready'&&data.maintenance===false){ready=true;break}}catch{/* startup */}
    await delay(200)
  }
  assert.ok(ready&&!serverExited)
  console.log('Cold process + database readiness: '+Math.round(performance.now()-start)+' ms (not browser page load).')
  stage='ten concurrent logins and API workloads'
  await concurrent(login)
  await concurrent(workload)
  console.log('Environment: '+platform()+' '+arch()+', '+availableParallelism()+' CPUs, '+Math.round(totalmem()/2**30)+' GiB RAM, Node '+process.version+'; local optimized Next server/replica set.')
  console.log('Synthetic users: 10; completed workouts: '+fixtures.reduce((n,f)=>n+f.workoutCount,0)+'; three years of history per account.')
  let passed=true
  for(const [label,values] of results){
    const ms=p95(values),ok=ms<2000
    console.log(label+': n='+values.length+', p95='+Math.round(ms)+' ms'+(label==='login'?' (reported separately)':ok?' (target met)':' (target missed)'))
    if(label!=='login'&&!ok)passed=false
  }
  console.log('Pagination verified with non-overlapping 25-row pages. Browser usable-page target and deployed-network latency require separate checks.')
  if(!passed)process.exitCode=1
}catch(error){
  console.error('Performance check blocked or failed during '+stage+'.'+(['EPERM','EACCES','EADDRINUSE','ENOENT'].includes(error?.code)?' '+error.code: /^HTTP \d{3} [a-z ]+$/.test(error?.message??'')?' '+error.message:''))
  process.exitCode=1
}finally{
  if(server&&!serverExited){const closed=once(server,'close').catch(()=>{});server.kill();await Promise.race([closed,delay(3000)]);if(!serverExited)server.kill('SIGKILL')}
  for(const fixture of fixtures)try{
    const expected=await inspectSample(config,fixture.options)
    if(expected?.ownerId!==fixture.ownerId)throw new Error('Fixture identity mismatch.')
    await removeSample(config,fixture.options,{expected,confirmation:'REMOVE'})
  }catch{console.error('Synthetic cleanup failed for '+fixture.options.emailAddress+'; use the guarded test sample removal command only for that identity.');process.exitCode=1}
  await mongoose.disconnect().catch(()=>{})
}

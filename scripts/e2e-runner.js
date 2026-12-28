// Use a disposable, random synthetic fixture only. Never read the owner's sample credentials.
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {randomBytes,randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {access} from 'node:fs/promises'
import {createServer} from 'node:net'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {readConfig} from '../src/lib/config.js'
import {createSample,inspectSample,removeSample} from './sample/service.js'
const frontend=resolve(import.meta.dirname,'../../yes-gym-frontend')
const req=createRequire(resolve(frontend,'package.json'))
const browserEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^(?:APP_ENV|APP_ORIGIN|MONGODB_|SMTP_|CSRF_|RATE_LIMIT_|SAMPLE_|RESTORE_|YESGYM_E2E_)/.test(k)))
const child=(args,env)=>new Promise((res,rej)=>{
  const p=spawn('npm',args,{cwd:frontend,stdio:'inherit',env})
  p.on('error',rej);p.on('close',code=>code===0?res():rej(new Error('Browser acceptance command failed.')))
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>p.kill(signal))
})
async function checkPort(port){
  const listener=createServer()
  await new Promise((resolve,reject)=>{
    listener.once('error',reject)
    listener.listen({host:'localhost',port,exclusive:true},resolve)
  })
  await new Promise((resolve,reject)=>listener.close(error=>error?reject(error):resolve()))
}
let config,options,ownerId,stage='browser dependency and binaries',created=false
try{
  const {chromium,firefox,webkit}=req('@playwright/test')
  for(const browser of [chromium,firefox,webkit])await access(browser.executablePath())
  stage='local isolated test configuration'
  process.loadEnvFile('.env.integration.local')
  config=readConfig()
  const match=config.MONGODB_URI.match(/^mongodb:\/\/((?:localhost|127\.0\.0\.1):27018)\/yesgym_test\?replicaSet=yesgym-test-rs&directConnection=true$/)
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!match||config.APP_ORIGIN!=='http://localhost:5173')throw new Error('Local marked test environment required.')
  stage='localhost ports 3000 and 5173'
  await checkPort(3000);await checkPort(5173)
  stage='frontend build'
  await child(['run','build'],browserEnv)
  stage='synthetic account creation'
  options={environment:'test',host:match[1],emailAddress:'e2e-'+randomUUID()+'@example.test'}
  const rawPassword=randomBytes(32).toString('base64url')
  const result=await createSample(config,options,{rawPassword})
  if(result.status!=='created')throw new Error('Synthetic identity collision.')
  created=true;ownerId=result.ownerId
  stage='Playwright browsers'
  await child(['run','test:e2e'],{...browserEnv,YESGYM_E2E_EMAIL:options.emailAddress,YESGYM_E2E_PASSWORD:rawPassword})
}catch(error){
  console.error('E2E blocked or failed during '+stage+'.'+(['EPERM','EACCES','EADDRINUSE','ENOENT'].includes(error?.code)?' '+error.code:''))
  console.error('Ensure @playwright/test and its browsers are installed, ports 3000/5173 are free, and the local isolated test DB is initialized.')
  process.exitCode=1
}finally{
  if(created)try{const expected=await inspectSample(config,options);assert.equal(expected?.ownerId,ownerId);await removeSample(config,options,{expected,confirmation:'REMOVE'})}catch{console.error('Disposable fixture cleanup failed. Use the guarded sample-user removal command for '+options.emailAddress+' only.');process.exitCode=1}
  await mongoose.disconnect().catch(()=>{})
}

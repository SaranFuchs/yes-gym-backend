import mongoose from 'mongoose'
import {randomBytes,randomUUID} from 'node:crypto'
import {mkdir,lstat,open,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createInterface} from 'node:readline/promises'
import {ownerConfig,runOwner} from './owner-config.js'
import {inspectSample,createSample,resetSample,removeSample} from './sample/service.js'
import {sampleScope} from './sample/guard.js'
import {login} from '../src/services/accounts.js'
import {Session} from '../src/models/index.js'
import {tokenHash} from '../src/lib/tokens.js'

const action=process.argv[2]
process.argv.splice(2,1)
const directory='.sample-user-credentials'
async function privateHandoff(email,origin,rawPassword){
  await mkdir(directory,{recursive:true,mode:0o700})
  const stat=await lstat(directory)
  if(!stat.isDirectory()||(stat.mode&0o077)!==0||(process.getuid&&stat.uid!==process.getuid()))throw new Error('Credential directory must be owner-only.')
  const path=join(directory,'sample-'+randomUUID()+'.txt')
  const file=await open(path,'wx',0o600)
  try{await file.writeFile('YES GYM — TEST ONLY\nURL: '+origin+'/login\nEmail: '+email+'\nPassword: '+rawPassword+'\nStore privately and delete this handoff file after saving the password.\n',{encoding:'utf8'});await file.sync()}
  finally{await file.close()}
  return path
}
async function confirm(expected,word){
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw new Error('Interactive confirmation required.')
  console.log('Test identity: '+expected.configuredEmail+(expected.currentEmail&&expected.currentEmail!==expected.configuredEmail?' (current login: '+expected.currentEmail+')':''))
  console.log(word==='RESET'?'This revokes sessions, rotates the password and discards all sample changes, workouts and tracking activity. The original three splits and initial profile are restored.':'This removes the sample account, its activity and its stored fixture.')
  const rl=createInterface({input:process.stdin,output:process.stdout})
  try{return await rl.question('Type '+word+' to confirm, or anything else to cancel: ')===word}
  finally{rl.close()}
}
async function verifyNormalLogin(config,result,rawPassword){
  // No credentials or tokens are printed; discard only this verification session.
  const signedIn=await login(config,{email:result.email,password:rawPassword})
  await Session.deleteOne({ownerId:result.ownerId,tokenHash:tokenHash(signedIn.token)})
  if(signedIn.payload.user.id!==result.ownerId||!signedIn.payload.onboarding.complete)throw new Error('Sample login verification failed.')
}
await runOwner(async()=>{
  if(!['create','reset','remove'].includes(action))throw new Error('Unknown sample command.')
  const {config,values}=await ownerConfig({mutation:true})
  const options={environment:values.environment,host:process.env.SAMPLE_TEST_MONGODB_HOST,emailAddress:process.env.SAMPLE_USER_EMAIL}
  const scope=sampleScope(config,options)
  try{
    const expected=await inspectSample(config,options)
    if(action==='create'&&expected){
      if(!expected.exists)throw new Error('Remove the orphaned sample fixture before recreating.')
      console.log('Sample already exists; no changes made. Login: '+expected.currentEmail+' at '+config.APP_ORIGIN+'/login')
      return
    }
    if(action!=='create'){
      if(!expected){console.log('No sample fixture found; no changes made.');return}
      const word=action==='reset'?'RESET':'REMOVE'
      if(!await confirm(expected,word)){console.log('Cancelled. No changes made.');return}
      if(action==='remove'){
        await removeSample(config,options,{expected,confirmation:word})
        console.log('Sample removed. Delete any old private handoff files for this account.')
        return
      }
      if(!expected.exists)throw new Error('Remove the orphaned sample fixture before recreating.')
    }
    const rawPassword=randomBytes(32).toString('base64url')
    // Write securely before changing credentials so an interrupted process cannot
    // leave an account with a password that was never delivered.
    const path=await privateHandoff(scope.emailNormalized,config.APP_ORIGIN,rawPassword)
    console.log('Private credential handoff file prepared: '+path+' (do not share).')
    const result=action==='create'?await createSample(config,options,{rawPassword}):await resetSample(config,options,{expected,confirmation:'RESET',rawPassword})
    if(result.status==='existing'){
      await unlink(path)
      console.log('Sample already exists; no changes made. Login: '+result.email)
      return
    }
    console.log('Sample '+result.status+'. Sign in: '+config.APP_ORIGIN+'/login — '+result.email)
    await verifyNormalLogin(config,result,rawPassword)
    console.log('Normal login verified. Temporary verification session removed. Keep the handoff file private.')
  }finally{await mongoose.disconnect()}
})

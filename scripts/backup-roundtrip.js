// Actual encrypted dump/verify/restore smoke using only the separate restore replica set.
// No .env files, source URI arguments, owner sample data or production access.
import {spawnSync} from 'node:child_process'
import {mkdtemp,chmod,rm,readFile,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import {models} from '../src/models/index.js'
import {writeArchive,writeLedger,verifyArchive,restoreFromFiles} from './backup.js'
import {BackupError,BackupToolError,describeBackupFailure} from './backup/diagnostics.js'
const sourceUri='mongodb://127.0.0.1:27019/yesgym_test?replicaSet=yesgym-restore-rs&directConnection=true'
const restoreUri='mongodb://127.0.0.1:27019/yesgym_restore_test?replicaSet=yesgym-restore-rs&directConnection=true'
const runId=randomUUID(),{ObjectId}=mongoose.Types
let client,source,target,temp,owned=false,stage='initialization'
function trace(label){stage=label;console.log('Backup roundtrip phase: '+label)}
function tool(command,args){
  const r=spawnSync(command,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:30000,maxBuffer:256*1024})
  if(r.error||r.status!==0)throw new BackupToolError(command,{status:r.status,signal:r.signal,code:r.error?.code,stderr:r.stderr})
  return r.stdout.trim()
}
async function cleanOwned(db){
  const marker=await db.collection('environment').findOne({_id:'yesgym'})
  if(marker?.roundtripRunId===runId)await db.dropDatabase()
  else if((await db.listCollections().toArray()).length)throw new BackupError('Unidentified nonempty test DB: not deleted.')
}
try{
  // Check native tools before touching any database.
  for(const name of ['age','age-keygen','mongodump','mongorestore']){trace('preflight tool: '+name);tool(name,['--version'])}
  trace('create temporary private age identity')
  temp=await mkdtemp(join(tmpdir(),'yesgym-roundtrip-'))
  const identity=join(temp,'identity.txt')
  tool('age-keygen',['-o',identity]);await chmod(identity,0o600)
  const recipient=tool('age-keygen',['-y',identity])
  trace('connect to dedicated localhost:27019 replica set')
  client=new mongoose.mongo.MongoClient(sourceUri,{serverSelectionTimeoutMS:5000})
  await client.connect()
  source=client.db('yesgym_test');target=client.db('yesgym_restore_test')
  const hello=await source.admin().command({hello:1})
  if(hello.setName!=='yesgym-restore-rs'||!hello.isWritablePrimary)throw new BackupError('Dedicated restore replica set required.')
  if((await source.listCollections().toArray()).length||(await target.listCollections().toArray()).length)throw new BackupError('Both dedicated source and restore target must be empty; existing data preserved.')
  trace('mark disposable source')
  await source.collection('environment').insertOne({_id:'yesgym',environment:'test',schemaVersion:1,status:'ready',roundtripRunId:runId})
  owned=true
  // Build actual application indexes without connecting the normal model singleton.
  for(const Model of models){
    const name=Model.collection.name
    trace('create synthetic collection and indexes: '+name)
    if(!(await source.listCollections({name}).hasNext()))await source.createCollection(name)
    for(const [keys,options] of Model.schema.indexes())await source.collection(name).createIndex(keys,options)
  }
  trace('insert synthetic documents')
  const deleted=new ObjectId(),active=new ObjectId(),g1=new ObjectId(),g2=new ObjectId(),g3=new ObjectId(),kept=new ObjectId()
  const date='2025-01-01',createdAt=new Date(date+'T00:00:00Z')
  await source.collection('users').insertMany([
    {_id:deleted,emailNormalized:'synthetic-deleted@example.test',name:'Synthetic Deleted',status:'active',age:25,capabilityBand:'adult',suitability:'eligible'},
    {_id:active,emailNormalized:'synthetic-retained@example.test',name:'Synthetic Retained',status:'active',age:25,capabilityBand:'adult',suitability:'eligible',lastGymId:g2},
  ])
  await source.collection('gyms').insertMany([
    {_id:g1,ownerId:deleted,name:'Synthetic A',normalizedName:'synthetic a',status:'active'},
    {_id:g2,ownerId:active,name:'Synthetic B',normalizedName:'synthetic b',status:'active'},
    {_id:g3,ownerId:active,name:'Synthetic C',normalizedName:'synthetic c',status:'active'},
  ])
  await source.collection('workoutSessions').insertMany([{ownerId:deleted,gymId:g1,completionDate:date,createdAt},{ownerId:active,gymId:g2,completionDate:date,createdAt},{_id:kept,ownerId:active,gymId:g3,completionDate:date,createdAt,notes:'Synthetic retained workout'}])
  await source.collection('bodyweights').insertMany([{ownerId:deleted,logDate:date,weightKg:75},{ownerId:active,logDate:date,weightKg:76}])
  await source.collection('nutritionEntries').insertOne({ownerId:active,logDate:date,foodName:'Synthetic fixture',calories:200,proteinGrams:10})
  await source.collection('sessions').insertOne({ownerId:active,tokenHash:'synthetic-opaque-not-a-token',expiresAt:new Date(Date.now()+86400000)})
  await source.collection('invitations').insertOne({tokenHash:'synthetic-not-an-invite',state:'unused',expiresAt:new Date(Date.now()+86400000)})
  const config={APP_ENV:'test',MONGODB_DB:'yesgym_test',MONGODB_URI:sourceUri,MAINTENANCE_MODE:true}
  const {file,manifest}=await writeArchive({config,db:source,output:temp,recipient,onStage:trace})
  trace('verify authenticated archive and ciphertext')
  assert.equal((await verifyArchive(file,identity)).sha256,manifest.sha256)
  const ciphertext=await readFile(file)
  assert.match(ciphertext.subarray(0,80).toString(),/^age-encryption\.org\/v1/)
  assert.equal(ciphertext.includes(Buffer.from('Synthetic retained workout')),false)
  // A damaged encrypted archive must be rejected before invoking a restore.
  trace('verify rejection of corrupted archive')
  const tampered=join(temp,'yesgym-test-tampered.archive.age')
  const damaged=Buffer.from(ciphertext);damaged[damaged.length-1]^=1
  await writeFile(tampered,damaged,{mode:0o600,flag:'wx'})
  await writeFile(tampered+'.manifest.json',JSON.stringify({...manifest,archive:'yesgym-test-tampered.archive.age'}),{mode:0o600,flag:'wx'})
  await assert.rejects(verifyArchive(tampered,identity),/checksum/)
  // Simulate later source-side deletion decisions. Live application deletion paths
  // have their own service integration tests; the fresh ledger is the restore authority.
  trace('insert synthetic later deletion decisions')
  const deletedAt=new Date(),expiresAt=new Date(Date.now()+31*86400000)
  await source.collection('deletionLedger').insertMany([
    {scope:'account',ownerId:deleted,objectId:deleted,deletedAt,expiresAt},
    {scope:'gym',ownerId:active,objectId:g2,deletedAt,expiresAt},
    {scope:'tracking',ownerId:active,objectId:active,deletedAt,expiresAt},
  ])
  const ledgerFile=await writeLedger({config,db:source,output:temp,recipient,onStage:trace})
  const after=await restoreFromFiles({file,ledgerFile,identity,uri:restoreUri,onStage:trace,authorize:async()=>{
    const marker=await source.collection('environment').findOne({_id:'yesgym'})
    if(marker?.roundtripRunId!==runId)throw new BackupError('Source proof changed.')
  }})
  trace('verify retained data and reconciliation counts')
  assert.equal(after.users,1);assert.equal(after.gyms,1);assert.equal(after.workoutSessions,1)
  assert.equal(after.bodyweights,0);assert.equal(after.nutritionEntries,0)
  trace('verify transient credential purge')
  assert.equal(await target.collection('sessions').countDocuments(),0)
  assert.equal(await target.collection('invitations').countDocuments(),0)
  trace('verify retained owner and workout, marker and ledger')
  const user=await target.collection('users').findOne({_id:active})
  assert.equal(user.lastGymId,null);assert.equal(user.suitability,'declined')
  assert.equal((await target.collection('workoutSessions').findOne({_id:kept})).notes,'Synthetic retained workout')
  assert.equal((await target.collection('environment').findOne({_id:'yesgym'})).status,'quarantined')
  assert.equal(await target.collection('deletionLedger').countDocuments(),3)
  console.log('D04 passed: actual encrypted Mongo archive, authenticated verify, tamper rejection, isolated restore, indexes, retained data and deletion/credential reconciliation.')
}catch(error){
  console.error('Synthetic backup roundtrip failed during '+stage+': '+describeBackupFailure(error))
  console.error('Only the dedicated empty restore replica set on port 27019 may be used; no raw tool output or credentials are logged.')
  process.exitCode=1
}finally{
  if(owned)for(const db of [target,source])try{await cleanOwned(db)}catch{console.error('Nonempty unidentified/partial restore left untouched; inspect the dedicated restore-test volume.');process.exitCode=1}
  await client?.close().catch(()=>{})
  if(temp)await rm(temp,{recursive:true,force:true})
}

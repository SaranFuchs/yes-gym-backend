import {spawn} from 'node:child_process'
import {createReadStream,createWriteStream} from 'node:fs'
import {mkdir,mkdtemp,lstat,realpath,writeFile,readFile,rename,unlink,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join,basename,dirname,relative} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {Readable,Writable} from 'node:stream'
import {createGunzip} from 'node:zlib'
import {parseArgs} from 'node:util'
import {createInterface} from 'node:readline/promises'
import {pathToFileURL} from 'node:url'
import mongoose from 'mongoose'
import {ownerConfig} from './owner-config.js'
import {connectDatabase} from '../src/lib/db.js'
import {checkCounts,counts,reconcileRestore,validateLedger} from './backup/reconcile.js'
const root=resolve(import.meta.dirname,'..')
const release=JSON.parse(await readFile(join(root,'package.json'),'utf8')).version
const day=86400000
class BackupError extends Error {}
function fail(message){throw new BackupError(message)}
const options=(...names)=>Object.fromEntries(names.map(name=>[name,{type:'string'}]))
async function confirm(word,message){
  if(!process.stdin.isTTY)fail('Interactive confirmation required.')
  const input=createInterface({input:process.stdin,output:process.stdout})
  try{if(await input.question(message+' Type '+word+': ')!==word)fail('Cancelled.')}finally{input.close()}
}
function inProject(path){const rel=relative(resolve(root,'..'),path);return rel===''||(!rel.startsWith('..')&&!rel.startsWith('/'))}
async function privateDir(path){
  if(!path)fail('Supply an explicit private output directory.')
  await mkdir(resolve(path),{mode:0o700,recursive:true})
  const stat=await lstat(resolve(path)),dir=await realpath(path)
  if(stat.isSymbolicLink()||!stat.isDirectory()||(stat.mode&0o077)||inProject(dir))fail('Use a mode-700 private directory outside the project.')
  return dir
}
async function privateFile(path){
  if(!path)fail('Supply a private file.')
  const file=resolve(path),stat=await lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||(stat.mode&0o077)||inProject(await realpath(file)))fail('Private regular mode-600 file outside project required.')
  return file
}
function recipient(value){if(!/^age1[0-9a-z]{50,80}$/.test(value??''))fail('Supply a native public age recipient.');return value}
function child(command,args,stdio=['pipe','pipe','ignore']){
  const process=spawn(command,args,{stdio,windowsHide:true})
  const done=new Promise((res,rej)=>{process.once('error',()=>rej(new Error(command+' cannot be started. Install the documented tool.')));process.once('close',code=>code===0?res():rej(new Error(command+' failed; no raw tool output was logged.')))})
  return {process,done}
}
async function runPipes(children,pipes){
  try{await Promise.all([...children.map(c=>c.done),...pipes])}catch(error){for(const c of children)c.process.kill();throw error}
}
async function hashFile(file){
  const h=createHash('sha256')
  for await(const chunk of createReadStream(file))h.update(chunk)
  return h.digest('hex')
}
async function safeToolConfig(uri,work){
  const dir=await mkdtemp(join(tmpdir(),'yesgym-tools-')),file=join(dir,'config.yml')
  try{await writeFile(file,'uri: '+JSON.stringify(uri)+'\n',{mode:0o600,flag:'wx'});return await work(file)}
  finally{await rm(dir,{recursive:true,force:true})}
}
async function encryptStream(input,output,to){
  const age=child('age',['-r',to])
  try{await runPipes([age],[pipeline(input,age.process.stdin),pipeline(age.process.stdout,createWriteStream(output,{mode:0o600,flags:'wx'}))])}
  catch(error){await unlink(output).catch(()=>{});throw error}
}
async function decrypt(file,identity,consume){
  const age=child('age',['-d','-i',identity,file],['ignore','pipe','ignore'])
  await runPipes([age],[consume(age.process.stdout)])
}
async function manifestFor(file){
  const manifest=JSON.parse(await readFile(await privateFile(file+'.manifest.json'),'utf8'))
  const names={production:'yesgym_prod',dev:'yesgym_dev',test:'yesgym_test'}
  if(manifest.format!==1||manifest.schemaVersion!==1||manifest.sourceDb!==names[manifest.sourceEnvironment]||manifest.archive!==basename(file)||!/^yesgym-[\w-]+\.archive\.age$/.test(manifest.archive)||!/^[0-9a-f]{64}$/.test(manifest.sha256)||!Number.isFinite(Date.parse(manifest.createdAt)))fail('Invalid archive manifest.')
  if(await hashFile(file)!==manifest.sha256)fail('Encrypted archive checksum mismatch.')
  return manifest
}
export async function verifyArchive(file,identity){
  const manifest=await manifestFor(file)
  let bytes=0
  await decrypt(file,identity,stream=>pipeline(stream,createGunzip(),new Writable({write(chunk,_encoding,done){bytes+=chunk.length;done()}})))
  if(!bytes)fail('Encrypted archive was empty.')
  return manifest
}
async function sourceConfig(names){
  const {config,values}=await ownerConfig({options:options(...names)})
  if(!config.MAINTENANCE_MODE)fail('Enable maintenance mode and drain in-flight writes before using this operation.')
  await confirm('MAINTENANCE','Confirm the intended '+config.MONGODB_DB+' is paused and all other writers are stopped.')
  const db=(await connectDatabase(config)).connection.db
  return {config,values,db}
}
async function assertBackupSource(config,db){
  if(!config.MAINTENANCE_MODE||db.databaseName!==config.MONGODB_DB)fail('Paused marked source required.')
  const marker=await db.collection('environment').findOne({_id:'yesgym'})
  if(marker?.environment!==config.APP_ENV||marker.schemaVersion!==1||marker.status!=='ready')fail('Source marker mismatch.')
}
export async function writeArchive({config,db,output,recipient:publicRecipient}){
  await assertBackupSource(config,db)
  output=await privateDir(output)
  const to=recipient(publicRecipient),createdAt=new Date().toISOString()
  const base='yesgym-'+config.APP_ENV+'-'+createdAt.replaceAll(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.archive.age'
  const final=join(output,base),partial=final+'.partial'
  try{
    const before=await counts(db)
    await safeToolConfig(config.MONGODB_URI,async configPath=>{
      const dump=child('mongodump',['--config='+configPath,'--db='+config.MONGODB_DB,'--archive','--gzip'],['ignore','pipe','ignore'])
      const age=child('age',['-r',to])
      await runPipes([dump,age],[pipeline(dump.process.stdout,age.process.stdin),pipeline(age.process.stdout,createWriteStream(partial,{mode:0o600,flags:'wx'}))])
    })
    await checkCounts(db,before)
    const manifest={format:1,schemaVersion:1,release,sourceDb:config.MONGODB_DB,sourceEnvironment:config.APP_ENV,createdAt,archive:base,sha256:await hashFile(partial),counts:before}
    await writeFile(final+'.manifest.json.partial',JSON.stringify(manifest,null,2)+'\n',{mode:0o600,flag:'wx'})
    await rename(partial,final);await rename(final+'.manifest.json.partial',final+'.manifest.json')
    return {file:final,manifest}
  }catch(error){await unlink(partial).catch(()=>{});await unlink(final+'.manifest.json.partial').catch(()=>{});throw error}
}
async function createArchive(){
  const {config,values,db}=await sourceConfig(['output','recipient'])
  try{
    const {file}=await writeArchive({config,db,output:values.output,recipient:values.recipient})
    console.log('Encrypted archive created:',file,'\nVerify it with backup:verify and your private age identity.')
  }finally{await mongoose.disconnect();console.log('Backup operation ended. Owner: restore normal service after verifying the maintenance window result.')}
}
export async function writeLedger({config,db,output,recipient:publicRecipient}){
  await assertBackupSource(config,db)
  output=await privateDir(output)
  const to=recipient(publicRecipient),capturedAt=new Date().toISOString()
  const entries=[]
  for await(const e of db.collection('deletionLedger').find({},{projection:{_id:0,scope:1,ownerId:1,objectId:1,deletedAt:1,expiresAt:1}})){
    entries.push(e);if(entries.length>50000)fail('Deletion ledger is too large for the bounded capture. Stop and arrange a verified private restore.')
  }
  const final=join(output,'yesgym-'+config.APP_ENV+'-'+capturedAt.replaceAll(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.ledger.age')
  const body=JSON.stringify({format:1,sourceDb:config.MONGODB_DB,sourceEnvironment:config.APP_ENV,capturedAt,entries})
  await encryptStream(Readable.from([body]),final+'.partial',to)
  await rename(final+'.partial',final)
  return final
}
async function captureLedger(){
  const {config,values,db}=await sourceConfig(['output','recipient'])
  try{
    const file=await writeLedger({config,db,output:values.output,recipient:values.recipient})
    console.log('Encrypted current deletion ledger:',file)
  }finally{await mongoose.disconnect()}
}
async function readLedger(file,identity){
  const chunks=[];let size=0
  await decrypt(file,identity,stream=>pipeline(stream,new Writable({write(chunk,_encoding,done){size+=chunk.length;if(size>32*1024*1024)return done(new Error('Deletion ledger too large.'));chunks.push(chunk);done()}})))
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export async function restoreFromFiles({file,ledgerFile,identity,uri,authorize}){
  file=await privateFile(file);identity=await privateFile(identity);ledgerFile=await privateFile(ledgerFile)
  const manifest=await verifyArchive(file,identity),external=validateLedger(await readLedger(ledgerFile,identity),manifest)
  if(!/^mongodb:\/\/(?:localhost|127\.0\.0\.1):27019\/yesgym_restore_test\?replicaSet=yesgym-restore-rs(?:&directConnection=true)?$/.test(uri??''))fail('Restore URI must point only to the dedicated localhost restore replica set on port 27019.')
  await authorize()
  const client=new mongoose.mongo.MongoClient(uri,{serverSelectionTimeoutMS:5000})
  try{
    await client.connect()
    const db=client.db('yesgym_restore_test'),hello=await db.admin().command({hello:1})
    if(hello.setName!=='yesgym-restore-rs'||!hello.isWritablePrimary||(await db.listCollections().toArray()).length)fail('Restore target must be empty and use the dedicated replica set.')
    await safeToolConfig(uri.replace('/yesgym_restore_test?','/?'),async configPath=>{
      const tool=child('mongorestore',['--config='+configPath,'--archive','--gzip','--stopOnError','--nsInclude='+manifest.sourceDb+'.*','--nsFrom='+manifest.sourceDb+'.*','--nsTo=yesgym_restore_test.*'],['pipe','ignore','ignore'])
      await decrypt(file,identity,async stream=>runPipes([tool],[pipeline(stream,tool.process.stdin)]))
    })
    const marker=await db.collection('environment').findOne({_id:'yesgym'})
    if(marker?.environment!==manifest.sourceEnvironment||marker.schemaVersion!==manifest.schemaVersion||marker.status!=='ready')fail('Restored environment marker mismatch.')
    await db.collection('environment').updateOne({_id:'yesgym'},{$set:{environment:'restore-test',status:'quarantined',sourceEnvironment:manifest.sourceEnvironment,restoredAt:new Date()}})
    await checkCounts(db,manifest.counts)
    const after=await reconcileRestore(db,external,manifest.createdAt)
    for(const name of ['users','gyms','workoutSessions','bodyweights','nutritionEntries']){
      if(!(await db.collection(name).indexes()).some(i=>i.name!=='_id_'))fail('Expected restored indexes are missing.')
    }
    return after
  }finally{await client.close()}
}
async function restore(){
  const {values}=parseArgs({options:options('file','ledger','identity','environment'),strict:true})
  if(values.environment!=='restore-test')fail('Restore only supports --environment restore-test.')
  try{process.loadEnvFile('.env.restore.local')}catch(e){if(e.code!=='ENOENT')throw e}
  const after=await restoreFromFiles({file:values.file,ledgerFile:values.ledger,identity:values.identity,uri:process.env.RESTORE_MONGODB_URI,
    authorize:()=>confirm('RESTORE','Restore to the dedicated empty yesgym_restore_test database only.')})
  console.log('Isolated restore reconciled and quarantined. Counts:',JSON.stringify(after))
  console.log('No production promotion is implemented. Review data and deletion decisions before any separately authorized recovery.')
}
async function verify(){
  const {values}=parseArgs({options:options('file','identity'),strict:true})
  const file=await privateFile(values.file),identity=await privateFile(values.identity)
  const manifest=await verifyArchive(file,identity)
  console.log('Authenticated decryption, encrypted checksum and gzip integrity passed:',manifest.archive)
  console.log('Actual database restore and reconciliation are separate verification gates.')
}
async function prune(){
  const {values}=parseArgs({options:options('output','retention-days'),strict:true})
  const dir=await privateDir(values.output),retention=Number(values['retention-days']??30)
  if(!Number.isInteger(retention)||retention<1||retention>30)fail('Choose 1–30 days; restore refuses archives older than 30 days.')
  const candidates=[]
  for(const name of await readdir(dir)){
    if(!/^yesgym-(?:production|dev|test)-[0-9TZ-]+-[0-9a-f]{8}\.archive\.age$/.test(name))continue
    const file=await privateFile(join(dir,name)),manifest=await manifestFor(file)
    if(Date.now()-Date.parse(manifest.createdAt)>retention*day)candidates.push(file)
  }
  if(!candidates.length){console.log('No eligible managed archives.');return}
  console.log('Managed expired archive pairs:',candidates.map(file=>basename(file)).join('\n'))
  await confirm('PRUNE','Delete only these encrypted archive/manifest pairs?')
  for(const file of candidates){await unlink(file);await unlink(file+'.manifest.json')}
  console.log('Pruned',candidates.length,'archive pairs. Separate ledger files are retained; review them manually.')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
const action=process.argv.splice(2,1)[0]
try{
  const actions={create:createArchive,ledger:captureLedger,verify,restore,prune}
  if(!actions[action])fail('Use backup:create, backup:ledger, backup:verify, backup:restore or backup:prune.')
  await actions[action]()
}catch(e){
  // Whitelist intentional local messages; never emit tool stderr, URI, database error or stack.
  console.error('Backup operation failed or was cancelled. Check tool availability, private file permissions, maintenance confirmation, archive manifest and isolated database configuration.')
  if(e instanceof BackupError)console.error(e.message)
  else if(/^(?:age|mongodump|mongorestore) (?:cannot be started|failed)/.test(e?.message??''))console.error(e.message)
  process.exitCode=1
}finally{await mongoose.disconnect().catch(()=>{})}
}

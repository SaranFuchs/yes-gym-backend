import {beforeAll,afterAll,it,expect} from 'vitest'
import mongoose from 'mongoose'
import {randomBytes} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {reconcileRestore,counts,checkCounts,validateLedger} from '../../scripts/backup/reconcile.js'
let client,db
const {ObjectId}=mongoose.Types
beforeAll(async()=>{
  if(process.env.YESGYM_RUN_INTEGRATION!=='true')throw new Error('Integration requires explicit enablement.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  const c=readConfig()
  if(c.APP_ENV!=='test'||c.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/yesgym_test(?:\?|$)/.test(c.MONGODB_URI))throw new Error('Local isolated test database required.')
  client=new mongoose.mongo.MongoClient(c.MONGODB_URI,{serverSelectionTimeoutMS:5000})
  await client.connect()
  const marker=await client.db('yesgym_test').collection('environment').findOne({_id:'yesgym'})
  if(marker?.environment!=='test'||marker.schemaVersion!==1||marker.status!=='ready')throw new Error('Test marker required.')
  // Random dedicated quarantine DB, never owner sample or main integration DB.
  const name='yesgym_restore_test_'+randomBytes(10).toString('hex')
  const candidate=client.db(name)
  if((await candidate.listCollections().toArray()).length)throw new Error('Restore fixture DB must be empty.')
  db=candidate
  await db.collection('environment').insertOne({_id:'yesgym',environment:'restore-test',status:'quarantined',schemaVersion:1})
})
afterAll(async()=>{if(db&&/^yesgym_restore_test_[0-9a-f]{20}$/.test(db.databaseName))await db.dropDatabase();await client?.close()})
it('D04: quarantined restored synthetic rows reconcile account/gym/tracking deletions, clear credentials and orphan selection',async()=>{
  const deleted=new ObjectId(),active=new ObjectId(),g1=new ObjectId(),g2=new ObjectId(),g3=new ObjectId()
  const createdAt=new Date(Date.now()-3600000),deletedAt=new Date(Date.now()-1800000)
  await db.collection('users').insertMany([{_id:deleted,status:'active'},{_id:active,status:'active',lastGymId:g2,suitability:'eligible'}])
  await db.collection('gyms').insertMany([{_id:g1,ownerId:deleted,status:'active'},{_id:g2,ownerId:active,status:'archived'},{_id:g3,ownerId:active,status:'active'}])
  await db.collection('workoutSessions').insertMany([{ownerId:deleted,gymId:g1},{ownerId:active,gymId:g2},{ownerId:active,gymId:g3}])
  await db.collection('bodyweights').insertMany([{ownerId:deleted},{ownerId:active}])
  await db.collection('nutritionEntries').insertOne({ownerId:active})
  await db.collection('sessions').insertOne({ownerId:active,tokenHash:'synthetic'})
  await db.collection('invitations').insertOne({state:'unused'})
  await db.collection('pendingRegistrations').insertOne({invitationId:new ObjectId()})
  const before=await counts(db);expect(before.workoutSessions).toBe(3);await checkCounts(db,before)
  const manifest={sourceDb:'yesgym_test',sourceEnvironment:'test',createdAt}
  const external=validateLedger({format:1,sourceDb:'yesgym_test',sourceEnvironment:'test',capturedAt:new Date(),entries:[
    {scope:'account',ownerId:deleted,objectId:deleted,deletedAt,expiresAt:null},
    {scope:'gym',ownerId:active,objectId:g2,deletedAt,expiresAt:null},
    {scope:'tracking',ownerId:active,objectId:active,deletedAt,expiresAt:null},
  ]},manifest)
  const after=await reconcileRestore(db,external,createdAt)
  expect(after).toMatchObject({users:1,gyms:1,workoutSessions:1,bodyweights:0,nutritionEntries:0})
  expect(await db.collection('users').findOne({_id:active})).toMatchObject({lastGymId:null,suitability:'declined'})
  expect(await db.collection('sessions').countDocuments()).toBe(0)
  expect(await db.collection('invitations').countDocuments()).toBe(0)
  expect(await db.collection('pendingRegistrations').countDocuments()).toBe(0)
  expect(await db.collection('deletionLedger').countDocuments()).toBe(3)
  expect(await db.collection('workoutSessions').findOne({ownerId:active})).toMatchObject({gymId:g3})
  expect((await db.collection('environment').findOne({_id:'yesgym'})).status).toBe('quarantined')
})

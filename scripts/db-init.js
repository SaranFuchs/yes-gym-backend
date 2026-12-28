import mongoose from 'mongoose'
import { models } from '../src/models/index.js'
import { ownerConfig,runOwner } from './owner-config.js'

await runOwner(async()=>{
  const {config}=await ownerConfig({mutation:true})
  try {
    await mongoose.connect(config.MONGODB_URI,{dbName:config.MONGODB_DB,autoIndex:false,autoCreate:false,bufferCommands:false,serverSelectionTimeoutMS:5000})
    const db=mongoose.connection.db
    const hello=await db.admin().command({hello:1})
    if(!hello.setName&&hello.msg!=='isdbgrid') throw new Error('A replica set is required.')
    const marker=await db.collection('environment').findOne({_id:'yesgym'})
    if(!marker) {
      const collections=await db.listCollections({}, {nameOnly:true}).toArray()
      if(collections.some(c=>c.name!=='environment')) throw new Error('Unmarked nonempty database. Refusing to initialize.')
      await db.collection('environment').insertOne({_id:'yesgym',environment:config.APP_ENV,schemaVersion:1,status:'initializing',createdAt:new Date()})
    } else if(marker.environment!==config.APP_ENV||marker.schemaVersion!==1) throw new Error('Wrong database marker.')
    await db.collection('environment').updateOne({_id:'yesgym',environment:config.APP_ENV,schemaVersion:1},{$set:{status:'initializing'}})
    for(const model of models) await model.createIndexes()
    if(config.APP_ENV==='test'){
      const {SampleFixture}=await import('./sample/model.js')
      await SampleFixture.createIndexes()
    }
    await db.collection('environment').updateOne({_id:'yesgym',environment:config.APP_ENV,schemaVersion:1},{$set:{status:'ready'}})
    console.log('Initialized '+config.MONGODB_DB+' (schema version 1). No users were created.')
  } finally { await mongoose.disconnect() }
})

import mongoose from 'mongoose'
import { readConfig } from './config.js'
import { unavailable } from './errors.js'
import { tokenHash } from './tokens.js'
const cache = globalThis.__yesGymDB ??= { promise: null, identity: null }
export async function connectDatabase(config = readConfig()) {
  const identity = config.APP_ENV + ':' + config.MONGODB_DB + ':' + tokenHash(config.MONGODB_URI)
  if (cache.identity && cache.identity !== identity) throw unavailable()
  if (!cache.promise) {
    cache.identity = identity
    cache.promise = mongoose.connect(config.MONGODB_URI, {
      dbName: config.MONGODB_DB, maxPoolSize: 5, minPoolSize: 0,
      serverSelectionTimeoutMS: 5000, connectTimeoutMS: 5000,
      autoIndex: false, autoCreate: false, bufferCommands: false,
    }).then(async instance => {
      // A marker is installed only by explicit db:init; requests never initialize databases.
      const marker = await instance.connection.collection('environment').findOne({_id:'yesgym'})
      if (marker?.environment !== config.APP_ENV || marker?.schemaVersion !== 1 || marker?.status !== 'ready') throw new Error('Database not initialized for this environment.')
      const hello = await instance.connection.db.admin().command({hello:1})
      if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('Transaction-capable MongoDB required.')
      return instance
    }).catch(async () => {
      await mongoose.disconnect().catch(() => {})
      cache.promise = null; cache.identity = null
      throw unavailable()
    })
  }
  return cache.promise
}
export async function transaction(work, existingSession=null) {
  if(existingSession){
    if(!existingSession.inTransaction())throw new Error('An active transaction is required.')
    return work(existingSession)
  }
  return mongoose.connection.transaction(work)
}

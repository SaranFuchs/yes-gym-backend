import mongoose from 'mongoose'
import {email} from '../../src/lib/validation.js'

export function sampleScope(config,{environment,host,emailAddress}){
  if(environment!=='test'||config?.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||config.MAINTENANCE_MODE!==false){
    throw new Error('Sample commands require a writable test environment.')
  }
  // A dedicated host must be explicitly designated. Require an explicit database path,
  // rather than accepting an admin/default DB URI or an implicit fallback.
  const uri=config.MONGODB_URI.match(/^mongodb(?:\+srv)?:\/\/([^/?]+)\/yesgym_test(?:\?[^#]*)?$/i)
  const actualHost=uri?.[1].split('@').at(-1).toLowerCase()
  if(!host||!actualHost||host.trim().toLowerCase()!==actualHost||/[\s/?@]/.test(host))throw new Error('Sample test host does not match the configured URI.')
  return {emailNormalized:email.parse(emailAddress),host:actualHost}
}
export async function assertSampleMarker(config,options,session=null){
  const scope=sampleScope(config,options)
  if(mongoose.connection.readyState!==1||mongoose.connection.db.databaseName!=='yesgym_test')throw new Error('Sample test database is not connected.')
  const marker=await mongoose.connection.db.collection('environment').findOne({_id:'yesgym'},{session})
  if(marker?.environment!=='test'||marker.schemaVersion!==1||marker.status!=='ready')throw new Error('Unverified sample database.')
  return scope
}

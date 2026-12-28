import nextEnv from '@next/env'
const {loadEnvConfig}=nextEnv
import { parseArgs } from 'node:util'
import { createInterface } from 'node:readline/promises'
import { readConfig } from '../src/lib/config.js'

export async function ownerConfig({mutation=false,options={}}={}) {
  // Next-compatible .env.local, with a separate owner-local file taking precedence.
  try { process.loadEnvFile('.env.owner.local') } catch (error) { if(error.code!=='ENOENT') throw error }
  loadEnvConfig(process.cwd(), true)
  const {values}=parseArgs({options:{environment:{type:'string'},...options},strict:true})
  const config=readConfig()
  if (!values.environment || values.environment!==config.APP_ENV) throw new Error('Supply --environment matching APP_ENV.')
  if (mutation&&config.MAINTENANCE_MODE) throw new Error('Maintenance mode blocks writes.')
  if (mutation&&config.APP_ENV==='production') {
    if(!process.stdin.isTTY) throw new Error('Production changes require interactive confirmation.')
    const rl=createInterface({input:process.stdin,output:process.stdout})
    try {
      if(await rl.question('Modify '+config.MONGODB_DB+'? Type PRODUCTION: ')!=='PRODUCTION') throw new Error('Cancelled.')
    } finally { rl.close() }
  }
  return {config,values}
}
export function runOwner(operation) {
  return operation().catch(()=>{
    // No credentials, URI, raw database errors or tokens in error output.
    console.error('Operation failed. Check environment, configuration, confirmation and database availability.')
    process.exitCode=1
  })
}

// Load the isolated test environment into the child process rather than forwarding
// --env-file through Next's child NODE_OPTIONS (which Node may reject).
import {spawn} from 'node:child_process'
import {readConfig} from '../src/lib/config.js'
try{
  process.loadEnvFile('.env.integration.local')
  const config=readConfig()
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/yesgym_test(?:\?|$)/.test(config.MONGODB_URI))throw new Error('A local isolated test configuration is required.')
  const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','localhost'],{stdio:'inherit',env:process.env})
  child.on('error',()=>{console.error('Test server could not be started.');process.exitCode=1})
  child.on('exit',code=>{process.exitCode=code??1})
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>child.kill(signal))
}catch{console.error('A valid local isolated test configuration is required.');process.exitCode=1}

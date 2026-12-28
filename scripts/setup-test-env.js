import {randomBytes} from 'node:crypto'
import {writeFileSync} from 'node:fs'
const secret=()=>randomBytes(48).toString('hex')
try{
  writeFileSync('.env.integration.local',[
    'APP_ENV=test','APP_ORIGIN=http://localhost:5173',
    'MONGODB_DB=yesgym_test','MONGODB_URI=mongodb://localhost:27018/yesgym_test?replicaSet=yesgym-test-rs&directConnection=true',
    'CSRF_SECRET='+secret(),'RATE_LIMIT_HASH_SECRET='+secret(),
    'ENABLE_MINOR_INVITES=false','MAINTENANCE_MODE=false',''
  ].join('\n'),{flag:'wx',mode:0o600})
  console.log('Created ignored .env.integration.local. No credentials printed.')
}catch(error){
  if(error.code==='EEXIST')console.log('Existing .env.integration.local preserved.')
  else {console.error('Could not create test configuration.');process.exitCode=1}
}

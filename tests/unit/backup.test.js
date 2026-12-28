import {it,expect} from 'vitest'
import {validateLedger} from '../../scripts/backup/reconcile.js'
import {readConfig} from '../../src/lib/config.js'
import {randomBytes} from 'node:crypto'
const now=new Date('2026-12-28T12:00:00Z'),owner='64a000000000000000000001',gym='64a000000000000000000002'
const manifest={sourceDb:'yesgym_prod',sourceEnvironment:'production',createdAt:'2026-12-20T12:00:00Z'}
const ledger={format:1,sourceDb:'yesgym_prod',sourceEnvironment:'production',capturedAt:'2026-12-28T11:00:00Z',entries:[{scope:'gym',ownerId:owner,objectId:gym,deletedAt:'2026-12-21T00:00:00Z',expiresAt:null}]}
it('restore requires a fresh matching ledger and both valid opaque IDs before any writes',()=>{
  expect(String(validateLedger(ledger,manifest,now)[0].objectId)).toBe(gym)
  for(const changed of [{sourceDb:'yesgym_test'},{capturedAt:'2026-12-20T13:00:00Z'},{entries:[{...ledger.entries[0],scope:'tracking'}]},{entries:[{...ledger.entries[0],ownerId:'invalid'}]},{entries:[{...ledger.entries[0],scope:'unknown'}]}])expect(()=>validateLedger({...ledger,...changed},manifest,now)).toThrow()
  expect(()=>validateLedger(ledger,{...manifest,createdAt:'2026-11-01T00:00:00Z'},now)).toThrow()
})
it('production requires exact database/origin, SMTP, independent secrets and explicit owner release flag',()=>{
  const env={APP_ENV:'production',MONGODB_DB:'yesgym_prod',MONGODB_URI:'mongodb+srv://synthetic.example.test/yesgym_prod',APP_ORIGIN:'https://yes-gym.example.test',CSRF_SECRET:randomBytes(32).toString('hex'),RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex'),SMTP_HOST:'smtp.gmail.com',SMTP_PORT:'465',SMTP_SECURE:'true',SMTP_USER:'synthetic@example.test',SMTP_APP_PASSWORD:'synthetic',SMTP_FROM:'Yes Gym <synthetic@example.test>'}
  expect(()=>readConfig(env)).toThrow(/approved/)
  const approved={...env,PRODUCTION_RELEASE_APPROVED:'true'}
  expect(readConfig(approved).ENABLE_MINOR_INVITES).toBe(false)
  expect(()=>readConfig({...approved,VERCEL_ENV:'preview'})).toThrow()
  expect(()=>readConfig({...approved,MONGODB_DB:'yesgym_test'})).toThrow()
})

import {BackupError,BackupToolError,describeBackupFailure} from '../../scripts/backup/diagnostics.js'
import {recipient} from '../../scripts/backup.js'
it('backup diagnostics disclose stages/categories but not URIs, tokens, file paths or assertion data',()=>{
  const secret='mongodb://private-user:secret-password@internal-db.example.test/private'
  const tool=new BackupToolError('mongodump',{status:1,stderr:'server selection error: '+secret})
  expect(describeBackupFailure(tool)).toBe('mongodump failed; exit 1; database connection or replica-set selection failed.')
  expect(describeBackupFailure(new BackupToolError('age',{code:'ENOENT'}))).toMatch(/tool not installed/)
  expect(describeBackupFailure(new BackupToolError('mongorestore',{status:125,stderr:'permission denied while trying to connect to the docker API '+secret}))).toMatch(/Docker daemon unavailable/)
  expect(describeBackupFailure(new BackupToolError('mongorestore',{status:1,stderr:'unknown flag: '+secret}))).toMatch(/invalid or incompatible command options/)
  expect(describeBackupFailure(new BackupToolError('age',{status:1,stderr:'secret-key '+secret}))).not.toContain(secret)
  expect(describeBackupFailure(Object.assign(new Error(secret),{name:'MongoServerError',code:11000}))).toBe('MongoServerError (code 11000). Database details withheld.')
  expect(describeBackupFailure(Object.assign(new Error(secret),{code:'ERR_ASSERTION'}))).not.toContain(secret)
  expect(describeBackupFailure(new Error(secret))).toBe('Unexpected failure at the reported phase; raw details withheld.')
  expect(describeBackupFailure(new BackupError('Source marker mismatch.'))).toBe('Source marker mismatch.')
})

it('recognizes bounded native classic and hybrid age public recipient shapes without accepting secret keys or argument injection',()=>{
  const classic='age1'+'q'.repeat(58),hybrid='age1pq1'+'q'.repeat(1950)
  expect(recipient(classic)).toBe(classic)
  expect(recipient(hybrid)).toBe(hybrid)
  for(const invalid of ['AGE-SECRET-KEY-1SECRET','-i key.txt',classic+'\n'+classic,'age1pq1q','age1pq1'+'q'.repeat(2200),null])expect(()=>recipient(invalid)).toThrow(/public age recipient/)
})

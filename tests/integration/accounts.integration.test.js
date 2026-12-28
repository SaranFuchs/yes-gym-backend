import {beforeAll,afterAll,describe,it,expect} from 'vitest'
import mongoose from 'mongoose'
import {randomBytes} from 'node:crypto'
import {readConfig} from '../../src/lib/config.js'
import {connectDatabase} from '../../src/lib/db.js'
import {User,Invitation,PendingRegistration,AccountToken,Session,DeletionLedger} from '../../src/models/index.js'
import {createInvitation,inspectInvitation} from '../../src/services/invitations.js'
import {register,verifyEmail} from '../../src/services/registration.js'
import {login} from '../../src/services/accounts.js'
import {forgotPassword,resetPassword,deleteAccount} from '../../src/services/credentials.js'
import {authenticate,sessionCookie} from '../../src/lib/session.js'

const runs=process.env.YESGYM_RUN_INTEGRATION==='true'
const suffix=randomBytes(8).toString('hex')
const email1='synthetic-a-'+suffix+'@example.test'
const email2='synthetic-b-'+suffix+'@example.test'
const password=randomBytes(24).toString('base64url')
const inbox=[]
const mailer={async send(kind,to,token){inbox.push({kind,to,token})}}
let config,inviteId,ownerId,accountEmail
beforeAll(async()=>{
  if(!runs) throw new Error('Integration requires YESGYM_RUN_INTEGRATION=true and a marked local yesgym_test database.')
  try{process.loadEnvFile('.env.integration.local')}catch(e){if(e.code!=='ENOENT')throw e}
  config=readConfig({...process.env,RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
  if(config.APP_ENV!=='test'||config.MONGODB_DB!=='yesgym_test'||!/^mongodb:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//.test(config.MONGODB_URI)) throw new Error('Integration refuses non-local or non-test database.')
  await connectDatabase(config)
},15000)
afterAll(async()=>{
  if(mongoose.connection.readyState!==1)return
  if(ownerId){
    await Session.deleteMany({ownerId})
    await AccountToken.deleteMany({ownerId})
    await DeletionLedger.deleteMany({ownerId})
    await User.deleteOne({_id:ownerId,emailNormalized:accountEmail})
  }
  if(inviteId){
    await PendingRegistration.deleteMany({invitationId:inviteId})
    await Invitation.deleteOne({_id:inviteId})
  }
  await mongoose.disconnect()
})
describe('A01-A07/A12 real MongoDB transactions, synthetic email only',()=>{
  it('two pending registrations compete for one invitation; exactly one verified user',async()=>{
    const inv=await createInvitation(config)
    inviteId=inv.id
    const raw=new URL(inv.url).searchParams.get('token')
    expect((await inspectInvitation(raw,config)).valid).toBe(true)
    expect((await inspectInvitation(raw,config)).valid).toBe(true)
    const common={invitationToken:raw,name:'Synthetic',password,age:25,noticeVersion:'1.1'}
    await Promise.all([register(config,{...common,email:email1},mailer),register(config,{...common,email:email2},mailer)])
    expect(await User.countDocuments({emailNormalized:{$in:[email1,email2]}})).toBe(0)
    const tokens=inbox.filter(m=>m.kind==='verification')
    expect(tokens).toHaveLength(2)
    const results=await Promise.allSettled(tokens.map(m=>verifyEmail(config,m.token,mailer)))
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1)
    const users=await User.find({emailNormalized:{$in:[email1,email2]}}).lean()
    expect(users).toHaveLength(1)
    ownerId=users[0]._id;accountEmail=users[0].emailNormalized
    expect((await inspectInvitation(raw,config)).valid).toBe(false)
    expect(await PendingRegistration.countDocuments({invitationId:inviteId})).toBe(0)
  },30000)
  it('normal login, opaque session, one-use reset and session revocation',async()=>{
    const signedIn=await login(config,{email:accountEmail,password})
    const request=new Request(config.APP_ORIGIN,{headers:{cookie:sessionCookie(config,signedIn.token).split(';')[0]}})
    expect(String((await authenticate(request,config)).user._id)).toBe(String(ownerId))
    await forgotPassword(config,accountEmail,mailer)
    const reset=inbox.findLast(m=>m.kind==='reset')
    const replacement=randomBytes(24).toString('base64url')
    await resetPassword(config,{token:reset.token,newPassword:replacement})
    await expect(authenticate(request,config)).rejects.toMatchObject({status:401})
    await expect(resetPassword(config,{token:reset.token,newPassword:replacement})).rejects.toMatchObject({code:'TOKEN_INVALID'})
    const fresh=await login(config,{email:accountEmail,password:replacement})
    const auth=await authenticate(new Request(config.APP_ORIGIN,{headers:{cookie:sessionCookie(config,fresh.token).split(';')[0]}}),config)
    await expect(deleteAccount(auth,{currentPassword:'incorrect',confirmation:'DELETE'})).rejects.toMatchObject({code:'PASSWORD_INVALID'})
    expect(await User.countDocuments({_id:ownerId})).toBe(1)
    expect(await deleteAccount(auth,{currentPassword:replacement,confirmation:'DELETE'})).toEqual({deleted:true})
    expect(await User.countDocuments({_id:ownerId})).toBe(0)
    expect(await Session.countDocuments({ownerId})).toBe(0)
  },30000)
})

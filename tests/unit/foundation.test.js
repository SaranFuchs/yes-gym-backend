import { describe,it,expect,vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { readConfig } from '../../src/lib/config.js'
import { createToken,tokenHash,csrfForSession,isToken,equalSecret } from '../../src/lib/tokens.js'
import { localDate,validDate,addDays,validZone } from '../../src/lib/time.js'
import { capabilitiesFor,onboardingFor } from '../../src/domain/capabilities.js'
import { registerInput,preferencesInput,loginInput } from '../../src/lib/validation.js'
import { sessionCookie,readCookie,validateCsrf } from '../../src/lib/session.js'
import { assertMutation,readBody,expectedVersion,endpoint,json } from '../../src/lib/http.js'

const dev=()=>({APP_ENV:'dev',APP_ORIGIN:'http://localhost:5173',MONGODB_DB:'yesgym_dev',MONGODB_URI:'mongodb://localhost:27017/yesgym_dev',CSRF_SECRET:randomBytes(32).toString('hex'),RATE_LIMIT_HASH_SECRET:randomBytes(32).toString('hex')})
describe('configuration: A17',()=>{
  it('rejects missing secrets and mismatched DBs',()=>{
    expect(()=>readConfig({})).toThrow()
    expect(()=>readConfig({...dev(),MONGODB_DB:'yesgym_prod'})).toThrow()
    expect(()=>readConfig({...dev(),MONGODB_URI:'mongodb://localhost:27017/yesgym_prod'})).toThrow()
  })
  it('enforces real origin syntax and HTTPS for remote hosts',()=>{
    expect(()=>readConfig({...dev(),APP_ORIGIN:'http://example.test'})).toThrow()
    expect(()=>readConfig({...dev(),APP_ORIGIN:'http://localhost:5173/'})).toThrow()
    expect(()=>readConfig({...dev(),APP_ENV:'production',MONGODB_DB:'yesgym_prod'})).toThrow()
    expect(readConfig(dev()).ENABLE_MINOR_INVITES).toBe(false)
  })
})
describe('capability gates: A14, A15',()=>{
  it('restricts minors even if suitability is forged',()=>{
    expect(capabilitiesFor({status:'active',age:17,capabilityBand:'minor',suitability:'eligible'})).toEqual({workout:true,nutrition:false,bodyweight:false,adultProgression:false})
    expect(capabilitiesFor({status:'active',age:19,capabilityBand:'minor',suitability:'eligible'}).nutrition).toBe(false)
    expect(capabilitiesFor({status:'active',age:25,capabilityBand:'adult',suitability:'declined'}).bodyweight).toBe(false)
    expect(capabilitiesFor({status:'active',age:25,capabilityBand:'adult',suitability:'eligible'}).bodyweight).toBe(true)
    expect(capabilitiesFor({status:'deleting',age:25,capabilityBand:'adult',suitability:'eligible'}).workout).toBe(false)
  })
  it('requires both onboarding milestones',()=>{
    expect(onboardingFor({profileCompletedAt:new Date()}).complete).toBe(false)
    expect(onboardingFor({profileCompletedAt:new Date(),firstPlanCompletedAt:new Date(),lastGymId:null}).complete).toBe(true)
  })
})
describe('tokens and cookie boundaries: A05, A09',()=>{
  it('opaque unique tokens, hashed, session-bound CSRF',()=>{
    const a=createToken(),b=createToken(),secret=dev().CSRF_SECRET
    expect(isToken(a)).toBe(true);expect(a).not.toBe(b)
    expect(tokenHash(a)).toMatch(/^[a-f0-9]{64}$/)
    expect(equalSecret(csrfForSession(secret,tokenHash(a)),csrfForSession(secret,tokenHash(b)))).toBe(false)
  })
  it('cookie attributes and duplicate rejection',()=>{
    const c=readConfig(dev()),t=createToken()
    expect(sessionCookie(c,t)).toContain('Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000')
    expect(sessionCookie({...c,APP_ORIGIN:'https://example.test'},t)).toMatch(/^__Host-yg_session=.*; Secure$/)
    expect(sessionCookie(c,'',true)).toContain('Max-Age=0')
    const request=value=>new Request('http://localhost',{headers:{cookie:value}})
    expect(readCookie(request('yg_session_dev='+t),c)).toBe(t)
    expect(readCookie(request('yg_session_dev='+t+'; yg_session_dev='+t),c)).toBeNull()
  })
  it('requires exact origin, JSON and correct CSRF',()=>{
    const c=readConfig(dev()),auth={hash:tokenHash(createToken())}
    const req=headers=>new Request('http://localhost',{method:'POST',headers,body:'{}'})
    expect(()=>assertMutation(req({'content-type':'application/json',origin:'https://evil.test'}),c)).toThrow()
    expect(()=>assertMutation(req({'content-type':'text/plain',origin:c.APP_ORIGIN}),c)).toThrow()
    expect(()=>assertMutation(req({'content-type':'application/json',origin:c.APP_ORIGIN}),c)).not.toThrow()
    expect(()=>validateCsrf(req({}),c,auth)).toThrow()
    expect(()=>validateCsrf(req({'x-csrf-token':csrfForSession(c.CSRF_SECRET,auth.hash)}),c,auth)).not.toThrow()
  })
})
describe('validation and calendar: A10, P06',()=>{
  it('rejects owner and capability injection, underage and long Unicode passwords',()=>{
    expect(loginInput.safeParse({email:'a@example.test',password:'test',ownerId:'bad'}).success).toBe(false)
    expect(preferencesInput.safeParse({units:'metric',timeZone:'Mars/Nowhere',ownerId:'bad'}).success).toBe(false)
    const input={invitationToken:createToken(),name:'Synthetic',email:'test@example.test',password:'a valid password',age:12,noticeVersion:'1.1'}
    expect(registerInput.safeParse(input).success).toBe(false)
    expect(registerInput.safeParse({...input,age:18,password:'💪'.repeat(20)}).success).toBe(false)
    expect(registerInput.safeParse({...input,age:18,password:'a valid password',capabilityBand:'adult'}).success).toBe(false)
  })
  it('rejects invalid dates, uses zone-local date',()=>{
    expect(localDate('Asia/Bangkok',new Date('2026-12-27T18:00:00Z'))).toBe('2026-12-28')
    expect(validDate('2025-02-29')).toBe(false)
    expect(validDate('2024-02-29')).toBe(true)
    expect(addDays('2024-02-28',1)).toBe('2024-02-29')
    expect(validZone('Asia/Bangkok')).toBe(true)
  })
  it('bounds actual body bytes and parses versions strictly',async()=>{
    const req=body=>new Request('http://localhost',{method:'POST',body})
    await expect(readBody(req('{"email":"some@example.test","password":"example"}'),loginInput,8)).rejects.toMatchObject({status:413})
    await expect(readBody(req('not JSON'),loginInput)).rejects.toMatchObject({status:400})
    expect(expectedVersion(new Request('http://localhost',{headers:{'if-match':'"7"'}}))).toBe(7)
    expect(()=>expectedVersion(new Request('http://localhost',{headers:{'if-match':'7'}}))).toThrow()
  })
})

describe('HTTP boundary before database access',()=>{
  it('rejects hostile origins and missing sessions with no-store envelopes',async()=>{
    for(const [key,value] of Object.entries(dev()))vi.stubEnv(key,value)
    const handler=endpoint({privateRoute:true},async()=>json({unexpected:true}))
    try {
      const denied=await handler(new Request('http://localhost/api/v1/me/account'))
      expect(denied.status).toBe(401)
      expect(denied.headers.get('cache-control')).toContain('no-store')
      expect((await denied.json()).error.code).toBe('AUTH_REQUIRED')
      const hostile=await handler(new Request('http://localhost/api/v1/me/account',{method:'POST',headers:{'content-type':'application/json',origin:'https://invalid.example.test'},body:'{}'}))
      expect(hostile.status).toBe(403)
      expect((await hostile.json()).error.code).toBe('ORIGIN_INVALID')
    } finally {vi.unstubAllEnvs()}
  })
})

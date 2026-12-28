import {describe,it,expect} from 'vitest'
import nodemailer from 'nodemailer'
import {allowedAge} from '../../src/services/registration.js'
import {accountEmail,createEmailSender} from '../../src/services/email/sender.js'
import {resetInput,deleteAccountInput} from '../../src/lib/validation.js'
import {createToken} from '../../src/lib/tokens.js'

describe('registration and email boundaries',()=>{
  it('requires eligible minor age, invite, flag and guardian permission together',()=>{
    const config={ENABLE_MINOR_INVITES:true},invite={allowMinor:true}
    expect(allowedAge(12,invite,config,true)).toBe(false)
    expect(allowedAge(17,invite,config,true)).toBe(true)
    expect(allowedAge(17,invite,config,false)).toBe(false)
    expect(allowedAge(17,invite,{ENABLE_MINOR_INVITES:false},true)).toBe(false)
    expect(allowedAge(17,{allowMinor:false},config,true)).toBe(false)
    expect(allowedAge(18,{allowMinor:false},{ENABLE_MINOR_INVITES:false},false)).toBe(true)
  })
  it('uses canonical token URLs in fragments and no account details',()=>{
    const token=createToken()
    const mail=accountEmail('reset','https://example.test',token)
    expect(mail.text).toContain('https://example.test/reset-password#token='+token)
    expect(accountEmail('emailChanged','https://example.test',token).text).not.toContain(token)
  })
  it('sends through an injected mock transport only; rejects absent config',async()=>{
    const transport=nodemailer.createTransport({jsonTransport:true})
    let message
    const mailer=createEmailSender({APP_ORIGIN:'https://example.test'}, {async sendMail(data){message=data;return transport.sendMail(data)}})
    await mailer.send('verification','synthetic@example.test',createToken())
    expect(message.to).toBe('synthetic@example.test')
    expect(()=>createEmailSender({APP_ORIGIN:'https://example.test'})).toThrow()
  })
  it('validates password confirmation and typed deletion',()=>{
    expect(resetInput.safeParse({token:createToken(),newPassword:'valid test password',confirmPassword:'different password'}).success).toBe(false)
    expect(deleteAccountInput.safeParse({currentPassword:'example',confirmation:'delete'}).success).toBe(false)
  })
})

it('test mail adapter accepts synthetic recipients only and never uses a real mailbox',async()=>{
  const mailer=createEmailSender({APP_ENV:'test',APP_ORIGIN:'https://test.example.test'})
  await expect(mailer.send('verification','fixture@example.test','synthetic-token')).resolves.toBeUndefined()
  await expect(mailer.send('verification','not-a-fixture@example.com','synthetic-token')).rejects.toMatchObject({status:503})
})

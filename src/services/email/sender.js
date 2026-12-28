import nodemailer from 'nodemailer'
import { unavailable } from '../../lib/errors.js'

export function accountEmail(kind,origin,rawToken) {
  const texts={
    verification:{subject:'Verify your Yes Gym email',action:'Verify your email',path:'/verify-email',expiry:'24 hours, or until the invitation expires'},
    reset:{subject:'Reset your Yes Gym password',action:'Reset your password',path:'/reset-password',expiry:'30 minutes'},
    emailChange:{subject:'Confirm your Yes Gym email change',action:'Confirm your new email',path:'/verify-email',expiry:'24 hours'},
  }
  if(kind==='emailChanged') return {subject:'Your Yes Gym email address changed',text:'The email address associated with your Yes Gym account was changed. If you did not request this, contact the service owner.'}
  const t=texts[kind]
  if(!t)throw new Error('Unknown email type')
  const link=origin+t.path+'#token='+encodeURIComponent(rawToken)
  return {subject:t.subject,text:'Yes Gym\n\n'+t.action+':\n'+link+'\n\nThis link expires in '+t.expiry+'. If you did not request this, you can ignore this email.'}
}
// Tests can inject a Nodemailer transport without any live mailbox or token logging.
export function createEmailSender(config,transport) {
  if(!transport&&config.APP_ENV==='test'){
    return {async send(_kind,to){if(!String(to).endsWith('@example.test'))throw unavailable()}}
  }
  if(!transport) {
    if(!config.SMTP_USER||!config.SMTP_APP_PASSWORD||!config.SMTP_FROM||
      config.SMTP_HOST!=='smtp.gmail.com'||config.SMTP_PORT!=='465'||config.SMTP_SECURE!=='true') throw unavailable()
    transport=nodemailer.createTransport({
      host:'smtp.gmail.com',port:465,secure:true,
      auth:{user:config.SMTP_USER,pass:config.SMTP_APP_PASSWORD},
      tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},
      connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
      disableFileAccess:true,disableUrlAccess:true,logger:false,debug:false,
    })
  }
  return {
    async send(kind,to,token) {
      const mail=accountEmail(kind,config.APP_ORIGIN,token)
      try { await transport.sendMail({from:config.SMTP_FROM||'Yes Gym <test@example.test>',to,...mail}) }
      catch { console.warn('YES_GYM_MAIL_DELIVERY_FAILED'); throw unavailable() }
    },
  }
}

import { Invitation } from '../models/index.js'
import { createToken,tokenHash } from '../lib/tokens.js'
import { ApiError } from '../lib/errors.js'
export const inviteState = (invite,now=new Date()) => invite.state==='unused' && invite.expiresAt<=now ? 'expired' : invite.state
export async function inspectInvitation(raw,config) {
  const invite=await Invitation.findOne({tokenHash:tokenHash(raw),state:'unused',expiresAt:{$gt:new Date()}}).lean()
  return invite ? {valid:true,expiresAt:invite.expiresAt,allowMinor:invite.allowMinor&&config.ENABLE_MINOR_INVITES} : {valid:false}
}
export async function createInvitation(config,allowMinor=false) {
  if(config.MAINTENANCE_MODE) throw new Error('Maintenance mode prohibits invitation changes.')
  if(allowMinor&&!config.ENABLE_MINOR_INVITES) throw new ApiError(403,'MINOR_INVITES_DISABLED','Minor invitations are disabled.')
  const raw=createToken()
  const invite=await Invitation.create({tokenHash:tokenHash(raw),expiresAt:new Date(Date.now()+7*86400000),allowMinor})
  return {id:String(invite._id),expiresAt:invite.expiresAt,url:config.APP_ORIGIN+'/register?token='+raw}
}

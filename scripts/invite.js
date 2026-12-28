import mongoose from 'mongoose'
import { ownerConfig,runOwner } from './owner-config.js'
import { connectDatabase } from '../src/lib/db.js'
import { Invitation } from '../src/models/index.js'
import { createInvitation,inviteState } from '../src/services/invitations.js'
import { objectId } from '../src/lib/validation.js'
const action=process.argv[2]
process.argv.splice(2,1)
await runOwner(async()=>{
  if(!['create','list','revoke'].includes(action)) throw new Error('Unknown action.')
  const {config,values}=await ownerConfig({mutation:action!=='list',options:{'allow-minor':{type:'boolean',default:false},id:{type:'string'}}})
  try {
    await connectDatabase(config)
    if(action==='create') {
      const invite=await createInvitation(config,values['allow-minor'])
      console.log('Invitation ID: '+invite.id+'\nExpiry: '+invite.expiresAt.toISOString()+'\nOne-time URL (keep private): '+invite.url)
    } else if(action==='list') {
      const rows=await Invitation.find({}).sort({createdAt:-1}).limit(1000).lean()
      console.table(rows.map(row=>({id:String(row._id),state:inviteState(row),createdAt:row.createdAt,expiresAt:row.expiresAt,allowMinor:row.allowMinor})))
    } else {
      const id=objectId.parse(values.id)
      const row=await Invitation.findOneAndUpdate({_id:id,state:'unused'},{$set:{state:'revoked',revokedAt:new Date()}})
      if(!row) {
        const existing=await Invitation.findById(id).lean()
        if(existing?.state!=='revoked') throw new Error('Invitation unavailable.')
      }
      console.log('Invitation revoked.')
    }
  } finally { await mongoose.disconnect() }
})

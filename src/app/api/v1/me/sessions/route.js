export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { Session } from '@/models/index.js'
export const GET=endpoint({privateRoute:true},async({auth})=>{
  const rows=await Session.find({ownerId:auth.user._id,revokedAt:null,expiresAt:{$gt:new Date()}}).sort({issuedAt:-1}).limit(100).lean()
  return json({items:rows.map(row=>({id:String(row._id),issuedAt:row.issuedAt,lastSeenAt:row.lastSeenAt,expiresAt:row.expiresAt,deviceLabel:row.deviceLabel,current:String(row._id)===String(auth.session._id)})),nextCursor:null})
})

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { empty,objectId } from '@/lib/validation.js'
import { Session } from '@/models/index.js'
import { notFound } from '@/lib/errors.js'
import { sessionCookie } from '@/lib/session.js'
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,config,params})=>{
  if(!objectId.safeParse(params.id).success) throw notFound()
  const row=await Session.findOneAndUpdate({_id:params.id,ownerId:auth.user._id,revokedAt:null},{$set:{revokedAt:new Date()}})
  if(!row) throw notFound()
  const current=String(row._id)===String(auth.session._id)
  return json({deleted:true},200,current?{'Set-Cookie':sessionCookie(config,'',true)}:{})
})

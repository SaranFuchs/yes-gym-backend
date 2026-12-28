import { User, Session } from '../models/index.js'
import { ApiError,notFound } from '../lib/errors.js'
export async function updateOwnAccount(ownerId,version,fields) {
  const user=await User.findOneAndUpdate({_id:ownerId,status:'active',version},{$set:fields,$inc:{version:1}},{returnDocument:'after',runValidators:true}).lean()
  if (user) return user
  const latest=await User.findOne({_id:ownerId,status:'active'}).select('version').lean()
  if(!latest) throw notFound()
  throw new ApiError(409,'VERSION_CONFLICT','Account settings changed. Reload before saving.',{latestVersion:latest.version})
}
export async function revokeSessions(ownerId,otherThan=null,session) {
  const filter={ownerId,revokedAt:null}
  if(otherThan) filter._id={$ne:otherThan}
  await Session.updateMany(filter,{$set:{revokedAt:new Date()}},{session})
}

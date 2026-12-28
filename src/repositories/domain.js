import { User,IdempotencyKey } from '../models/index.js'
import { ApiError,unauthorized } from '../lib/errors.js'
import { tokenHash } from '../lib/tokens.js'
export async function lockOwner(auth,session) {
  const owner=await User.findOneAndUpdate({_id:auth.user._id,status:'active',credentialVersion:auth.session.credentialVersion},{$inc:{securitySequence:1}},{session,returnDocument:'after'}).lean()
  if(!owner)throw unauthorized()
  return owner
}
export const idempotencyRequest = request => {
  const id=request.headers.get('idempotency-key')
  if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new ApiError(400,'VALIDATION_ERROR','A valid Idempotency-Key is required.')
  return id
}
export async function idempotencyLookup(ownerId,path,requestId,input,session) {
  const requestHash=tokenHash(JSON.stringify(input))
  const row=await IdempotencyKey.findOne({ownerId,path,requestId}).session(session).lean()
  if(row&&row.requestHash!==requestHash)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','This request key was already used for a different change.')
  return {row,requestHash}
}
export async function saveIdempotency(ownerId,path,requestId,requestHash,resultId,session){
  await IdempotencyKey.create([{ownerId,path,requestId,requestHash,resultId,expiresAt:new Date(Date.now()+2*86400000)}],{session})
}

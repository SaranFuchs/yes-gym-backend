export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { deleteTrackingInput } from '@/lib/validation.js'
import { deleteTrackingHistory } from '@/services/credentials.js'
import { rateLimit } from '@/lib/rate-limit.js'
export const POST=endpoint({privateRoute:true,schema:deleteTrackingInput},async({auth,config,input})=>{
  await rateLimit(config,'reauth',String(auth.user._id),5,900000)
  return json(await deleteTrackingHistory(auth,input))
})

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { dismissInput } from '@/lib/validation.js'
import { forbidden } from '@/lib/errors.js'
export const POST=endpoint({privateRoute:true,schema:dismissInput},async({auth})=>{if(!auth.capabilities.nutrition)throw forbidden();return json({dismissed:true})})

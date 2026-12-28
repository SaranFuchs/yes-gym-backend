export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { suitabilityInput } from '@/lib/validation.js'
import { setSuitability } from '@/services/profile.js'
export const POST=endpoint({privateRoute:true,schema:suitabilityInput},async({auth,config,input})=>json(await setSuitability(auth,config,input)))

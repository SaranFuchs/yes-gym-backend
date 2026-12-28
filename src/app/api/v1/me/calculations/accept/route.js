export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { candidateInput } from '@/lib/validation.js'
import { acceptMaintenance } from '@/services/profile.js'
export const POST=endpoint({privateRoute:true,schema:candidateInput},async({auth,config,input})=>json(await acceptMaintenance(auth,config,input)))

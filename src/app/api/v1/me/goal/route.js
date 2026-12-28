export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { goalInput } from '@/lib/validation.js'
import { changeGoal } from '@/services/profile.js'
export const PUT=endpoint({privateRoute:true,schema:goalInput},async({auth,config,input})=>json(await changeGoal(auth,config,input)))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { lastGymInput } from '@/lib/validation.js'
import { selectGym } from '@/services/gyms.js'
export const PUT=endpoint({privateRoute:true,schema:lastGymInput},async({auth,input})=>json(await selectGym(auth,input.gymId)))

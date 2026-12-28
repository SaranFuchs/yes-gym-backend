export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { planInput } from '@/lib/validation.js'
import { getPlan,editPlan } from '@/services/gyms.js'
export const GET=endpoint({privateRoute:true},async({auth,params})=>json(await getPlan(auth,params.gymId)))
export const PUT=endpoint({privateRoute:true,schema:planInput,bodyLimit:1048576},async({auth,input,request,params})=>json(await editPlan(auth,params.gymId,input,expectedVersion(request))))

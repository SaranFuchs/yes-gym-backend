export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {weightInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {listBodyweight,addBodyweight} from '@/services/bodyweight.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await listBodyweight(auth,new URL(request.url).searchParams)))
export const POST=endpoint({privateRoute:true,schema:weightInput},async({auth,config,input,request})=>json(await addBodyweight(auth,config,input,idempotencyRequest(request)),201))

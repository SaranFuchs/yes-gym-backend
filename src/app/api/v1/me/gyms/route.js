export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { gymInput } from '@/lib/validation.js'
import { idempotencyRequest } from '@/repositories/domain.js'
import { listGyms,createGym } from '@/services/gyms.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await listGyms(auth,new URL(request.url).searchParams)))
export const POST=endpoint({privateRoute:true,schema:gymInput,bodyLimit:1048576},async({auth,input,request})=>json(await createGym(auth,input,idempotencyRequest(request)),201))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { exerciseInput } from '@/lib/validation.js'
import { idempotencyRequest } from '@/repositories/domain.js'
import { listExercises,createExercise } from '@/services/gyms.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await listExercises(auth,new URL(request.url).searchParams)))
export const POST=endpoint({privateRoute:true,schema:exerciseInput},async({auth,input,request})=>json(await createExercise(auth,input,idempotencyRequest(request)),201))

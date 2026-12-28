export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {draftCompleteInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {completeDraft} from '@/services/workouts.js'
export const POST=endpoint({privateRoute:true,schema:draftCompleteInput},async({auth,params,request,input})=>json(await completeDraft(auth,params.gymId,input,idempotencyRequest(request)),201))

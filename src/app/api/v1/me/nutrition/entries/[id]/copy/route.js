export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {nutritionCopyInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {copyNutritionEntry} from '@/services/nutrition.js'
export const POST=endpoint({privateRoute:true,schema:nutritionCopyInput},async({auth,params,input,request})=>json(await copyNutritionEntry(auth,params.id,input,idempotencyRequest(request)),201))

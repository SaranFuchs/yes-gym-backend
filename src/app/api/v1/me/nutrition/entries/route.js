export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {nutritionEntryInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {addNutritionEntry} from '@/services/nutrition.js'
export const POST=endpoint({privateRoute:true,schema:nutritionEntryInput},async({auth,input,request})=>json(await addNutritionEntry(auth,input,idempotencyRequest(request)),201))

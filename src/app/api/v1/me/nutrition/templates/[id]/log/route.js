export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {nutritionTemplateLogInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {logNutritionTemplate} from '@/services/nutrition.js'
export const POST=endpoint({privateRoute:true,schema:nutritionTemplateLogInput},async({auth,params,input,request})=>json(await logNutritionTemplate(auth,params.id,input,idempotencyRequest(request)),201))

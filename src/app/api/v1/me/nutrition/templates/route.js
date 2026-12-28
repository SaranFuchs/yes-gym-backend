export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {nutritionTemplateInput} from '@/lib/validation.js'
import {idempotencyRequest} from '@/repositories/domain.js'
import {listNutritionTemplates,addNutritionTemplate} from '@/services/nutrition.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await listNutritionTemplates(auth,new URL(request.url).searchParams)))
export const POST=endpoint({privateRoute:true,schema:nutritionTemplateInput},async({auth,input,request})=>json(await addNutritionTemplate(auth,input,idempotencyRequest(request)),201))

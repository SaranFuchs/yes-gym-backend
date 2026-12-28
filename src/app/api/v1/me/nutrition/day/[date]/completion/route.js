export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {nutritionCompleteInput} from '@/lib/validation.js'
import {completeNutritionDay} from '@/services/nutrition.js'
export const PUT=endpoint({privateRoute:true,schema:nutritionCompleteInput},async({auth,params,input})=>json(await completeNutritionDay(auth,params.date,input)))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json,expectedVersion} from '@/lib/http.js'
import {nutritionTemplateEditInput,empty} from '@/lib/validation.js'
import {editNutritionTemplate,deleteNutritionTemplate} from '@/services/nutrition.js'
export const PATCH=endpoint({privateRoute:true,schema:nutritionTemplateEditInput},async({auth,params,input,request})=>json(await editNutritionTemplate(auth,params.id,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,params,request})=>json(await deleteNutritionTemplate(auth,params.id,expectedVersion(request))))

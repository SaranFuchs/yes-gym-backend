export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json,expectedVersion} from '@/lib/http.js'
import {nutritionEntryEditInput,empty} from '@/lib/validation.js'
import {editNutritionEntry,deleteNutritionEntry} from '@/services/nutrition.js'
export const PATCH=endpoint({privateRoute:true,schema:nutritionEntryEditInput},async({auth,params,input,request})=>json(await editNutritionEntry(auth,params.id,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,params,request})=>json(await deleteNutritionEntry(auth,params.id,expectedVersion(request))))

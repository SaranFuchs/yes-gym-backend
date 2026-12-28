export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {getNutritionDay} from '@/services/nutrition.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await getNutritionDay(auth,new URL(request.url).searchParams.get('date'))))

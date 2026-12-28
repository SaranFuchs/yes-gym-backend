export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {listWorkouts} from '@/services/workouts.js'
export const GET=endpoint({privateRoute:true},async({auth,params,request})=>json(await listWorkouts(auth,params.gymId,new URL(request.url).searchParams)))

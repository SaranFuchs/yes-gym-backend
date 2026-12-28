export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json,expectedVersion} from '@/lib/http.js'
import {sessionEditInput,empty} from '@/lib/validation.js'
import {getWorkout,editWorkout,deleteWorkout} from '@/services/workouts.js'
export const GET=endpoint({privateRoute:true},async({auth,params})=>json(await getWorkout(auth,params.gymId,params.id)))
export const PATCH=endpoint({privateRoute:true,schema:sessionEditInput,bodyLimit:1048576},async({auth,params,input,request})=>json(await editWorkout(auth,params.gymId,params.id,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,params,request})=>json(await deleteWorkout(auth,params.gymId,params.id,expectedVersion(request))))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { exerciseEditInput,empty } from '@/lib/validation.js'
import { editExercise } from '@/services/gyms.js'
export const PATCH=endpoint({privateRoute:true,schema:exerciseEditInput},async({auth,input,request,params})=>json(await editExercise(auth,params.id,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,request,params})=>json(await editExercise(auth,params.id,{archived:true},expectedVersion(request))))

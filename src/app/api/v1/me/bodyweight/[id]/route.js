export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json,expectedVersion} from '@/lib/http.js'
import {weightEditInput,empty} from '@/lib/validation.js'
import {editBodyweight,deleteBodyweight} from '@/services/bodyweight.js'
export const PATCH=endpoint({privateRoute:true,schema:weightEditInput},async({auth,config,params,input,request})=>json(await editBodyweight(auth,config,params.id,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:empty},async({auth,config,params,request})=>json(await deleteBodyweight(auth,config,params.id,expectedVersion(request))))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { gymEditInput,gymDeleteInput } from '@/lib/validation.js'
import { getGym,editGym,deleteGym } from '@/services/gyms.js'
export const GET=endpoint({privateRoute:true},async({auth,params})=>json(await getGym(auth,params.gymId)))
export const PATCH=endpoint({privateRoute:true,schema:gymEditInput},async({auth,input,request,params})=>json(await editGym(auth,params.gymId,input,expectedVersion(request))))
export const DELETE=endpoint({privateRoute:true,schema:gymDeleteInput},async({auth,input,request,params})=>{const result=await deleteGym(auth,params.gymId,input,expectedVersion(request));return json(result,result.deleting?202:200)})

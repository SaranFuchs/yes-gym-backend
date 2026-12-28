export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {weightReplaceInput} from '@/lib/validation.js'
import {replaceBodyweight} from '@/services/bodyweight.js'
export const PUT=endpoint({privateRoute:true,schema:weightReplaceInput},async({auth,config,params,input})=>json(await replaceBodyweight(auth,config,params.date,input)))

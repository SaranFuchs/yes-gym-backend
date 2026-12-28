export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {exerciseProgress} from '@/services/progress.js'
export const GET=endpoint({privateRoute:true},async({auth,params,request})=>json(await exerciseProgress(auth,params.gymId,params.id,new URL(request.url).searchParams.get('range'))))

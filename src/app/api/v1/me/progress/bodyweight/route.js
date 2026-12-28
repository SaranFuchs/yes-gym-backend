export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {trackingProgress} from '@/services/progress.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await trackingProgress(auth,new URL(request.url).searchParams.get('range'),'bodyweight')))

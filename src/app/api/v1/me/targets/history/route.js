export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { targetHistory } from '@/services/profile.js'
export const GET=endpoint({privateRoute:true},async({auth,request})=>json(await targetHistory(auth,new URL(request.url).searchParams)))

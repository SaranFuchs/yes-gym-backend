export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
export const GET=endpoint({},async()=>json({status:'ready'}))

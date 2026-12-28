export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
export const GET=endpoint({},async({config})=>json({status:'ready',maintenance:config.MAINTENANCE_MODE}))

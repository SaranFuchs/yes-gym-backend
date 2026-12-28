export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { sessionPayload } from '@/lib/session.js'
export const GET=endpoint({privateRoute:true},async({auth,config})=>json(sessionPayload(auth.user,auth.session,auth.hash,config)))

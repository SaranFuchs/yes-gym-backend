export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint,json} from '@/lib/http.js'
import {gymDeletionStatus} from '@/services/gym-deletions.js'
export const GET=endpoint({privateRoute:true},async({auth,params})=>json(await gymDeletionStatus(auth,params.id)))

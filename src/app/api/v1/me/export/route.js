export const runtime='nodejs'
export const dynamic='force-dynamic'
import {endpoint} from '@/lib/http.js'
import {exportData} from '@/services/export.js'
export const GET=endpoint({privateRoute:true},async({auth})=>exportData(auth))

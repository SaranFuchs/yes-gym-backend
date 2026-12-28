export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { profileInput } from '@/lib/validation.js'
import { getProfile,saveProfile } from '@/services/profile.js'
export const GET=endpoint({privateRoute:true},async({auth,config})=>json(await getProfile(auth,config)))
export const PUT=endpoint({privateRoute:true,schema:profileInput},async({auth,config,input,request})=>json(await saveProfile(auth,config,input,expectedVersion(request))))

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { empty } from '@/lib/validation.js'
import { getProfile } from '@/services/profile.js'
import { forbidden } from '@/lib/errors.js'
export const POST=endpoint({privateRoute:true,schema:empty},async({auth,config})=>{
  if(!auth.capabilities.nutrition)throw forbidden()
  return json((await getProfile(auth,config)).summary?.maintenancePreview??null)
})

export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { dashboard } from '@/services/gyms.js'
import { ApiError } from '@/lib/errors.js'
export const GET=endpoint({privateRoute:true},async({auth})=>{
  if(!auth.user.profileCompletedAt||!auth.user.firstPlanCompletedAt)throw new ApiError(403,'ONBOARDING_REQUIRED','Complete your profile and first gym.')
  return json(await dashboard(auth))
})

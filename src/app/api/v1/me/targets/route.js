export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json } from '@/lib/http.js'
import { targetsInput } from '@/lib/validation.js'
import { getTargets,saveTargets } from '@/services/profile.js'
export const GET=endpoint({privateRoute:true},async({auth,config,request})=>json(await getTargets(auth,config,new URL(request.url).searchParams.get('date'))))
export const PUT=endpoint({privateRoute:true,schema:targetsInput},async({auth,config,input})=>json(await saveTargets(auth,config,input)))

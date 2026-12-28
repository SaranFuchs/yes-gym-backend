export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { preferencesInput } from '@/lib/validation.js'
import { safeUser } from '@/lib/session.js'
import { updateOwnAccount } from '@/repositories/accounts.js'
export const PATCH=endpoint({privateRoute:true,schema:preferencesInput},async({auth,request,input})=>json(safeUser(await updateOwnAccount(auth.user._id,expectedVersion(request),input))))

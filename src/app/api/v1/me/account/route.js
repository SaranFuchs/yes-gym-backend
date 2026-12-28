export const runtime='nodejs'
export const dynamic='force-dynamic'
import { endpoint,json,expectedVersion } from '@/lib/http.js'
import { safeUser } from '@/lib/session.js'
import { nameInput } from '@/lib/validation.js'
import { updateOwnAccount } from '@/repositories/accounts.js'
export const GET=endpoint({privateRoute:true},async({auth})=>json(safeUser(auth.user)))
export const PATCH=endpoint({privateRoute:true,schema:nameInput},async({auth,request,input})=>json(safeUser(await updateOwnAccount(auth.user._id,expectedVersion(request),input))))

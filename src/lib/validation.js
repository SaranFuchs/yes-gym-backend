import { z } from 'zod'
import { validZone } from './time.js'
import { isToken } from './tokens.js'
export const email = z.string().trim().max(254).email().transform(v => v.toLowerCase())
export const name = z.string().trim().min(1).max(100)
export const password = z.string().min(12).max(72).refine(v => Buffer.byteLength(v, 'utf8') <= 72, 'Password exceeds 72 UTF-8 bytes.')
export const token = z.string().refine(isToken, 'Invalid token.')
export const age = z.number().int().min(13).max(120)
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i)
export const empty = z.strictObject({})
export const loginInput = z.strictObject({ email, password: z.string().min(1).max(72).refine(v => Buffer.byteLength(v, 'utf8') <= 72) })
export const preferencesInput = z.strictObject({ units: z.enum(['metric','imperial']), timeZone: z.string().refine(validZone) })
export const nameInput = z.strictObject({ name })
export const inspectInput = z.strictObject({ invitationToken: token })
export const registerInput = z.strictObject({ invitationToken: token, name, email, password, age, noticeVersion: z.literal('1.1'), guardianPermission: z.boolean().optional() })
export const verifyInput = z.strictObject({verificationToken:token})
export const resendInput = z.strictObject({email,invitationToken:token})
export const forgotInput = z.strictObject({email})
const matching = value => value.newPassword===value.confirmPassword
const matchMessage = {message:'Passwords do not match.',path:['confirmPassword']}
export const resetInput = z.strictObject({token,newPassword:password,confirmPassword:z.string().max(72)}).refine(matching,matchMessage)
export const changePasswordInput = z.strictObject({currentPassword:z.string().min(1).max(72),newPassword:password,confirmPassword:z.string().max(72)}).refine(matching,matchMessage)
export const changeEmailInput = z.strictObject({newEmail:email,currentPassword:z.string().min(1).max(72)})
export const deleteAccountInput = z.strictObject({currentPassword:z.string().min(1).max(72),confirmation:z.literal('DELETE')})

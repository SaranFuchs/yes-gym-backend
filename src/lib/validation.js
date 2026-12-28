import { z } from 'zod'
import { validZone } from './time.js'
import { isToken } from './tokens.js'
export const email = z.string().trim().max(254).email().transform(v => v.toLowerCase())
export const name = z.string().trim().min(1).max(100)
export const password = z.string().min(12).max(72).refine(v => Buffer.byteLength(v, 'utf8') <= 72, 'Password exceeds 72 UTF-8 bytes.')
export const token = z.string().refine(isToken, 'Invalid token.')
export const age = z.number().int().min(13).max(120)
export const objectId = z.string().regex(/^[a-f0-9]{24}$/i).transform(v=>v.toLowerCase())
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
const decimal = (min,max,places) => z.number().finite().min(min).max(max).refine(v=>Math.abs(v*10**places-Math.round(v*10**places))<1e-7)
export const suitabilityInput=z.strictObject({status:z.enum(['eligible','declined','unknown']),noticeVersion:z.literal('1.1')})
export const profileInput=z.strictObject({
  age:age.optional(),heightCm:decimal(100,250,2).nullable().optional(),
  sexParameter:z.enum(['male','female']).nullable().optional(),
  activityLevel:z.enum(['sedentary','light','moderate','very_active','extra_active']).nullable().optional(),
  initialWeightKg:decimal(30,350,3).optional()
})
export const candidateInput=z.strictObject({candidateId:z.string().min(1).max(128),expectedInputsVersion:z.string().min(1).max(128)})
export const dismissInput=z.strictObject({candidateId:z.string().min(1).max(128)})
export const goalInput=z.strictObject({goal:z.enum(['cut','maintain','bulk']),cutSuitabilityConfirmed:z.boolean().optional()})
export const targetsInput=z.strictObject({
  calorieTarget:z.number().int().min(0).nullable().optional(),proteinTarget:decimal(0,1000,1).nullable().optional(),
  basisRevision:z.string().min(1).max(128),source:z.enum(['suggested','manual','cleared']),cutSuitabilityConfirmed:z.boolean().optional()
}).refine(v=>v.calorieTarget!==undefined||v.proteinTarget!==undefined)
export const exerciseInput=z.strictObject({displayName:z.string().trim().min(1).max(120),type:z.enum(['weighted','bodyweight','assisted']),loadConvention:z.enum(['barbell_total','machine_display','external_total','dumbbell_pair','dumbbell_single','none','assistance_kg'])}).refine(v=>v.type==='bodyweight'?v.loadConvention==='none':v.type==='assisted'?v.loadConvention==='assistance_kg':!['none','assistance_kg'].includes(v.loadConvention))
export const exerciseEditInput=z.strictObject({displayName:z.string().trim().min(1).max(120).optional(),archived:z.boolean().optional()}).refine(v=>Object.keys(v).length>0)
const slotInput=z.strictObject({slotId:objectId.optional(),exerciseId:objectId,targetSets:z.number().int().min(1).max(20).nullable(),targetReps:z.number().int().min(1).max(100).nullable(),targetLoadKg:decimal(0,1000,3).nullable(),notes:z.string().max(500).default('')})
const dayInput=z.strictObject({dayId:objectId.optional(),name,exercises:z.array(slotInput).min(1).max(30)}).refine(v=>new Set(v.exercises.map(e=>e.exerciseId)).size===v.exercises.length)
export const planInput=z.strictObject({days:z.array(dayInput).min(1).max(7)})
export const gymInput=z.strictObject({name,plan:planInput})
export const gymEditInput=z.strictObject({name:name.optional(),status:z.enum(['active','archived']).optional(),confirm:z.boolean().optional()}).refine(v=>v.name!==undefined||v.status!==undefined)
export const lastGymInput=z.strictObject({gymId:objectId})
export const gymDeleteInput=z.strictObject({confirm:z.literal(true),confirmationName:z.string().min(1).max(100)})

export const deleteTrackingInput=z.strictObject({currentPassword:z.string().min(1).max(72),confirmation:z.literal('DELETE TRACKING DATA')})
export const logDate=z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const actualSet=z.strictObject({reps:z.number().int().min(0).max(1000).nullable(),loadKg:decimal(0,1000,3).nullable()})
const resultInput=z.strictObject({exerciseId:objectId,slotId:objectId.nullable().optional(),sets:z.array(actualSet).max(50),notes:z.string().max(500).default('')})
const resultList=z.array(resultInput).max(40).refine(rows=>new Set(rows.map(row=>row.exerciseId)).size===rows.length,'Duplicate exercise identity.')
export const startDraftInput=z.strictObject({workoutDayId:objectId,completionDate:logDate})
export const draftEditInput=z.strictObject({draftId:objectId,completionDate:logDate,exercises:resultList,notes:z.string().max(500).default('')})
export const draftDiscardInput=z.strictObject({draftId:objectId})
export const draftCompleteInput=z.strictObject({draftId:objectId,expectedDraftVersion:z.number().int().positive(),confirm:z.literal(true),allowHistoricalSnapshot:z.boolean().optional()})
export const sessionEditInput=z.strictObject({completionDate:logDate,exercises:resultList,notes:z.string().max(500).default(''),confirm:z.literal(true)})

const foodName=z.string().trim().min(1).max(150)
const foodValues={calories:z.number().int().min(0).max(10000),proteinGrams:decimal(0,1000,1),notes:z.string().max(500).default('')}
const foodPatch={calories:foodValues.calories.optional(),proteinGrams:foodValues.proteinGrams.optional(),notes:z.string().max(500).optional()}
export const nutritionEntryInput=z.strictObject({logDate,foodName,...foodValues})
export const nutritionEntryEditInput=z.strictObject({logDate:logDate.optional(),foodName:foodName.optional(),...foodPatch}).refine(v=>Object.keys(v).length>0)
export const nutritionCopyInput=z.strictObject({targetDate:logDate})
export const nutritionCompleteInput=z.strictObject({complete:z.boolean(),dayRevision:z.number().int().nonnegative()})
export const nutritionTemplateInput=z.union([z.strictObject({name:foodName,...foodValues}),z.strictObject({fromEntryId:objectId})])
export const nutritionTemplateEditInput=z.strictObject({name:foodName.optional(),...foodPatch}).refine(v=>Object.keys(v).length>0)
export const nutritionTemplateLogInput=z.strictObject({date:logDate,foodName:foodName.optional(),...foodPatch})
const weightMeasurement=decimal(30,350,3)
export const weightInput=z.strictObject({logDate,weightKg:weightMeasurement,note:z.string().max(500).default('')})
export const weightEditInput=z.strictObject({logDate:logDate.optional(),weightKg:weightMeasurement.optional(),note:z.string().max(500).optional()}).refine(v=>Object.keys(v).length>0)
export const weightReplaceInput=z.strictObject({
  existingId:objectId,expectedVersion:z.number().int().positive(),weightKg:weightMeasurement,note:z.string().max(500).default(''),
  confirmation:z.literal(true),sourceId:objectId.optional(),sourceVersion:z.number().int().positive().optional(),
}).refine(v=>(v.sourceId===undefined)===(v.sourceVersion===undefined))

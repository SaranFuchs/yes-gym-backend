import mongoose from 'mongoose'
const { Schema } = mongoose
const id = { type: Schema.Types.ObjectId, required: true }
const version = { type: Number, required: true, default: 1, min: 1 }
const hash = { type: String, required: true, select: false }
const nullableDate = { type: Date, default: null }
const model = (name, fields, collection, indexes = [], timestamps = true) => {
  const schema = new Schema(fields, { collection, timestamps, strict: 'throw', autoIndex: false, autoCreate: false })
  for (const [keys, options] of indexes) schema.index(keys, options)
  return mongoose.models[name] || mongoose.model(name, schema)
}
export const User = model('User', {
  emailNormalized: { type: String, required: true, maxlength: 254 },
  name: { type: String, required: true, maxlength: 100 },
  passwordHash: hash,
  age: { type: Number, required: true, min: 13, max: 120 },
  capabilityBand: { type: String, enum: ['adult','minor'], required: true },
  suitability: { type: String, enum: ['unknown','declined','eligible'], default: 'unknown' },
  suitabilityConfirmedAt: nullableDate,
  noticeVersion: { type: String, required: true },
  noticeAcceptedAt: { type: Date, required: true },
  guardianPermission: { type: Boolean, default: false },
  status: { type: String, enum: ['active','deleting','disabled'], default: 'active' },
  units: { type: String, enum: ['metric','imperial'], default: 'metric' },
  timeZone: { type: String, default: 'UTC' },
  lastGymId: { type: Schema.Types.ObjectId, default: null },
  profileCompletedAt: nullableDate,
  firstPlanCompletedAt: nullableDate,
  credentialVersion: {type:Number,required:true,default:1},
  securitySequence: {type:Number,required:true,default:0},
  version,
}, 'users', [[{emailNormalized:1},{unique:true}], [{status:1},{}]])
export const Session = model('Session', {
  ownerId: id, tokenHash: hash,
  credentialVersion: {type:Number,required:true},
  issuedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  lastSeenAt: { type: Date, required: true },
  revokedAt: nullableDate,
  deviceLabel: { type: String, maxlength: 100, default: 'Browser' },
}, 'sessions', [[{tokenHash:1},{unique:true}], [{ownerId:1,revokedAt:1},{}], [{expiresAt:1},{expireAfterSeconds:0}]])
export const Invitation = model('Invitation', {
  tokenHash: hash,
  expiresAt: {type:Date,required:true},
  allowMinor: {type:Boolean,default:false},
  state: {type:String,enum:['unused','used','revoked'],default:'unused'},
  usedAt: nullableDate, revokedAt: nullableDate,
  consumedUserId: {type:Schema.Types.ObjectId,default:null},
}, 'invitations', [[{tokenHash:1},{unique:true}],[{state:1,expiresAt:1},{}]])
export const PendingRegistration = model('PendingRegistration', {
  invitationId: id, emailNormalized: {type:String,required:true}, name: {type:String,required:true},
  passwordHash: hash, age: {type:Number,required:true}, noticeVersion: {type:String,required:true},
  guardianPermission: {type:Boolean,default:false}, tokenHash: hash, expiresAt: {type:Date,required:true},
}, 'pendingRegistrations', [[{tokenHash:1},{unique:true}],[{invitationId:1,expiresAt:1},{}],[{expiresAt:1},{expireAfterSeconds:0}]])
export const AccountToken = model('AccountToken', {
  ownerId: id, kind: {type:String,enum:['reset','emailChange'],required:true}, tokenHash:hash,
  credentialVersion: {type:Number,required:true}, pendingEmail: {type:String,default:null}, expiresAt:{type:Date,required:true}, consumedAt:nullableDate,
}, 'accountTokens', [[{tokenHash:1},{unique:true}],[{ownerId:1,kind:1},{}],[{expiresAt:1},{expireAfterSeconds:0}]])
export const RateLimit = model('RateLimit', {
  key: {type:String,required:true}, action:{type:String,required:true},
  windowStart:{type:Date,required:true}, count:{type:Number,required:true,default:0},
  expireAt:{type:Date,required:true},
}, 'rateLimits', [[{key:1,action:1,windowStart:1},{unique:true}],[{expireAt:1},{expireAfterSeconds:0}]], false)
export const DeletionLedger = model('DeletionLedger', {
  scope: {type:String,enum:['account','gym','tracking'],required:true},ownerId:id,objectId:id,
  deletedAt:{type:Date,required:true},expiresAt:nullableDate,
},'deletionLedger',[[{scope:1,ownerId:1,objectId:1},{unique:true}],[{expiresAt:1},{expireAfterSeconds:0}]],false)
export const models = [User,Session,Invitation,PendingRegistration,AccountToken,RateLimit,DeletionLedger]

export const FitnessProfile = model('FitnessProfile',{
  ownerId:id,heightCm:{type:Number,default:null},sexParameter:{type:String,enum:['male','female',null],default:null},
  activityLevel:{type:String,enum:['sedentary','light','moderate','very_active','extra_active',null],default:null},version,
},'fitnessProfiles',[[{ownerId:1},{unique:true}]])
export const Bodyweight = model('Bodyweight',{
  ownerId:id,logDate:{type:String,required:true},zone:{type:String,required:true},weightKg:{type:Number,required:true,min:30,max:350},
  note:{type:String,maxlength:500,default:''},version,
},'bodyweights',[[{ownerId:1,logDate:1},{unique:true}]])
export const TargetEvent = model('TargetEvent',{
  ownerId:id,kind:{type:String,enum:['maintenance','calories','protein','goal'],required:true},
  effectiveDate:{type:String,required:true},acceptedAt:{type:Date,required:true},value:{type:Schema.Types.Mixed,default:null},
  revision:{type:Number,required:true},source:{type:String,enum:['initial','userConfirmed','manual','cleared','safetyDisabled'],required:true},
  calculationSnapshot:{type:Schema.Types.Mixed,default:null},
},'targetEvents',[[{ownerId:1,kind:1,revision:1},{unique:true}],[{ownerId:1,kind:1,effectiveDate:-1,acceptedAt:-1,revision:-1},{}]])
export const Exercise = model('Exercise',{
  ownerId:id,normalizedName:{type:String,required:true},displayName:{type:String,required:true,maxlength:120},
  type:{type:String,enum:['weighted','bodyweight','assisted'],required:true},
  loadConvention:{type:String,enum:['barbell_total','machine_display','external_total','dumbbell_pair','dumbbell_single','none','assistance_kg'],required:true},
  archived:{type:Boolean,default:false},version,
},'exercises',[[{ownerId:1,normalizedName:1,type:1,loadConvention:1},{unique:true}],[{ownerId:1,archived:1,_id:1},{}]])
export const Gym = model('Gym',{
  ownerId:id,name:{type:String,required:true,maxlength:100},normalizedName:{type:String,required:true},
  status:{type:String,enum:['active','archived','deleting'],default:'active'},version,writeSequence:{type:Number,default:0},archivedAt:nullableDate,
},'gyms',[[{ownerId:1,normalizedName:1},{unique:true}],[{ownerId:1,status:1,_id:1},{}]])
const slotSchema=new Schema({
  slotId:id,exerciseId:id,targetSets:{type:Number,default:null},targetReps:{type:Number,default:null},
  targetLoadKg:{type:Number,default:null},notes:{type:String,default:'',maxlength:500},
},{_id:false,strict:'throw'})
const daySchema=new Schema({dayId:id,dayNumber:{type:Number,required:true},name:{type:String,required:true,maxlength:100},exercises:[slotSchema]},{_id:false,strict:'throw'})
export const WorkoutPlan=model('WorkoutPlan',{
  ownerId:id,gymId:id,revision:{type:Number,required:true},structureVersion:{type:Number,required:true},cycleNumber:{type:Number,required:true},
  days:[daySchema],version,
},'workoutPlans',[[{ownerId:1,gymId:1},{unique:true}]])
export const WorkoutPlanRevision=model('WorkoutPlanRevision',{
  ownerId:id,gymId:id,planRevision:{type:Number,required:true},structureVersion:{type:Number,required:true},days:[daySchema],
},'workoutPlanRevisions',[[{ownerId:1,gymId:1,planRevision:1},{unique:true}]])
export const WorkoutCycle=model('WorkoutCycle',{
  ownerId:id,gymId:id,structureVersion:{type:Number,required:true},cycleNumber:{type:Number,required:true},
  status:{type:String,enum:['open','closed','abandoned'],required:true},
  requiredDayIds:[Schema.Types.ObjectId],completedDayIds:[Schema.Types.ObjectId],closedAt:nullableDate,correctedAt:nullableDate,version,
},'workoutCycles',[[{ownerId:1,gymId:1,structureVersion:1,cycleNumber:1},{unique:true}],[{ownerId:1,gymId:1,status:1},{unique:true,partialFilterExpression:{status:'open'}}]])
export const IdempotencyKey=model('IdempotencyKey',{
  ownerId:id,path:{type:String,required:true},requestId:{type:String,required:true},requestHash:{type:String,required:true},
  resultId:id,expiresAt:{type:Date,required:true},
},'idempotencyKeys',[[{ownerId:1,path:1,requestId:1},{unique:true}],[{expiresAt:1},{expireAfterSeconds:0}]])
models.push(FitnessProfile,Bodyweight,TargetEvent,Exercise,Gym,WorkoutPlan,WorkoutPlanRevision,WorkoutCycle,IdempotencyKey)

const actualSetSchema=new Schema({
  setNumber:{type:Number,required:true,min:1,max:50},reps:{type:Number,default:null,min:0,max:1000},
  loadKg:{type:Number,default:null,min:0,max:1000},
},{_id:false,strict:'throw'})
const snapshotSchema=new Schema({
  targetSets:{type:Number,default:null},targetReps:{type:Number,default:null},targetLoadKg:{type:Number,default:null},
  notes:{type:String,default:'',maxlength:500},
},{_id:false,strict:'throw'})
const previousSchema=new Schema({
  sessionId:id,completionDate:{type:String,required:true},sets:[actualSetSchema],
},{_id:false,strict:'throw'})
const workoutResultSchema=new Schema({
  exerciseId:id,slotId:{type:Schema.Types.ObjectId,default:null},
  exerciseName:{type:String,required:true,maxlength:120},
  type:{type:String,enum:['weighted','bodyweight','assisted'],required:true},
  loadConvention:{type:String,enum:['barbell_total','machine_display','external_total','dumbbell_pair','dumbbell_single','none','assistance_kg'],required:true},
  targetSnapshot:{type:snapshotSchema,required:true},sets:[actualSetSchema],
  notes:{type:String,default:'',maxlength:500},
  previous:{type:previousSchema,default:null},
},{_id:false,strict:'throw'})
const workoutFields={
  ownerId:id,gymId:id,dayId:id,dayNumber:{type:Number,required:true,min:1,max:7},
  dayName:{type:String,required:true,maxlength:100},
  planRevision:{type:Number,required:true,min:1},structureVersion:{type:Number,required:true,min:1},cycleNumber:{type:Number,required:true,min:1},
  completionDate:{type:String,required:true},zone:{type:String,required:true},
  exercises:[workoutResultSchema],notes:{type:String,default:'',maxlength:500},version,
}
export const WorkoutDraft=model('WorkoutDraft',workoutFields,'workoutDrafts',[[{ownerId:1,gymId:1},{unique:true}]])
export const WorkoutSession=model('WorkoutSession',workoutFields,'workoutSessions',[
  [{ownerId:1,gymId:1,completionDate:-1,createdAt:-1,_id:-1},{}],
  [{ownerId:1,gymId:1,structureVersion:1,cycleNumber:1,dayId:1},{}],
  [{ownerId:1,gymId:1,'exercises.exerciseId':1,completionDate:-1,createdAt:-1},{}],
])
models.push(WorkoutDraft,WorkoutSession)
export const GymDeletion=model('GymDeletion',{
  ownerId:id,gymId:id,status:{type:String,enum:['deleting','retrying','deleted'],default:'deleting'},
  stage:{type:Number,default:0},sequence:{type:Number,default:0},expiresAt:nullableDate,
},'gymDeletions',[[{ownerId:1,gymId:1},{unique:true}],[{ownerId:1,status:1,_id:1},{}],[{status:1,_id:1},{}],[{expiresAt:1},{expireAfterSeconds:0}]])
models.push(GymDeletion)

export const NutritionEntry=model('NutritionEntry',{
  ownerId:id,logDate:{type:String,required:true},zone:{type:String,required:true},
  foodName:{type:String,required:true,maxlength:150},
  calories:{type:Number,required:true,min:0,max:10000},proteinGrams:{type:Number,required:true,min:0,max:1000},
  notes:{type:String,default:'',maxlength:500},version,
},'nutritionEntries',[[{ownerId:1,logDate:1,createdAt:1,_id:1},{}]])
export const NutritionDay=model('NutritionDay',{
  ownerId:id,logDate:{type:String,required:true},complete:{type:Boolean,default:false},
  dayRevision:{type:Number,default:0,min:0},
},'nutritionDays',[[{ownerId:1,logDate:1},{unique:true}]])
export const NutritionTemplate=model('NutritionTemplate',{
  ownerId:id,name:{type:String,required:true,maxlength:150},
  calories:{type:Number,required:true,min:0,max:10000},proteinGrams:{type:Number,required:true,min:0,max:1000},
  notes:{type:String,default:'',maxlength:500},version,
},'nutritionTemplates',[[{ownerId:1,_id:1},{}]])
models.push(NutritionEntry,NutritionDay,NutritionTemplate)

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
  scope: {type:String,enum:['account','gym'],required:true},ownerId:id,objectId:id,
  deletedAt:{type:Date,required:true},expiresAt:{type:Date,required:true},
},'deletionLedger',[[{scope:1,ownerId:1,objectId:1},{unique:true}],[{expiresAt:1},{expireAfterSeconds:0}]],false)
export const models = [User,Session,Invitation,PendingRegistration,AccountToken,RateLimit,DeletionLedger]

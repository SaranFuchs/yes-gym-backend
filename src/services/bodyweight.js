import {Bodyweight} from '../models/index.js'
import {transaction} from '../lib/db.js'
import {lockOwner,idempotencyLookup,saveIdempotency} from '../repositories/domain.js'
import {ApiError,notFound} from '../lib/errors.js'
import {assertTracking,assertId,recordingDate,rangeFilter,invalid} from '../domain/tracking.js'
import {weightChangeReview} from './profile.js'

const owned=(ownerId,id)=>({ownerId,_id:id})
const conflict=version=>new ApiError(409,'VERSION_CONFLICT','This measurement changed. Review the latest version.',{latestVersion:version})
const occupied=row=>new ApiError(409,'WEIGHT_DATE_EXISTS','A measurement already exists for this date. Review it before replacing.',{existingId:String(row._id),existingVersion:row.version,logDate:row.logDate,weightKg:row.weightKg,note:row.note??''})
const view=row=>row?{id:String(row._id),logDate:row.logDate,zone:row.zone,weightKg:row.weightKg,note:row.note??'',version:row.version,createdAt:row.createdAt,updatedAt:row.updatedAt}:null
const latest=(ownerId,session=null)=>Bodyweight.findOne({ownerId}).sort({logDate:-1}).session(session).lean()
async function lock(auth,session){
  const user=await lockOwner(auth,session)
  assertTracking(user)
  return user
}
async function getOwned(ownerId,id,session){
  assertId(id)
  const row=await Bodyweight.findOne(owned(ownerId,id)).session(session).lean()
  if(!row)throw notFound()
  return row
}
async function review(user,config,session,before,row,deleted=false,includeExistingPreview=false){
  return {...(deleted?{deleted:true}:{measurement:view(row)}),...await weightChangeReview(user,config,session,before?.weightKg??null,{includeExistingPreview})}
}
export async function listBodyweight(auth,params){
  assertTracking(auth.user)
  const filter={ownerId:auth.user._id,...rangeFilter(auth.user,params.get('range'))}
  const cursor=params.get('cursor'),limit=Number(params.get('limit')??25)
  if(!Number.isInteger(limit)||limit<1||limit>100)throw invalid('Invalid page limit.')
  if(cursor){
    assertId(cursor)
    const row=await Bodyweight.findOne({...filter,_id:cursor}).lean()
    if(!row)throw notFound()
    filter.logDate={...(filter.logDate??{}),$lt:row.logDate}
  }
  const rows=await Bodyweight.find(filter).sort({logDate:-1}).limit(limit+1).lean()
  const more=rows.length>limit
  if(more)rows.pop()
  return {items:rows.map(view),latest:view(await latest(auth.user._id)),nextCursor:more?String(rows.at(-1)._id):null}
}
export async function addBodyweight(auth,config,input,key){
  return transaction(async session=>{
    const user=await lock(auth,session),path='/me/bodyweight'
    const {row:idem,requestHash}=await idempotencyLookup(user._id,path,key,input,session)
    const before=await latest(user._id,session)
    if(idem){
      const row=await Bodyweight.findOne(owned(user._id,idem.resultId)).session(session).lean()
      if(!row)throw new ApiError(409,'IDEMPOTENCY_CONFLICT','The original measurement no longer exists.')
      return review(user,config,session,before,row,false,String(before?._id)===String(row._id))
    }
    recordingDate(user,input.logDate)
    const existing=await Bodyweight.findOne({ownerId:user._id,logDate:input.logDate}).session(session).lean()
    if(existing)throw occupied(existing)
    const [created]=await Bodyweight.create([{ownerId:user._id,zone:user.timeZone,...input}],{session})
    await saveIdempotency(user._id,path,key,requestHash,created._id,session)
    return review(user,config,session,before,created.toObject())
  })
}
export async function editBodyweight(auth,config,id,input,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    const date=recordingDate(user,input.logDate??row.logDate)
    if(date!==row.logDate){
      const existing=await Bodyweight.findOne({ownerId:user._id,logDate:date,_id:{$ne:row._id}}).session(session).lean()
      if(existing)throw occupied(existing)
    }
    const before=await latest(user._id,session)
    const updated=await Bodyweight.findOneAndUpdate({...owned(user._id,id),version},{$set:{...input,...(date!==row.logDate?{zone:user.timeZone}:{})},$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict(row.version)
    return review(user,config,session,before,updated)
  })
}
export async function replaceBodyweight(auth,config,date,input){
  return transaction(async session=>{
    const user=await lock(auth,session)
    if(input.confirmation!==true)throw invalid('Confirm replacing the existing measurement.')
    recordingDate(user,date)
    const row=await getOwned(user._id,input.existingId,session)
    if(row.logDate!==date)throw notFound()
    if(row.version!==input.expectedVersion)throw conflict(row.version)
    let source=null
    if(input.sourceId){
      source=await getOwned(user._id,input.sourceId,session)
      if(String(source._id)===String(row._id))throw invalid('Source and destination measurements must differ.')
      if(source.version!==input.sourceVersion)throw conflict(source.version)
    }
    const before=await latest(user._id,session)
    const updated=await Bodyweight.findOneAndUpdate({...owned(user._id,row._id),version:row.version},{$set:{weightKg:input.weightKg,note:input.note??''},$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict(row.version)
    if(source)await Bodyweight.deleteOne({...owned(user._id,source._id),version:source.version},{session})
    return review(user,config,session,before,updated)
  })
}
export async function deleteBodyweight(auth,config,id,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    const before=await latest(user._id,session)
    await Bodyweight.deleteOne({...owned(user._id,id),version},{session})
    return review(user,config,session,before,null,true)
  })
}

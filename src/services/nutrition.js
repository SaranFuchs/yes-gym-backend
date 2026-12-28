import {NutritionEntry,NutritionDay,NutritionTemplate} from '../models/index.js'
import {transaction} from '../lib/db.js'
import {lockOwner,idempotencyLookup,saveIdempotency} from '../repositories/domain.js'
import {ApiError,notFound} from '../lib/errors.js'
import {localDate} from '../lib/time.js'
import {assertTracking,assertId,recordingDate,recordedTotals,invalid} from '../domain/tracking.js'
import {targetsAsOf} from './profile.js'

const conflict=version=>new ApiError(409,'VERSION_CONFLICT','This item changed. Review the latest version.',{latestVersion:version})
const missingReplay=()=>new ApiError(409,'IDEMPOTENCY_CONFLICT','The original saved item no longer exists.')
const owned=(ownerId,id)=>({ownerId,_id:id})
const fields=row=>({calories:row.calories,proteinGrams:row.proteinGrams,notes:row.notes??''})
const entryView=row=>({id:String(row._id),logDate:row.logDate,zone:row.zone,foodName:row.foodName,...fields(row),version:row.version,createdAt:row.createdAt,updatedAt:row.updatedAt})
const templateView=row=>({id:String(row._id),name:row.name,...fields(row),version:row.version,createdAt:row.createdAt,updatedAt:row.updatedAt})
async function lock(auth,session){
  const user=await lockOwner(auth,session)
  assertTracking(user)
  return user
}
async function getOwned(Model,ownerId,id,session=null){
  assertId(id)
  const row=await Model.findOne(owned(ownerId,id)).session(session).lean()
  if(!row)throw notFound()
  return row
}
async function invalidate(ownerId,date,session){
  await NutritionDay.updateOne({ownerId,logDate:date},{$set:{complete:false},$inc:{dayRevision:1}},{session,upsert:true,setDefaultsOnInsert:false})
}
async function dayView(user,date,session=null){
  const ownerId=user._id
  const entries=await NutritionEntry.find({ownerId,logDate:date}).sort({createdAt:1,_id:1}).session(session).lean()
  const marker=await NutritionDay.findOne({ownerId,logDate:date}).session(session).lean()
  const targets=await targetsAsOf(user,date,session)
  return {date,today:localDate(user.timeZone),entries:entries.map(entryView),totals:recordedTotals(entries),
    targets,complete:entries.length>0&&Boolean(marker?.complete),dayRevision:marker?.dayRevision??0}
}
export async function getNutritionDay(auth,date){
  assertTracking(auth.user)
  date=recordingDate(auth.user,date??localDate(auth.user.timeZone))
  return transaction(session=>dayView(auth.user,date,session))
}
async function replay(Model,user,path,key,input,session){
  const idem=await idempotencyLookup(user._id,path,key,input,session)
  if(idem.row){
    const row=await Model.findOne(owned(user._id,idem.row.resultId)).session(session).lean()
    if(!row)throw missingReplay()
    return {row,requestHash:idem.requestHash}
  }
  return idem
}
async function createEntry(user,input,session){
  recordingDate(user,input.logDate)
  const [row]=await NutritionEntry.create([{ownerId:user._id,zone:user.timeZone,...input}],{session})
  await invalidate(user._id,input.logDate,session)
  return row.toObject()
}
export async function addNutritionEntry(auth,input,key){
  return transaction(async session=>{
    const user=await lock(auth,session),path='/me/nutrition/entries'
    const idem=await replay(NutritionEntry,user,path,key,input,session)
    if(idem.row)return entryView(idem.row)
    const row=await createEntry(user,input,session)
    await saveIdempotency(user._id,path,key,idem.requestHash,row._id,session)
    return entryView(row)
  })
}
export async function editNutritionEntry(auth,id,input,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(NutritionEntry,user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    const date=recordingDate(user,input.logDate??row.logDate)
    const patch={...input,...(date!==row.logDate?{zone:user.timeZone}:{})}
    const updated=await NutritionEntry.findOneAndUpdate({...owned(user._id,id),version},{$set:patch,$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict(row.version)
    await invalidate(user._id,row.logDate,session)
    if(date!==row.logDate)await invalidate(user._id,date,session)
    return entryView(updated)
  })
}
export async function deleteNutritionEntry(auth,id,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(NutritionEntry,user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    await NutritionEntry.deleteOne({...owned(user._id,id),version},{session})
    await invalidate(user._id,row.logDate,session)
    return {deleted:true}
  })
}
export async function copyNutritionEntry(auth,id,input,key){
  assertId(id)
  return transaction(async session=>{
    const user=await lock(auth,session),path='/me/nutrition/entries/'+id+'/copy'
    const idem=await replay(NutritionEntry,user,path,key,input,session)
    if(idem.row)return entryView(idem.row)
    const source=await getOwned(NutritionEntry,user._id,id,session)
    const row=await createEntry(user,{foodName:source.foodName,logDate:input.targetDate,...fields(source)},session)
    await saveIdempotency(user._id,path,key,idem.requestHash,row._id,session)
    return entryView(row)
  })
}
export async function completeNutritionDay(auth,date,input){
  return transaction(async session=>{
    const user=await lock(auth,session)
    recordingDate(user,date)
    const filter={ownerId:user._id,logDate:date}
    const marker=await NutritionDay.findOne(filter).session(session).lean()
    const revision=marker?.dayRevision??0
    if(revision!==input.dayRevision)throw conflict(revision)
    if(input.complete&&!await NutritionEntry.exists(filter).session(session))throw invalid('Record at least one entry before marking this log complete.')
    if(Boolean(marker?.complete)!==input.complete){
      await NutritionDay.updateOne(filter,{$set:{complete:input.complete},$inc:{dayRevision:1}},{session,upsert:true,setDefaultsOnInsert:false})
    }
    return dayView(user,date,session)
  })
}
export async function listNutritionTemplates(auth,params){
  assertTracking(auth.user)
  const filter={ownerId:auth.user._id}
  const cursor=params.get('cursor'),limit=Number(params.get('limit')??25),search=params.get('search')?.trim()
  if(!Number.isInteger(limit)||limit<1||limit>100)throw invalid('Invalid page limit.')
  if(search){
    if(search.length>150)throw invalid('Search is too long.')
    filter.name={$regex:search.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),$options:'i'}
  }
  if(cursor){
    assertId(cursor)
    if(!await NutritionTemplate.exists({...filter,_id:cursor}))throw notFound()
    filter._id={$gt:cursor}
  }
  const rows=await NutritionTemplate.find(filter).sort({_id:1}).limit(limit+1).lean()
  const more=rows.length>limit
  if(more)rows.pop()
  return {items:rows.map(templateView),nextCursor:more?String(rows.at(-1)._id):null}
}
export async function addNutritionTemplate(auth,input,key){
  return transaction(async session=>{
    const user=await lock(auth,session),path='/me/nutrition/templates'
    const idem=await replay(NutritionTemplate,user,path,key,input,session)
    if(idem.row)return templateView(idem.row)
    let values=input
    if(input.fromEntryId){
      const source=await getOwned(NutritionEntry,user._id,input.fromEntryId,session)
      values={name:source.foodName,...fields(source)}
    }
    const [row]=await NutritionTemplate.create([{ownerId:user._id,...values}],{session})
    await saveIdempotency(user._id,path,key,idem.requestHash,row._id,session)
    return templateView(row.toObject())
  })
}
export async function editNutritionTemplate(auth,id,input,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(NutritionTemplate,user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    const updated=await NutritionTemplate.findOneAndUpdate({...owned(user._id,id),version},{$set:input,$inc:{version:1}},{session,returnDocument:'after',runValidators:true}).lean()
    if(!updated)throw conflict(row.version)
    return templateView(updated)
  })
}
export async function deleteNutritionTemplate(auth,id,version){
  return transaction(async session=>{
    const user=await lock(auth,session),row=await getOwned(NutritionTemplate,user._id,id,session)
    if(row.version!==version)throw conflict(row.version)
    await NutritionTemplate.deleteOne({...owned(user._id,id),version},{session})
    return {deleted:true}
  })
}
export async function logNutritionTemplate(auth,id,input,key){
  assertId(id)
  return transaction(async session=>{
    const user=await lock(auth,session),path='/me/nutrition/templates/'+id+'/log'
    const idem=await replay(NutritionEntry,user,path,key,input,session)
    if(idem.row)return entryView(idem.row)
    const source=await getOwned(NutritionTemplate,user._id,id,session)
    const {date,...overrides}=input
    const row=await createEntry(user,{foodName:source.name,...fields(source),...overrides,logDate:date},session)
    await saveIdempotency(user._id,path,key,idem.requestHash,row._id,session)
    return entryView(row)
  })
}

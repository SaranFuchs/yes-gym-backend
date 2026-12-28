import {Bodyweight,NutritionEntry,NutritionDay,TargetEvent,Gym,Exercise,WorkoutSession} from '../models/index.js'
import {transaction} from '../lib/db.js'
import {localDate,addDays} from '../lib/time.js'
import {assertTracking,assertId} from '../domain/tracking.js'
import {notFound} from '../lib/errors.js'
import {capabilitiesFor} from '../domain/capabilities.js'
import {progressRange,graphDates,bodyweightSeries,weightSummary,calorieSeries,calorieSummary,exerciseMetrics,exerciseAvailability,updateRecords} from '../domain/progress.js'

export async function dailyTotals(ownerId,start,end,session){
  const dateFilter={...(start?{$gte:start}:{}),...(end?{$lte:end}:{})}
  const filter={ownerId,...(start||end?{logDate:dateFilter}:{})}
  const totals=await NutritionEntry.aggregate([{$match:filter},{$group:{_id:'$logDate',calories:{$sum:'$calories'},proteinTenths:{$sum:{$round:[{$multiply:['$proteinGrams',10]},0]}}}}]).session(session)
  const markers=await NutritionDay.find(filter).select('logDate complete').session(session).lean()
  const map=new Map(markers.map(d=>[d.logDate,{logDate:d.logDate,complete:false,calories:null,proteinGrams:null,marked:d.complete}]))
  for(const d of totals){const old=map.get(d._id);map.set(d._id,{logDate:d._id,complete:Boolean(old?.marked),calories:d.calories,proteinGrams:d.proteinTenths/10})}
  return [...map.values()].sort((a,b)=>a.logDate.localeCompare(b.logDate))
}
export const historicalEvents=(ownerId,end,session,kinds=['maintenance','calories','protein'])=>TargetEvent.find({ownerId,kind:{$in:kinds},...(end?{effectiveDate:{$lte:end}}:{})}).sort({effectiveDate:1,acceptedAt:1,revision:1,_id:1}).session(session).lean()
async function trackingRange(user,range,session){
  let end=localDate(user.timeZone)
  const ownerId=user._id
  let earliest=end
  if(range==='all'){
    for(const Model of [Bodyweight,NutritionEntry,NutritionDay]){
      const first=await Model.findOne({ownerId}).sort({logDate:1}).select('logDate').session(session).lean()
      const last=await Model.findOne({ownerId}).sort({logDate:-1}).select('logDate').session(session).lean()
      if(last&&last.logDate>end)end=last.logDate
      if(first&&first.logDate<earliest)earliest=first.logDate
    }
    const targetFilter={ownerId,kind:{$in:['maintenance','calories']}}
    const target=await TargetEvent.findOne(targetFilter).sort({effectiveDate:1}).select('effectiveDate').session(session).lean()
    const latest=await TargetEvent.findOne(targetFilter).sort({effectiveDate:-1}).select('effectiveDate').session(session).lean()
    if(latest&&latest.effectiveDate>end)end=latest.effectiveDate
    if(target&&target.effectiveDate<earliest)earliest=target.effectiveDate
  }
  const bounds=progressRange(range,end,earliest)
  const weights=await Bodyweight.find({ownerId,logDate:{$gte:addDays(bounds.start,-6),$lte:end}}).select('logDate weightKg').sort({logDate:1}).session(session).lean()
  const days=await dailyTotals(ownerId,bounds.start,end,session)
  const events=await historicalEvents(ownerId,end,session,['maintenance','calories'])
  return {...bounds,weights,days,events,dates:graphDates(bounds,weights,days,events)}
}
export async function trackingProgress(auth,range,kind){
  assertTracking(auth.user)
  return transaction(async session=>{
    const {start,end,range:resolved,weights,days,events,dates}=await trackingRange(auth.user,range,session)
    const points=kind==='bodyweight'?bodyweightSeries(dates,weights):calorieSeries(dates,days,events)
    return {range:resolved,start,end,points,summary:kind==='bodyweight'?weightSummary(points):calorieSummary(points)}
  })
}
export async function exerciseProgress(auth,gymId,exerciseId,range){
  assertId(gymId);assertId(exerciseId)
  const ownerId=auth.user._id,adult=capabilitiesFor(auth.user).adultProgression
  return transaction(async session=>{
    const gym=await Gym.findOne({ownerId,_id:gymId,status:{$in:['active','archived']}}).session(session).lean()
    if(!gym)throw notFound()
    const exercise=await Exercise.findOne({ownerId,_id:exerciseId}).session(session).lean()
    if(!exercise)throw notFound()
    const filter={ownerId,gymId:gym._id,'exercises.exerciseId':exercise._id}
    const end=localDate(auth.user.timeZone)
    const first=await WorkoutSession.findOne(filter).sort({completionDate:1}).select('completionDate').session(session).lean()
    const bounds=progressRange(range,end,first?.completionDate&&first.completionDate<end?first.completionDate:end)
    const availability=exerciseAvailability(exercise.type,adult),points=[],records={}
    const cursor=WorkoutSession.find(filter).sort({completionDate:1,createdAt:1,_id:1}).session(session).lean().cursor()
    try{
      for await(const row of cursor){
        const result=row.exercises.find(e=>String(e.exerciseId)===String(exercise._id))
        if(!result)continue
        const point={sessionId:String(row._id),completionDate:row.completionDate,createdAt:row.createdAt,dayName:row.dayName,exerciseName:result.exerciseName,sets:result.sets.map(s=>({setNumber:s.setNumber,reps:s.reps,loadKg:s.loadKg})),...exerciseMetrics(result,adult)}
        if(adult)updateRecords(records,point,availability)
        // Date labels are immutable local recording dates, including after a zone change.
        if(row.completionDate>=bounds.start&&(range==='all'||row.completionDate<=end))points.push(point)
      }
    }finally{await cursor.close()}
    if(bounds.range==='all'&&points.at(-1)?.completionDate>end)bounds.end=points.at(-1).completionDate
    return {...bounds,gymId:String(gym._id),gymName:gym.name,gymStatus:gym.status,exerciseId:String(exercise._id),exerciseName:exercise.displayName,type:exercise.type,loadConvention:exercise.loadConvention,availability,points,...(adult?{personalRecords:records}:{})}
  })
}

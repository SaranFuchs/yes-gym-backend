import {addDays} from '../lib/time.js'
import {invalid} from './tracking.js'
const ranges={'7d':7,'30d':30,'90d':90,'1y':365}
export function progressRange(range,end,earliest=end){
  range=range??'30d'
  if(range!=='all'&&!Object.hasOwn(ranges,range))throw invalid('Invalid progress range.')
  return {range,start:range==='all'?earliest:addDays(end,1-ranges[range]),end}
}
export function graphDates({start,end},weights,days,events){
  const size=(Date.parse(end)-Date.parse(start))/86400000
  if(size<=730)return Array.from({length:size+1},(_,i)=>addDays(start,i))
  // Sparse long histories retain every actual and rolling-window point,
  // step change and explicit gap boundary, on the real calendar axis.
  const dates=new Set([start,end])
  const add=d=>{if(d>=start&&d<=end)dates.add(d)}
  for(const w of weights)for(let i=-1;i<=7;i++)add(addDays(w.logDate,i))
  for(const d of days)for(let i=-1;i<=1;i++)add(addDays(d.logDate,i))
  for(const e of events){add(e.effectiveDate);add(addDays(e.effectiveDate,-1))}
  return [...dates].sort()
}
export function bodyweightSeries(dates,weights){
  const actual=new Map(weights.map(w=>[w.logDate,w.weightKg]))
  return dates.map(date=>{
    const values=Array.from({length:7},(_,i)=>actual.get(addDays(date,-i))).filter(v=>v!==undefined)
    return {date,weightKg:actual.get(date)??null,rollingMeanKg:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,rollingCount:values.length}
  })
}
export function weightSummary(points){
  const actual=points.filter(p=>p.weightKg!==null)
  const first=actual[0]??null,last=actual.at(-1)??null
  const measurement=p=>p?{date:p.date,weightKg:p.weightKg}:null
  return {first:measurement(first),last:measurement(last),changeKg:actual.length>=2?last.weightKg-first.weightKg:null}
}
// Events must be sorted by effective date, accepted time, revision.
export function targetTimeline(events){
  let index=0
  const state={}
  return date=>{
    while(index<events.length&&events[index].effectiveDate<=date){
      const e=events[index++];state[e.kind]=e
    }
    return {maintenance:state.maintenance?.value??null,calories:state.calories?.value??null,protein:state.protein?.value??null,
      maintenanceEffectiveDate:state.maintenance?.effectiveDate??null,targetEffectiveDate:state.calories?.effectiveDate??null}
  }
}
export function calorieSeries(dates,days,events){
  const byDate=new Map(days.map(d=>[d.logDate,d]))
  const target=targetTimeline(events)
  return dates.map(date=>{
    const d=byDate.get(date),t=target(date)
    return {date,actualKcal:d?.calories??null,complete:d?.calories!=null&&Boolean(d.complete),maintenanceKcal:t.maintenance,targetKcal:t.calories,
      maintenanceEffectiveDate:t.maintenanceEffectiveDate,targetEffectiveDate:t.targetEffectiveDate}
  })
}
export function calorieSummary(points){
  const complete=points.filter(p=>p.complete&&p.actualKcal!==null)
  return {completeDays:complete.length,averageKcal:complete.length?complete.reduce((sum,p)=>sum+p.actualKcal,0)/complete.length:null}
}
export function exerciseMetrics(result,adult){
  const measured=result.sets.filter(s=>Number.isInteger(s.reps)&&s.reps>0&&(result.type==='bodyweight'||Number.isFinite(s.loadKg)&&s.loadKg>=0))
  const max=values=>values.length?Math.max(...values):null
  const weighted=result.type==='weighted',assisted=result.type==='assisted'
  const metrics={maxLoadKg:weighted?max(measured.map(s=>s.loadKg)):null,maxReps:max(measured.map(s=>s.reps)),minAssistanceKg:assisted&&measured.length?Math.min(...measured.map(s=>s.loadKg)):null}
  if(adult){
    metrics.estimated1RMKg=weighted?max(measured.filter(s=>s.loadKg>0&&s.reps<=10).map(s=>s.reps===1?s.loadKg:s.loadKg*(1+s.reps/30))):null
    metrics.volumeKgReps=weighted&&measured.length?measured.reduce((sum,s)=>sum+s.loadKg*s.reps*(result.loadConvention==='dumbbell_pair'?2:1),0):null
  }
  return metrics
}
export function exerciseAvailability(type,adult){
  return {maxLoadKg:type==='weighted',maxReps:true,minAssistanceKg:type==='assisted',...(adult?{estimated1RMKg:type==='weighted',volumeKgReps:type==='weighted'}:{})}
}
export function updateRecords(records,point,availability){
  for(const [metric,enabled] of Object.entries(availability)){
    const value=point[metric],previous=records[metric]
    if(enabled&&value!=null&&(!previous||(metric==='minAssistanceKg'?value<previous.value:value>previous.value)))records[metric]={value,sessionId:point.sessionId,completionDate:point.completionDate}
  }
}

export function progressionStatus(result) {
  const t=result.targetSnapshot
  if(!result.sets.length||!result.slotId||!t?.targetSets||!t?.targetReps||result.type!=='bodyweight'&&t.targetLoadKg==null)return 'NOT_APPLICABLE'
  if(result.sets.length<t.targetSets)return 'MAINTAIN'
  const matches=result.sets.slice(0,t.targetSets).every(s=>Number.isInteger(s.reps)&&s.reps>=t.targetReps&&(
    result.type==='bodyweight'||s.loadKg!==null&&(result.type==='assisted'?s.loadKg<=t.targetLoadKg:s.loadKg>=t.targetLoadKg)
  ))
  return matches?'READY_TO_PROGRESS':'MAINTAIN'
}
export function validCompletedResults(results) {
  if(!Array.isArray(results)||results.length>40)return false
  let performed=false
  for(const result of results){
    if(result.sets.length>50)return false
    for(const set of result.sets){
      if(!Number.isInteger(set.reps)||set.reps<0||set.reps>1000)return false
      if(result.type==='bodyweight'?set.loadKg!==null:!Number.isFinite(set.loadKg)||set.loadKg<0||set.loadKg>1000)return false
      performed=true
    }
    // Explicit unmeasured result: no measured sets but a user-authored note.
    if(result.notes?.trim())performed=true
  }
  return performed
}
export function prefillSets(slot,previous,type) {
  const input=previous?.sets?.some(s=>s.reps>0)?previous.sets:Array.from({length:slot.targetSets??0},()=>({reps:slot.targetReps??null,loadKg:slot.targetLoadKg??null}))
  return input.map((s,i)=>({setNumber:i+1,reps:s.reps??null,loadKg:type==='bodyweight'?null:s.loadKg??null}))
}
export function cycleCompletion(requiredDayIds,completedDayIds,dayId) {
  const required=requiredDayIds.map(String)
  const completed=new Set(completedDayIds.map(String).filter(id=>required.includes(id)))
  if(required.includes(String(dayId)))completed.add(String(dayId))
  return {completedDayIds:required.filter(id=>completed.has(id)),complete:required.length>0&&required.every(id=>completed.has(id))}
}

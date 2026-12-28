export const normalizeName=value=>value.normalize('NFKC').trim().toLowerCase()
export function structureSignature(days) {
  return JSON.stringify(days.map(d=>[String(d.dayId),d.exercises.map(e=>String(e.exerciseId))]))
}
export function planSignature(days) {
  return JSON.stringify(days.map(d=>({dayId:String(d.dayId),name:d.name,exercises:d.exercises.map(e=>({slotId:String(e.slotId),exerciseId:String(e.exerciseId),targetSets:e.targetSets??null,targetReps:e.targetReps??null,targetLoadKg:e.targetLoadKg??null,notes:e.notes??''}))})))
}
export function cycleState(plan,cycle) {
  const completedDayIds=cycle.completedDayIds.map(String)
  return {cycleNumber:plan.cycleNumber,completedDayIds,suggestedDayId:plan.days.find(d=>!completedDayIds.includes(String(d.dayId)))?.dayId?.toString()??null}
}

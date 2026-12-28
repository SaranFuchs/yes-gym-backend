export const ACTIVITY_FACTORS=Object.freeze({sedentary:1.2,light:1.375,moderate:1.55,very_active:1.725,extra_active:1.9})
export function maintenanceEstimate(user,profile,weight) {
  if(user.status!=='active'||user.capabilityBand!=='adult'||user.age<18||user.suitability!=='eligible'||!profile||!weight)return null
  const {age}=user,{heightCm,sexParameter,activityLevel}=profile,{weightKg}=weight
  if(!Number.isInteger(age)||age>120||!Number.isFinite(heightCm)||heightCm<100||heightCm>250||!Number.isFinite(weightKg)||weightKg<30||weightKg>350||!['male','female'].includes(sexParameter)||!Object.hasOwn(ACTIVITY_FACTORS,activityLevel))return null
  const raw=10*weightKg+6.25*heightCm-5*age+(sexParameter==='male'?5:-161)
  const bmr=Math.round(raw),maintenance=Math.round(raw*ACTIVITY_FACTORS[activityLevel])
  return bmr>0&&maintenance>0?{bmr,maintenance,formulaVersion:'msj-v1',age,heightCm,weightKg,sexParameter,activityLevel}:null
}
export function suggestionEnvelope(estimate) {
  if(!estimate)return false
  const {age,heightCm,weightKg}=estimate
  const bmi=weightKg/(heightCm/100)**2
  return age>=18&&age<=65&&heightCm>=140&&heightCm<=210&&weightKg>=40&&weightKg<=150&&bmi>=18.5&&bmi<=35
}
export function cutEligible(estimate,maintenance,confirmed) {
  return confirmed===true&&suggestionEnvelope(estimate)&&maintenance>=1800&&estimate.weightKg/(estimate.heightCm/100)**2>=25
}
export function validCalorieTarget(value,estimate,maintenance,confirmed=false) {
  if(value===null)return true
  if(!Number.isInteger(value)||!suggestionEnvelope(estimate)||!Number.isInteger(maintenance)||maintenance<=0)return false
  if(value<Math.round(maintenance-Math.min(.05*maintenance,150))||value>Math.round(maintenance+Math.min(.1*maintenance,300)))return false
  return value>=maintenance||cutEligible(estimate,maintenance,confirmed)&&value>=Math.max(1800,estimate.bmr)
}
export function validProteinTarget(value,estimate) {
  if(value===null)return true
  return suggestionEnvelope(estimate)&&Number.isFinite(value)&&value>=.8*estimate.weightKg&&value<=Math.min(2*estimate.weightKg,180)
}
export function suggestions(estimate,maintenance,goal,confirmed=false) {
  if(!suggestionEnvelope(estimate)||!Number.isInteger(maintenance)||maintenance<=0)return {calorieTarget:null,proteinTarget:null}
  let calorieTarget=goal==='maintain'?maintenance:goal==='bulk'?Math.round(maintenance+Math.min(.05*maintenance,150)):goal==='cut'&&cutEligible(estimate,maintenance,confirmed)?Math.round(maintenance-Math.min(.05*maintenance,150)):null
  if(!validCalorieTarget(calorieTarget,estimate,maintenance,confirmed))calorieTarget=null
  const protein=Math.min(160,Math.round(1.4*estimate.weightKg))
  return {calorieTarget,proteinTarget:validProteinTarget(protein,estimate)?protein:null}
}
export function asOf(events,date) {
  return events.filter(e=>e.effectiveDate<=date).sort((a,b)=>b.effectiveDate.localeCompare(a.effectiveDate)||new Date(b.acceptedAt)-new Date(a.acceptedAt)||b.revision-a.revision)[0]??null
}

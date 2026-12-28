import {ApiError,forbidden,notFound} from '../lib/errors.js'
import {localDate,validDate,addDays} from '../lib/time.js'
import {capabilitiesFor} from './capabilities.js'
import {objectId} from '../lib/validation.js'
export const invalid=message=>new ApiError(400,'VALIDATION_ERROR',message)
export const assertTracking=user=>{if(!capabilitiesFor(user).nutrition)throw forbidden()}
export const assertId=id=>{if(!objectId.safeParse(id).success)throw notFound()}
export function recordingDate(user,date){
  const today=localDate(user.timeZone)
  if(!validDate(date)||date>today)throw invalid('Enter a valid date, not in the future.')
  return date
}
export function rangeFilter(user,range){
  const ranges={'7d':7,'30d':30,'90d':90,'1y':365}
  if(range===null||range===undefined||range==='all')return {}
  if(!Object.hasOwn(ranges,range))throw invalid('Invalid date range.')
  const today=localDate(user.timeZone)
  return {logDate:{$gte:addDays(today,-ranges[range]+1),$lte:today}}
}
export function recordedTotals(entries){
  if(!entries.length)return null
  return {calories:entries.reduce((sum,e)=>sum+e.calories,0),proteinGrams:entries.reduce((sum,e)=>sum+Math.round(e.proteinGrams*10),0)/10}
}

import {it,expect} from 'vitest'
import {recordedTotals,recordingDate,rangeFilter,assertTracking} from '../../src/domain/tracking.js'
import {nutritionEntryInput,nutritionEntryEditInput,nutritionTemplateInput,nutritionTemplateLogInput,weightInput,weightReplaceInput} from '../../src/lib/validation.js'
const user={timeZone:'Asia/Bangkok',status:'active',age:27,capabilityBand:'adult',suitability:'eligible'}
const id='0123456789abcdef01234567'
it('N01: explicit zero is recorded, empty totals unknown, protein tenths sum exactly',()=>{
  expect(recordedTotals([])).toBeNull()
  expect(recordedTotals([{calories:0,proteinGrams:0}])).toEqual({calories:0,proteinGrams:0})
  expect(recordedTotals([{calories:100,proteinGrams:.1},{calories:200,proteinGrams:.2}])).toEqual({calories:300,proteinGrams:.3})
})
it('N01/N02: rejects coercion, excess precision and forbidden request fields',()=>{
  const base={logDate:'2026-01-01',foodName:'Example',calories:0,proteinGrams:0,notes:''}
  expect(nutritionEntryInput.safeParse(base).success).toBe(true)
  for(const patch of [{calories:'0'},{calories:-1},{calories:1.5},{proteinGrams:.12},{foodName:' '},{ownerId:id}])expect(nutritionEntryInput.safeParse({...base,...patch}).success).toBe(false)
  expect(nutritionEntryEditInput.safeParse({}).success).toBe(false)
  expect(nutritionTemplateInput.safeParse({fromEntryId:id}).success).toBe(true)
  expect(nutritionTemplateInput.safeParse({fromEntryId:id,name:'Forged'}).success).toBe(false)
  expect(nutritionTemplateLogInput.safeParse({date:'2026-01-01',foodName:'Edited snapshot',calories:100}).success).toBe(true)
})
it('B01/P06: validated local date, strict canonical weight and confirmed replacement identity',()=>{
  expect(recordingDate(user,'2024-02-29')).toBe('2024-02-29')
  for(const date of ['2024-02-30','9999-01-01','2026-1-01','bad'])expect(()=>recordingDate(user,date)).toThrow()
  expect(rangeFilter(user,'all')).toEqual({})
  expect(()=>rangeFilter(user,'invalid')).toThrow()
  expect(weightInput.safeParse({logDate:'2026-01-01',weightKg:75.123}).success).toBe(true)
  expect(weightInput.safeParse({logDate:'2026-01-01',weightKg:75.1234}).success).toBe(false)
  expect(weightInput.safeParse({logDate:'2026-01-01',weightKg:'75'}).success).toBe(false)
  const body={existingId:id,expectedVersion:1,weightKg:75,note:'',confirmation:true}
  expect(weightReplaceInput.safeParse(body).success).toBe(true)
  expect(weightReplaceInput.safeParse({...body,confirmation:false}).success).toBe(false)
  expect(weightReplaceInput.safeParse({...body,sourceId:id}).success).toBe(false)
})
it('N05: restricted capabilities refuse tracking',()=>{
  expect(()=>assertTracking(user)).not.toThrow()
  for(const patch of [{age:17,capabilityBand:'minor'},{suitability:'declined'},{suitability:'unknown'},{status:'disabled'}])expect(()=>assertTracking({...user,...patch})).toThrow()
})

import {describe,it,expect} from 'vitest'
import {maintenanceEstimate,suggestions,validCalorieTarget,validProteinTarget,asOf} from '../../src/domain/fitness.js'
import {normalizeName,structureSignature,planSignature,cycleState} from '../../src/domain/workout-plan.js'
import {planInput,exerciseInput} from '../../src/lib/validation.js'
const user={status:'active',capabilityBand:'adult',age:30,suitability:'eligible'}
const profile={heightCm:175,sexParameter:'male',activityLevel:'moderate'},weight={weightKg:75}
describe('profile calculations and safety gates',()=>{
  it('uses unrounded intermediate and the requested synthetic reference',()=>{
    expect(maintenanceEstimate(user,profile,weight)).toMatchObject({bmr:1699,maintenance:2633})
  })
  it('suppresses minors, decline, missing parameter and lower-target suggestions without full gates',()=>{
    expect(maintenanceEstimate({...user,age:17,capabilityBand:'minor'},profile,weight)).toBeNull()
    expect(maintenanceEstimate({...user,suitability:'declined'},profile,weight)).toBeNull()
    expect(maintenanceEstimate(user,{...profile,sexParameter:null},weight)).toBeNull()
    const estimate=maintenanceEstimate(user,profile,weight)
    expect(suggestions(estimate,estimate.maintenance,'cut',true).calorieTarget).toBeNull()
    expect(validCalorieTarget(1000,estimate,estimate.maintenance,true)).toBe(false)
    expect(validProteinTarget(999,estimate)).toBe(false)
    expect(suggestions(null,2500,'maintain')).toEqual({calorieTarget:null,proteinTarget:null})
  })
  it('effective history is null before first entry; newest same-day revision wins',()=>{
    const events=[{effectiveDate:'2026-12-20',acceptedAt:'2026-12-20T10:00:00Z',revision:1,value:1},{effectiveDate:'2026-12-20',acceptedAt:'2026-12-20T12:00:00Z',revision:2,value:2}]
    expect(asOf(events,'2026-12-19')).toBeNull()
    expect(asOf(events,'2026-12-20').value).toBe(2)
  })
})
describe('gym structure rules',()=>{
  const days=[{dayId:'d1',name:'Day 1',exercises:[{slotId:'s1',exerciseId:'e1',targetSets:2,targetReps:null,targetLoadKg:42.5,notes:''}]},{dayId:'d2',name:'Day 2',exercises:[{slotId:'s2',exerciseId:'e1',targetSets:3,targetReps:8,targetLoadKg:35,notes:''}]}]
  it('target/name edits affect revision but not structure; day reorder changes structure',()=>{
    const changed=structuredClone(days);changed[0].exercises[0].targetLoadKg=40;changed[0].name='Push'
    expect(structureSignature(days)).toBe(structureSignature(changed))
    expect(planSignature(days)).not.toBe(planSignature(changed))
    expect(structureSignature([...days].reverse())).not.toBe(structureSignature(days))
  })
  it('suggests first incomplete day and preserves independent day IDs',()=>{
    expect(cycleState({days,cycleNumber:1},{completedDayIds:['d2']})).toEqual({cycleNumber:1,completedDayIds:['d2'],suggestedDayId:'d1'})
    expect(normalizeName(' Ｇym ')).toBe('gym')
  })
  it('enforces one to seven days, unique exercise IDs, correct convention and null targets',()=>{
    const slot={exerciseId:'0123456789abcdef01234567',targetSets:null,targetReps:null,targetLoadKg:null,notes:''}
    expect(planInput.safeParse({days:[{name:'Day 1',exercises:[slot]}]}).success).toBe(true)
    expect(planInput.safeParse({days:[]}).success).toBe(false)
    expect(planInput.safeParse({days:[{name:'Day 1',exercises:[slot,slot]}]}).success).toBe(false)
    expect(exerciseInput.safeParse({displayName:'Pull up',type:'bodyweight',loadConvention:'barbell_total'}).success).toBe(false)
  })
})

import {describe,it,expect} from 'vitest'
import {progressionStatus,validCompletedResults,prefillSets,cycleCompletion} from '../../src/domain/workout-record.js'
import {draftEditInput} from '../../src/lib/validation.js'
import {workoutDateFilter} from '../../src/services/workouts.js'
const targetSnapshot={targetSets:2,targetReps:8,targetLoadKg:60}
const result=(type,sets,extra={})=>({type,slotId:'slot',targetSnapshot,sets,notes:'',...extra})
describe('Workout records',()=>{
  it('compares only the first target set count, does not count failed attempts, and never auto-updates',()=>{
    const good=[{reps:8,loadKg:60},{reps:10,loadKg:65},{reps:0,loadKg:0}]
    expect(progressionStatus(result('weighted',good))).toBe('READY_TO_PROGRESS')
    expect(progressionStatus(result('weighted',[good[2],good[1],good[0]]))).toBe('MAINTAIN')
    expect(progressionStatus(result('weighted',good.slice(0,1)))).toBe('MAINTAIN')
    expect(progressionStatus(result('weighted',[],{notes:'Skipped'}))).toBe('NOT_APPLICABLE')
    expect(progressionStatus(result('weighted',good,{slotId:null}))).toBe('NOT_APPLICABLE')
  })
  it('uses lower assistance and bodyweight reps-only',()=>{
    expect(progressionStatus(result('assisted',[{reps:8,loadKg:50},{reps:8,loadKg:60}]))).toBe('READY_TO_PROGRESS')
    expect(progressionStatus(result('assisted',[{reps:8,loadKg:70},{reps:8,loadKg:60}]))).toBe('MAINTAIN')
    expect(progressionStatus(result('bodyweight',[{reps:8,loadKg:null},{reps:9,loadKg:null}],{targetSnapshot:{...targetSnapshot,targetLoadKg:null}}))).toBe('READY_TO_PROGRESS')
  })
  it('preserves nulls and previous performed row count',()=>{
    expect(prefillSets(targetSnapshot,null,'weighted')).toEqual([{setNumber:1,reps:8,loadKg:60},{setNumber:2,reps:8,loadKg:60}])
    expect(prefillSets({targetSets:1,targetReps:null,targetLoadKg:null},null,'weighted')).toEqual([{setNumber:1,reps:null,loadKg:null}])
    expect(prefillSets(targetSnapshot,{sets:[{reps:4,loadKg:75}]},'weighted')).toEqual([{setNumber:1,reps:4,loadKg:75}])
    expect(prefillSets({...targetSnapshot,targetSets:null},null,'bodyweight')).toEqual([])
  })
  it('requires actual valid results or explicit exercise notes, retains zero-rep attempts',()=>{
    expect(validCompletedResults([result('weighted',[])])).toBe(false)
    expect(validCompletedResults([result('weighted',[],{notes:'Technique practice'})])).toBe(true)
    expect(validCompletedResults([result('weighted',[{reps:0,loadKg:0}])])).toBe(true)
    expect(validCompletedResults([result('weighted',[{reps:null,loadKg:0}])])).toBe(false)
    expect(validCompletedResults([result('bodyweight',[{reps:8,loadKg:5}])])).toBe(false)
    expect(validCompletedResults([result('weighted',[{reps:1,loadKg:1001}])])).toBe(false)
  })
  it('counts distinct required days only and ignores repeats',()=>{
    expect(cycleCompletion(['a','b','c'],['c'],'a')).toEqual({completedDayIds:['a','c'],complete:false})
    expect(cycleCompletion(['a','b','c'],['a','c'],'a').complete).toBe(false)
    expect(cycleCompletion(['a','b','c'],['a','c'],'b').complete).toBe(true)
  })
  it('rejects forged snapshots, duplicate exercises, and numeric coercion',()=>{
    const id='0123456789abcdef01234567',row={exerciseId:id,slotId:null,sets:[{reps:null,loadKg:null}],notes:''}
    const body={draftId:id,completionDate:'2026-01-01',exercises:[row],notes:''}
    expect(draftEditInput.safeParse(body).success).toBe(true)
    expect(draftEditInput.safeParse({...body,exercises:[row,row]}).success).toBe(false)
    expect(draftEditInput.safeParse({...body,exercises:[{...row,targetSnapshot:{}}]}).success).toBe(false)
    expect(draftEditInput.safeParse({...body,exercises:[{...row,sets:[{reps:'8',loadKg:5}]}]}).success).toBe(false)
    expect(workoutDateFilter({timeZone:'UTC'},'all')).toEqual({})
    expect(()=>workoutDateFilter({timeZone:'UTC'},'bad')).toThrow()
  })
})

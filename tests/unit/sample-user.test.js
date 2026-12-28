import {describe,it,expect} from 'vitest'
import {generateSamplePlans} from '../../scripts/sample/plans.js'
import {sampleScope} from '../../scripts/sample/guard.js'
import {expectedFixedDays} from '../helpers/sample-spec.js'
const seeds={gym2:123,gym3:456}
const config={APP_ENV:'test',MONGODB_DB:'yesgym_test',MAINTENANCE_MODE:false,MONGODB_URI:'mongodb://localhost:27018/yesgym_test?replicaSet=test'}
const options={environment:'test',host:'localhost:27018',emailAddress:'Sample@example.test'}
describe('Sample user fixed and generated plans',()=>{
  it('SU-04–09: matches every fixed position, target, convention and note from the normative markdown',()=>{
    const generated=generateSamplePlans(seeds)
    const fixed=generated.gyms[0].days
    expect(fixed).toEqual(expectedFixedDays())
    expect(fixed.map(d=>d.exercises.length)).toEqual([10,9,10])
    const all=fixed.flatMap(d=>d.exercises)
    expect(new Set(all.map(e=>e.displayName)).size).toBe(28)
    expect(all.filter(e=>e.notes.startsWith('Until failure'))).toHaveLength(4)
    expect(all.filter(e=>e.notes.startsWith('Until failure')).every(e=>e.targetSets===2&&e.targetReps===null)).toBe(true)
    expect(all.filter(e=>e.displayName==='Shoulder warm up').every(e=>e.targetSets===null&&e.targetReps===null&&e.targetLoadKg===null)).toBe(true)
  })
  it('SU-11: reproduces independent per-gym plans, picks without replacement and leaves Gym 1 unchanged',()=>{
    const a=generateSamplePlans(seeds),b=generateSamplePlans({gym2:789,gym3:456}),c=generateSamplePlans({gym2:123,gym3:999})
    expect(generateSamplePlans(seeds)).toEqual(a)
    expect(a.gyms[0]).toEqual(b.gyms[0]);expect(a.gyms[0]).toEqual(c.gyms[0])
    expect(a.gyms[1]).not.toEqual(b.gyms[1]);expect(a.gyms[2]).toEqual(b.gyms[2])
    expect(a.gyms[1]).toEqual(c.gyms[1]);expect(a.gyms[2]).not.toEqual(c.gyms[2])
    const bases=new Map(expectedFixedDays().flatMap(d=>d.exercises).map(e=>[e.displayName,e]))
    for(const [i,gym] of a.gyms.slice(1).entries()){
      expect(gym.days).toHaveLength(i===0?4:2)
      const rows=gym.days.flatMap(d=>{expect(d.exercises).toHaveLength(4);return d.exercises})
      expect(new Set(rows.map(e=>e.displayName)).size).toBe(rows.length)
      expect(rows[0]).toMatchObject({displayName:'Incline bench press',targetSets:i===0?2:3,targetReps:i===0?10:8,targetLoadKg:i===0?35:40})
      for(const row of rows.slice(1)){
        const base=bases.get(row.displayName)
        expect(base.targetLoadKg).not.toBeNull()
        expect(row.type).toBe(base.type);expect(row.loadConvention).toBe(base.loadConvention)
        expect([2,3]).toContain(row.targetSets);expect([8,10,12]).toContain(row.targetReps)
        expect([base.targetLoadKg,Math.round(base.targetLoadKg*.8*10)/10]).toContain(row.targetLoadKg)
        expect(row.notes).toBe('')
      }
    }
  })
  it('SU-16: refuses production, development, missing test designation, wrong host/db and maintenance mode before connection',()=>{
    expect(sampleScope(config,options).emailNormalized).toBe('sample@example.test')
    for(const patch of [{APP_ENV:'production'},{APP_ENV:'dev'},{MONGODB_DB:'yesgym_prod'},{MONGODB_URI:'mongodb://localhost:27018/yesgym_prod'},{MONGODB_URI:'mongodb://localhost:27018/'},{MAINTENANCE_MODE:true}])expect(()=>sampleScope({...config,...patch},options)).toThrow()
    for(const patch of [{environment:'production'},{environment:undefined},{host:'unrelated.example.test'},{host:undefined},{emailAddress:undefined}])expect(()=>sampleScope(config,{...options,...patch})).toThrow()
  })
})

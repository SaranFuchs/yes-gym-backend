import {readFileSync} from 'node:fs'
// Independent oracle reads the normative requirement table, not the seed rows.
export function expectedFixedDays(){
  const doc=readFileSync(new URL('../../docs/spec-v1.1/SAMPLE_USER.md',import.meta.url),'utf8')
  const conventions={Bar:'barbell_total',Pair:'dumbbell_pair',Machine:'machine_display',Plates:'external_total',Unmeasured:'none'}
  const days=[]
  let active=null
  for(const line of doc.split('\n')){
    const title=line.match(/^### Day ([123])$/)
    if(title){active={name:'Day '+title[1],exercises:[]};days.push(active);continue}
    if(line.startsWith('#'))active=null
    if(!active||!line.startsWith('|')||line.startsWith('| Exercise')||line.startsWith('|---'))continue
    const [displayName,sets,reps,kg,equipment,notes]=line.split('|').slice(1,-1).map(s=>s.trim())
    const numeric=s=>s===''?null:Number(s)
    active.exercises.push({displayName,type:equipment==='Unmeasured'?'bodyweight':'weighted',loadConvention:conventions[equipment],targetSets:numeric(sets),targetReps:numeric(reps),targetLoadKg:numeric(kg),notes})
  }
  return days
}

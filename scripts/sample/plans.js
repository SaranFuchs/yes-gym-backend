// Exact source: docs/spec-v1.1/SAMPLE_USER.md §2. Values are synthetic fixture data.
const conventions={Bar:'barbell_total',Pair:'dumbbell_pair',Machine:'machine_display',Plates:'external_total',Unmeasured:'none'}
const fixedRows=[
  [
    ['Shoulder warm up',null,null,null,'Unmeasured','Warm-up'],
    ['Incline bench press',3,12,42.5,'Bar',''],
    ['Incline DB press',3,12,15,'Pair','Maybe increase; alternative to bench press if taken'],
    ['Chest flies',3,12,36,'Machine','+1 increment; maybe increase'],
    ['Mid cable chest flies',3,12,7.9,'Machine','Alternative to chest flies'],
    ['High to low cable fly',3,12,14.7,'Machine',''],
    ['Lateral raises',3,12,8,'Pair',''],
    ['Seated biceps curl',3,12,8,'Pair',''],
    ['Seated hammer curl',3,12,8,'Pair',''],
    ['Cable lateral raises',2,null,9,'Machine','Until failure; increase'],
  ],
  [
    ['Squat',2,12,52.5,'Bar','Increase'],
    ['Leg curl',3,12,29,'Machine','+1 increment; increase'],
    ['Leg extension',3,12,50,'Machine','Increase'],
    ['Leg press upstairs',3,12,80,'Machine','Alternative to squat or leg press'],
    ['Leg press',3,12,30,'Plates','Alternative to squat'],
    ['Hip adduction',3,12,50,'Machine','Increase'],
    ['Hip abduction',3,12,50,'Machine','+1 increment'],
    ['Back extension',3,12,50,'Machine','Increase'],
    ['Calves raises',2,null,86,'Machine','Until failure; increase'],
  ],
  [
    ['Shoulder warm up',null,null,null,'Unmeasured','Warm-up'],
    ['Lat pulldown',2,null,52,'Machine','Until failure; increase'],
    ['Cable row',3,12,39,'Machine','+2 increments; increase'],
    ['Shoulder press',3,12,17.5,'Pair',''],
    ['Rear delt flies',3,12,36,'Machine','+1 increment; increase'],
    ['Tricep pushdown',3,12,45,'Machine',''],
    ['Tricep extension single arm',3,12,14,'Machine','Increase'],
    ['Abs crunch',3,12,50,'Machine',''],
    ['Face pull',3,12,18,'Machine','Alternative to rear delt flies'],
    ['Chest supported row',2,null,43,'Machine','Until failure'],
  ],
]
const mapRow=([displayName,targetSets,targetReps,targetLoadKg,equipment,notes])=>({displayName,type:equipment==='Unmeasured'?'bodyweight':'weighted',loadConvention:conventions[equipment],targetSets,targetReps,targetLoadKg,notes})
export const generatorVersion='yesgym-sample-1.1'
function random(seed){
  if(!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw new Error('Invalid sample seed.')
  let n=seed>>>0
  return ()=>{
    n=(n+0x6D2B79F5)>>>0
    let t=Math.imul(n^(n>>>15),n|1)
    t^=t+Math.imul(t^(t>>>7),t|61)
    return ((t^(t>>>14))>>>0)/4294967296
  }
}
function randomGym(name,dayCount,seed,library,benchSets,benchReps,benchLoad){
  const next=random(seed),bench=library.find(e=>e.displayName==='Incline bench press')
  const pool=library.filter(e=>e.targetLoadKg!==null&&e.displayName!==bench.displayName)
  for(let i=pool.length-1;i>0;i--){const j=Math.floor(next()*(i+1));[pool[i],pool[j]]=[pool[j],pool[i]]}
  const rows=[{...bench,targetSets:benchSets,targetReps:benchReps,targetLoadKg:benchLoad,notes:''},...pool.slice(0,dayCount*4-1).map(e=>({
    ...e,targetSets:next()<.5?2:3,targetReps:[8,10,12][Math.floor(next()*3)],targetLoadKg:next()<.5?e.targetLoadKg:Math.round(e.targetLoadKg*.8*10)/10,notes:'',
  }))]
  return {name,days:Array.from({length:dayCount},(_,i)=>({name:'Day '+(i+1),exercises:rows.slice(i*4,(i+1)*4)}))}
}
export function generateSamplePlans(seeds){
  if(!seeds||!Number.isInteger(seeds.gym2)||!Number.isInteger(seeds.gym3))throw new Error('Two independent seeds are required.')
  const gym1={name:'Gym 1',days:fixedRows.map((day,i)=>({name:'Day '+(i+1),exercises:day.map(mapRow)}))}
  const library=[...new Map(gym1.days.flatMap(d=>d.exercises).map(e=>[e.displayName,e])).values()]
  return {version:generatorVersion,seeds:{gym2:seeds.gym2,gym3:seeds.gym3},gyms:[
    gym1,randomGym('Gym 2',4,seeds.gym2,library,2,10,35),randomGym('Gym 3',2,seeds.gym3,library,3,8,40),
  ]}
}

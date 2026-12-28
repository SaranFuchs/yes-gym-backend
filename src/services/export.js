import {Gym,WorkoutSession,Bodyweight,NutritionEntry,TargetEvent} from '../models/index.js'
import {transaction} from '../lib/db.js'
import {capabilitiesFor} from '../domain/capabilities.js'
import {csvArchive} from '../domain/csv-zip.js'
import {progressionStatus} from '../domain/workout-record.js'
import {targetTimeline} from '../domain/progress.js'
import {dailyTotals,historicalEvents} from './progress.js'
import {localDate} from '../lib/time.js'

const workoutHeaders={
  'workouts.csv':'gym_id,gym_name,gym_status,session_id,completed_date,time_zone,day_id,day_number,day_name,plan_revision,structure_version,cycle_number,created_at,updated_at',
  'workout_exercises.csv':'gym_id,session_id,exercise_id,slot_id,exercise_name_snapshot,type,load_convention,target_sets,target_reps,target_load_kg,result_notes,progression_status',
  'workout_sets.csv':'gym_id,session_id,exercise_id,set_number,reps,load_kg',
}
const trackingHeaders={
  'nutrition_entries.csv':'entry_id,log_date,time_zone,food_name,calories_kcal,protein_g,notes,created_at,updated_at',
  'nutrition_days.csv':'log_date,complete,total_calories_kcal,total_protein_g,effective_calorie_target_kcal,effective_protein_target_g,effective_maintenance_kcal',
  'nutrition_targets.csv':'kind,effective_date,value,source,accepted_at,revision,formula_version',
  'bodyweight.csv':'measurement_id,log_date,time_zone,weight_kg,notes,created_at,updated_at',
}
async function each(query,fn){
  const cursor=query.lean().cursor({batchSize:200})
  try{for await(const row of cursor)fn(row)}finally{await cursor.close()}
}
export async function exportData(auth){
  const {user}=auth,ownerId=user._id,adult=capabilitiesFor(user).adultProgression
  const zip=await transaction(async session=>{
    const archive=csvArchive({...workoutHeaders,...(adult?trackingHeaders:{})})
    const {append}=archive
    const gyms=await Gym.find({ownerId,status:{$in:['active','archived']}}).select('name status').session(session).lean()
    // Stream bounded batches across each authorized gym; never include drafts.
    for(const gym of gyms){
      const g=String(gym._id)
      await each(WorkoutSession.find({ownerId,gymId:gym._id}).sort({completionDate:1,createdAt:1,_id:1}).session(session),row=>{
        const id=String(row._id)
        append('workouts.csv',[g,gym.name,gym.status,id,row.completionDate,row.zone,row.dayId,row.dayNumber,row.dayName,row.planRevision,row.structureVersion,row.cycleNumber,row.createdAt,row.updatedAt])
        for(const e of row.exercises){
          const t=e.targetSnapshot
          append('workout_exercises.csv',[g,id,e.exerciseId,e.slotId,e.exerciseName,e.type,e.loadConvention,t.targetSets,t.targetReps,t.targetLoadKg,e.notes,adult?progressionStatus(e):null])
          for(const s of e.sets)append('workout_sets.csv',[g,id,e.exerciseId,s.setNumber,s.reps,s.loadKg])
        }
      })
    }
    if(adult){
      await each(NutritionEntry.find({ownerId}).sort({logDate:1,createdAt:1,_id:1}).session(session),d=>append('nutrition_entries.csv',[d._id,d.logDate,d.zone,d.foodName,d.calories,d.proteinGrams,d.notes,d.createdAt,d.updatedAt]))
      await each(TargetEvent.find({ownerId}).sort({effectiveDate:1,acceptedAt:1,revision:1,_id:1}).session(session),e=>append('nutrition_targets.csv',[e.kind,e.effectiveDate,e.value,e.source,e.acceptedAt,e.revision,e.calculationSnapshot?.formulaVersion]))
      await each(Bodyweight.find({ownerId}).sort({logDate:1}).session(session),w=>append('bodyweight.csv',[w._id,w.logDate,w.zone,w.weightKg,w.note,w.createdAt,w.updatedAt]))
      const events=await historicalEvents(ownerId,null,session),targets=targetTimeline(events)
      for(const d of await dailyTotals(ownerId,null,null,session)){
        const t=targets(d.logDate)
        append('nutrition_days.csv',[d.logDate,d.complete,d.calories,d.proteinGrams,t.calories,t.protein,t.maintenance])
      }
    }
    return archive.finish()
  })
  let index=0
  const stream=new ReadableStream({pull(controller){
    if(index>=zip.chunks.length)controller.close()
    else controller.enqueue(zip.chunks[index++])
  }})
  return new Response(stream,{headers:{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="yes-gym-data-'+localDate(user.timeZone)+'.zip"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'}})
}

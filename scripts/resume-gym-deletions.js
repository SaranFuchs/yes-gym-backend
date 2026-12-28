import mongoose from 'mongoose'
import {ownerConfig,runOwner} from './owner-config.js'
import {connectDatabase} from '../src/lib/db.js'
import {GymDeletion} from '../src/models/index.js'
import {resumeGymDeletion} from '../src/services/gym-deletions.js'

await runOwner(async()=>{
  const {config}=await ownerConfig({mutation:true})
  await connectDatabase(config)
  let count=0
  try{
    const cursor=GymDeletion.find({status:{$in:['deleting','retrying']}}).select('_id ownerId gymId').lean().cursor()
    for await(const operation of cursor){
      let result
      do{result=await resumeGymDeletion(operation.ownerId,operation.gymId,operation._id,20)}while(!result.deleted)
      count++
    }
    console.log('Completed '+count+' previously confirmed gym deletion operations.')
  }finally{await mongoose.disconnect()}
})

// Imported only by the test database initializer, owner fixture CLI and test suite.
import mongoose from 'mongoose'
const {Schema}=mongoose
const schema=new Schema({
  emailNormalized:{type:String,required:true,immutable:true},
  ownerId:{type:Schema.Types.ObjectId,required:true,immutable:true},
  definition:{type:Schema.Types.Mixed,required:true,immutable:true},
  operationVersion:{type:Number,required:true,default:1},
},{collection:'sampleUserFixtures',strict:'throw',timestamps:true,autoIndex:false,autoCreate:false})
schema.index({emailNormalized:1},{unique:true})
schema.index({ownerId:1},{unique:true})
export const SampleFixture=mongoose.models.SampleFixture||mongoose.model('SampleFixture',schema)

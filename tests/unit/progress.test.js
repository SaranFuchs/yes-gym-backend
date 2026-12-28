import {describe,it,expect} from 'vitest'
import {progressRange,graphDates,bodyweightSeries,weightSummary,calorieSeries,calorieSummary,exerciseMetrics,exerciseAvailability,updateRecords} from '../../src/domain/progress.js'
import {csvCell,csvArchive} from '../../src/domain/csv-zip.js'
import {crc32} from 'node:zlib'

describe('historical graphs',()=>{
  it('includes prerange readings, gaps, counts and actual first/last values',()=>{
    const range=progressRange('7d','2026-12-28'),weights=[{logDate:'2026-12-17',weightKg:78},{logDate:'2026-12-23',weightKg:80},{logDate:'2026-12-25',weightKg:82}]
    const points=bodyweightSeries(graphDates(range,weights,[],[]),weights)
    expect(points[0]).toEqual({date:'2026-12-22',weightKg:null,rollingMeanKg:78,rollingCount:1})
    expect(points[1].rollingMeanKg).toBe(79)
    expect(points[2].weightKg).toBeNull()
    expect(points[3].rollingMeanKg).toBe(81)
    expect(weightSummary(points)).toEqual({first:{date:'2026-12-23',weightKg:80},last:{date:'2026-12-25',weightKg:82},changeKg:2})
    expect(weightSummary(points.slice(0,2)).changeKg).toBeNull()
    expect(bodyweightSeries(['2027-01-02'],weights)[0].rollingMeanKg).toBeNull()
    expect(()=>progressRange('weird','2026-12-28')).toThrow()
  })
  it('keeps partial and explicit zero distinct, steps and cleared targets historically',()=>{
    const dates=['2026-12-22','2026-12-23','2026-12-24','2026-12-25','2026-12-26']
    const points=calorieSeries(dates,[{logDate:dates[0],calories:0,complete:true},{logDate:dates[1],calories:100,complete:false},{logDate:dates[3],calories:2000,complete:true}],[{kind:'calories',effectiveDate:dates[1],value:2000},{kind:'calories',effectiveDate:dates[1],value:2100},{kind:'calories',effectiveDate:dates[3],value:null}])
    expect(points.map(p=>p.actualKcal)).toEqual([0,100,null,2000,null])
    expect(points.map(p=>p.targetKcal)).toEqual([null,2100,2100,null,null])
    expect(points[2].targetEffectiveDate).toBe(dates[1])
    expect(calorieSummary(points)).toEqual({completeDays:2,averageKcal:1000})
  })
  it('represents lengthy histories sparsely without filling gaps or losing rolling windows',()=>{
    const range=progressRange('all','2026-12-28','2005-01-01'),weights=[{logDate:'2005-01-01',weightKg:75},{logDate:'2026-12-28',weightKg:80}]
    const dates=graphDates(range,weights,[],[])
    expect(dates.length).toBeLessThan(20)
    expect(dates).toContain('2005-01-08')
    const points=bodyweightSeries(dates,weights)
    expect(points.find(p=>p.date==='2005-01-07').rollingCount).toBe(1)
    expect(points.find(p=>p.date==='2005-01-08').rollingMeanKg).toBeNull()
  })
})
describe('exercise progression',()=>{
  it('uses measured positive reps, paired volume, Epley bounds and one-rep actual load',()=>{
    const sets=[{reps:8,loadKg:20},{reps:12,loadKg:25},{reps:1,loadKg:30},{reps:0,loadKg:100},{reps:2,loadKg:null}]
    expect(exerciseMetrics({type:'weighted',loadConvention:'dumbbell_pair',sets},true)).toEqual({maxLoadKg:30,maxReps:12,minAssistanceKg:null,estimated1RMKg:30,volumeKgReps:980})
    expect(exerciseMetrics({type:'weighted',loadConvention:'external_total',sets:[{reps:10,loadKg:30}]},true).estimated1RMKg).toBe(40)
    expect(exerciseMetrics({type:'weighted',sets:[{reps:1,loadKg:0}]},true)).toMatchObject({maxLoadKg:0,estimated1RMKg:null,volumeKgReps:0})
    expect(exerciseMetrics({type:'weighted',sets:[{reps:0,loadKg:10}]},true).volumeKgReps).toBeNull()
  })
  it('never estimates assisted/bodyweight and omits adult-only metrics for minors',()=>{
    const sets=[{reps:2,loadKg:15},{reps:3,loadKg:10},{reps:0,loadKg:0}]
    expect(exerciseMetrics({type:'assisted',sets},true)).toMatchObject({minAssistanceKg:10,maxReps:3,estimated1RMKg:null,volumeKgReps:null})
    expect(exerciseMetrics({type:'bodyweight',sets:[{reps:12,loadKg:null}]},true)).toMatchObject({maxReps:12,maxLoadKg:null,estimated1RMKg:null})
    const neutral=exerciseMetrics({type:'weighted',sets},false)
    expect(neutral).not.toHaveProperty('estimated1RMKg');expect(neutral).not.toHaveProperty('volumeKgReps')
  })
  it('preserves earliest ties and minimizes assistance',()=>{
    const records={},availability=exerciseAvailability('assisted',true)
    for(const [sessionId,minAssistanceKg,maxReps] of [['first',20,5],['second',20,5],['third',10,4]])updateRecords(records,{sessionId,completionDate:'2026-12-28',minAssistanceKg,maxReps},availability)
    expect(records.minAssistanceKg.sessionId).toBe('third')
    expect(records.maxReps.sessionId).toBe('first')
  })
})
describe('private CSV ZIP',()=>{
  it('quotes UTF-8 and formula control text while preserving numeric meaning',()=>{
    expect(csvCell('=1+1')).toBe("'=1+1")
    expect(csvCell('  @SUM(1)')).toBe("'  @SUM(1)")
    expect(csvCell('\t123')).toBe("'\t123")
    expect(csvCell('-5')).toBe("'-5")
    expect(csvCell(-5)).toBe('-5')
    expect(csvCell('Thai ไทย,"quoted"\nnew')).toBe('"Thai ไทย,""quoted""\nnew"')
    expect(csvCell(null)).toBe('')
  })
  it('writes valid UTF8 ZIP local entries, checksums, central directory and byte limit',()=>{
    const archive=csvArchive({'data.csv':'name,value','empty.csv':'id'})
    archive.append('data.csv',['ไทย',3])
    const zip=archive.finish(),buffer=Buffer.concat(zip.chunks)
    expect(zip.length).toBe(buffer.length)
    expect(buffer.readUInt32LE(0)).toBe(0x04034b50)
    const n=buffer.readUInt16LE(26),size=buffer.readUInt32LE(18),data=buffer.subarray(30+n,30+n+size)
    expect(data.toString()).toBe('name,value\r\nไทย,3\r\n')
    expect(buffer.readUInt32LE(14)).toBe(crc32(data))
    expect(buffer.readUInt32LE(buffer.length-22)).toBe(0x06054b50)
    expect(buffer.readUInt16LE(buffer.length-12)).toBe(2)
    expect(buffer.readUInt32LE(buffer.readUInt32LE(buffer.length-6))).toBe(0x02014b50)
    expect(()=>csvArchive({'a.csv':'x'},5).append('a.csv',['too long'])).toThrow()
  })
})

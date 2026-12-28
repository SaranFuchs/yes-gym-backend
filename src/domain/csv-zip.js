import {crc32} from 'node:zlib'
import {ApiError} from '../lib/errors.js'
export function csvCell(value){
  if(value==null)return ''
  if(typeof value==='number'||typeof value==='boolean')return String(value)
  let s=value instanceof Date?value.toISOString():String(value)
  // Leading whitespace can conceal spreadsheet formula triggers.
  if(/^[=+\-@\t\r\n]|^\s+[=+\-@]/u.test(s))s="'"+s
  return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
export function csvRow(values){return values.map(csvCell).join(',')+'\r\n'}
export function csvArchive(headers,maxBytes=32*1024*1024){
  const entries=new Map();let bytes=0
  function append(name,values){
    const data=Buffer.from(csvRow(values)),entry=entries.get(name)
    bytes+=data.length
    if(bytes>maxBytes)throw new ApiError(413,'EXPORT_TOO_LARGE','This export exceeds the current download size limit. Contact the owner for a private data export.')
    entry.crc=crc32(data,entry.crc);entry.size+=data.length
    if(entry.used+data.length>entry.pending.length){entry.chunks.push(entry.pending.subarray(0,entry.used));entry.pending=Buffer.alloc(Math.max(65536,data.length));entry.used=0}
    data.copy(entry.pending,entry.used);entry.used+=data.length
  }
  for(const [name,header] of Object.entries(headers)){entries.set(name,{chunks:[],pending:Buffer.alloc(65536),used:0,size:0,crc:0});append(name,header.split(','))}
  function finish(){
    let offset=0,centralSize=0
    const chunks=[],central=[]
    for(const [name,e] of entries){
      const filename=Buffer.from(name),local=Buffer.alloc(30),dir=Buffer.alloc(46)
      local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(33,12)
      local.writeUInt32LE(e.crc,14);local.writeUInt32LE(e.size,18);local.writeUInt32LE(e.size,22);local.writeUInt16LE(filename.length,26)
      dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6);dir.writeUInt16LE(0x800,8);dir.writeUInt16LE(33,14)
      dir.writeUInt32LE(e.crc,16);dir.writeUInt32LE(e.size,20);dir.writeUInt32LE(e.size,24);dir.writeUInt16LE(filename.length,28);dir.writeUInt32LE(offset,42)
      chunks.push(local,filename);for(const chunk of e.chunks)chunks.push(chunk);chunks.push(e.pending.subarray(0,e.used));central.push(dir,filename)
      offset+=local.length+filename.length+e.size;centralSize+=dir.length+filename.length
    }
    const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.size,8);end.writeUInt16LE(entries.size,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16)
    return {chunks:[...chunks,...central,end],length:offset+centralSize+end.length}
  }
  return {append,finish}
}

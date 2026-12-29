import {crc32} from 'node:zlib'
import {signingIndex} from './archive.js'

// V3 的 ZIP 目录与可执行页布局。参考 OpenHarmony hapsigner 及 hapsigner-rs 0.2.0。
// 不展开 HAP 到磁盘，不调用包中任何代码。额外字段、描述符和压缩内容按原件保留。
const page=4096, maxTable=8*1024*1024
const bad=()=>{ throw Error('hap-format') }
const compat=()=>{ throw Error('layout-compat') }
const padding=(n,align)=>(align-n%align)%align
const rank=e=>e.method!==0?3:e.runnable?0:e.bitmap?1:2
const order=(a,b)=>rank(a)-rank(b)||Buffer.compare(a.key,b.key)
export async function readAt(f,pos,bytes){
  if(!Number.isSafeInteger(pos)||pos<0||!Number.isSafeInteger(bytes)||bytes<0||bytes>1024*1024)bad()
  const b=Buffer.allocUnsafe(bytes)
  for(let at=0;at<bytes;){
    const {bytesRead}=await f.read(b,at,bytes-at,pos+at)
    if(!bytesRead)bad()
    at+=bytesRead
  }
  return b
}

function pageEntry(data){
  const key=Buffer.from('.pages.info')
  const header=Buffer.alloc(30+key.length)
  header.writeUInt32LE(0x04034b50,0)
  header.writeUInt16LE(10,4)
  header.writeUInt16LE(0x800,6)
  header.writeUInt16LE(33,12) // ZIP 的最早可表示日期
  header.writeUInt32LE(crc32(data),14)
  header.writeUInt32LE(data.length,18)
  header.writeUInt32LE(data.length,22)
  header.writeUInt16LE(key.length,26)
  key.copy(header,30)
  const central=Buffer.alloc(46+key.length)
  central.writeUInt32LE(0x02014b50,0)
  central.writeUInt16LE(10,4)
  header.copy(central,6,4,28)
  key.copy(central,46)
  return {key,name:'.pages.info',method:0,bitmap:true,data,header,central,extraLength:0,packed:data.length,descriptor:0}
}

// 标记 ELF PT_LOAD 中带 PF_X 的文件区间。只读取受界限约束的程序头，不加载本机库。
async function elfPages(file,entry,add){
  if(entry.size<4)return
  const h=await readAt(file,entry.start,Math.min(64,entry.size))
  if(h.readUInt32LE(0)!==0x464c457f)return
  if(h[5]!==1||![1,2].includes(h[4]))compat()
  const wide=h[4]===2
  if(h.length<(wide?64:52))bad()
  const offset=wide?Number(h.readBigUInt64LE(32)):h.readUInt32LE(28)
  const stride=h.readUInt16LE(wide?54:42),count=h.readUInt16LE(wide?56:44)
  if(!Number.isSafeInteger(offset)||stride!==(wide?56:32)||count>4096||offset+count*stride>entry.size)bad()
  const table=await readAt(file,entry.start+offset,count*stride)
  for(let i=0;i<table.length;i+=stride){
    if(table.readUInt32LE(i)!==1||!(table.readUInt32LE(i+(wide?4:24))&1))continue
    const start=wide?Number(table.readBigUInt64LE(i+8)):table.readUInt32LE(i+4)
    const len=wide?Number(table.readBigUInt64LE(i+32)):table.readUInt32LE(i+16)
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(len)||start+len>entry.size)bad()
    if(len)add(entry.dataOffset+start,len,1)
  }
}
function layout(entries){
  let offset=0,resource=false,codeBytes=0,directoryLength=0
  for(const e of entries){
    const regular=rank(e)>=2
    const align=!resource?page:e.method===0?4:1
    e.localOffset=offset
    const extra=e.extra??(align===1?e.extraLength:Math.max(e.extraLength,e.cdExtra||0))
    const position=offset+e.header.length+extra
    const pad=padding(position,align)
    e.extra=extra+pad
    if(e.extra>65535)compat()
    e.outputExtra=align===1?e.cdExtra:e.extra
    directoryLength+=e.central.length-(e.cdExtra||0)+e.outputExtra
    if(directoryLength>maxTable)compat()
    e.dataOffset=position+pad
    if(regular&&!resource){resource=true;codeBytes=offset===0?0:e.dataOffset}
    offset=e.dataOffset+e.packed+e.descriptor
    if(!Number.isSafeInteger(offset)||offset>536870912+maxTable)compat()
  }
  return {entryBytes:offset,codeBytes}
}

async function bitmapFor(file,entries,codeBytes,signal){
  if(!codeBytes)return null
  const bits=Buffer.alloc(Math.ceil(codeBytes/65536)*8)
  let touched=false
  const mark=(offset,length,bit)=>{
    if(!length)return
    if(offset<0||offset+length>codeBytes)bad()
    for(let n=Math.floor(offset/page);n<Math.ceil((offset+length)/page);n++)bits[n>>>1]|=bit<<((n&1)*4)
    touched=true
  }
  for(const e of entries){
    signal.throwIfAborted()
    if(rank(e)!==0)break
    if(e.name.endsWith('.abc'))mark(e.dataOffset,e.size,2)
    else await elfPages(file,e,mark)
  }
  return touched?bits:null
}

export async function planZip(file,size,signal){
  const {entries,end}=await signingIndex(file,size)
  let extraSum=0,nativeCount=0
  for(const e of entries){
    signal.throwIfAborted()
    e.key=Buffer.from(e.name)
    if(e.name==='.pages.info'||/^hnp\/.*\.hnp$/i.test(e.name))compat()
    if(e.method===0&&e.size!==e.packed)bad()
    if(e.flags&~0x80e)compat()
    e.runnable=/\.(abc|an)$/i.test(e.name)||e.name.startsWith('libs/')
    e.native=!e.name.endsWith('/')&&(e.name.startsWith('libs/')||e.name.endsWith('.an'))
    if(e.native&&++nativeCount>1024)compat()
    e.cdExtra=e.central.readUInt16LE(30)
    if((extraSum+=e.extraLength)>maxTable)compat()
    e.descriptor=e.flags&8?16:0
    if(e.start+e.packed+e.descriptor!==e.limit)compat()
    if(e.descriptor){
      const d=await readAt(file,e.start+e.packed,16)
      if(d.readUInt32LE(0)!==0x08074b50||d.readUInt32LE(4)!==e.crc||
         d.readUInt32LE(8)!==e.packed||d.readUInt32LE(12)!==e.size)bad()
      e.descriptorData=d
    }
  }
  entries.sort(order)
  let {entryBytes,codeBytes}=layout(entries)
  const map=await bitmapFor(file,entries,codeBytes,signal)
  if(map){
    if(entries.length===32768)compat()
    entries.push(pageEntry(map))
    entries.sort(order)
    ;({entryBytes,codeBytes}=layout(entries))
  }
  const records=[]
  for(const e of entries){
    const nameEnd=46+e.key.length
    const oldEnd=nameEnd+(e.cdExtra||0)
    const central=Buffer.alloc(e.central.length-(e.cdExtra||0)+e.outputExtra)
    e.central.copy(central,0,0,oldEnd)
    e.central.copy(central,nameEnd+e.outputExtra,oldEnd)
    central.writeUInt16LE(e.outputExtra,30)
    central.writeUInt32LE(e.localOffset,42)
    records.push(central)
    e.header.writeUInt16LE(e.extra,28)
  }
  const directory=Buffer.concat(records)
  end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(entryBytes,16)
  return {entries,end,directory,entryBytes,codeBytes}
}

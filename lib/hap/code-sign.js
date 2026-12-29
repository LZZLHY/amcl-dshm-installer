import * as crypto from 'node:crypto'
import {verifyApplication} from './cms.js'

// OpenHarmony V3 的三个块依次为代码签名属性、调试 Profile、应用 CMS。
// 对齐及字段定义参照 hapsigner-rs 0.2.0，见 THIRD_PARTY_NOTICES.md。
const block=4096
const hash=crypto.hash?b=>crypto.hash('sha256',b,'buffer'):b=>crypto.createHash('sha256').update(b).digest()
const zero=n=>Buffer.alloc(n)
const cat=parts=>Buffer.concat(parts)
const gap=(n,m)=>(m-n%m)%m
function words(...numbers){
  const b=Buffer.alloc(numbers.length*4)
  for(let i=0;i<numbers.length;i++)b.writeUInt32LE(numbers[i],i*4)
  return b
}
function long(n){
  const b=zero(8);b.writeBigUInt64LE(BigInt(n));return b
}
function digestPrefix(marker,n){
  const prefix=zero(5);prefix[0]=marker;prefix.writeUInt32LE(n,1);return prefix
}

// 分块推进 fs-verity。文件数据不会在内存中拼成整包，保留的最大一层约为文件大小的 1/128。
export class Verity {
  constructor(length){
    if(!Number.isSafeInteger(length)||length<0||length>2147483648)throw Error('hap-large')
    this.length=length;this.offset=0;this.filled=0
    this.partial=zero(block)
    this.nodes=zero(Math.ceil(length/(128*block))*block)
  }
  page(data){
    hash(data).copy(this.nodes,this.filled)
    this.filled+=32
  }
  // 原生库与 HAP 对齐时，同一个 4 KiB 整页只散列一次。末尾不足一页时，
  // 两个文件分别补齐最后一页，不能让下一条 ZIP 记录进入原生库的摘要。
  pushAligned(data,inner){
    if(inner===this||!inner?.nodes||inner.offset+data.length>inner.length)throw Error('worker-input')
    if(this.offset%block||inner.offset%block){this.push(data);inner.push(data);return}
    const start=this.filled
    this.push(data)
    const bytes=this.filled-start
    if(bytes){
      this.nodes.copy(inner.nodes,inner.filled,start,this.filled)
      inner.filled+=bytes
      inner.offset+=bytes/32*block
    }
    const tail=data.length%block
    if(tail)inner.push(data.subarray(data.length-tail))
  }
  push(data){
    if(!this.nodes||this.offset+data.length>this.length)throw Error('worker-input')
    let at=0
    const prior=this.offset%block
    if(prior){
      at=Math.min(data.length,block-prior)
      data.copy(this.partial,prior,0,at)
      if(prior+at===block)this.page(this.partial)
    }
    for(;at+block<=data.length;at+=block)this.page(data.subarray(at,at+block))
    if(at<data.length)data.copy(this.partial,0,at)
    this.offset+=data.length
  }
  finish(treeOffset=0){
    if(this.offset!==this.length||!this.nodes)throw Error('worker-input')
    if(this.offset%block){
      this.partial.fill(0,this.offset%block)
      this.page(this.partial)
    }
    let nodes=this.nodes
    this.nodes=null
    const levels=[]
    if(this.length>block){
      if(treeOffset)levels.push(nodes)
      while(nodes.length>block){
        const parent=zero(Math.ceil(nodes.length/(128*block))*block)
        for(let i=0;i<nodes.length;i+=block)hash(nodes.subarray(i,i+block)).copy(parent,i/128)
        nodes=parent
        if(treeOffset)levels.unshift(nodes)
      }
    }
    const root=this.length>block?hash(nodes):this.length?nodes.subarray(0,32):zero(32)
    const descriptor=zero(256)
    descriptor.set([1,1,12])
    descriptor.writeBigUInt64LE(BigInt(this.length),8)
    root.copy(descriptor,16)
    if(treeOffset){
      descriptor.writeUInt32LE(1,112)
      descriptor.writeBigUInt64LE(BigInt(treeOffset),120)
    }
    const digest=cat([Buffer.from('FSVerity'),Buffer.from([1,0,32,0]),hash(descriptor)])
    return {root,tree:cat(levels),digest,length:this.length,treeOffset}
  }
}

// ZIP 主体、中央目录及回填前的 EOCD 分别分块。每段最后一块按真实长度计入。
export class ContentDigest {
  constructor(){
    this.parts=[]
    this.bytes=0
    this.buffer=Buffer.allocUnsafe(1048576)
  }
  push(input){
    for(let n=0;n<input.length;){
      const count=Math.min(this.buffer.length-this.bytes,input.length-n)
      input.copy(this.buffer,this.bytes,n,n+count);n+=count;this.bytes+=count
      if(this.bytes===this.buffer.length)this.finishPart()
    }
  }
  finishPart(){
    if(!this.bytes)return
    this.parts.push(crypto.createHash('sha256').update(digestPrefix(0xa5,this.bytes))
      .update(this.buffer.subarray(0,this.bytes)).digest())
    this.bytes=0
  }
  finish(directory,end,property,profile){
    this.finishPart()
    this.push(directory);this.finishPart()
    this.push(end);this.finishPart()
    const digest=crypto.createHash('sha256').update(digestPrefix(0x5a,this.parts.length))
    for(const p of this.parts)digest.update(p)
    return cat([words(2,1,40,0x201,32),digest.update(property).update(profile).digest()])
  }
}
function signInfo(verity,encode){
  const sig=encode(verity.digest,true)
  const pad=gap(sig.length,4)
  const inline=verity.treeOffset?1:0
  const head=cat([words(0,sig.length,inline),long(verity.length),zero(32),words(inline,60+sig.length+pad),sig,zero(pad)])
  if(!inline)return head
  return cat([head,words(1,80),long(verity.tree.length),long(verity.treeOffset),verity.root,zero(32)])
}
function nativeInfo(records,encode){
  const keys=[],infos=[],table=[]
  let nameOffset=12+16*records.length
  let infoOffset=nameOffset+records.reduce((sum,r)=>sum+r.key.length,0)
  const pad=gap(infoOffset,4)
  infoOffset+=pad
  for(const {key,verity} of records){
    const sig=signInfo(verity,encode)
    table.push(words(nameOffset,key.length,infoOffset,sig.length))
    keys.push(key);infos.push(sig)
    nameOffset+=key.length;infoOffset+=sig.length
    if(infoOffset>20*1024*1024)throw Error('hap-large')
  }
  return cat([words(0x0ed2e720,infoOffset,records.length),...table,...keys,zero(pad),...infos])
}
function codeProperty(offset,file,records,encode){
  const codeOffset=offset+48
  const pad=gap(codeOffset+68,block)
  const data=file.finish(codeOffset+68+pad)
  const fs=zero(64);fs.writeUInt32LE(0x1e3831ab,0);fs.set([1,1,12],4)
  const hap=cat([words(0xc1b5cc66),signInfo(data,encode)])
  const native=nativeInfo(records,encode)
  let at=68+pad+data.tree.length
  const table=[fs,hap,native].map((seg,i)=>{
    const entry=words(i+1,at,seg.length);at+=seg.length;return entry
  })
  const head=cat([long(0xe046c8c65389fccdn),words(1,at,3,records.length?3:1),zero(8)])
  return cat([words(0x30000001,at,codeOffset),head,...table,zero(pad),data.tree,fs,hap,native])
}
export async function signBlock(layout,content,file,native,identity){
  const {encode,leaf,profile}=identity
  const property=codeProperty(layout.entryBytes,file,native,encode)
  const data=content.finish(layout.directory,layout.end,property,profile)
  const cms=encode(data)
  await verifyApplication(cms,data,leaf)
  let at=36
  const headers=[property,profile,cms].map((value,i)=>{
    const entry=words([0x20000003,0x20000002,0x20000000][i],value.length,at)
    at+=value.length
    return entry
  })
  if(at+32>32*1024*1024)throw Error('hap-large')
  return cat([...headers,property,profile,cms,words(3),long(at+32),Buffer.from('<hap sign block>'),words(3)])
}

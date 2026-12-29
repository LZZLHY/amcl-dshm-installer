import {createHash,randomUUID} from 'node:crypto'
import {open,lstat,unlink,mkdir,rmdir,statfs} from 'node:fs/promises'
import {exclusiveCopy} from './output.js'
import {join,basename} from 'node:path'
import {createInflateRaw,crc32} from 'node:zlib'
import {Readable} from 'node:stream'
import {inspectHap,fileDigest,MAX_HAP} from './archive.js'
import {readAt,planZip} from './zip-layout.js'
import {ContentDigest,Verity,signBlock} from './code-sign.js'
import {signingIdentity,trialIssuer} from './cms.js'
import {sha} from '../p4/pki.js'
import {byteProgress} from '../link/progress.js'

// 常规单模块 HAP 在 DSHM 提供的 Node 运行时完成。只有不支持的归档结构或
// 多别名备份交给兼容引擎；证书、签名、文件完整性失败不能触发降级或重试。
const rootName='HAP-Lab'
const chunk=1024*1024
const requireInput=ok=>{if(!ok)throw Error('hap-changed')}
function inputPath(root,target){
  const name=target?.name
  if(typeof name!=='string'||basename(name)!==name||/[/\\:\0]/.test(name)||!name.toLowerCase().endsWith('.hap'))throw Error('hap-path')
  return join(root,name)
}
async function indexOf(root,target,signal){
  signal.throwIfAborted()
  const path=inputPath(root,target)
  const stat=await lstat(path)
  requireInput(stat.isFile()&&stat.size===target.bytes&&stat.size<=MAX_HAP)
  const file=await open(path,'r')
  try{
    const after=await file.stat()
    requireInput(after.isFile()&&after.dev===stat.dev&&after.ino===stat.ino&&after.size===stat.size&&after.mtimeMs===stat.mtimeMs)
    const layout=await planZip(file,after.size,signal)
    return {file,stat:after,layout,path,target}
  }catch(e){await file.close();throw e}
}
export async function directPreflight(base,targets,signal){
  if(!Array.isArray(targets)||!targets.length||targets.length>4)return false
  const root=join(base,rootName)
  try{
    if(!(await lstat(root)).isDirectory())throw Error('hap-path')
    for(const target of targets){
      const input=await indexOf(root,target,signal)
      try{
        // 在云端写入前检查本轮隔离目录可写和空间余量。文件系统不提供容量时仍检查可写。
        const v=await statfs(root).catch(()=>null)
        if(v&&v.bsize>0&&v.bavail>=0&&v.blocks>0&&v.bavail*v.bsize<2*target.bytes+12*chunk)throw Error('worker-space')
      }finally{await input.file.close()}
    }
    const path=join(root,'probe-'+randomUUID())
    await mkdir(path,{mode:0o700});await rmdir(path)
    signal.throwIfAborted()
    return true
  }catch(e){
    signal.throwIfAborted()
    if(e.message==='layout-compat')return false
    if(['EACCES','EPERM','EROFS'].includes(e.code))throw Error('workspace-permission')
    if(e.code==='ENOSPC')throw Error('worker-space')
    throw e
  }
}
async function* readChunks(file,entry,signal){
  for(let i=0;i<entry.packed;i+=chunk){
    signal.throwIfAborted()
    yield await readAt(file,entry.start+i,Math.min(chunk,entry.packed-i))
  }
}
async function nativeDeflated(file,entry,signal,write){
  const tree=new Verity(entry.size)
  // 解压校验和写入 HAP 共用同一批输入，原生库不重复读取。
  async function* packed(){
    for await(const data of readChunks(file,entry,signal)){await write(data);yield data}
  }
  const stream=Readable.from(packed(),{objectMode:false})
  const inflate=createInflateRaw({chunkSize:128*1024})
  stream.on('error',e=>inflate.destroy(e))
  let checksum=0
  try{
    for await(const bytes of stream.pipe(inflate)){
      signal.throwIfAborted()
      tree.push(bytes);checksum=crc32(bytes,checksum)
    }
    if(checksum!==entry.crc||inflate.bytesWritten!==entry.packed)throw Error('hap-crc')
    return tree.finish()
  }finally{stream.destroy();inflate.destroy()}
}
async function emitZip(input,out,identity,signal,report){
  const {file,layout}=input
  const {entries,codeBytes,entryBytes,directory,end}=layout
  const content=new ContentDigest(),fileTree=new Verity(codeBytes),native=[]
  const digest=createHash('sha256')
  const progress=byteProgress(report,'signing',entryBytes)
  let total=0
  async function write(buf,data=true,parallel=null){
    signal.throwIfAborted()
    if(data){
      if(parallel&&total+buf.length<=codeBytes)fileTree.pushAligned(buf,parallel)
      else{
        if(total<codeBytes)fileTree.push(buf.subarray(0,Math.min(codeBytes-total,buf.length)))
        if(parallel)parallel.push(buf)
      }
      content.push(buf)
    }
    digest.update(buf)
    for(let offset=0;offset<buf.length;){
      const {bytesWritten}=await out.write(buf,offset,buf.length-offset,total+offset)
      if(!bytesWritten)throw Error('worker-output')
      offset+=bytesWritten
    }
    total+=buf.length
    if(data)progress(total)
  }
  progress(0)
  for(const e of entries){
    signal.throwIfAborted()
    requireInput(total===e.localOffset)
    const hdr=Buffer.alloc(e.header.length+e.extra)
    e.header.copy(hdr)
    if(e.extraLength)(await readAt(file,e.offset+e.header.length,e.extraLength)).copy(hdr,e.header.length)
    await write(hdr)
    requireInput(total===e.dataOffset)
    if(e.bitmap){await write(e.data);continue}
    if(e.native&&e.method===8)native.push({key:e.key,verity:await nativeDeflated(file,e,signal,write)})
    else{
      const tree=e.native?new Verity(e.size):null
      let checksum=0
      for await(const buf of readChunks(file,e,signal)){
        if(e.method===0)checksum=crc32(buf,checksum)
        await write(buf,true,tree)
      }
      if(e.method===0&&checksum!==e.crc)throw Error('hap-crc')
      if(tree)native.push({key:e.key,verity:tree.finish()})
    }
    if(e.descriptor)await write(e.descriptorData)
  }
  requireInput(total===entryBytes)
  const block=await signBlock(layout,content,fileTree,native,identity)
  signal.throwIfAborted()
  const finalEnd=Buffer.from(end)
  finalEnd.writeUInt32LE(total+block.length,16)
  await write(block,false);await write(directory,false);await write(finalEnd,false)
  await out.sync()
  return {bytes:total,sha256:digest.digest('hex'),certificate:sha(identity.leaf.raw),profile:sha(identity.profile)}
}

// 绑定用户审核过的完整文件，原件和签名副本都在发布前复查。试签永不留下可安装的文件。
async function processOne(input,root,identity,trial,signal,report){
  const {target,stat,path}=input
  const metadata=await inspectHap(path)
  requireInput(metadata.sha256===target.sha256&&metadata.bundle===target.bundle&&metadata.code===target.code&&
    metadata.version===target.version&&metadata.module===target.module&&JSON.stringify(metadata.acl)===JSON.stringify(target.acl))
  const signing=trial?await trial(target):await signingIdentity(identity,target)
  const job=randomUUID(),dir=join(root,'job-'+job),file=join(dir,'signed.tmp')
  const name=target.bundle+'-'+job.slice(0,8)+'-signed.hap'
  const dest=join(root,trial?'trial-'+job+'.part':name)
  let owns=false,created=false,published=false,result
  signal.throwIfAborted()
  await mkdir(dir,{mode:0o700})
  try{
    const f=await open(file,'wx',0o600);owns=true
    try{result=await emitZip(input,f,signing,signal,report)}finally{await f.close()}
    const after=await input.file.stat()
    requireInput(after.size===stat.size&&after.mtimeMs===stat.mtimeMs&&after.ctimeMs===stat.ctimeMs)
    signal.throwIfAborted()
    if(await fileDigest(path)!==target.sha256)throw Error('hap-changed')
    const done=await lstat(file)
    if(!done.isFile()||done.size!==result.bytes)throw Error('worker-verify')
    signal.throwIfAborted()
    report('exporting')
    try{
      // 临时副本在复制过程中计算完整摘要，落盘后再独立回读目标文件。
      await exclusiveCopy(file,dest,signal,result.sha256);created=true
      const copied=await lstat(dest)
      if(!copied.isFile()||copied.size!==result.bytes||await fileDigest(dest)!==result.sha256)throw Error('hap-result')
    }catch(e){
      signal.throwIfAborted()
      if(['EPERM','EACCES','EROFS'].includes(e.code))throw Error('export-access')
      throw e
    }
    signal.throwIfAborted()
    report('export-verified',{method:'direct'})
    signal.throwIfAborted()
    if(!trial)result.output=name
    published=true
    return result
  }finally{
    if(created&&(!published||trial))await unlink(dest)
    if(owns)await unlink(file)
    await rmdir(dir)
  }
}
export async function directSign(base,targets,identity,signal,report=()=>{}){
  if(identity&&!identity.pkcs8)throw Error('layout-compat')
  if(!targets.length||targets.length>4||identity&&targets.length!==1)throw Error('hap-count')
  if(new Set(targets.map(t=>t.bundle)).size!==targets.length)throw Error('hap-repeat')
  const root=join(base,rootName)
  if(!(await lstat(root)).isDirectory())throw Error('hap-path')
  const inputs=[]
  try{
    for(const target of targets)inputs.push(await indexOf(root,target,signal))
    const trial=identity?null:await trialIssuer()
    const results=[]
    for(const input of inputs)results.push(await processOne(input,root,identity,trial,signal,report))
    return results
  }catch(e){
    signal.throwIfAborted()
    if(e.code==='ENOSPC')throw Error('worker-space')
    if(['EPERM','EACCES','EROFS'].includes(e.code))throw Error('workspace-permission')
    throw e
  }finally{
    await Promise.all(inputs.map(i=>i.file.close()))
  }
}

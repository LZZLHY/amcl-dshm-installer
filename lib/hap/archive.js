import { open, lstat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createInflateRaw, inflateRawSync, crc32 } from 'node:zlib'
import { TextDecoder } from 'node:util'
import { Readable } from 'node:stream'
import { describeApp } from './resources.js'
import { imageData } from './artwork.js'

export const MAX_HAP = 512 * 1024 * 1024
const MAX_META = 1024 * 1024
const decoder = new TextDecoder('utf-8',{fatal:true})
const fail = (code='hap-format') => { throw Error(code) }

// 随机读取有上限的元数据和选中的图标，绝不解包到磁盘或运行包内代码。
async function take(f,pos,length){
  if(!Number.isSafeInteger(pos)||pos<0||length<0||length>8*1024*1024)fail()
  const b=Buffer.alloc(length)
  for(let n=0;n<length;){
    const {bytesRead}=await f.read(b,n,length-n,pos+n)
    if(!bytesRead)fail()
    n+=bytesRead
  }
  return b
}

function parseJson(raw){
  const s=decoder.decode(raw)
  // 拒绝重复对象键（包括转义同名键），避免不同工具从同一清单读出不同身份。
  const stack=[]
  for(const token of s.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}[\]]/g)){
    const t=token[0]
    if(t==='{'||t==='['){stack.push(new Set());if(stack.length>80)fail()}
    else if(t==='}'||t===']')stack.pop()
    else if(t.endsWith(':')){
      const key=JSON.parse(t.slice(0,-1))
      const keys=stack.at(-1)
      if(!keys||keys.has(key))fail('hap-ambiguous')
      keys.add(key)
    }
  }
  return JSON.parse(s)
}

export async function fileDigest(path){
  const hash=createHash('sha256')
  const f=await open(path,'r')
  try{
    for await(const data of f.createReadStream({autoClose:false,highWaterMark:1024*1024}))hash.update(data)
    return hash.digest('hex')
  }finally{await f.close()}
}

async function readEntry(f,entry,max=MAX_META){
  const {offset,size,packed,method,name,crc}=entry
  if(size<=0||size>max||packed>Math.min(8*1024*1024,max*2))fail('hap-large')
  const local=await take(f,offset,30)
  const n=local.readUInt16LE(26),extra=local.readUInt16LE(28)
  if(local.readUInt32LE(0)!==0x04034b50||local.readUInt16LE(8)!==method||
    local.readUInt16LE(6)!==entry.flags||n!==Buffer.byteLength(name)||
    (await take(f,offset+30,n)).toString('utf8')!==name)fail('hap-ambiguous')
  if(!(entry.flags&8)&&(local.readUInt32LE(14)!==crc||local.readUInt32LE(18)!==packed||local.readUInt32LE(22)!==size))fail('hap-ambiguous')
  if(offset+30+n+extra+packed>entry.limit)fail()
  const data=await take(f,offset+30+n+extra,packed)
  const result=method===8?inflateRawSync(data,{maxOutputLength:max}):data
  if(result.length!==size||crc32(result)!==crc)fail('hap-crc')
  return result
}
async function metadata(f,entry){
  return parseJson(await readEntry(f,entry))
}

// 预览键只指向本次选择的具体文件，不是文件路径，不能作为签名或授权依据。
function iconKey(path,s){
  return createHash('sha256').update(JSON.stringify([path,s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs])).digest('hex').slice(0,32)
}
async function presentation(f,entries,app,module,path,stat,images=false){
  const files=new Map(entries.map(e=>[e.name,e]))
  const read=(p,n)=>readEntry(f,files.get(p),n)
  const json=async(p,n)=>parseJson(await read(p,n))
  const {title,art}=await describeApp({app,module},files,read,json)
  if(!images)return {...(title?{title}:{}),...(art.length?{artKey:iconKey(path,stat)}:{})}
  if(!art.length)fail('hap-icon')
  let left=1536*1024
  const layers=[]
  for(const layer of art){
    if(layer.color){layers.push({color:layer.color});continue}
    const b=await read(layer.path,Math.min(left,1024*1024))
    left-=b.length
    layers.push({src:imageData(b,layer.path)})
  }
  return layers
}

// 图像单独按需读取，状态轮询、助手消息、安装记录均不携带图片字节。
export async function readArtwork(path,item){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.size<54||stat.size>MAX_HAP+32*1024*1024||iconKey(path,stat)!==item.artKey)fail('hap-changed')
  const f=await open(path,'r')
  try{
    if(iconKey(path,await f.stat())!==item.artKey)fail('hap-changed')
    const entries=await directory(f,stat.size,!!item.signed,true)
    const {app,module}=await metadata(f,entries.find(e=>e.name==='module.json'))
    if(app?.bundleName!==item.bundle||app.versionCode!==item.code||module?.name!==item.module)fail('hap-changed')
    const layers=await presentation(f,entries,app,module,path,stat,true)
    if(iconKey(path,await f.stat())!==item.artKey)fail('hap-changed')
    return layers
  }finally{await f.close()}
}

async function directory(f,size,permitSigned=false,listing=false,signing=null){
  const tail=await take(f,Math.max(0,size-65557),Math.min(size,65557))
  let p=tail.length-22
  for(;p>=0;p--)if(tail.readUInt32LE(p)===0x06054b50&&p+22+tail.readUInt16LE(p+20)===tail.length)break
  if(p<0||tail.readUInt32LE(p+4)!==0)fail()
  const count=tail.readUInt16LE(p+10),len=tail.readUInt32LE(p+12),start=tail.readUInt32LE(p+16)
  if(!count||count>32768||count!==tail.readUInt16LE(p+8)||start+len!==size-tail.length+p||len>8*1024*1024)fail()
  const marker=(await take(f,start-32,32)).subarray(12,28).toString('ascii')
  if(marker==='<hap sign block>'||marker==='HAP Sig Block 42'){
    if(!permitSigned)fail('hap-signed')
    if(marker!=='<hap sign block>')fail('resume-format')
  }else if(permitSigned)fail('resume-format')
  if(signing)signing.end=Buffer.from(tail.subarray(p))
  const table=await take(f,start,len),names=new Set(),entries=[]
  let pos=0,expanded=0
  for(let i=0;i<count;i++){
    if(pos+46>len||table.readUInt32LE(pos)!==0x02014b50)fail()
    const read=n=>table.readUInt16LE(pos+n),big=n=>table.readUInt32LE(pos+n)
    const flags=read(8),method=read(10),n=read(28),offset=big(42),size=big(24),packed=big(20)
    const next=pos+46+n+read(30)+read(32)
    if(next>len||n>2048||!n||read(34)||flags&1||![0,8].includes(method)||offset+30+n+packed>start||
       (big(38)>>>16&0xf000)===0xa000)fail()
    const name=decoder.decode(table.subarray(pos+46,pos+46+n))
    if(/[\\:\x00-\x1f]/.test(name)||name.startsWith('/')||name.includes('//')||name.split('/').some(x=>x==='.'||x==='..'))fail('hap-path')
    const canonical=name.normalize('NFC').toLowerCase()
    if(names.has(canonical))fail('hap-ambiguous')
    names.add(canonical)
    if((expanded+=size)>2*1024*1024*1024)fail('hap-large')
    const entry={name,size,packed,method,flags,offset,crc:big(16)}
    if(signing)entry.central=table.subarray(pos,next)
    entries.push(entry)
    pos=next
  }
  if(pos!==len)fail()
  entries.sort((a,b)=>a.offset-b.offset)
  if(entries[0].offset!==0)fail()
  for(let i=0;i<entries.length;i++){
    const e=entries[i]
    e.limit=entries[i+1]?.offset??start
    const nameLength=Buffer.byteLength(e.name)
    if(e.offset+30+nameLength+e.packed>e.limit)fail()
    if(listing&&e.name!=='module.json')continue
    const head=await take(f,e.offset,30+nameLength)
    if(head.readUInt32LE(0)!==0x04034b50||head.readUInt16LE(26)!==nameLength||
       head.readUInt16LE(6)!==e.flags||head.readUInt16LE(8)!==e.method||
       decoder.decode(head.subarray(30))!==e.name||
       e.offset+head.length+head.readUInt16LE(28)+e.packed>e.limit)fail('hap-ambiguous')
    e.start=e.offset+head.length+head.readUInt16LE(28)
    if(signing){
      e.header=head
      e.extraLength=head.readUInt16LE(28)
    }
    if(!(e.flags&8)&&(head.readUInt32LE(14)!==e.crc||head.readUInt32LE(18)!==e.packed||head.readUInt32LE(22)!==e.size))fail('hap-ambiguous')
  }
  return entries
}

// 签名器沿用预览的目录、重名、边界和本地头检查，避免两次解析产生歧义。
export async function signingIndex(file,size){
  const index={}
  if(!Number.isSafeInteger(size)||size<54||size>MAX_HAP)fail('hap-large')
  index.entries=await directory(file,size,false,false,index)
  return index
}

export function targetFor(bundle,permissions=[]){
  if(typeof bundle!=='string'||!/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/.test(bundle)||
     bundle.length<7||bundle.length>128||!Array.isArray(permissions)||permissions.length>512)fail('hap-identity')
  if(permissions.some(x=>typeof x!=='string'||!/^[A-Za-z][A-Za-z0-9._]{1,200}$/.test(x)))fail('hap-permission')
  // 只为清单明确声明的、插件支持的权限申请 ACL。普通权限不自动当作 ACL。
  const requested=[...new Set(permissions)].sort()
  const acl=requested.filter(x=>supported.has(x))
  return Object.freeze({bundle,permissions:Object.freeze(requested),acl:Object.freeze(acl)})
}
export const JIT='ohos.permission.kernel.ALLOW_WRITABLE_CODE_MEMORY'
const supported=new Set([JIT,'ohos.permission.SYSTEM_FLOAT_WINDOW','ohos.permission.READ_PASTEBOARD',
  'ohos.permission.READ_IMAGEVIDEO','ohos.permission.WRITE_IMAGEVIDEO','ohos.permission.READ_DOCUMENT',
  'ohos.permission.WRITE_DOCUMENT','ohos.permission.READ_AUDIO','ohos.permission.WRITE_AUDIO'])
export const amclTarget=targetFor('com.amcl.launcher',[JIT])

// 列表只读目录、应用清单和资源描述。结果仅供展示，执行前仍需完整核验。
export async function summarizeHap(path,signed){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.size<54||stat.size>MAX_HAP+32*1024*1024)fail('hap-large')
  const f=await open(path,'r')
  try{
    const entries=await directory(f,stat.size,signed,true)
    const manifest=entries.find(e=>e.name==='module.json')
    if(!manifest)fail('hap-stage')
    const {app,module}=await metadata(f,manifest)
    const bundle=targetFor(app?.bundleName).bundle
    if(!Number.isSafeInteger(app.versionCode)||typeof app.versionName!=='string'||!app.versionName.trim()||
      app.versionName.length>128||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(app.versionName)||
      typeof module?.name!=='string'||!(/^[\w.-]{1,128}$/).test(module.name))fail('hap-identity')
    const display=await presentation(f,entries,app,module,path,stat)
    return {bundle,version:app.versionName,code:app.versionCode,module:module.name,bytes:stat.size,modified:stat.mtimeMs,signed,...display}
  }finally{await f.close()}
}

export async function inspectHap(path){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.size<54||stat.size>MAX_HAP)fail('hap-large')
  const f=await open(path,'r')
  try{
    const list=await directory(f,stat.size)
    const manifest=list.find(x=>x.name==='module.json')
    const pack=list.find(x=>x.name==='pack.info')
    if(!manifest||!pack)fail('hap-stage')
    const {app,module}=await metadata(f,manifest)
    const {summary}=await metadata(f,pack)
    if(!app||!module||!summary?.app||!Array.isArray(summary.modules))fail('hap-stage')
    if(module.type!=='entry'||module.installationFree===true||app.bundleType&&app.bundleType!=='app'||
      summary.modules.length!==1||module.dependencies?.length)fail('hap-split')
    const dist=summary.modules[0]?.distro
    if(dist?.moduleType!=='entry'||dist.moduleName!==module.name||!module.name||dist.installationFree===true||
       app.bundleName!==summary.app.bundleName||app.versionCode!==summary.app.version?.code||
       app.versionName!==summary.app.version?.name||!Number.isSafeInteger(app.versionCode)||app.versionCode<0||
       typeof app.versionName!=='string'||!app.versionName.trim()||app.versionName.length>128||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(app.versionName)||
       typeof module.name!=='string'||!/^[\w.-]{1,128}$/.test(module.name))fail('hap-identity')
    const devices=module.deviceTypes
    if(!Array.isArray(devices)||!devices.some(d=>['phone','tablet','default'].includes(d))||
       devices.some(x=>typeof x!=='string'||x.length>48))fail('hap-device')
    const abi=[...new Set(list.map(e=>/^libs\/([^/]+)\/.+\.so$/.exec(e.name)?.[1]).filter(Boolean))]
    if(abi.length&&!abi.includes('arm64-v8a'))fail('hap-abi')
    const permissions=module.requestPermissions??[]
    if(!Array.isArray(permissions))fail('hap-permission')
    const target=targetFor(app.bundleName,permissions.map(x=>x?.name))
    const display=await presentation(f,list,app,module,path,stat)
    const hash=createHash('sha256')
    for await(const b of f.createReadStream({autoClose:false,start:0,highWaterMark:1024*1024}))hash.update(b)
    const after=await f.stat()
    if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)fail('hap-changed')
    return Object.freeze({...target,...display,version:app.versionName,code:app.versionCode,module:module.name,
      api:Number.isSafeInteger(app.minAPIVersion)?app.minAPIVersion%1000:null,devices,abi,
      bytes:stat.size,sha256:hash.digest('hex')})
  }catch(e){if(/^hap-/.test(e.message))throw e;fail()}
  finally{await f.close()}
}

// 只用于筛除其他版本。此检查不授予安装资格，用户选中后仍需重验签名与所有条目。
export async function sameRelease(path,target){
  const stat=await lstat(path)
  if(!stat.isFile()||stat.size<64||stat.size>256*1024*1024)return false
  const f=await open(path,'r')
  try{
    const entries=await directory(f,stat.size,true)
    const manifest=entries.find(e=>e.name==='module.json')
    if(!manifest)return false
    const {app,module}=await metadata(f,manifest)
    return app?.bundleName===target.bundle&&app.versionCode===target.code&&
      app.versionName===target.version&&module?.name===target.module
  }finally{await f.close()}
}

// 续装前逐文件比对原件和已签副本，允许签名器生成的可执行页面位图。
// 只计算摘要，不在目录中提取或执行归档内容。
async function content(f,entry,signal){
  const h=createHash('sha256')
  if(entry.packed===0){
    if(entry.size!==0)fail('resume-content')
    return h.digest('hex')
  }
  const input=Readable.from((async function*(){
    for(let at=0;at<entry.packed;at+=262144){
      signal.throwIfAborted()
      yield await take(f,entry.start+at,Math.min(262144,entry.packed-at))
    }
  })(),{objectMode:false})
  const data=entry.method===8?input.pipe(createInflateRaw()):input
  if(data!==input)input.on('error',e=>data.destroy(e))
  let total=0
  try{
    for await(const block of data){
      signal.throwIfAborted()
      total+=block.length
      if(total>entry.size)fail('resume-content')
      h.update(block)
    }
    if(total!==entry.size)fail('resume-content')
    return h.digest('hex')
  }finally{input.destroy();if(data!==input)data.destroy()}
}
export async function compareEntries(original,signed,blockStart,signal){
  const a=await open(original,'r')
  try{
    const b=await open(signed,'r')
    try{
      const plain=await directory(a,(await a.stat()).size)
      const done=await directory(b,(await b.stat()).size,true)
      const map=new Map(plain.map(e=>[e.name,e]))
      for(const candidate of done){
        if(candidate.start+candidate.packed>blockStart)fail('resume-content')
        const expected=map.get(candidate.name)
        if(!expected&&candidate.name==='.pages.info'&&candidate.size<=1048576)continue
        if(!expected||expected.size!==candidate.size||expected.crc!==candidate.crc)fail('resume-content')
        if(await content(a,expected,signal)!==await content(b,candidate,signal))fail('resume-content')
        map.delete(candidate.name)
      }
      if(map.size)fail('resume-content')
    }finally{await b.close()}
  }finally{await a.close()}
}

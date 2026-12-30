import {lstat,open,unlink,readFile,writeFile,rename} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {MAX_HAP,inspectHap,summarizeHap,readArtwork} from '../hap/archive.js'
import {listInputs,workingDirectory,exclusiveCopy,inspectInput} from '../hap/worker.js'
import {history,source} from '../link/source.js'
import {sha} from '../p4/pki.js'

const signedName=/^[a-zA-Z][\w]*(?:\.[\w]+)+-[a-f0-9]{8}-signed\.hap$/
const location=home=>join(home,'haplink-origins.json')
const validName=s=>typeof s==='string'&&s.length<=255&&!/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(s)&&/\.hap$/i.test(s)
async function origins(home){
  const path=location(home)
  const stat=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!stat)return []
  if(!stat.isFile()||stat.size>2*1024*1024)throw Error('storage')
  const v=JSON.parse(await readFile(path,'utf8'))
  if(!Array.isArray(v)||v.length>320)throw Error('storage')
  return v
}

// 只有从受校验的发行附件下载后才写入来源。导入的任意本机文件不能自称来自 GitHub。
export async function rememberOrigin(home,target){
  if(!target.source||target.source.sha256!==target.sha256)return
  const current=await origins(home)
  const {repo,tag,url,name,size,sha256}=target.source
  if(!url||!repo||source(url).repo!==repo||!validName(name))return
  const item={sha256,bundle:target.bundle,code:target.code,repo,tag,url,name,size}
  const path=location(home),tmp=path+'.'+randomUUID()+'.tmp'
  try{
    await writeFile(tmp,JSON.stringify([item,...current.filter(x=>x.sha256!==sha256)].slice(0,320)),{flag:'wx',mode:0o600})
    await rename(tmp,path)
  }finally{await unlink(tmp).catch(()=>{})}
}

export async function fullInput(base,home,name){
  const t=await inspectInput(base,name)
  const found=[...await origins(home),...await history(home)].find(x=>x.bundle===t.bundle&&x.code===t.code&&x.sha256===t.sha256)
  if(found&&source(found.repo).repo===found.repo){
    const {repo,tag}=found
    return {...t,source:{repo,tag,name:found.name||name,size:t.bytes,sha256:t.sha256,...(found.url?{url:found.url}:{})}}
  }
  return t
}

export async function library(base,home,signal){
  const root=await workingDirectory(base)
  const names=await listInputs(base),items=[]
  let at=0
  async function scan(){
    while(at<names.length){
      const name=names[at++]
      signal.throwIfAborted()
      try{
        const path=join(root,name)
        let info
        try{info=await summarizeHap(path,false)}catch(e){
          if(e.message!=='hap-signed')throw e
          info=await summarizeHap(path,true)
        }
        const external=info.signed&&(!signedName.test(name)||!name.startsWith(info.bundle+'-'))
        const id=sha(JSON.stringify([name,info.bundle,info.code,info.bytes,info.modified])).slice(0,32)
        items.push({...info,id,name,title:info.title||info.bundle,...(external?{external:true}:{})})
      }catch(e){signal.throwIfAborted()}
    }
  }
  await Promise.all([scan(),scan(),scan()])
  const sorted=items.sort((a,b)=>b.modified-a.modified||a.name.localeCompare(b.name))
  const copies=new Map()
  for(const row of sorted){
    if(!row.signed)continue
    const group=JSON.stringify([row.bundle,row.code,row.version,row.module])
    if(!copies.has(group))copies.set(group,[])
    copies.get(group).push(row)
    if(row.external)continue
    const original=sorted.find(x=>!x.signed&&x.bundle===row.bundle&&x.code===row.code&&x.version===row.version&&x.module===row.module)
    if(original)row.original=original.id
  }
  for(const list of copies.values()){
    if(list.length>1)list.forEach((item,i)=>{item.copyIndex=i+1})
  }
  return sorted
}

export function libraryCard(item){
  const {id,bundle,version,code,bytes,title,signed,original}=item
  return {id,bundle,version,code,bytes,title,signed,canVerify:!signed||!!original,...(item.copyIndex?{copyIndex:item.copyIndex}:{})}
}

// 仅本机会话可取图。候选必须来自已列出的库或服务端当前选项，不能传入路径。
export async function artwork(base,item){
  if(!validName(item?.name)||!item.artKey)throw Error('hap-path')
  return readArtwork(join(await workingDirectory(base),item.name),item)
}

export function displayCard(item){
  const {modified,artKey,module,external}=item
  const reference=item.signed&&!external?item.name.slice(-19,-11):/^HapLink-[a-f0-9]{64}\.hap$/.test(item.name)?item.name.slice(8,16):''
  return {...libraryCard(item),modified,artKey,module,external,reference}
}

// 安装历史优先匹配下载的原件，避免把另一个版本的应用图标视作历史记录。
export function trackedCard(row,files){
  const {bundle,version,repo,allowUpdates}=row
  const exact=files.find(x=>!x.signed&&x.bundle===bundle&&x.code===row.code&&x.version===version&&
    x.name==='HapLink-'+row.sha256+'.hap')
  return {bundle,version,repo,allowUpdates:!!allowUpdates,title:exact?.title||row.title,artKey:exact?.artKey}
}

export async function localTarget(base,home,id,signal){
  if(!/^[0-9a-f]{32}$/.test(id))throw Error('hap-path')
  const items=await library(base,home,signal)
  const pick=items.find(i=>i.id===id)
  if(!pick)throw Error('hap-changed')
  const original=pick.signed?items.find(i=>i.id===pick.original):pick
  if(!original)throw Error('original-required')
  const target=await fullInput(base,home,original.name)
  if(target.bundle!==original.bundle||target.version!==original.version||target.code!==original.code||
    target.bytes!==original.bytes||(await lstat(join(base,'HAP-Lab',original.name))).mtimeMs!==original.modified)throw Error('hap-changed')
  return {target,preferred:pick.signed?pick.name:''}
}

// 来自系统文件选择器的二进制流。文件名由插件生成，不接收网页路径，失败只回收本次临时文件。
export async function ingest(base,home,stream,bytes,signal){
  if(!Number.isSafeInteger(bytes)||bytes<54||bytes>MAX_HAP)throw Error('hap-large')
  const root=await workingDirectory(base)
  const part=join(root,'.import-'+randomUUID()+'.part')
  const handle=await open(part,'wx',0o600)
  try{
    const hash=createHash('sha256')
    let total=0
    for await(const chunk of stream){
      signal.throwIfAborted()
      total+=chunk.length
      if(total>bytes)throw Error('link-size')
      hash.update(chunk)
      await handle.writeFile(chunk)
    }
    await handle.close()
    if(total!==bytes)throw Error('link-size')
    const inspected=await inspectHap(part)
    if(inspected.sha256!==hash.digest('hex'))throw Error('hap-changed')
    const name='HapLink-'+inspected.sha256+'.hap',dest=join(root,name)
    signal.throwIfAborted()
    try{await exclusiveCopy(part,dest,signal)}catch(e){if(e.code!=='EEXIST')throw e}
    const result=await fullInput(base,home,name)
    if(result.sha256!==inspected.sha256)throw Error('hap-changed')
    return result
  }finally{await handle.close().catch(()=>{});await unlink(part).catch(()=>{})}
}

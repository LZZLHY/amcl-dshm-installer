import {TextDecoder} from 'node:util'

// 只处理启动图标所需的媒体、颜色与文字。索引和资源均为不可信的展示数据。
// 对照 OpenHarmony global_resource_management 的 res_desc.h、hap_parser_v1/v2。
const STRING=9,COLOR=14,MEDIA=19
const utf8=new TextDecoder('utf-8',{fatal:true})
const requireValue=ok=>{if(!ok)throw Error('hap-resource')}
const relevant=t=>t===STRING||t===COLOR||t===MEDIA
const limit=65536

// 工作台使用简体中文。资源优先级为简体中文、通用中文、默认资源，再到其他变体。
// 只在同一语言内比较设备、暗色、密度等限定词，避免最后一条覆盖默认名称。
function quality(bytes,p,n){
  let language='',region='',script='',other=0
  for(let i=0;i<n;i++,p+=8){
    const type=bytes.readUInt32LE(p)
    const value=()=>[...bytes.subarray(p+4,p+8)].reverse().filter(Boolean).map(b=>String.fromCharCode(b)).join('').toLowerCase()
    if(type===0)language=value()
    else if(type===1)region=value()
    else if(type===5)script=value()
    else other++
  }
  let rank=language==='zh'?(script==='hant'||['hk','tw','mo'].includes(region)?2:region==='cn'||script==='hans'?6:5):!language?4:language==='en'?3:1
  return rank*100-other
}

export function resourceTable(bytes){
  const end=bytes.length
  const u=pos=>bytes.readUInt32LE(pos)
  const tag=(pos,s)=>bytes.toString('ascii',pos,pos+4)===s
  const text=(pos,len)=>{requireValue(len>=0&&pos+len<=end&&len<=4096);return utf8.decode(bytes.subarray(pos,pos+len))}
  const v2=bytes.subarray(0,9).equals(Buffer.from('RestoolV2'))
  requireValue(end>=140&&end<=8*1024*1024&&bytes.toString('ascii',0,7)==='Restool'&&u(128)===end)
  const count=u(132),data=v2?u(136):end
  requireValue(count>0&&count<=4096&&data<=end)
  const configs=new Map(),ids=new Map(),names=new Map()
  let pos=v2?140:136,budget=limit*2,chars=0
  for(let i=0;i<count;i++){
    requireValue(tag(pos,'KEYS'))
    const id=u(pos+4),n=u(pos+8)
    requireValue(n<=32&&!configs.has(id)&&pos+12+n*8<=data)
    configs.set(id,quality(bytes,pos+12,n))
    pos+=12+n*8
  }
  const add=(id,type,name,rank,ref)=>{
    if(!name||!id||rank==null)return
    const prev=ids.get(id)
    requireValue(!prev||prev.type===type&&prev.name===name)
    if(prev&&prev.rank>=rank)return
    const key=type+':'+name
    if(!prev&&names.has(key)&&names.get(key)!==id)names.set(key,0)
    else if(!names.has(key))names.set(key,id)
    ids.set(id,{type,name,rank,ref})
  }
  if(v2){
    requireValue(tag(pos,'IDSS')&&pos+u(pos+4)===data&&tag(data,'DATA'))
    const types=u(pos+8),total=u(pos+12),values=data+u(data+4)
    requireValue(types<=64&&total<=limit&&total===u(data+8)&&values<=end&&values>=data+12)
    let seen=0
    pos+=16
    for(let t=0;t<types;t++){
      const type=u(pos),next=pos+u(pos+4),len=u(pos+8)
      requireValue(next<=data&&next>=pos+12&&len<=total-seen)
      pos+=12;seen+=len
      if(!relevant(type)){pos=next;continue}
      for(let i=0;i<len;i++){
        const id=u(pos),offset=u(pos+4),k=u(pos+8)
        requireValue(pos+12+k<=next&&offset>=data+12&&offset+12<=values&&u(offset)===id)
        pos+=12
        const name=k<=255?text(pos,k):''
        pos+=k
        const n=u(offset+8)
        requireValue((budget-=n)>=0&&n<=count&&offset+12+8*n<=values&&u(offset+4)===12+n*8)
        for(let j=0;j<n;j++){
          const q=offset+12+j*8,ref=u(q+4)
          requireValue(ref>=values&&ref+2<=end)
          add(id,type,name,configs.get(u(q)),ref)
        }
      }
      requireValue(pos===next)
    }
    requireValue(pos===data&&seen===total)
  }else{
    for(const [offset,rank] of configs){
      const n=u(offset+4)
      requireValue(offset>=pos&&tag(offset,'IDSS')&&(budget-=n)>=0&&offset+8+8*n<=end)
      for(let j=0;j<n;j++){
        const q=offset+8+j*8,id=u(q),item=u(q+4),type=u(item+4)
        if(!relevant(type))continue
        requireValue(item>=pos&&u(item+8)===id&&item+4+u(item)<=end)
        const nameAt=item+14+bytes.readUInt16LE(item+12),size=bytes.readUInt16LE(nameAt)
        requireValue(size>0&&nameAt+2+size<=item+4+u(item)&&bytes[nameAt+1+size]===0)
        if(size>256)continue
        requireValue((chars+=size)<=8*1024*1024)
        add(id,type,text(nameAt+2,size-1),rank,item+12)
      }
    }
  }
  return (type,key)=>{
    const id=typeof key==='number'||/^\d{1,10}$/.test(key)?Number(key):names.get(type+':'+key)
    const entry=ids.get(id)
    if(!entry||entry.type!==type)return ''
    const p=entry.ref,n=bytes.readUInt16LE(p)
    if(!n||n>4096||p+2+n>end||(!v2&&bytes[p+1+n]!==0))return ''
    return text(p+2,v2?n:n-1)
  }
}

const ref=/^\$(string|media|color):([\w.]{1,200})$/
const types={string:STRING,media:MEDIA,color:COLOR}
function resolve(lookup,kind,value,id){
  let s=typeof value==='string'?value.trim():''
  if(Number.isSafeInteger(id)&&id>0)s=lookup(types[kind],id)||s
  for(let i=0;i<6&&s.startsWith('$');i++){
    const m=ref.exec(s)
    if(!m||m[1]!==kind)return ''
    s=lookup(types[kind],m[2])
  }
  return s.startsWith('$')?'':s
}
function label(value){
  const s=value.trim().normalize('NFC')
  return s&&s.length<=96&&!/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(s)?s:''
}
function launcher(module){
  const entries=Array.isArray(module?.abilities)?module.abilities.slice(0,256).filter(a=>a&&typeof a==='object'):[]
  const main=entries.find(a=>module.mainElement&&a.name===module.mainElement)
  const home=entries.filter(a=>Array.isArray(a.skills)&&a.skills.some(s=>
    Array.isArray(s?.actions)&&s.actions.some(v=>v==='ohos.want.action.home'||v==='action.system.home')&&
    (!s.entities||Array.isArray(s.entities)&&s.entities.includes('entity.system.home'))))
  return home.includes(main)?main:home[0]||main
}
const folder=/^resources\/[A-Za-z0-9_+.-]+\/media\/[\p{L}\p{N}_.@-]+\.(?:png|jpe?g|webp|svg|json)$/iu
function media(lookup,value,id,module,files){
  let s=resolve(lookup,'media',value,id)
  if(s.startsWith(module+'/'))s=s.slice(module.length+1)
  if(folder.test(s)&&s.split('/').every(x=>x!=='.'&&x!=='..')&&files.has(s))return s
  // 一些旧包仅保留资源名。只按明确的符号名匹配默认媒体，不猜其他应用图标。
  const m=typeof value==='string'&&/^\$media:([a-zA-Z_][\w]{0,159})$/.exec(value)
  if(!s&&m){
    const paths=['png','webp','jpg','jpeg','svg','json'].map(ext=>'resources/base/media/'+m[1]+'.'+ext).filter(p=>files.has(p))
    if(paths.length===1)return paths[0]
  }
  return ''
}

// 图层引用只指向当前包的媒体条目或一种静态底色，不拼接主机路径，也不跟随嵌套 JSON。
async function layers(path,lookup,module,files,json){
  if(!path)return []
  if(!/\.json$/i.test(path))return [{path}]
  const obj=(await json(path,32768))?.['layered-image']
  if(!obj||typeof obj!=='object')return []
  const list=[]
  for(const key of ['background','foreground']){
    const value=obj[key]
    if(typeof value!=='string')return []
    const picture=media(lookup,value,null,module,files)
    if(picture&&!/\.json$/i.test(picture)){list.push({path:picture});continue}
    if(key==='background'){
      const code=resolve(lookup,'color',value)
      if(/^#[0-9a-f]{6}$/i.test(code)){list.push({color:code});continue}
      if(/^#[0-9a-f]{8}$/i.test(code)){list.push({color:'#'+code.slice(3)+code.slice(1,3)});continue}
    }
    return []
  }
  return list
}

export async function describeApp({app,module},files,read,json){
  let lookup=()=>''
  try{
    if(files.has('resources.index'))lookup=resourceTable(await read('resources.index',8*1024*1024))
  }catch{/* 非标准或损坏的可选索引不妨碍清单校验。 */}
  let title='',art=[]
  for(const source of [launcher(module),app]){
    if(!source)continue
    if(!title)try{title=label(resolve(lookup,'string',source.label,source.labelId))}catch{}
    if(!art.length)try{
      const path=media(lookup,source.icon,source.iconId,module.name,files)
      art=await layers(path,lookup,module.name,files,json)
    }catch{}
  }
  return {title,art}
}

import https from 'node:https'
import {byteProgress} from './progress.js'
import { createHash, randomUUID } from 'node:crypto'
import { open, lstat, mkdir, unlink, rename, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { MAX_HAP, inspectHap, fileDigest } from '../hap/archive.js'
import { pins, checkFile } from '../guest.js'

const hosts=new Set(['amcl.lovedhy.cn','github.com','api.github.com','release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'])
const engines='https://github.com/LZZLHY/amcl-dshm-installer/releases/download/engine-v0.3.0-arm64/hap-lab-arm64'
export const engineName='haplink-arm64-v1'
const fail=code=>{throw Error(code)}
function secure(url){
  if(url.protocol!=='https:'||url.port||url.username||url.password||!hosts.has(url.hostname))fail('link-source')
  return url
}
// 只接受公开 GitHub Releases，不把用户输入交给 shell，也不跟随第三方跳转。
export function source(value){
  if(typeof value!=='string'||!value.trim()||value.length>1024||/[\x00-\x20\\?#]/.test(value.trim()))fail('link-source')
  let text=value.trim()
  if(/^amcl$/i.test(text)||/^https:\/\/amcl\.lovedhy\.cn\/download\/?$/i.test(text))text='https://github.com/LZZLHY/amcl'
  if(/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(text))text='https://github.com/'+text
  if(!/^https:\/\/github\.com\//i.test(text)||/(?:^|\/)\.{1,2}(?:\/|$)|%2e|%2f|%5c/i.test(text))fail('link-source')
  let url
  try{url=secure(new URL(text))}catch{fail('link-source')}
  const [owner,repo,...rest]=url.pathname.slice(1).replace(/\/$/,'').split('/')
  if(!/^[a-z0-9][a-z0-9-]{0,38}$/i.test(owner)||!repo||!/^[a-z0-9_.-]{1,100}$/i.test(repo))fail('link-source')
  const project=owner+'/'+repo.replace(/\.git$/i,'')
  if(project.endsWith('/'))fail('link-source')
  let tag='',asset=''
  if(rest.length){
    if(rest[0]!=='releases')fail('link-source')
    if(rest.length===2&&rest[1]==='latest'||rest.length===1){}
    else if(rest.length===3&&rest[1]==='tag')tag=rest[2]
    else if(rest.length===4&&rest[1]==='download'){tag=rest[2];asset=rest[3]}
    else if(rest.length===4&&rest[1]==='latest'&&rest[2]==='download')asset=rest[3]
    else fail('link-source')
  }
  try{tag=decodeURIComponent(tag);asset=decodeURIComponent(asset)}catch{fail('link-source')}
  if(tag&&!/^[\w.+-]{1,120}$/.test(tag)||asset&&(!/\.hap$/i.test(asset)||asset.length>220||/[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(asset)))fail('link-source')
  return {project,tag,asset,repo:'https://github.com/'+project}
}

async function request(url,signal,api=false,range=null){
  for(let n=0;n<6;n++){
    secure(url)
    const res=await new Promise((resolve,reject)=>{
      const req=https.get(url,{signal,headers:{'user-agent':'HapLink/0.4','accept':api?'application/vnd.github+json':'application/octet-stream','accept-encoding':'identity',...(range?{range:'bytes='+range.start+'-'+range.end}:{})}},resolve)
      req.on('error',()=>reject(Error('link-network')))
      req.setTimeout(35000,()=>req.destroy())
    })
    if((res.statusCode===200||range&&res.statusCode===206)&&!res.headers['content-encoding'])return res
    const loc=res.headers.location
    res.destroy()
    if([301,302,303,307,308].includes(res.statusCode)&&loc){
      url=secure(new URL(loc,url))
      if(api&&url.hostname!=='api.github.com')fail('link-source')
      continue
    }
    fail([429,403].includes(res.statusCode)?'link-limit':'link-network')
  }
  fail('link-network')
}
export async function metadata(url,signal){
  const response=await request(new URL(url),AbortSignal.any([signal,AbortSignal.timeout(45000)]),true)
  let size=0
  const all=[]
  for await(const part of response){
    if((size+=part.length)>4194304)fail('link-size')
    all.push(part)
  }
  try{return JSON.parse(Buffer.concat(all).toString('utf8'))}catch{fail('link-release')}
}

export async function resolveRelease(url,signal,get=metadata){
  const ref=source(url)
  const obj=await get('https://api.github.com/repos/'+ref.project+'/releases/'+(ref.tag?'tags/'+encodeURIComponent(ref.tag):'latest'),signal)
  if(!obj||obj.draft||(!ref.tag&&obj.prerelease)||!Array.isArray(obj.assets)||typeof obj.tag_name!=='string'||
    !/^[\w.+-]{1,120}$/.test(obj.tag_name)||ref.tag&&obj.tag_name!==ref.tag)fail('link-release')
  const assets=[]
  for(const row of obj.assets){
    if(typeof row?.name!=='string'||!row.name.toLowerCase().endsWith('.hap')||ref.asset&&row.name!==ref.asset)continue
    if(row.state&&row.state!=='uploaded'||!Number.isSafeInteger(row.size)||row.size<=0||row.size>MAX_HAP)continue
    let original
    try{original=source(row.browser_download_url)}catch{continue}
    if(original.project.toLowerCase()!==ref.project.toLowerCase()||original.tag!==obj.tag_name||original.asset!==row.name)continue
    if(!/^sha256:[a-f0-9]{64}$/i.test(row.digest||''))continue
    assets.push({repo:ref.repo,tag:obj.tag_name,name:row.name,size:row.size,url:row.browser_download_url,
      sha256:row.digest.slice(7).toLowerCase()})
  }
  if(!assets.length||assets.length>50)fail('link-release')
  if(new Set(assets.map(a=>a.name)).size!==assets.length)fail('link-release')
  return assets
}

// 使用同一附件的公开下载地址并行读取。每个分段单独校验 Content-Range，
// 不支持分段的服务器回退到顺序读取。原件完整摘要匹配后才交给安装页。
async function ranges(item,f,signal,fetcher,tick){
  const controller=new AbortController()
  const stop=AbortSignal.any([signal,controller.signal])
  const block=2*1024*1024
  const primary=new URL(item.url)
  const sources=[primary]
  if(item.repo?.toLowerCase()==='https://github.com/lzzlhy/amcl'&&/^amcl-v[\w.-]+-sideload-unsigned\.hap$/.test(item.name))
    sources.unshift(new URL('https://amcl.lovedhy.cn/api/packages/files/'+item.sha256+'/'+item.name))
  let next=0,progress=0
  async function channel(){
    for(;;){
      const start=next
      next+=block
      if(start>=item.size)return
      const end=Math.min(item.size,start+block)-1
      let at=start
      for(let attempt=0;attempt<4&&at<=end;attempt++){
        stop.throwIfAborted()
        let res
        try{
          const url=sources[Math.min(sources.length-1,attempt)]
          res=await fetcher(secure(url),stop,false,{start:at,end})
          if(res.statusCode===200)fail('link-sequential')
          if(res.statusCode!==206||res.headers['content-range']!=='bytes '+at+'-'+end+'/'+item.size)fail('link-range')
          for await(const b of res){
            if(at+b.length>end+1)fail('link-range')
            let n=0
            while(n<b.length){
              const {bytesWritten}=await f.write(b,n,b.length-n,at)
              if(!bytesWritten)fail('storage')
              n+=bytesWritten;at+=bytesWritten;progress+=bytesWritten
              tick(progress)
            }
          }
        }catch(e){
          res?.destroy?.()
          if(['link-sequential','link-range','link-source','storage','link-limit'].includes(e.message))throw e
          if(attempt===3)fail('link-network')
        }
      }
      if(at!==end+1)fail('link-network')
    }
  }
  const tasks=Array.from({length:Math.min(4,Math.ceil(item.size/block))},channel)
  try{await Promise.all(tasks)}
  catch(e){controller.abort();await Promise.allSettled(tasks);throw e}
  if(progress!==item.size)fail('link-size')
}
async function sequential(item,f,signal,fetcher,tick){
  const res=await fetcher(secure(new URL(item.url)),signal)
  const hash=createHash('sha256')
  let total=0
  for await(const bytes of res){
    if((total+=bytes.length)>item.size)fail('link-size')
    hash.update(bytes)
    await f.writeFile(bytes)
    tick(total)
  }
  if(total!==item.size||hash.digest('hex')!==item.sha256)fail('link-digest')
}

export async function fetchPinned(item,file,signal,fetcher=request,tick=()=>{}){
  tick(0)
  const tmp=file+'.'+randomUUID()+'.part'
  const f=await open(tmp,'wx',0o600)
  try{
    const stop=AbortSignal.any([signal,AbortSignal.timeout(1800000)])
    if(item.size>=6*1024*1024){
      try{await ranges(item,f,stop,fetcher,tick)}
      catch(e){
        if(e.message!=='link-sequential')throw e
        await f.truncate(0)
        await sequential(item,f,stop,fetcher,tick)
      }
    }else await sequential(item,f,stop,fetcher,tick)
    if((await f.stat()).size!==item.size||await fileDigest(tmp)!==item.sha256)fail('link-digest')
    await f.close()
    signal.throwIfAborted()
    try{await lstat(file);fail('link-exists')}catch(e){if(e.code!=='ENOENT')throw e}
    await rename(tmp,file)
    if(await fileDigest(file)!==item.sha256)fail('link-digest')
  }finally{
    await f.close().catch(()=>{})
    await unlink(tmp).catch(()=>{})
  }
}

export async function prepareEngine(base,signal,report=()=>{}){
  const dir=join(base,'AMCL-Lab-v1')
  await mkdir(dir,{recursive:true})
  if(!(await lstat(dir)).isDirectory())fail('hap-path')
  const file=join(dir,engineName)
  const exists=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!exists){
    report('engine-download')
    await fetchPinned({url:engines,size:1808728,sha256:pins[engineName]},file,signal,request,byteProgress(report,'engine-download',1808728))
  }
  try{await checkFile(file,pins[engineName])}catch{fail('hap-engine')}
}

export async function download(base,item,signal,report=()=>{}){
  const root=join(base,'HAP-Lab')
  await mkdir(root,{recursive:true})
  if(!(await lstat(root)).isDirectory())fail('hap-path')
  const name='HapLink-'+item.sha256+'.hap'
  const file=join(root,name)
  const exists=await lstat(file).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!exists){
    report('downloading')
    await fetchPinned(item,file,signal,request,byteProgress(report,'downloading',item.size))
  }
  try{
    report('scanning')
    const record=await inspectHap(file)
    if(record.sha256!==item.sha256||record.bytes!==item.size)fail('link-digest')
    if(item.repo.toLowerCase()==='https://github.com/lzzlhy/amcl'&&record.bundle!=='com.amcl.launcher')fail('link-package')
    return {...record,name,source:item}
  }catch(e){
    if(!exists&&await fileDigest(file).catch(()=>null)===item.sha256)await unlink(file).catch(()=>{})
    throw e
  }
}

export async function history(home){
  const path=join(home,'haplink-installs.json')
  const info=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(!info)return []
  if(!info.isFile()||info.size>1048576)fail('storage')
  const list=JSON.parse(await readFile(path,'utf8'))
  if(!Array.isArray(list)||list.length>300)fail('storage')
  return list
}
export async function saveInstall(home,target,verified){
  if(!target.source)return
  const records=await history(home)
  const item={bundle:target.bundle,version:target.version,code:target.code,permissions:target.permissions,acl:target.acl,
    repo:target.source.repo,tag:target.source.tag,sha256:target.sha256,appIdHash:verified.appIdHash,allowUpdates:verified.allowUpdates===true,
    ...(verified.allowUpdates&&verified.approvedProfile?{approvedProfile:verified.approvedProfile}:{})}
  await writeHistory(home,[item,...records.filter(x=>x.bundle!==target.bundle)].slice(0,300))
}

// 只撤回后续同签更新的本地偏好，不改动账号、设备、证书或已安装的应用。
export async function requireReview(home,item){
  const rows=await history(home)
  const matches=rows.filter(r=>r.repo===item.repo&&r.bundle===item.bundle&&r.version===item.version)
  if(matches.length!==1||matches[0].allowUpdates!==true)fail('install-changed')
  matches[0].allowUpdates=false
  delete matches[0].approvedProfile
  await writeHistory(home,rows)
}

async function writeHistory(home,records){
  const path=join(home,'haplink-installs.json')
  const tmp=path+'.'+randomUUID()+'.tmp'
  const file=await open(tmp,'wx',0o600)
  try{
    await file.writeFile(JSON.stringify(records))
    await file.sync();await file.close();await rename(tmp,path)
  }finally{await file.close();await unlink(tmp).catch(()=>{})}
}
export function compare(previous,next){
  if(!previous)return null
  if(next.bundle!==previous.bundle||previous.repo.toLowerCase()!==next.source?.repo.toLowerCase())fail('link-package')
  if(next.code<=previous.code)fail('link-old')
  return {version:previous.version,code:previous.code,added:next.permissions.filter(p=>!previous.permissions.includes(p))}
}
export async function updates(home,signal,get=metadata){
  const apps=(await history(home)).slice(0,30)
  const rows=new Array(apps.length)
  let next=0
  async function channel(){
    while(next<apps.length){
      signal.throwIfAborted()
      const i=next++,app=apps[i]
      const record={bundle:app.bundle,version:app.version,repo:app.repo,allowUpdates:app.allowUpdates===true}
      try{
        const assets=await resolveRelease(app.repo,signal,get)
        rows[i]={...record,latest:assets[0].tag,status:assets.some(a=>a.sha256===app.sha256)?'current':'candidate'}
      }catch{signal.throwIfAborted();rows[i]={...record,status:'unavailable'}}
    }
  }
  await Promise.all(Array.from({length:Math.min(apps.length,3)},channel))
  return rows
}

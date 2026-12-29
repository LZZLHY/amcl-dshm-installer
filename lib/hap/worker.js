import { randomUUID, randomBytes, createCipheriv, createECDH, hkdfSync } from 'node:crypto'
import { lstat, mkdir, writeFile, unlink, rmdir, readdir, open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createReadStream } from 'node:fs'
import { join,resolve } from 'node:path'
import { pins, executionRoot, checkFile } from '../guest.js'
import {budgetFor,startWithBudget,checkCapacity} from './capacity.js'
import { sha } from '../p4/pki.js'
import { byteProgress } from '../link/progress.js'
import { fileDigest, inspectHap } from './archive.js'
import { directPreflight,directSign } from './direct.js'

const WORK='HAP-Lab'
export const runtime='AMCL-Lab-v1'
import { prepareEngine,engineName as tool } from '../link/source.js'

// UML 不提供进程标准输入。临时公钥经受管标准输出交回，共享目录只写入认证密文。
export function seal(session,identity,input){
  const peer=Buffer.from(session,'base64')
  if(peer.length!==65||peer[0]!==4||!/^[a-f0-9]{64}$/.test(input))throw Error('transport')
  const local=createECDH('prime256v1')
  const pub=local.generateKeys()
  const shared=local.computeSecret(peer)
  const key=Buffer.from(hkdfSync('sha256',shared,Buffer.from(input,'ascii'),'hap-lab-v1',32))
  const iv=randomBytes(12)
  const bytes=Buffer.from(JSON.stringify(identity))
  try{
    const aes=createCipheriv('aes-256-gcm',key,iv)
    aes.setAAD(Buffer.from(input,'ascii'))
    const data=Buffer.concat([aes.update(bytes),aes.final(),aes.getAuthTag()])
    return JSON.stringify({key:pub.toString('base64'),iv:iv.toString('base64'),data:data.toString('base64')})
  }finally{bytes.fill(0);shared.fill(0);key.fill(0)}
}

export async function exclusiveCopy(from,dest,signal){
  const f=await open(dest,'wx',0o600)
  try{
    await pipeline(createReadStream(from),f.createWriteStream(),{signal})
  }catch(e){
    await f.close().catch(()=>{})
    await unlink(dest).catch(()=>{})
    throw e
  }finally{await f.close()}
}

export async function workingDirectory(base){
  const root=join(base,WORK)
  await mkdir(root,{recursive:true})
  if(!(await lstat(root)).isDirectory())throw Error('hap-path')
  return root
}
export async function listInputs(base){
  const root=await workingDirectory(base)
  const rows=await readdir(root,{withFileTypes:true})
  return rows.filter(e=>e.isFile()&&/\.hap$/i.test(e.name)&&!/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(e.name))
    .map(e=>e.name).sort().slice(0,320)
}
export async function inspectInput(base,name){
  if(typeof name!=='string'||name.includes('/')||name.includes('\\')||!(/\.hap$/i).test(name)||/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name))throw Error('hap-path')
  await workingDirectory(base)
  return {...await inspectHap(join(base,WORK,name)),name}
}

export async function current(base,targets){
  for(const target of targets){
    if((await inspectInput(base,target.name)).sha256!==target.sha256)throw Error('hap-changed')
  }
}

export function parseResults(raw,count) {
  const rows=[]
  const closed=raw.split(/\r?\n/).some(x=>x.trim()==='HAP_CLOSED')
  for(const line of raw.split(/[\r\n]+/)){
    const m=/^HAP_OK ([0-3]) (\d+) ([a-f0-9]{64}) ([a-f0-9]{64}) ([a-f0-9]{64})$/.exec(line.trim())
    if(!m)continue
    if(Number(m[1])!==rows.length||Number(m[2])<1)throw Error('hap-result')
    rows.push({bytes:Number(m[2]),sha256:m[3],certificate:m[4],profile:m[5]})
  }
  if(!closed || rows.length!==count || new Set(rows.map(x=>x.certificate)).size!==1 ||
    new Set(rows.map(x=>x.profile)).size!==count)throw Error('hap-result')
  return rows
}

// 重装后 DSHM 可能保留工作区名称，但系统目录授权已失效。只返回固定提示，
// 不把授权目录、系统路径、命令或运行时原始错误送到聊天或诊断页。
export function runtimeFailure(error){
  const detail=String(error?.message??'').slice(0,1600)
  if(['EACCES','EPERM'].includes(error?.code)||/\b(?:EACCES|EPERM)\b|operation not permitted|permission denied|授权工作区|授权根|workspace-grant|granted UML workspace/i.test(detail)||
     ['workspace','workspace-permission'].includes(detail))return 'workspace-permission'
  if(error?.code==='ENOSPC'||/no space left/i.test(detail))return 'worker-space'
  if(error?.code==='ENOENT'&&/\/proc\/self\/fd|workspace|工作区/i.test(detail))return 'workspace-permission'
  return 'hap-runtime'
}

async function command(ctx,base,line,signal,limit=8096,budget=0){
  signal.throwIfAborted()
  let child,result,raw=''
  try{
    const cwd=await executionRoot(base)
    signal.throwIfAborted()
    const spawn=()=>ctx.subprocess.spawn({argv:['/bin/bash','-c','set -eu; umask 077; cd -- '+base+'; '+line],cwd,
      stdio:{stdin:'ignore',stdout:'pipe',stderr:'ignore'},graceMs:3000,signal})
    child=budget?await startWithBudget(spawn,budget):spawn()
    child.stdout?.on('data',b=>{raw=(raw+b.toString()).slice(-limit)})
    try{result=await child.done}
    finally{await child.waitForExit(signal)}
  }catch(e){
    signal.throwIfAborted()
    throw Error(runtimeFailure(e))
  }
  if(result.exitCode!==0){
    if(/OutOfMemoryError|Cannot allocate memory|Could not reserve|memory allocation .* failed/.test(raw))throw Error('worker-memory')
    if(result.exitCode===137||result.signal==='SIGKILL'||/\bKilled\b/.test(raw))throw Error('worker-killed')
    if(result.exitCode===124)throw Error('worker-timeout')
    if(raw.includes('HAP_PANIC'))throw Error('worker-panic')
    if(/No space left/.test(raw))throw Error('worker-space')
    const failure=/HAP_FAIL (input|transport|key|binding|profile|sign|verify|cleanup|output)\b/.exec(raw)
    if(failure)throw Error('worker-'+failure[1])
    throw Error(runtimeFailure({message:raw}))
  }
  return raw
}

// 在任何证书、设备或应用授权写入前，用无副作用的固定命令验证受管终端。
// 只有指定工作目录和必要工具都可用，才允许继续准备签名材料。
export async function checkSigningRuntime(ctx,base,signal,bytes=0){
  const root='/storage/Users/currentUser/Download/com.dshm.dshclient'
  if(![root,root+'/'].includes(base)||!ctx?.subprocess?.spawn)throw Error('workspace-permission')
  const probe=bytes>=48*1024*1024?
    "busybox awk '/^MemTotal:/ { t=$2 } /^MemAvailable:/ { a=$2 } END { if(t&&a) print \"HAP_WORKSPACE_READY\", t, a }' /proc/meminfo":'echo HAP_WORKSPACE_READY'
  const line='if test -r . && test -d HAP-Lab && test -w /tmp && command -v busybox >/dev/null; then '+probe+'; fi'
  const budget=await budgetFor(bytes,signal)
  const output=await command(ctx,root,line,signal,384,budget)
  return checkCapacity(output,bytes,budget)
}

// 下载目录由 Node 宿主管理。签名器只在本轮 Linux 临时目录写文件。
// 每帧限制大小并只在本进程解码，拒绝截断、附加输出和非规范数据，不向对话输出内容。
export function frame(raw,size){
  if(!Number.isSafeInteger(size)||size<1||size>393216)throw Error('worker-output')
  const encoded=raw.replace(/[\r\n]/g,'')
  if(encoded.length!==Math.ceil(size/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw Error('worker-output')
  const b=Buffer.from(encoded,'base64')
  if(b.length!==size||b.toString('base64')!==encoded)throw Error('worker-output')
  return b
}
// 只将已验签的输出送回本轮目录。共享挂载可写时在客体内一次完成，
// 只读挂载则用有界的标准输出批量传送。两条路径均要求完整长度和 SHA-256 匹配。
export async function receiveOutput(run,guest,stage,file,row,signal,report=()=>{}){
  if(!Number.isSafeInteger(row.bytes)||row.bytes<1||row.bytes>550*1024*1024||
     !/^[a-f0-9]{64}$/.test(row.sha256)||!/^\/tmp\/hap-lab-[a-f0-9-]{36}$/.test(guest)||
     stage!=='HAP-Lab/job-'+guest.slice(13))throw Error('worker-output')
  const tick=byteProgress(report,'exporting',row.bytes)
  tick(0)
  signal.throwIfAborted()
  const check=async()=>{
    const stat=await lstat(file)
    if(!stat.isFile()||stat.size!==row.bytes||await fileDigest(file)!==row.sha256)throw Error('hap-result')
  }
  // noclobber 禁止覆写，输出只使用服务端生成的 UUID。未完成的直接写入不会成为可安装副本。
  const probe=await run('if ( set -C; busybox cat '+guest+'/output.hap > '+stage+'/output.hap ) 2>/dev/null; then echo HAP_COPIED; else echo HAP_PIPE; fi')
  signal.throwIfAborted()
  if(probe.trim()==='HAP_COPIED'){
    await check();tick(row.bytes)
    return 'shared'
  }
  if(probe.trim()!=='HAP_PIPE')throw Error('worker-output')
  // 不覆盖意外出现的同名文件。批次输出被截断时只重取当前批次，降至旧版的单帧上限。
  const size=393216
  let frames=8
  const out=await open(file,'wx',0o600)
  try{
    for(let at=0;at<row.bytes;){
      signal.throwIfAborted()
      const n=Math.min(row.bytes-at,frames*size)
      const line='set -o pipefail; cd '+guest+'; busybox dd if=output.hap bs='+size+
        ' skip='+(at/size)+' count='+frames+' 2>/dev/null | busybox base64'
      const raw=await run(line,Math.ceil(n/3)*4+Math.ceil(n/24)+256)
      const encoded=raw.replace(/[\r\n]/g,'')
      if(encoded.length!==Math.ceil(n/3)*4){
        if(frames>1){frames=1;continue}
        throw Error('worker-output')
      }
      for(let offset=0;offset<n;offset+=size){
        const length=Math.min(size,n-offset)
        const block=frame(encoded.slice(offset/3*4,offset/3*4+Math.ceil(length/3)*4),length)
        await out.writeFile(block)
        tick(at+offset+length)
      }
      at+=n
    }
  }finally{await out.close()}
  await check()
  return frames===1?'single':'batch'
}

// 在用户发起诊断时，用固定的非敏感数据实测同一条输出路径，不接触签名材料或调试端口。
export async function transferCheck(ctx,base,signal,report){
  base=resolve(base)
  if(base!=='/storage/Users/currentUser/Download/com.dshm.dshclient'||!ctx?.subprocess?.spawn)throw Error('workspace')
  const root=await workingDirectory(base),id=randomUUID()
  const dir=join(root,'job-'+id),stage=WORK+'/job-'+id,guest='/tmp/hap-lab-'+id
  const candidate=join(dir,'output.hap'),bytes=6*1024*1024
  const run=(line,max)=>command(ctx,base,line,signal,max)
  let owns=false
  await mkdir(dir)
  try{
    await run('mkdir '+guest)
    owns=true
    await run('busybox dd if=/dev/zero of='+guest+'/output.hap bs=65536 count=96 2>/dev/null')
    const start=Date.now()
    const method=await receiveOutput(run,guest,stage,candidate,{bytes,sha256:sha(Buffer.alloc(bytes))},signal,report)
    return {bytes,method,elapsed:Math.max(Date.now()-start,1)}
  }finally{
    try{
      if(owns)await command(ctx,base,'rm -f -- '+guest+'/output.hap; rmdir '+guest,AbortSignal.timeout(30000))
    }finally{
      await unlink(candidate).catch(e=>{if(e.code!=='ENOENT')throw e})
      await rmdir(dir)
    }
  }
}

// 签名器先打开 input-0.hap，再以独占方式创建 source.hap。创建完成后，
// 只释放本轮 Linux 暂存副本的目录项。已打开的文件描述符仍可读到末尾，
// 签名器会独立计算原件摘要。回收不碰下载原件、加密材料或系统安装路径。
export const exportCommand=[
  './signer export . 2>&1 & job=$!',
  'i=0',
  'while test "$i" -lt 180 && test -d "/proc/$job"; do '+
    'if test -f source.hap; then rm -f -- input-0.hap || true; break; fi; '+
    'i=$((i+1)); sleep 0.2 2>/dev/null || sleep 1 || break; done',
  'wait "$job"'
].join('; ')

function appDirectory(base){
  const path=resolve(base)
  if(path!=='/storage/Users/currentUser/Download/com.dshm.dshclient')throw Error('workspace')
  return path
}

// 先确定本次包所需的环境。常规 HAP 完全在宿主处理，无需 Linux 实例、内存预约或签名工具下载。
export async function prepareSigning(ctx,base,signal,bytes,targets){
  base=appDirectory(base)
  if(await directPreflight(base,targets,signal))return 'direct'
  await checkSigningRuntime(ctx,base,signal,bytes)
  await prepareEngine(base,signal)
  return 'compat'
}

export async function execute(ctx,base,targets,identity,signal,report=()=>{}){
  base=appDirectory(base)
  const at=Date.now()
  report('preparing')
  try{
    const rows=await directSign(base,targets,identity,signal,report)
    const elapsed=Math.max(1,Date.now()-at)
    for(const row of rows){row.method='direct';row.elapsed=elapsed}
    report('clean',{method:'direct',elapsed})
    return rows
  }catch(e){
    signal.throwIfAborted()
    if(e.message!=='layout-compat')throw e
  }
  const rows=await compatibilitySign(ctx,base,targets,identity,signal,report)
  const elapsed=Math.max(1,Date.now()-at)
  for(const row of rows){row.method='compat';row.elapsed=elapsed}
  return rows
}

// 兼容引擎仍只接受服务端校验过的文件编号与固定工具。
async function compatibilitySign(ctx,base,targets,identity,signal,report){
  base=resolve(base)
  if(base!=='/storage/Users/currentUser/Download/com.dshm.dshclient'||!ctx?.subprocess?.spawn)throw Error('workspace')
  if(!targets.length||targets.length>4||identity&&targets.length!==1)throw Error('hap-count')
  if(new Set(targets.map(x=>x.bundle)).size!==targets.length)throw Error('hap-repeat')
  const root=await workingDirectory(base)
  const id=randomUUID()
  const dir=join(root,'job-'+id)
  const stage=WORK+'/job-'+id
  const guest='/tmp/hap-lab-'+id
  const run=(line,max)=>command(ctx,base,line,signal,max)
  let owns=false
  const clean=[]
  await mkdir(dir)
  async function put(target,data){
    const path=join(dir,target)
    await writeFile(path,data,{flag:'wx'})
    clean.push(path)
  }
  // 只允许固定工具和此次用户选择的输入。内层独立校验所有摘要。
  async function stageChecked(from,to,digest){
    if(!/^[a-f0-9]{64}$/.test(digest))throw Error('hap-changed')
    await run('cp '+from+' '+guest+'/'+to+'; cd '+guest+'; echo "'+digest+'  '+to+'" | sha256sum -c -')
  }
  try{
    report('preparing')
    await current(base,targets)
    const largest=Math.max(...targets.map(t=>t.bytes))
    if(largest>=48*1024*1024){
      report('runtime-check')
      await checkSigningRuntime(ctx,base,signal,largest)
    }
    await prepareEngine(base,signal,report)
    if(!(await lstat(join(base,runtime))).isDirectory())throw Error('hap-runtime')
    try{await checkFile(join(base,runtime,tool),pins[tool])}catch{throw Error('hap-engine')}
    for(let i=0;i<targets.length;i++){
      const output=join(dir,'input-'+i+'.hap')
      await exclusiveCopy(join(root,targets[i].name),output,signal)
      clean.push(output)
      if(await fileDigest(output)!==targets[i].sha256)throw Error('hap-changed')
    }
    const plan=JSON.stringify(targets.map(({bundle,code,sha256,acl})=>({bundle,code,sha256,acl})))
    await put('plan.json',plan)
    await run('mkdir '+guest)
    owns=true
    report('staging')
    await stageChecked(runtime+'/'+tool,'signer',pins[tool])
    await stageChecked(stage+'/plan.json','plan.json',sha(plan))
    const invoke=mode=>run('cd '+guest+'; chmod 700 ./signer; '+
      (mode==='export'?exportCommand:'./signer '+mode+' '+base+'/'+stage+' 2>&1'))
    if(identity){
      report('protecting')
      const session=/HAP_SESSION ([A-Za-z0-9+/=]{88})/.exec(await invoke('key'))
      if(!session)throw Error('transport')
      const wrapped=seal(session[1],identity,targets[0].sha256)
      await put('wrapped.json',wrapped)
      await stageChecked(stage+'/wrapped.json','wrapped.json',sha(wrapped))
      await stageChecked(stage+'/input-0.hap','input-0.hap',targets[0].sha256)
      clean.push(join(dir,'output.hap'))
    }
    report('signing')
    const rows=parseResults(await invoke(identity?'export':'check'),targets.length)
    await current(base,targets)
    if(identity){
      if(sha(Buffer.from(identity.profile,'base64'))!==rows[0].profile)throw Error('hap-result')
      const candidate=join(dir,'output.hap')
      report('exporting')
      const method=await receiveOutput(run,guest,stage,candidate,rows[0],signal,report)
      report('export-verified',{method})
      const name=targets[0].bundle+'-'+id.slice(0,8)+'-signed.hap'
      const dest=join(root,name)
      await exclusiveCopy(candidate,dest,signal)
      if(await fileDigest(dest)!==rows[0].sha256){await unlink(dest);throw Error('hap-result')}
      rows[0].output=name
    }
    return rows
  }finally{
    let ok=true
    if(owns&&/^\/tmp\/hap-lab-[0-9a-f-]{36}$/.test(guest)){
      try{await command(ctx,base,'rm -rf -- '+guest+'; test ! -e '+guest,AbortSignal.timeout(30000))}
      catch{ok=false}
    }
    for(const path of clean)await unlink(path).catch(e=>{if(e.code!=='ENOENT')ok=false})
    await rmdir(dir).catch(()=>{ok=false})
    report(ok?'clean':'cleanup-failed')
    if(!ok)throw Error('hap-cleanup')
  }
}

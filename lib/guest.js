import { echo } from './echo.js'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// 手机端夹具在明确授权的下载工作区。只消费四个锁定输入，不接受聊天指令中的路径。
export const pins = Object.freeze({
  'jre.tar.gz': 'f7d69809b135d461742fd6f1cb89b09550486a1f4e01cf8509df9e139574a70a',
  'hap-sign-tool.jar': '9cee965bb292080a0d29fb48450091f5dcc9d010bb18da39175f581ffed7c4f4',
  'lab.jar': '611717a36021cc18e284594f6eba61ec6040fe23756ee9297ec9c76b10494c0f',
  'amcl-unsigned.hap': '641369dc719a4202ea4feb8b94518c6e2ff734284af4ac8795b166b0be46aed1'
})
const flag = 'P1-P2 offline activation requested for this test device. No installation.'
const sub = 'AMCL-Lab-v1'
export async function checkFile(path, digest) {
  const info = await lstat(path)
  if (!info.isFile() || info.size > 150000000) throw new Error('input-type')
  const hash = createHash('sha256')
  for await (const buf of createReadStream(path)) hash.update(buf)
  if (hash.digest('hex') !== digest) throw new Error('input-sha256')
}

// 只允许返回运行环境与签名诊断，不把系统日志或其他命令输出带回模型。
export function details(data) {
  return data.split(/[\r\n]+/).map(s=>s.trim()).filter(x=>
    /^(?:AMCL_(?:VERIFY_OK|TEMP_CLOSED|FAILED|SCRATCH|GUEST|MEM|UNPACKED|FREE|HASH|HDC_READY|NO_GUEST_ROUTE|LO_|SERVER_|CONNECTED|SENT|AUTH_TIMEOUT|REFUSED|UNREACHABLE|CONNECT_INCOMPLETE)|openjdk version|OpenJDK |Error (?:loading|relocating)|.*(?:No space left|not found|Permission denied|OutOfMemoryError|Could not (?:reserve|create)|No such file|Cannot allocate memory|[Kk]illed|unrecognized option|checksum failed))/.test(x)
  ).map(x=>x.slice(0,180)).slice(-16)
}

// 使用 Harness 的受管子进程。签名测试不联网，独立 P3 只接受专用的本机回环测试。
// 1.1.8 的子进程 cwd 必须属于当前授权工作区。应用下载目录可能是第二个挂载点。
// 只读 DSHM 向宿主公开的工作区路径字段，绝不记录 URI 或改写授权。
export async function executionRoot(base) {
  const file=process.env.DSHM_UML_ROOT_FILE
  if (!file || !file.startsWith('/')) return base
  const data=await readFile(file,'utf8').catch(e=>{ if(e.code!=='ENOENT') throw e })
  if (!data) return base
  const p=JSON.parse(data).path
  if (typeof p!=='string' || !p.startsWith('/storage/Users/currentUser/') || /[\x00-\x1f]/.test(p) || resolve(p)!==p) throw Error('workspace')
  return p
}

// Linux 侧只操作第二挂载中的本插件夹具；绝不拼接授权工作区名称到命令。
async function run(ctx, base, line, signal) {
  const cwd=await executionRoot(base)
  if (!/^\/storage\/Users\/currentUser\/Download\/com\.dshm\.dshclient$/.test(base)) throw Error('workspace')
  let data=''
  const child=ctx.subprocess.spawn({argv:['/bin/bash','-c','cd -- '+base+' || exit 79; '+line],cwd,
    stdio:{stdin:'ignore',stdout:'pipe',stderr:'ignore'},graceMs:3000,signal})
  child.stdout?.on('data',buf=>{data=(data+buf.toString()).slice(-8192)})
  const done=await child.done
  await child.waitForExit(signal)
  return {code:done.exitCode, lines:details(data)}
}

// 手机端应用只有显式准备本地夹具才会自测。检查临时目录属于这次调用。
export async function selftest(ctx, base, signal, emit) {
  if (!base || !base.startsWith('/')) return
  base=resolve(base)
  const dir=join(base,sub)
  const enabled=join(dir,'enable.txt')
  const dirStat=await lstat(dir).catch(e=>{if(e.code!=='ENOENT') throw e})
  if (!dirStat) return
  if (!dirStat.isDirectory()) throw Error('lab-dir')
  const info=await lstat(enabled).catch(e=>{if(e.code!=='ENOENT') throw e})
  // 无签名标记时才允许独立触发 P3，避免两个场景共用运行时。
  if (!info) return echo(ctx,base,signal,run,checkFile,emit)
  if (!info.isFile() || info.size>128 || (await readFile(enabled,'utf8')).trim()!==flag) throw Error('lab-flag')
  const runId=randomUUID()
  const temp='/tmp/amcl-lab-'+runId
  let current='enter', owns=false
  async function report(name, facts) {
    const data={runId, step:name, date:new Date().toISOString(), ...facts}
    await writeFile(join(dir,runId+'-'+name+'.json'),JSON.stringify(data),{flag:'wx'})
    emit(data)
  }
  async function invoke(name, script, accept=()=>true) {
    current=name
    const response=await run(ctx,base,script,signal)
    const ok=response.code===0 && accept(response.lines.join('\n'))
    await report(name,{ok,...response})
    if(!ok) throw new Error('step')
  }
  try {
    await report('start',{ok:true})
    // 文件通过宿主及 Linux 工作区两次校验，再装入临时 Linux 目录。
    await invoke('guest', 'printf "AMCL_GUEST "; uname -sm; grep MemTotal /proc/meminfo | sed "s/^/AMCL_MEM /"; df -k /tmp | tail -1 | sed "s/^/AMCL_FREE /"; test -d '+sub, s=>/AMCL_GUEST Linux aarch64/.test(s))
    const java=temp+'/usr/lib/jvm/java-17-openjdk/bin/java'
    current='jre-hash'
    await checkFile(join(dir,'jre.tar.gz'),pins['jre.tar.gz'])
    await invoke('scratch','umask 077; mkdir '+temp+' && echo AMCL_SCRATCH')
    owns=true
    // 工作区可见的文件不直接作为脚本执行。复制并在 guest 内校验，防止核对后被替换。
    await invoke('stage','set -e; cp '+sub+'/jre.tar.gz '+temp+'/jre.tar.gz; cd '+temp+'; echo "'+pins['jre.tar.gz']+'  jre.tar.gz" | sha256sum -c -; echo AMCL_HASH')
    await invoke('unpack','tar -xzf '+temp+'/jre.tar.gz -C '+temp)
    await invoke('java',java+' -Xms16m -Xmx96m -version 2>&1', s=>/openjdk version "17\./.test(s))
    for (const x of ['lab.jar','hap-sign-tool.jar','amcl-unsigned.hap']) {
      current='check-'+x
      await checkFile(join(dir,x),pins[x])
      if (x.endsWith('.jar')) {
        await invoke('copy-'+x,'set -e; cp '+sub+'/'+x+' '+temp+'/'+x+'; cd '+temp+'; echo "'+pins[x]+'  '+x+'" | sha256sum -c -; echo AMCL_HASH')
      }
    }
    for(const kind of ['tiny','full']) {
      await invoke(kind,'umask 077; cd '+sub+' && '+java+' -Xms16m -Xmx384m -Djava.io.tmpdir='+temp+' -cp '+temp+'/lab.jar:'+temp+'/hap-sign-tool.jar LabSigner '+kind+' 2>&1',
        s=>s.includes('AMCL_VERIFY_OK '+kind+' ') && s.includes('AMCL_TEMP_CLOSED'))
    }
    await report('finished',{ok:true})
  } catch(e) {
    const reason=String(e?.message||'')
    await report('failed',{ok:false, current, reason:/^(input-type|input-sha256|step)$/.test(reason)?reason:
      /timeout/i.test(reason)?'timeout':/workspace|授权|cwd/i.test(reason)?'workspace':String(e?.code||e?.name||'execution').slice(0,48),
      hint:reason.replace(/\/[^\s，。]*/g,'[path]').replace(/[A-Za-z0-9_-]{24,}/g,'[id]').slice(0,120)})
  } finally {
    if(owns && /^\/tmp\/amcl-lab-[0-9a-f-]{36}$/.test(temp)) {
      const result=await run(ctx,base,'rm -rf -- '+temp+' && test ! -e '+temp,AbortSignal.timeout(30000))
      await report('cleanup',{ok:result.code===0})
    }
  }
}

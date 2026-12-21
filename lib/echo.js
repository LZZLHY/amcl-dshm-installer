// 只对测试者单独准备的、短时有效的一次性请求运行固定的本机文件回环。
// 不接受模型指定的目标、路径、Shell、设备选择或安装命令。
import { lstat, readFile, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { networkInterfaces } from 'node:os'
import { isIPv4 } from 'node:net'
import { randomUUID, randomInt } from 'node:crypto'

const HDC = '0684892dabe1c3347948b893c1983419d7cf16637981f8c76ad551964560f3de'
const TAG = 'AMCL-Lab-v1'
const HOME = '/storage/media/100/local/files/Docs/Download/com.dshm.dshclient/AMCL-Lab-v1'
// 仅接受手机宿主已分配的非回环 IPv4。若系统不提供网络清单则拒绝执行。
export function ownAddress(ip, interfaces) {
  return typeof ip==='string' && isIPv4(ip) && !ip.startsWith('127.') && ip!=='0.0.0.0' &&
    Object.values(interfaces).some(list=>list?.some(a=>!a.internal && a.address===ip))
}
export function validRequest(r, now) {
  return r && Object.keys(r).sort().join(',')==='expires,id,local,port,purpose' &&
    typeof r.local==='string' && isIPv4(r.local) && r.purpose==='local-echo-only' && typeof r.id==='string' &&
    /^[0-9a-f]{32}$/.test(r.id) && Number.isSafeInteger(r.port) && r.port>=1024 && r.port<=65535 &&
    Number.isSafeInteger(r.expires) && now<r.expires && r.expires-now<=300000
}

// 仅连接手机自己的无线调试地址，不连接局域网其他设备。测试专用 HDC
// 服务只监听 guest 的本地回环，使用独立的临时 HOME，须经用户系统授权。
export async function echo(ctx,base,signal,run,checkFile,emit) {
  const dir=join(base,TAG)
  const file=join(dir,'p3-request.json')
  const stat=await lstat(file).catch(e=>{if(e.code!=='ENOENT') throw e})
  if(!stat || !stat.isFile() || stat.size>256 || !(await lstat(dir)).isDirectory())return
  const req=JSON.parse(await readFile(file,'utf8'))
  if(!validRequest(req,Date.now()))return
  const prefix=join(dir,'p3-'+req.id)
  const report=async(step,data)=>{
    const result={step,date:new Date().toISOString(),...data}
    await writeFile(prefix+'-'+step+'.json',JSON.stringify(result),{flag:'wx'})
    emit(result)
  }
  // 每个现场请求仅执行一次，即使插件或应用重启也不会再次触发系统弹窗。
  try {await report('begin',{ok:true})}catch(e){if(e.code==='EEXIST')return;throw e}
  const id=randomUUID()
  const temp='/tmp/amcl-echo-'+id
  const challenge=randomUUID()
  const filename='echo-'+id+'.txt'
  const server='127.0.0.1:'+randomInt(41000,59000)
  const target=req.local+':'+req.port
  let owns=false
  try {
    if(!ownAddress(req.local,networkInterfaces())) {
      await report('local-check',{ok:false})
      return
    }
    await checkFile(join(dir,'hdc-musl'),HDC)
    const begin=await run(ctx,base,'umask 077; mkdir '+temp,signal)
    if (begin.code!==0) throw Error('scratch')
    owns=true
    const staged=await run(ctx,base,'set -e; cp '+TAG+'/hdc-musl '+temp+'/hdc; cd '+temp+
       '; echo "'+HDC+'  hdc" | sha256sum -c -; chmod 700 hdc; ./hdc -v >/dev/null; echo AMCL_HDC_READY',signal)
    const ready=staged.code===0 && staged.lines.includes('AMCL_HDC_READY')
    await report('runtime',{ok:ready,code:staged.code})
    if(!ready || !validRequest(req,Date.now()) || !ownAddress(req.local,networkInterfaces()))return
    const commands=[
      'set -eu','umask 077','cd '+temp,'export HOME="$PWD"','export RUST_LOG=error',
      'busybox ip route show default | grep -q "via " || { echo AMCL_NO_GUEST_ROUTE; exit 64; }',
      // UML 的启动器只初始化 eth0。HDC 的主机端与客户端都在这个临时 Linux 会话内，
      // 仅在 guest 的 lo 已存在且未启用时临时启用，并在关闭本次服务后还原。
      'lo_changed=0; pid=',
      'finish() { if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi; if [ "$lo_changed" = 1 ]; then busybox ip link set dev lo down && echo AMCL_LO_RESTORED || echo AMCL_LO_RESTORE_FAILED; fi; }',
      'trap finish EXIT',
      'busybox ip link show dev lo >/dev/null 2>&1 || { echo AMCL_LO_MISSING; exit 70; }',
      'if ! busybox ip link show dev lo | grep -Eq "(<|,)UP(,|>)"; then busybox ip link set dev lo up || { echo AMCL_LO_UNAVAILABLE; exit 71; }; lo_changed=1; echo AMCL_LO_STARTED; fi',
      'busybox ip addr show dev lo | grep -q "127[.]0[.]0[.]1/" || { echo AMCL_LO_UNNUMBERED; exit 72; }',
      'printf %s '+challenge+' > test-input',
      './hdc -m -s '+server+' > service.log 2>&1 &',
      'pid=$!',
      'sleep 1',
      // 仅归类服务启动失败，绝不传回原始调试日志或认证内容。
      'if ! kill -0 "$pid" 2>/dev/null; then',
      '  rc=0; wait "$pid" || rc=$?; pid=; echo AMCL_SERVER_EXIT_$rc',
      '  grep -Eiq "usb|hotplug" service.log && echo AMCL_SERVER_USB',
      '  grep -Eiq "panicked|panic|abort" service.log && echo AMCL_SERVER_PANIC',
      '  grep -Eiq "parse error|invalid|incorrect|unknown" service.log && echo AMCL_SERVER_ARGUMENTS',
      '  grep -Eiq "permission denied|not permitted" service.log && echo AMCL_SERVER_PERMISSION',
      '  grep -Eiq "bind|address|network|socket" service.log && echo AMCL_SERVER_NETWORK',
      '  grep -Eiq "thread|stack|allocat|memory" service.log && echo AMCL_SERVER_RUNTIME',
      '  grep -Eiq "address not available|cannot assign|os error 99" service.log && echo AMCL_SERVER_NOADDR',
      '  grep -Eiq "in use|os error 98" service.log && echo AMCL_SERVER_BUSY',
      '  grep -Eiq "not found|no such file" service.log && echo AMCL_SERVER_FILE',
      '  grep -Eiq "not supported|not implemented" service.log && echo AMCL_SERVER_UNSUPPORTED',
      '  exit 65',
      'fi',
      'echo AMCL_SERVER_OK',
      './hdc -p -s '+server+' tconn '+target+' > connect.log 2>&1 || exit 66',
      'grep -q "Connect OK" connect.log || { if grep -qi "timeout" connect.log; then echo AMCL_AUTH_TIMEOUT; elif grep -qi "refused" connect.log; then echo AMCL_REFUSED; elif grep -qi "unreachable" connect.log; then echo AMCL_UNREACHABLE; else echo AMCL_CONNECT_INCOMPLETE; fi; exit 67; }',
      'echo AMCL_CONNECTED',
      './hdc -p -s '+server+' -t '+target+' file send "$PWD/test-input" '+HOME+'/'+filename+' > transfer.log 2>&1 || exit 68',
      'echo AMCL_SENT'
    ]
    // DSHM 单条命令的输出只包含固定状态码，不保留调试日志。
    await report('auth-wait',{ok:null})
    const result=await run(ctx,base,commands.join('\n'),signal)
    const received=join(dir,filename)
    const checked=await lstat(received).then(s=>s.isFile() && s.size===challenge.length,()=>false)
    const matched=checked && await readFile(received,'utf8')===challenge
    if(matched)await unlink(received)
    await report('transfer',{ok:result.code===0 && result.lines.includes('AMCL_CONNECTED') && matched && !result.lines.includes('AMCL_LO_RESTORE_FAILED'),
      matched,code:result.code,steps:result.lines.filter(x=>/^AMCL_[A-Z0-9_]+$/.test(x))})
  } catch(e){
    await report('failed',{ok:false,reason:/timeout/i.test(String(e.message))?'timeout':String(e.code||e.name).slice(0,40)})
  } finally {
    if (owns && /^\/tmp\/amcl-echo-[0-9a-f-]{36}$/.test(temp)) {
      const result=await run(ctx,base,'rm -rf -- '+temp+' && test ! -e '+temp,AbortSignal.timeout(30000))
      await report('cleanup',{ok:result.code===0})
    }
  }
}

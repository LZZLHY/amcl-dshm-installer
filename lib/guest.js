import { echo } from './echo.js'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// 只运行由本仓 native 目录源码构建并核对过的 ARM64 静态程序。
export const pins=Object.freeze({'haplink-arm64-v1':'dbdacfe334a492c116b3377097da4032d4ea4e2792d4b4b9dc6df9358dd8e44e'})
export async function checkFile(path, digest) {
  const info = await lstat(path)
  if (!info.isFile() || info.size > 8388608) throw new Error('input-type')
  const hash = createHash('sha256')
  for await (const buf of createReadStream(path)) hash.update(buf)
  if (hash.digest('hex') !== digest) throw new Error('input-sha256')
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


// 只有独立的一次性 P3 请求可在启动时发起调试。旧版运行标记不能触发签名。
export async function selftest(_ctx,base,signal,emit){
  if(base&&base.startsWith('/'))return echo(resolve(base),signal,emit)
}

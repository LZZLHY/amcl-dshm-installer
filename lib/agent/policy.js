import {lstat,readFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'

export const validPort=n=>Number.isSafeInteger(n)&&n>=1024&&n<=65535

// 只读 DSHM 在本机连接成功后写下的端口号。不要读 HDC 身份或扫描监听端口。
export async function savedPort(home=process.env.DSHM_HOME){
  if(typeof home!=='string'||!home.startsWith('/data/storage/')||resolve(home)!==home)return 0
  const dir=join(home,'device-control'),path=join(dir,'port')
  try{
    if(!(await lstat(dir)).isDirectory())return 0
    const info=await lstat(path)
    if(!info.isFile()||info.size>12)return 0
    const raw=(await readFile(path,'utf8')).trim()
    return /^\d{4,5}$/.test(raw)&&validPort(Number(raw))?Number(raw):0
  }catch{return 0}
}

// 只在明确为同一应用的、同源同签且没有新增授权的升级上沿用本人的选择。
// 云端材料变化、首次安装、导入其他身份或只要求检查时都不能命中。
export function allowedUpdate({intent,target,prior,before,review,signer,profile}){
  return intent==='install'&&prior?.allowUpdates===true&&!!before&&!!target?.source&&
    prior.repo.toLowerCase()===target.source.repo.toLowerCase()&&prior.bundle===target.bundle&&
    typeof profile==='string'&&/^[0-9a-f]{64}$/.test(profile)&&prior.approvedProfile===profile&&
    prior.code===before.code&&target.code>before.code&&prior.appIdHash===before.appIdHash&&
    (!signer||signer===before.appIdHash)&&review?.deviceKnown===true&&review.profileAction==='reuse'&&
    !review.requiresBackup&&(review.existing===true||!!review.compatible)&&
    ['permissions','acl'].every(k=>Array.isArray(prior[k])&&target[k].every(p=>prior[k].includes(p)))
}

export function preferredAsset(items){
  if(items.length===1)return 0
  const possible=items.map((a,index)=>({name:a.name.toLowerCase(),index}))
    .filter(({name})=>/(^|[-_.])unsigned([-. _]|$)/.test(name)&&
      !/(?:^|[-_.])(?:x86(?:_64)?|simulator|emulator|wearable|watch|tv)(?:[-_.]|$)/.test(name))
  return possible.length===1?possible[0].index:-1
}

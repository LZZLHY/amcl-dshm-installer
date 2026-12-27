import { X509Certificate } from 'node:crypto'
import { mobileKey } from '../link/account.js'
import { checkCert,checkProfile } from '../p4/pki.js'

function decode(value,max){
  if(typeof value!=='string'||!value||value.length>Math.ceil(max/3)*4||
    !/^[a-zA-Z0-9+/]+={0,2}$/.test(value))throw Error('import')
  const bytes=Buffer.from(value,'base64')
  if(bytes.length>max||bytes.toString('base64')!==value)throw Error('import')
  return bytes
}

// 默认只用于本次签名。P12 由本机 Rust 进程解锁，Node 检查 Profile 与公开叶证书。
// 离线导出不承诺指定设备可安装，不读取手机身份，不改变团队保险库。
export async function imported(model,target) {
  if(!model || typeof model.password!=='string'||!model.password||model.password.length>256||
     typeof model.keyPassword!=='string'||model.keyPassword.length>256||
     typeof model.alias!=='string'||model.alias.length>256)throw Error('import')
  decode(model.p12,1024*1024)
  const chain=decode(model.chain,131072)
  const profile=decode(model.profile,131072)
  let leaf
  try{
    const list=chain.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
    const certs=(list||[chain]).map(x=>new X509Certificate(x))
    const matches=certs.filter(x=>!x.ca)
    if(matches.length!==1)throw Error()
    leaf=matches[0]
    if(!(Date.parse(leaf.validFrom)<=Date.now()&&Date.now()<Date.parse(leaf.validTo)))throw Error()
  }catch{throw Error('import')}
  try{await checkProfile(profile,leaf,null,target)}
  catch(e){if(/^profile-/.test(e.message))throw e;throw Error('cms')}
  if(!model.alias.trim()){
    // 单密钥备份无需输入别名。与证书不一致或密钥不唯一时不猜测。
    const parsed=await mobileKey({file:model.p12,password:model.password,keyPassword:model.keyPassword})
    if(!checkCert(chain,parsed).raw.equals(leaf.raw))throw Error('key-mismatch')
    return {chain:model.chain,profile:model.profile,pkcs8:parsed.privateKey}
  }
  return {chain:model.chain,profile:model.profile,p12:model.p12,alias:model.alias,password:model.password,
    keyPassword:model.keyPassword||model.password}
}

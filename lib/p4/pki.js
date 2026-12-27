import { createHash, X509Certificate, createPrivateKey, createPublicKey, webcrypto, randomBytes } from 'node:crypto'
import * as pkijs from 'pkijs'
import { Utf8String } from 'asn1js'

import { amclTarget,JIT } from '../hap/archive.js'

// 仅保留旧版保险库和公开公钥分类所用的命名空间，业务使用用户核对的实际目标。
export const app=amclTarget.bundle
export const jit=JIT
export const sha = x=>createHash('sha256').update(x).digest('hex')
const engine = new pkijs.CryptoEngine({name:'AMCL Lab',crypto:webcrypto,subtle:webcrypto.subtle})
const spki=key=>key.export({type:'spki',format:'der'})
const nowSec=()=>Math.floor(Date.now()/1000)

// 使用标准 WebCrypto 生成本轮专用密钥，PKI.js 生成并自验 PKCS#10。不沿用任何其他应用的凭据。
export async function makeDraft(uid,team) {
  const keys=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const csr=new pkijs.CertificationRequest()
  csr.subject.typesAndValues.push(new pkijs.AttributeTypeAndValue({type:'2.5.4.3',value:new Utf8String({value:'HapLink Debug'})}))
  await csr.subjectPublicKeyInfo.importKey(keys.publicKey,engine)
  csr.attributes=[]
  await csr.sign(keys.privateKey,'SHA-256',engine)
  if(!await csr.verify(engine))throw Error('csr')
  const b64=Buffer.from(csr.toSchema().toBER(false)).toString('base64')
  const key=Buffer.from(await webcrypto.subtle.exportKey('pkcs8',keys.privateKey))
  try{
    return {schema:1,uid,team,bundle:app,alias:'amcl_lab_'+randomBytes(10).toString('hex'),
      privateKey:key.toString('base64'),csr:'-----BEGIN CERTIFICATE REQUEST-----\n'+b64.match(/.{1,64}/g).join('\n')+'\n-----END CERTIFICATE REQUEST-----\n'}
  }finally{key.fill(0)}
}

// TLS 获取的开发者证书链必须包含且仅包含一个与本地草稿匹配的有效签名证书。
export function checkCert(bytes,draft) {
  const raw=Buffer.from(draft.privateKey,'base64')
  try {
    const key=createPublicKey(createPrivateKey({key:raw,type:'pkcs8',format:'der'}))
    const pem=bytes.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
    const certs=(pem || [bytes]).map(x=>new X509Certificate(x))
    const hits=certs.filter(x=>!x.ca && spki(x.publicKey).equals(spki(key)))
    if(hits.length!==1)throw Error('key-mismatch')
    const leaf=hits[0]
    if(!(Date.parse(leaf.validFrom)<=Date.now() && Date.parse(leaf.validTo)>Date.now()))throw Error('expired-cert')
    return leaf
  }finally{raw.fill(0)}
}

// CMS 签名只能证明内容完整，来源另由本轮华为 TLS 授权请求、摘要与证书绑定核实。
// 系统信任、安装、运行时 JIT 仍须分别验收。
export async function checkProfile(bytes,leaf,udid,target=amclTarget,recordDevices) {
  const outer=pkijs.ContentInfo.fromBER(bytes)
  if(outer.contentType!=='1.2.840.113549.1.7.2')throw Error('cms')
  const cms=new pkijs.SignedData({schema:outer.content})
  if(!cms.encapContentInfo.eContent || cms.signerInfos.length!==1 ||
     !(await cms.verify({signer:0,checkChain:false},engine)))throw Error('cms')
  const data=Buffer.from(cms.encapContentInfo.eContent.getValue())
  if(!data.length || data.length>131072)throw Error('cms')
  const p=JSON.parse(data.toString('utf8'))
  const info=p['bundle-info'], devices=p['debug-info']?.['device-ids']
  if(p.type!=='debug'||info?.['bundle-name']!==target.bundle)throw Error('profile-package')
  if(!Array.isArray(devices)||!devices.some(d=>typeof d==='string'&&/^[0-9A-F]{64}$/i.test(d)&&
     (udid===null||d.toUpperCase()===udid)))throw Error('profile-device')
  if(typeof info['development-certificate']!=='string'||
    !new X509Certificate(info['development-certificate']).raw.equals(leaf.raw))throw Error('profile-cert')
  const from=p.validity?.['not-before'],until=p.validity?.['not-after']
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(until)||from>nowSec()||until<=nowSec())throw Error('profile-time')
  const acls=p.acls?.['allowed-acls']??[]
  if(!Array.isArray(acls)||target.acl.some(x=>!acls.includes(x)))throw Error('profile-acl')
  // 离线导入时只在私有存储中绑定合规的设备摘要，不把完整设备列表返回页面或模型。
  if(recordDevices)recordDevices([...new Set(devices.filter(s=>typeof s==='string'&&/^[0-9a-f]{64}$/i.test(s))
    .map(d=>sha(d.toUpperCase())))])
  return {deviceCount:devices.length,expires:Math.min(until,Math.floor(Date.parse(leaf.validTo)/1000)),hasIdentifier:!!info['app-identifier']}
}

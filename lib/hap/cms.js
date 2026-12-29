import {createPrivateKey,createPublicKey,X509Certificate,sign,verify,randomBytes,webcrypto} from 'node:crypto'
import * as asn1 from 'asn1js'
import * as pki from 'pkijs'
import {checkProfile,sha} from '../p4/pki.js'

// 只接受本机已选定的 ECDSA 调试身份。使用 Node 的原生密钥句柄和签名接口，
// ASN.1 结构由 asn1js 编码，外层 CMS 和 Profile 再由 PKI.js 独立验签。
const oid=value=>new asn1.ObjectIdentifier({value})
const seq=(...value)=>new asn1.Sequence({value})
const set=(...value)=>new asn1.Set({value})
const tagged=(...value)=>new asn1.Constructed({idBlock:{tagClass:3,tagNumber:0},value})
const octets=valueHex=>new asn1.OctetString({valueHex})
const one=()=>new asn1.Integer({value:1})
const enc=x=>Buffer.from(x.toBER(false))
const idData='1.2.840.113549.1.7.1',signedData='1.2.840.113549.1.7.2'
const engine=new pki.CryptoEngine({name:'haplink',crypto:webcrypto,subtle:webcrypto.subtle})
const attribute=(name,value)=>seq(oid(name),set(value))
const alg=()=>seq(oid('2.16.840.1.101.3.4.2.1'),new asn1.Null())
const spki=k=>k.export({type:'spki',format:'der'})

// 标准 DER 的定长容器。子节点由 asn1js 编码，证书保留原始 DER。
// 证书集合、颁发者、算法标识等在同一份 HAP 的几十个原生库间完全相同，
// 每次签名只需重新编码摘要、签名值及外层长度。
function container(tag,...encoded){
  const length=encoded.reduce((n,b)=>n+b.length,0)
  if(!Number.isSafeInteger(length)||length>0xffffff)throw Error('worker-output')
  const n=length<128?0:length<256?1:length<65536?2:3
  const head=Buffer.alloc(2+n)
  head[0]=tag;head[1]=n?128+n:length
  if(n)head.writeUIntBE(length,2,n)
  return Buffer.concat([head,...encoded],head.length+length)
}
function cmsEncoder(privateKey,leaf,chain){
  const certificate=pki.Certificate.fromBER(leaf.raw)
  const sid=enc(seq(certificate.issuer.toSchema(),certificate.serialNumber))
  const certSet=container(0xa0,...chain.map(c=>c.raw))
  const version=enc(one()),digestAlgorithm=enc(alg()),digestSet=enc(set(alg()))
  const signatureAlgorithm=enc(seq(oid('1.2.840.10045.4.3.2')))
  const signedType=enc(oid(signedData)),detachedInfo=enc(seq(oid(idData)))
  const contentType=enc(attribute('1.2.840.113549.1.9.3',oid(idData)))
  const signedTime=enc(attribute('1.2.840.113549.1.9.5',new asn1.UTCTime({valueDate:new Date()})))
  const owner=enc(attribute('1.3.6.1.4.1.2011.2.376.1.4.1',new asn1.Utf8String({value:'DEBUG_LIB_ID'})))
  return (data,detached=false)=>{
    const attrs=[contentType,signedTime,
      enc(attribute('1.2.840.113549.1.9.4',octets(Buffer.from(sha(data),'hex'))))]
    if(detached)attrs.push(owner)
    attrs.sort(Buffer.compare)
    const signed=container(0x31,...attrs)
    const signature=sign('sha256',signed,privateKey)
    if(!verify('sha256',signed,leaf.publicKey,signature))throw Error('worker-verify')
    const signer=container(0x30,version,sid,digestAlgorithm,container(0xa0,...attrs),signatureAlgorithm,enc(octets(signature)))
    const content=detached?detachedInfo:enc(seq(oid(idData),tagged(octets(data))))
    const inner=container(0x30,version,digestSet,content,certSet,container(0x31,signer))
    return container(0x30,signedType,container(0xa0,inner))
  }
}

export async function verifyApplication(cms,data,leaf){
  const outer=pki.ContentInfo.fromBER(cms)
  if(outer.contentType!==signedData)throw Error('worker-verify')
  const sd=new pki.SignedData({schema:outer.content})
  if(sd.signerInfos.length!==1||!sd.encapContentInfo.eContent||
    !Buffer.from(sd.encapContentInfo.eContent.getValue()).equals(data)||
    !await sd.verify({signer:0,checkChain:false},engine))throw Error('worker-verify')
  const sid=sd.signerInfos[0].sid
  const selected=sd.certificates.filter(c=>c.serialNumber?.isEqual(sid.serialNumber)&&c.issuer.isEqual(sid.issuer))
  if(selected.length!==1||!enc(selected[0].toSchema()).equals(leaf.raw))throw Error('worker-binding')
}
export async function signingIdentity(material,target){
  let raw,leaf,key,chain,profile
  try{
    if(!material?.pkcs8||!material.chain||!material.profile)throw Error()
    raw=Buffer.from(material.pkcs8,'base64')
    const encoded=Buffer.from(material.chain,'base64')
    profile=Buffer.from(material.profile,'base64')
    if(raw.length>16384||encoded.length>131072||profile.length>131072)throw Error()
    const pem=encoded.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
    chain=(pem||[encoded]).map(b=>new X509Certificate(b))
    if(!chain.length||chain.length>8||chain.filter(c=>!c.ca).length!==1)throw Error()
    leaf=chain.find(c=>!c.ca)
    key=createPrivateKey({key:raw,type:'pkcs8',format:'der'})
    if(leaf.publicKey.asymmetricKeyType!=='ec'||!['P-256','P-384'].includes(leaf.publicKey.export({format:'jwk'}).crv)||
       !spki(leaf.publicKey).equals(spki(createPublicKey(key)))||!leaf.subject||
       !(Date.parse(leaf.validFrom)<=Date.now()&&Date.now()<Date.parse(leaf.validTo)))throw Error()
  }catch{throw Error('worker-key')}finally{raw?.fill(0)}
  await checkProfile(profile,leaf,null,target)
  return {leaf,profile,encode:cmsEncoder(key,leaf,[leaf,...chain.filter(c=>c!==leaf)])}
}

// 本地自检使用两个临时密钥。测试证书与设备无关，绝不创建可安装票据。
// 私钥只存在于当前调用的原生对象中，不写备份或访问华为服务。
async function temporaryKey(label){
  const pair=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const cert=new pki.Certificate()
  cert.version=2
  const id=randomBytes(16);id[0]=1
  cert.serialNumber=new asn1.Integer({valueHex:id})
  for(const name of [cert.issuer,cert.subject]){
    name.typesAndValues.push(new pki.AttributeTypeAndValue({type:'2.5.4.3',value:new asn1.Utf8String({value:label})}))
  }
  cert.notBefore.value=new Date(Date.now()-60000)
  cert.notAfter.value=new Date(Date.now()+3600000)
  await cert.subjectPublicKeyInfo.importKey(pair.publicKey,engine)
  await cert.sign(pair.privateKey,'SHA-256',engine)
  const leaf=new X509Certificate(enc(cert.toSchema()))
  const raw=Buffer.from(await webcrypto.subtle.exportKey('pkcs8',pair.privateKey))
  try{return {leaf,encode:cmsEncoder(createPrivateKey({key:raw,type:'pkcs8',format:'der'}),leaf,[leaf])}}
  finally{raw.fill(0)}
}
export async function trialIssuer(){
  const app=await temporaryKey('haplink Offline Test')
  const issuer=await temporaryKey('haplink Offline Profile')
  return async target=>{
    const now=Math.floor(Date.now()/1000)
    const doc={'version-name':'2.0.0','version-code':2,uuid:randomBytes(16).toString('hex'),type:'debug',
      validity:{'not-before':now-30,'not-after':now+1800},
      'bundle-info':{'developer-id':'OFFLINE-TEST','development-certificate':app.leaf.toString(),
        'bundle-name':target.bundle,apl:'normal','app-feature':'hos_normal_app'},
      acls:{'allowed-acls':target.acl},permissions:{'restricted-permissions':[]},
      'debug-info':{'device-ids':['0'.repeat(64)],'device-id-type':'udid'},issuer:'Offline test only'}
    const profile=issuer.encode(Buffer.from(JSON.stringify(doc)))
    await checkProfile(profile,app.leaf,null,target)
    return {profile,leaf:app.leaf,encode:app.encode}
  }
}

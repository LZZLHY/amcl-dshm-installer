import { X509Certificate } from 'node:crypto'
import { app,sha } from './pki.js'

// 对照 AMCL 公开的 appId 摘要，只识别公钥类别，不携带、不下载第三方密钥。
const known = new Map([
  ['174a3c531c5496ec2c67036c0fb1767d1205ae1b1d5b1a6d563a329cf494aa95','小白调试助手'],
  ['840d4d336a14729207d481bce6be35cb842a616fb62d726d3f552ab127b1f48d','HoKit']
])
function publicSource(key) {
  if(key.asymmetricKeyType!=='ec')return ''
  const jwk=key.export({format:'jwk'})
  const point=Buffer.concat([Buffer.from([4]),Buffer.from(jwk.x,'base64url'),Buffer.from(jwk.y,'base64url')])
  return known.get(sha(app+'_'+point.toString('base64')))||''
}

// 列表只传回本地已授权流程；对语义不明、发布证书或日期无效的条目拒绝复用。
export async function publicCandidate(cloud,row) {
  if(String(row?.certType)!=='1'||typeof row?.certObjectId!=='string')throw Error('cert-choice')
  const bytes=await cloud.material(row.certObjectId)
  const pem=bytes.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
  const leaves=(pem||[bytes]).map(x=>new X509Certificate(x)).filter(x=>!x.ca)
  if(leaves.length!==1)throw Error('cert-choice')
  const leaf=leaves[0]
  const source=publicSource(leaf.publicKey)
  if(!(Date.parse(leaf.validFrom)<=Date.now()&&Date.parse(leaf.validTo)>Date.now()))throw Error('cert-choice')
  return {leaf,bytes,source:source||('调试证书 '+sha(leaf.raw).slice(0,10)),fingerprint:sha(leaf.raw),date:new Date(leaf.validTo).toISOString().slice(0,10)}
}

// 浏览器只接收证书名称、日期、公钥类型和重复关系。没有私钥的证书不能直接用于签名。
export async function inspectTeam(cloud,signal) {
  const all=await cloud.certificates()
  if(all.length>40)throw Error('cert-list')
  const rows=[]
  const keys=new Map()
  for(const cert of all){
    signal.throwIfAborted()
    if(!cert || typeof cert!=='object')throw Error('cert-list')
    const kind=String(cert.certType??'')
    const type=kind==='1'?'调试':kind==='2'?'发布':'类型待核实'
    const row={number:rows.length+1,type,label:String(cert.certName||'未命名').slice(0,96),verified:false}
    rows.push(row)
    if(type==='发布'||typeof cert.certObjectId!=='string')continue
    try{
      const bytes=await cloud.material(cert.certObjectId)
      const pem=bytes.toString('ascii').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g)
      const leaf=(pem||[bytes]).map(x=>new X509Certificate(x)).filter(c=>!c.ca)
      if(leaf.length!==1)continue
      const x=leaf[0],spki=sha(x.publicKey.export({type:'spki',format:'der'}))
      const from=Date.parse(x.validFrom),to=Date.parse(x.validTo)
      if(!Number.isFinite(from)||!Number.isFinite(to))continue
      const prior=keys.get(spki)
      if(!prior)keys.set(spki,row.number)
      Object.assign(row,{verified:true,from:new Date(from).toISOString().slice(0,10),to:new Date(to).toISOString().slice(0,10),
        dateValid:from<=Date.now()&&Date.now()<to,duplicateOf:prior||0,source:publicSource(x.publicKey),algorithm:x.publicKey.asymmetricKeyType})
    }catch(e){
      if(signal.aborted||e.message==='expired'||e.message==='identity')throw e
      // 部分记录没有可重新获取的证书对象。既不猜证书用途，也不把“未能核实”当作闲置。
    }
  }
  return rows
}

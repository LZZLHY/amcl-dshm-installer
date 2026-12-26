// 只能搭配 host-fixtures 测试构建使用。一次性身份留在进程或匿名管道内。
// 传入宿主测试程序和一份本人有权调试的未签名 HAP。工作目录取自显式测试输出路径。
import {seal,parseResults} from '../lib/hap/worker.js'
import {inspectHap,fileDigest} from '../lib/hap/archive.js'
import {imported} from '../lib/hap/import.js'
import {mobileKey,pairKey} from '../lib/link/account.js'
import {checkCert,checkProfile,sha} from '../lib/p4/pki.js'
import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {writeFile,copyFile,unlink,mkdtemp,rm} from 'node:fs/promises'
import assert from 'node:assert/strict'

const [binary,source,root]=process.argv.slice(2).map(x=>resolve(x))
const temp=await mkdtemp(join(root,'trial-'))
const local=name=>join(temp,name)
function run(mode,ok=true){
  const proc=spawnSync(binary,[mode,temp],{encoding:'utf8',cwd:temp,maxBuffer:1024*1024,timeout:90000})
  assert.equal(proc.status,ok?0:1,'unexpected result from '+mode+' '+(/HAP_FAIL [a-z]+/.exec(proc.stdout)?.[0]||''))
  return proc.stdout
}
try{
  const target=await inspectHap(source)
  await copyFile(source,local('input-0.hap'))
  await writeFile(local('plan.json'),JSON.stringify([target]))
  const trial=JSON.parse(run('fixture').split('\n')[0])
  const leaf=checkCert(Buffer.from(trial.chain,'base64'),{privateKey:trial.pkcs8})
  await checkProfile(Buffer.from(trial.profile,'base64'),leaf,null,target)
  console.log('Independent CMS verification and key binding passed')
  const exchange=async(identity,bad=false,phase=null)=>{
    const pub=/HAP_SESSION (\S+)/.exec(run('key'))[1]
    const record=JSON.parse(seal(pub,identity,target.sha256))
    if(bad)record.data=(record.data.charAt(0)==='A'?'B':'A')+record.data.slice(1)
    await writeFile(local('wrapped.json'),JSON.stringify(record))
    const result=run('export',phase===null)
    await unlink(local('wrapped.json'))
    if(phase){assert.match(result,new RegExp('HAP_FAIL '+phase+'\\b'));return}
    const [row]=parseResults(result,1)
    assert.equal(row.certificate,sha(leaf.raw))
    assert.equal(row.profile,sha(Buffer.from(trial.profile,'base64')))
    assert.equal(row.sha256,await fileDigest(local('output.hap')))
    await assert.rejects(inspectHap(local('output.hap')),/hap-signed/)
    await unlink(local('output.hap'))
    console.log('Validated signed copy',target.bundle,row.bytes,row.sha256)
  }
  await exchange(trial,true,'transport')
  await exchange(trial)
  const alias='lab'
  const password=randomUUID()
  const gen=spawnSync('python',['-B','-c',[
    'import base64,sys,json',
    'from cryptography.hazmat.primitives import serialization as s',
    'from cryptography.hazmat.primitives.serialization import pkcs12',
    'from cryptography import x509',
    'd=json.load(sys.stdin)',
    'k=s.load_der_private_key(base64.b64decode(d["pkcs8"]),None)',
    'c=x509.load_der_x509_certificate(base64.b64decode(d["leaf"]))',
    'print(base64.b64encode(pkcs12.serialize_key_and_certificates(b"lab",k,c,None,s.BestAvailableEncryption(d["password"].encode()))).decode())'
  ].join('\n')],{input:JSON.stringify({pkcs8:trial.pkcs8,leaf:leaf.raw.toString('base64'),password}),encoding:'utf8'})
  assert.equal(gen.status,0,'Python cryptography fixture failed')
  const model={p12:gen.stdout.trim(),chain:trial.chain,profile:trial.profile,alias,password,keyPassword:''}
  await assert.rejects(imported(model,{...target,bundle:'invalid.test.change'}),/profile-package/)
  const backup={file:model.p12,password,keyPassword:''}
  await assert.rejects(mobileKey({...backup,password:randomUUID()}),/import-key/)
  const pairing=await pairKey({certificates:async()=>[{certType:'1',id:'100',certObjectId:'sample'}],
    material:async()=>Buffer.from(trial.chain,'base64')},backup)
  assert.equal(pairing.fingerprint,sha(leaf.raw))
  console.log('Single P12 matched to a simulated team without specifying a certificate, alias or profile')
  const identity=await imported(model,target)
  await exchange({...identity,password:randomUUID(),keyPassword:randomUUID()},false,'key')
  await exchange(identity)
  assert.equal(target.sha256,await fileDigest(source))
  console.log('Encrypted PKCS8 and P12 export passed. Bad envelope, wrong package and wrong password refused.')
}finally{await rm(temp,{recursive:true,force:true})}

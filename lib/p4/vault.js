import { lstat,mkdir,open,readFile,rename,unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { scrypt,randomBytes,createCipheriv,createDecipheriv } from 'node:crypto'
import { promisify } from 'node:util'
import { app,sha } from './pki.js'

const derive=promisify(scrypt)
const params={N:32768,r:8,p:3,maxmem:64*1024*1024}
const aad=Buffer.from('AMCL-Lab-Developer-v1')
const magic=Buffer.from('P4V1')

// 每个账号、团队单独保存。口令由本人在手机页面输入，仅用于本地加密材料，登录授权不落盘。
export async function vault(home,uid,team) {
  const dir=join(home,'amcl-lab-p4')
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory())throw Error('vault')
  const path=join(dir,sha(JSON.stringify([app,uid,team]))+'.bin')
  const exists=async()=>{
    const s=await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e})
    if(s&&(!s.isFile()||s.size>8388608||s.size<49))throw Error('vault')
    return !!s
  }
  return {
    exists,
    async unlock(password,create) {
      if(typeof password!=='string'||password.length<12||password.length>256)throw Error('password')
      const present=await exists()
      if(present===create)throw Error('vault-changed')
      const blob=present?await readFile(path):null
      const salt=blob?blob.subarray(4,20):randomBytes(16)
      const key=await derive(password,salt,32,params)
      let draft=null
      if(blob){
        let plain
        try{
          if(!blob.subarray(0,4).equals(magic))throw Error()
          const dec=createDecipheriv('aes-256-gcm',key,blob.subarray(20,32))
          dec.setAAD(aad)
          dec.setAuthTag(blob.subarray(32,48))
          plain=Buffer.concat([dec.update(blob.subarray(48)),dec.final()])
          draft=JSON.parse(plain.toString('utf8'))
          if(draft.schema!==1||draft.uid!==uid||draft.team!==team||draft.bundle!==app||
             !/^amcl_lab_[0-9a-f]{20}$/.test(draft.alias))throw Error()
        }catch{key.fill(0);throw Error('unlock')}finally{plain?.fill(0)}
      }
      let revision=blob?sha(blob):null,closed=false
      return {
        draft,close(){closed=true;key.fill(0)},
        async save(record) {
          if(closed||record.uid!==uid||record.team!==team||record.bundle!==app)throw Error('vault')
          const iv=randomBytes(12)
          const enc=createCipheriv('aes-256-gcm',key,iv)
          enc.setAAD(aad)
          const body=Buffer.concat([enc.update(JSON.stringify(record),'utf8'),enc.final()])
          const file=Buffer.concat([magic,salt,iv,enc.getAuthTag(),body])
          if(file.length>8388608)throw Error('vault')
          const tmp=path+'.'+randomBytes(12).toString('hex')+'.part'
          const handle=await open(tmp,'wx',0o600)
          try{
            try{await handle.writeFile(file);await handle.sync()}finally{await handle.close()}
            if(closed||((await exists())?sha(await readFile(path)):null)!==revision)throw Error('vault-changed')
            await rename(tmp,path)
            revision=sha(file)
            if(sha(await readFile(path))!==revision)throw Error('vault')
          }finally{await unlink(tmp).catch(()=>{})}
        }
      }
    }
  }
}

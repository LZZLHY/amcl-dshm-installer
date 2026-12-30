// Synthetic ZIP for host tests only. No runnable app or developer credentials.
import {crc32,deflateRawSync} from 'node:zlib'

export function testZip(extra=[],bundle='org.example.tablet'){
  const app={bundleName:bundle,versionName:'1.0',versionCode:7,minAPIVersion:6000020}
  const module={name:'entry',type:'entry',deviceTypes:['tablet']}
  const pack={summary:{app:{bundleName:bundle,version:{name:'1.0',code:7}},modules:[{distro:{moduleType:'entry',moduleName:'entry'}}]}}
  const data=[],table=[]
  let offset=0
  for(const [name,content,compressed,descriptor] of [['module.json',JSON.stringify({app,module}),true],['pack.info',JSON.stringify(pack)],...extra]){
    const filename=Buffer.from(name),raw=Buffer.from(content)
    const bytes=compressed?deflateRawSync(raw):raw
    const head=Buffer.alloc(30),cd=Buffer.alloc(46)
    head.writeUInt32LE(0x04034b50)
    head.writeUInt16LE(20,4);head.writeUInt16LE(descriptor?2056:2048,6)
    head.writeUInt16LE(compressed?8:0,8)
    head.writeUInt32LE(crc32(raw),14)
    head.writeUInt32LE(bytes.length,18);head.writeUInt32LE(raw.length,22)
    head.writeUInt16LE(filename.length,26)
    cd.writeUInt32LE(0x02014b50);head.copy(cd,6,4)
    cd.writeUInt32LE(offset,42)
    const trailer=Buffer.alloc(descriptor?16:0)
    if(descriptor){trailer.writeUInt32LE(0x08074b50);head.copy(trailer,4,14,26);head.fill(0,14,26)}
    offset+=30+filename.length+bytes.length+trailer.length
    data.push(head,filename,bytes,trailer);table.push(cd,filename)
  }
  const dir=Buffer.concat(table),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  for(const i of [8,10])end.writeUInt16LE(table.length/2,i)
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16)
  return Buffer.concat([...data,dir,end])
}

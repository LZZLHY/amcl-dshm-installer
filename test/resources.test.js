import test from 'node:test'
import assert from 'node:assert/strict'
import {describeApp,resourceTable} from '../lib/hap/resources.js'
import {imageData} from '../lib/hap/artwork.js'

const buf=(...pieces)=>Buffer.concat(pieces.map(p=>Buffer.isBuffer(p)?p:Buffer.from(p)))
const word=(...nums)=>{
  const b=Buffer.alloc(nums.length*4)
  nums.forEach((n,i)=>b.writeUInt32LE(n,i*4))
  return b
}
function value(s,legacy=false){
  const data=Buffer.from(s+(legacy?'\0':''))
  const n=Buffer.alloc(2);n.writeUInt16LE(data.length)
  return buf(n,data)
}
const cfg=[[],[0,0x656e],[0,0x7a68],[0,0x7a68,1,0x434e]]
const text=['base','Name','通用中文','简体名称']
// 独立构造两代资源索引，同一 ID 有多个语言配置，顺序不能决定结果。
function table(v2){
  const header=Buffer.alloc(v2?140:136)
  header.write(v2?'RestoolV2 6.1.0':'Restool 6.0.0')
  header.writeUInt32LE(cfg.length,132)
  const start=header.length+cfg.reduce((sum,a)=>sum+12+a.length*4,0)
  const keys=cfg.map((a,i)=>buf('KEYS',word(v2?i:start+16*i,a.length/2,...a)))
  const id=16777221,name='EntryAbility_label'
  let result
  if(v2){
    const n=start+16+24+name.length,info=n+12,vals=12+cfg.length*8
    const payload=[],pairs=[]
    let p=info+vals
    for(const i of [1,3,0,2]){
      pairs.push(word(i,p));const b=value(text[i]);payload.push(b);p+=b.length
    }
    header.writeUInt32LE(n,136)
    result=buf(header,...keys,'IDSS',word(n-start,1,1,9,n-start-16,1,id,info,name.length),name,
      'DATA',word(12+vals,1,id,vals,cfg.length),...pairs,...payload)
  }else{
    const groups=[],payload=[]
    let p=start+16*cfg.length
    for(let i=0;i<cfg.length;i++){
      const b=buf(word(9,id),value(text[i],true),value(name,true))
      groups.push(buf('IDSS',word(1,id,p)))
      payload.push(word(b.length),b)
      p+=4+b.length
    }
    result=buf(header,...keys,...groups,...payload)
  }
  result.writeUInt32LE(result.length,128)
  return result
}

for(const v2 of [false,true]){
  test('Restool '+(v2?'V2':'V1')+' 按启动项、资源 ID 和简体语言选名，支持符号引用',async()=>{
    const data=table(v2),lookup=resourceTable(data)
    assert.equal(lookup(9,16777221),'简体名称')
    assert.equal(lookup(9,'EntryAbility_label'),'简体名称')
    assert.equal(lookup(19,16777221),'')
    const manifest={app:{label:'Application'},module:{name:'entry',mainElement:'Other',
      abilities:[{name:'Other',label:'后台组件'},{name:'Launcher',label:'$string:EntryAbility_label',
        skills:[{actions:['ohos.want.action.home'],entities:['entity.system.home']}]}]}}
    const result=await describeApp(manifest,new Map([['resources.index',true]]),async()=>data)
    assert.equal(result.title,'简体名称');assert.deepEqual(result.art,[])
  })
  test('Restool '+(v2?'V2':'V1')+' 拒绝越界、超大计数和截断，仍能显示清单中的直接名称',async()=>{
    const data=table(v2)
    for(const corrupt of [data.subarray(0,137),Buffer.from(data).fill(255,132,136),
      Buffer.from(data).fill(0,data.indexOf('IDSS'),data.indexOf('IDSS')+4),
      Buffer.from(data).fill(255,data.indexOf('KEYS')+8,data.indexOf('KEYS')+12)]){
      assert.throws(()=>resourceTable(corrupt))
      const result=await describeApp({app:{label:'修订版'},module:{name:'entry'}},new Set(['resources.index']),async()=>corrupt)
      assert.equal(result.title,'修订版')
    }
  })
}

test('仅从包内匹配图层，支持背景色、符号与资源路径，禁用路径穿越和外链',async()=>{
  const files=new Set(['resources/base/media/main.json','resources/base/media/星.png','resources/base/media/icon.png'])
  const app={label:'  示例   ',icon:'$media:main'}
  const from=(bg,fg)=>describeApp({app,module:{name:'entry'}},files,null,async()=>({'layered-image':{background:bg,foreground:fg}}))
  const result=await from('#ffdd6611','entry/resources/base/media/星.png')
  assert.deepEqual(result,{title:'示例',art:[{color:'#dd6611ff'},{path:'resources/base/media/星.png'}]})
  assert.equal((await from('#cc2200','$media:icon')).art.length,2)
  for(const bad of ['file:///tmp/x','https://example.org/a.png','../icon.png','$media:main','data:image/svg+xml,hi'])
    assert.deepEqual((await from('#cc2200',bad)).art,[])
})
test('不把控制字符、双向伪装、未解析的资源符号当成应用名',async()=>{
  for(const label of ['a\nb','a\u202eb','\u2066','x'.repeat(97),'$string:missing','$string:1234']){
    const r=await describeApp({app:{label},module:{name:'entry'}},new Set())
    assert.equal(r.title,'')
  }
})
test('图标仅接受限量的本地图片和静态 SVG，拒绝脚本、外链、动画和超大尺寸',()=>{
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 0h16v16z"/></svg>'
  assert.match(imageData(Buffer.from(svg),'i.svg'),/^data:image\/svg\+xml;base64,/)
  for(const x of ['<script/>','<image href="https://example.org"/>','<path onload="test()"/>','<style/>',
    '<path fill="url(https://example.org)"/>','<animate/>','<foreignObject/>','<?xml-stylesheet href="https://example.org"?>']){
    assert.throws(()=>imageData(Buffer.from(svg.replace('<path',x+'<path')),'i.svg'))
  }
  const png=Buffer.from('89504e470d0a1a0a0000000d494844520000001000000010080600000000000000000000004944415400000000','hex')
  assert.match(imageData(png,'pic.png'),/^data:image\/png;base64,/)
  png.writeUInt32BE(9000,16)
  assert.throws(()=>imageData(png,'pic.png'))
  assert.throws(()=>imageData(Buffer.from('not an image'),'pic.png'))
})

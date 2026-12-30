import {TextDecoder} from 'node:util'

const valid=(w,h)=>w>0&&h>0&&w<=2048&&h<=2048
const png=Buffer.from([137,80,78,71,13,10,26,10])
function raster(b){
  if(b.length<24)return
  if(b.subarray(0,8).equals(png)&&b.readUInt32BE(8)===13&&b.toString('latin1',12,16)==='IHDR'){
    if(!valid(b.readUInt32BE(16),b.readUInt32BE(20)))return
    for(let p=8;p+12<=b.length;){
      const name=b.toString('latin1',p+4,p+8)
      if(name==='acTL')return
      if(name==='IDAT')return 'png'
      p+=12+b.readUInt32BE(p)
    }
  }
  if(b[0]===255&&b[1]===216){
    for(let p=2;p+9<b.length&&p<131072;){
      if(b[p++]!==255)return
      while(b[p]===255)p++
      const marker=b[p++],n=b.readUInt16BE(p)
      if(n<2||p+n>b.length)return
      if([192,193,194].includes(marker))return n>=8&&valid(b.readUInt16BE(p+5),b.readUInt16BE(p+3))?'jpeg':''
      p+=n
    }
  }
  if(b.length>=30&&b.toString('latin1',0,4)==='RIFF'&&b.toString('latin1',8,12)==='WEBP'){
    const fmt=b.toString('latin1',12,16)
    if(fmt==='VP8 '&&valid(b.readUInt16LE(26)&16383,b.readUInt16LE(28)&16383))return 'webp'
    if(fmt==='VP8L'&&b[20]===47&&valid((b.readUInt32LE(21)&16383)+1,((b.readUInt32LE(21)>>>14)&16383)+1))return 'webp'
    if(fmt==='VP8X'&&!(b[20]&2)&&valid(b.readUIntLE(24,3)+1,b.readUIntLE(27,3)+1))return 'webp'
  }
}

// 只接受静态图元。SVG 仅用作 img 的 data URL，永远不拼进 DOM 或作为独立文档提供。
function vector(b){
  if(b.length>192*1024)return false
  const body=new TextDecoder('utf-8',{fatal:true}).decode(b).trim().replace(/^<\?xml\s[^<>]*\?>\s*/,'')
  if(!/^<svg[\s>]/.test(body)||!/<\/svg>\s*$/.test(body))return false
  if(/[&\\@]|<!|<\?|(?:\s|:)(?:on\w+|href|src|style|base)\s*=|(?:javascript|data|file):/i.test(body))return false
  if(/url\s*\(/i.test(body.replace(/url\(#[\w.-]+\)/g,'')))return false
  if(/<(?!\/?(?:svg|g|title|desc|defs|linearGradient|radialGradient|stop|clipPath|path|rect|circle|ellipse|line|polyline|polygon)(?:\s|\/?>))/.test(body))return false
  return (body.match(/</g)||[]).length<=2500
}

export function imageData(b,path){
  let mime=raster(b)
  if(!mime&&/\.svg$/i.test(path)&&vector(b))mime='svg+xml'
  if(!mime)throw Error('hap-icon')
  return 'data:image/'+mime+';base64,'+b.toString('base64')
}

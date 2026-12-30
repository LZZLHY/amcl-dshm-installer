import {lookup} from 'node:dns'
import {isIP,BlockList} from 'node:net'

// 备用线路只能提供同一份公开 HAP 的字节。任何身份资料、清单、工具和 API 都不走这里。
const gateways=new Map([['gh-proxy','https://gh-proxy.com/'],['ghfast','https://ghfast.top/'],['ghproxy','https://ghproxy.net/']])
const cdn=new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'])
const reject=()=>{throw Error('link-source')}
const denied=new BlockList()
for(const [addr,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3],
])denied.addSubnet(addr,bits,'ipv4')
const global6=new BlockList()
global6.addSubnet('2000::',3,'ipv6')
for(const [addr,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])
  denied.addSubnet(addr,bits,'ipv6')

export function publicAddress(addr){
  const family=isIP(addr)
  if(family===4)return !denied.check(addr,'ipv4')
  return family===6&&!addr.includes('%')&&global6.check(addr,'ipv6')&&!denied.check(addr,'ipv6')
}
// 使用系统分流的设备可能把固定下载域名映射到本机代理的虚拟网段。
// 仅内置域名和 GitHub 下载 CDN 接受该映射。自选镜像始终要求真实公网地址。
const virtual=new BlockList()
virtual.addSubnet('198.18.0.0',15,'ipv4')
const managedHosts=new Set([...cdn,...[...gateways.values()].map(v=>new URL(v).hostname)])
export function relayAddress(host,addr){
  return publicAddress(addr)||managedHosts.has(host)&&isIP(addr)===4&&virtual.check(addr,'ipv4')
}

// 在实际建连的 lookup 内核对地址。TLS 仍核验域名，禁止二次解析、跨域复用和跳回内网。
export function publicLookup(host,options,done){
  lookup(host,{all:true,family:options.family||0},(err,records)=>{
    if(err||!records?.length)return done(Error('link-network'))
    if(records.some(r=>!relayAddress(host,r.address)))return done(Error('link-source'))
    if(options.all)done(null,records)
    else done(null,records[0].address,records[0].family)
  })
}
function checkHost(url){
  const host=url.hostname
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.hash||isIP(host)||
     !/^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(host)||
     /\.(local|internal|localhost|home|test|invalid|example|lan|arpa|onion)$/i.test(host))reject()
  return url
}
export function parseVia(value){
  if(typeof value!=='string'||value.length>2048||/[\s\\?#\x00-\x1f\x7f]|%2[ef]|%5c|%0[ad]|\/\.{1,2}(?:\/|$)/i.test(value))reject()
  if(value==='auto'||value==='official'||gateways.has(value))return value
  if(!/^https:\/\/[a-z0-9.-]+(?:\/|$)/i.test(value))reject()
  let url
  try{url=checkHost(new URL(value))}catch{reject()}
  if(/(^|\.)(github\.com|githubusercontent\.com|lovedhy\.cn)$/.test(url.hostname))reject()
  if(url.pathname!=='/'&&!/\.hap$/i.test(url.pathname))reject()
  return url.href
}
export function alternateUrl(item,via){
  const key=parseVia(via)
  const url=new URL(gateways.get(key)||key)
  if(url.pathname==='/')return new URL(url.href+item.url)
  // GitHub 加速前缀必须指向原始附件；独立镜像只接收同名的公开 HAP。
  if(url.pathname.includes('://')){
    if(url.pathname!=='/'+item.url)reject()
  }else{
    let segments
    try{segments=url.pathname.slice(1).split('/').map(decodeURIComponent)}catch{reject()}
    if(segments.at(-1)!==item.name||segments.length>15||
      segments.some(p=>!p||p.length>220||!/^[\p{L}\p{N}_.+() -]+$/u.test(p)))reject()
  }
  return url
}
export function checkAlternateHop(url,origin){
  checkHost(url)
  if(url.origin!==origin&&!cdn.has(url.hostname))reject()
  return url
}

// 只有官方文件名、版本和摘要已确定后才可换源。代理不会被记录为更新来源。
export function transferPlan(item,official,via,source){
  if(via==='official'||!item.repo&&via==='auto')return {routes:official,relays:new Set()}
  const ref=source(item.url)
  if(!ref.tag||!ref.asset||ref.asset!==item.name||ref.tag!==item.tag||ref.repo.toLowerCase()!==item.repo?.toLowerCase()||
     !/^[a-f0-9]{64}$/.test(item.sha256)||!Number.isSafeInteger(item.size)||item.size<=0)reject()
  const relay=alternateUrl(item,via==='auto'?'gh-proxy':via)
  return {routes:via==='auto'?[...official,relay]:[relay],relays:new Set([relay])}
}

export function nextVia(previous){
  const used=new Set(previous.map(v=>gateways.get(v==='auto'?'gh-proxy':v)||v))
  return [...gateways].find(([,url])=>!used.has(url))?.[0]||'official'
}

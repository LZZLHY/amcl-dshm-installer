// 只向本机页面交付实测字节数。分段回退至顺序下载时不重复计数。
export function byteProgress(report,stage,total,now=Date.now){
  let last=-1,stamp=-Infinity
  return completed=>{
    if(!Number.isSafeInteger(total)||total<1||!Number.isSafeInteger(completed)||
      completed<=last||completed<0||completed>total)return
    const time=now()
    if(completed!==total&&time-stamp<500)return
    last=completed;stamp=time
    report(stage,{progress:{completed,total}})
  }
}

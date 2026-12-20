function cents(s){
 if(!/^\d{1,7}(\.\d{1,2})?$/.test(String(s)))throw Error('请输入金额，最多两位小数')
 return Math.round(Number(s)*100)
}
function split(s,n){
 const t=cents(s)
 if(!Number.isInteger(n)||n<1||n>500)throw Error('请核对数量')
 return Array.from({length:n},(_,i)=>Math.floor(t/n)+(i<t%n?1:0))
}
const code=s=>String(s||'').trim().toUpperCase()
function key(u,sku){return JSON.stringify([code(sku||u.sku),code(u.size),code(u.color)])}
function match(units,bindings,barcode){
 const b=bindings.find(x=>x.barcode===barcode)
 if(!b)return -2
 const hits=units.map((u,i)=>u.state==='待验'&&u.sku&&u.size&&(key(u)===b.key||(u.alias&&key(u,u.alias)===b.key))?i:-1).filter(i=>i>=0)
 if(hits.length>1&&hits.some(i=>units[i].order!==units[hits[0]].order))return -3
 return hits.length?hits[0]:-1
}
const next={'待验':['已验','异常'],'异常':['待验','退货中'],'已售':['已验'],'已验':['已售','寄售在途','退货中'],'寄售在途':['得物寄售','已验'],'得物寄售':['已售','退回在途'],'退回在途':['已验'],'退货中':['已退款','异常']}
module.exports={cents,split,key,match,next,code}


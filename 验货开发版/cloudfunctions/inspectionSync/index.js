const cloud=require('wx-server-sdk')
const crypto=require('crypto')
cloud.init({env:cloud.DYNAMIC_CURRENT_ENV})
const db=cloud.database(),name='inspection_snapshots_v1'
let ready=false
exports.main=async event=>{
 if(!event||typeof event!=='object')throw Error('请求格式异常')
 const {OPENID,APPID}=cloud.getWXContext()
 if(!OPENID||!APPID||typeof event.user!=='string'||!event.user.trim()||event.user.length>100)throw Error('需要有效的微信身份和账号')
 const id=crypto.createHash('sha256').update(JSON.stringify([APPID,OPENID,event.user])).digest('hex').slice(0,32)
 const col=db.collection(name)
 if(!ready){
   try{await db.createCollection(name)}catch(e){await col.where({_id:id}).limit(1).get()}
   ready=true
 }
 const current=(await col.where({_id:id}).limit(1).get()).data[0]
 if(event.action==='read')return current?{version:current.version,body:current.body}:{version:0}
 if(event.action!=='save'||!Number.isSafeInteger(event.version)||event.version<0||typeof event.body!=='string'||Buffer.byteLength(event.body)>700000)throw Error('数据格式或大小异常')
 let data
 try{data=JSON.parse(event.body)}catch(_){throw Error('记录 JSON 无法解析')}
 if(!data||!Array.isArray(data.packs)||!data.packs.length||data.packs.length>2000||!Array.isArray(data.bindings)||data.bindings.length>10000)throw Error('包裹或条码记录数量异常')
 let units=0
 for(const pack of data.packs){
  if(!pack||typeof pack.no!=='string'||!pack.no||!Array.isArray(pack.units)||!pack.units.length)throw Error('包裹明细格式异常')
  units+=pack.units.length
  if(pack.units.length>500||units>5000)throw Error('商品明细数量超过限制')
  for(const unit of pack.units){
   if(!unit||!Number.isSafeInteger(unit.cents)||unit.cents<0||!Array.isArray(unit.events||[]))throw Error('商品成本或流水格式异常')
   for(const item of unit.events||[])if(!item||typeof item.state!=='string'||!Number.isFinite(Number(item.at))||item.amount!=null&&(!Number.isSafeInteger(item.amount)||item.amount<0))throw Error('流水金额或时间格式异常')
  }
 }
 const version=current?current.version:0
 if(version!==event.version)return {conflict:true}
 const next={body:event.body,version:version+1,updatedAt:Date.now()}
 if(!version)await col.add({data:{_id:id,...next}})
 else if((await col.where({_id:id,version}).update({data:next})).stats.updated!==1)return {conflict:true}
 return {version:next.version}
}

const assert=require('node:assert/strict')
const {sync}=require('./miniprogram/pages/check/sync')
async function test(){
 let remote={version:0}
 const call=async x=>{
   if(x.action==='read')return remote
   assert.equal(x.version,remote.version)
   remote={version:x.version+1,body:x.body}
   return remote
 }
 const empty={packs:[],bindings:[]}
 const a=await sync({packs:[{no:'A',units:[{photo:'private',events:[{amount:123}]}]}],bindings:[]},call)
 assert(!remote.body.includes('private'))
 const b=await sync(empty,call)
 assert.equal(b.packs[0].units[0].events[0].amount,123)
 b.dirty=true
 b.packs[0].units[0].state='已售'
 await sync(b,call)
 await assert.rejects(sync({...a,dirty:true},call),/冲突/)
 const c=await sync(a,call)
 assert.equal(c.packs[0].units[0].photo,'private')
 assert.equal(c.packs[0].units[0].state,'已售')
 console.log('PASS sync')
}
test()

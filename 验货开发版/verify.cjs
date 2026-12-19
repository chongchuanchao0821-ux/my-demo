const assert=require('assert/strict'), L=require('./miniprogram/pages/check/logic')
for(let n=1;n<=100;n++){
 const a=L.split('344.98',n)
 assert.equal(a.reduce((x,y)=>x+y,0),34498)
 assert.ok(Math.max(...a)-Math.min(...a)<=1)
}
let page,db
global.Page=p=>page=p
global.wx={showToast(){},setStorageSync(k,v){db=v},showModal(o){o.success({confirm:true,content:'10'})}}
require('./miniprogram/pages/check/check')
page.setData=p=>Object.assign(page.data,p)
page.db={packs:[],bindings:[]}
page.showPack('JD01')
Object.assign(page.data.form,{sku:'W36CR07002',alias:'W36CR07001B',size:'S M',order:'1',color:'黑'})
page.append()
Object.assign(page.data.form,{sku:'OTHER',size:'S',order:'2'})
page.append()
page.data.total='344.98'
page.save()
assert.equal(page.data.pending,3)
assert.equal(L.match(page.data.units,[],'123'),-2)
const b=[{barcode:'123',key:L.key(page.data.units[0],'W36CR07001B')}]
assert.equal(L.match(page.data.units,b,'123'),0)
page.accept(0,'123')
assert.equal(page.data.pending,2)
assert.equal(L.match(page.data.units,db.bindings,'123'),-1)
for(const s of ['寄售在途','得物寄售','退回在途','已验','退货中','已退款'])page.move({currentTarget:{dataset:{i:0,s}}})
assert.equal(db.packs[0].units[0].refund,'10.00')
assert.equal(db.packs[0].units[0].state,'已退款')
console.log('PASS')

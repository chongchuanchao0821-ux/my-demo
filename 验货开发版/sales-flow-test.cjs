const assert=require('node:assert/strict')
let page,saved
global.Page=definition=>{page=definition}
global.wx={showToast(){},setStorageSync(_key,value){saved=value},showModal(options){options.success({confirm:true,content:'30'})}}
require('./miniprogram/pages/check/check')
page.data={}
page.setData=patch=>Object.assign(page.data,patch)
page.key='test-ledger'
page.db={packs:[{no:'P1',at:1,units:[{sku:'SHOE',size:'43',color:'黑',cents:2000,state:'已验',events:[]}]}],bindings:[]}
page.showPack('P1')
page.move({currentTarget:{dataset:{i:0,s:'已售'}}})
assert.equal(page.data.units[0].state,'已售')
assert.equal(page.data.units[0].sale,'30.00')
assert.equal(saved.packs[0].units[0].events[0].amount,3000)
page.move({currentTarget:{dataset:{i:0,s:'销售退回'}}})
assert.equal(page.data.units[0].state,'已验')
const {report}=require('./miniprogram/pages/check/ledger')
const r=report(saved.packs)
assert.equal(r.sales,'30.00')
assert.equal(r.returns,'30.00')
assert.equal(r.cogs,'0.00')
assert.equal(r.available,1)
page.db={packs:[{no:'P2',units:[{sku:'COAT',size:'M',color:'黑',cents:5000,state:'已售',events:[{state:'已售',at:2}]}]}],bindings:[]}
page.showPack('P2')
page.move({currentTarget:{dataset:{i:0,s:'补录销售'}}})
assert.equal(page.data.units[0].events.length,1)
assert.equal(page.data.units[0].events[0].amount,3000)
assert.equal(report(page.db.packs).sold,1)
console.log('PASS sales flow')

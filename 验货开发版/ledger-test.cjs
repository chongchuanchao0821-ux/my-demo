const assert=require('node:assert/strict')
const {report}=require('./miniprogram/pages/check/ledger')
const data=[{no:'P1',units:[
 {sku:'A',color:'黑',size:'M',cents:2000,state:'已售',sale:'30.00',events:[{state:'已售',amount:3000,at:new Date(2026,0,2).getTime()}]},
 {sku:'B',color:'白',size:'L',cents:1500,state:'已验',events:[]},
 {sku:'C',color:'蓝',size:'S',cents:1000,state:'已退款',refund:'8.00',events:[{state:'已退款',amount:800,at:new Date(2026,0,3).getTime()}]},
 {sku:'D',color:'红',size:'XL',cents:2000,state:'已验',events:[{state:'费用',amount:200,at:new Date(2026,0,4).getTime()}]}
]}]
const r=report(data)
assert.equal(r.units,4)
assert.equal(r.available,2)
assert.equal(r.sold,1)
assert.equal(r.purchase,'65.00')
assert.equal(r.sales,'30.00')
assert.equal(r.returns,'0.00')
assert.equal(r.purchaseRefunds,'8.00')
assert.equal(r.fees,'2.00')
assert.equal(r.cogs,'20.00')
assert.equal(r.profit,'8.00')
assert.equal(r.cash,'-29.00')
assert.equal(r.stock.length,2)
assert.equal(r.trend.length,1)
const legacy=report([{no:'OLD',units:[{state:'已售',cents:2500,sale:'41.20',updatedAt:new Date(2026,1,4).getTime(),events:[]}]}])
assert.equal(legacy.sales,'41.20')
assert.equal(legacy.cogs,'25.00')
assert.equal(legacy.profit,'16.20')
console.log('PASS ledger')

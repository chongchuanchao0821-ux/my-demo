const assert=require('node:assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const a='申通快递 773123456789203\n手机尾号 2473\n淘宝\n商品1 全黑 -;43 ×1 ¥273.92 黑武士\n商品2 本白 -;175/XL ×1 ¥186.66\n商品3 全黑 -;43 ×1 ¥286.39'
const b='订单编号 5123456789000000001\n实付款 ¥931.66\n数量 1\n尺码 170/L\n颜色 本白\n商品1 本白 -;170/L ×1 ¥184.69'
const read=(...parts)=>parse(parts.join('\n---\n'))
for(const rows of [[a,b],[a,a,b],[a,b,b],[a,b.replace('商品1','商品1 全黑 -;43 ×1 ¥286.39\n商品2')]]){
 const {f,total,items}=read(...rows)
 assert.equal(f.qty,'4')
 assert.equal(f.color,'全黑、本白、全黑、本白')
 assert.equal(f.size,'43 175/XL 43 170/L')
 assert.equal(f.expressNo,'773123456789203')
 assert.equal(f.phoneTail,'2473')
 assert.equal(items[0].detail,'黑武士')
 assert.equal(total,'931.66')
}
assert.equal(read(a).f.qty,'3')
assert.equal(read(b,a).f.qty,'4')
assert.equal(read(a.replace('175/XL','待核对'),b).f.qty,'4')
assert.throws(()=>read(a,'快递单号 773123456789205\n'+b))
console.log('PASS mixed orders')

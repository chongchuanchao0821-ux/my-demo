const assert=require('node:assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const sample=String.raw`天猫
天空蓝81154;165cm ¥599
大促价保 假一赔四 极速退款x1
商品总价 商品总价
¥599
运费 运费（快递）
店铺优惠 店铺优惠
官方立减 官方立减
- ¥10
- ¥100
0夫
购物金充值权益金
购物金本金
红包（部分使用满1000减125消费券)
主播折扣券
实付款
支付方式：
- ¥14.95
- ¥348.77
-¥51.93>
- ¥73.35
¥0
支付宝支付`
for(const text of [sample,sample.replace(/\n/g,'\\\n').replace(/-/g,'\\-')]){
 const row=parse(text)
 assert.equal(row.total,'348.77')
 assert.equal(row.candidate,'81154')
 assert.equal(row.f.style,undefined)
 assert.equal(row.f.qty,'1')
 assert.equal(row.f.size,'165CM')
}
for(const bad of ['- ¥10\n','红包（部分使用满1000减125消费券)\n','- ¥14.95','购物金本金','- ¥348.77'])assert.equal(parse(sample.replace(bad,'')).total,'')
assert.equal(parse(sample.replace('¥348.77','¥338.77').replace('¥0','¥10')).total,'348.77')
console.log('PASS columns')

const wrapped=parse('天猫\n圆通速递 YT1234567891234\n羽绒内胆-远山蓝，男款女士拍小1\n码，AB12345678X2;L[女款110-130斤 男款120-140斤]')
assert.equal(wrapped.f.platform,'淘宝')
assert.equal(wrapped.f.expressNo,'YT1234567891234')
assert.equal(wrapped.f.style,'AB12345678X2')
assert.equal(wrapped.f.size,'L')
assert.equal(wrapped.f.color,'远山蓝')
assert.equal(parse('淘宝').f.platform,'淘宝')

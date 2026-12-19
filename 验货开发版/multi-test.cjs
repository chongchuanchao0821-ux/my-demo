const assert=require('node:assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const input='淘宝\n商品1 天空蓝 01234;170CM ×1\n商品2 蓝黑色调 00389;170CM ×1\n购物金本金 -¥597.5\n实付款 ¥0'
for(const t of [input,input+'\n---\n'+input,'天猫\n天空蓝01234;170cm\n退款x1\n蓝黑色调00389;170cm\n退款x1\n购物金本金 -¥597.5\n实付款 ¥0']){
 const {f,items,total}=parse(t)
 assert.equal(f.qty,'2')
 assert.equal(f.size,'170CM 170CM')
 assert.equal(f.color,'天空蓝、蓝黑色调')
 assert.equal(items[1].code,'00389')
 assert.equal(f.platform,'淘宝')
 assert.equal(total,'597.50')
 let page
 global.Page=p=>page=p
 if(!require.cache[require.resolve('./miniprogram/pages/check/check')]){
   require('./miniprogram/pages/check/check')
   page.data.form=f
   page.setData=x=>Object.assign(page.data,x)
   page.preview=()=>{}
   page.append()
   assert.deepEqual(page.data.rows.map(x=>[x.color,x.size]),[['天空蓝','170CM'],['蓝黑色调','170CM']])
 }
}
assert.equal(parse(input.replace('×1','×?')).f.qty,undefined)
assert.equal(parse(input.replace('×1','×2')).f.qty,'3')
console.log('PASS multi')

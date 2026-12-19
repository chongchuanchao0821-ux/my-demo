const assert=require('assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const jd='京东快递 JDVB74414219153\n订单编号 370429000097498\n【男款】云雾白295-1,41\n【男款】云雾白295-1,42\n【男款】云雾白295-1,43\n品牌购物卡本金 -¥344.98\n合计¥0'
assert.equal(parse(jd).f.qty,'3')
assert.equal(parse(jd).total,'344.98')
assert.equal(parse('天猫\n购物金本金-¥348.77\n实付款¥0').total,'348.77')
assert.equal(parse('商品总价¥915\n品牌购物卡本金\n-¥544.98\n合计¥0').total,'')
assert.equal(parse('C36CAY6098C，幻影黑，中性，S\n合计¥272.89').f.style,'C36CAY6098C')
assert.throws(()=>parse('订单号12345678901\n订单号12345678902'))
let page;const db={}
global.Page=p=>page=p
global.wx={showModal(o){if(o.success)o.success({confirm:true})},getStorageSync:k=>db[k],setStorageSync(k,v){db[k]=v},showToast(){}}
require('./miniprogram/pages/add/add')
page.setData=d=>Object.assign(page.data,d)
page.onLoad();page._user={username:'test'};page.draftKey='test';page.data.drafts=[]
page._raw=jd;page.extract();page.fillForm({style:'AGCW295-1'})
assert.equal(page.data.average,'114.99')
page.saveDraft();page.restore({currentTarget:{dataset:{i:0}}});page.save()
assert.equal(db.test.length,0)
assert.equal(Math.round(db.express_orders_v1[0].cost*3*100),34498)
console.log('PASS')

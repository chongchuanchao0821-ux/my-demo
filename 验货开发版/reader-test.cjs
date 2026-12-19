const assert=require('assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const ocr=require('./miniprogram/utils/ocr')
const read=require('./miniprogram/utils/order-reader')()
async function test(){
 let n=0
 ocr.recognize=async s=>{n++;return [{DetectedText:s}]}
 assert.deepEqual(await Promise.all([read('a').result,read('a').result]),['a','a'])
 assert.equal(n,1)
 assert.equal(parse('购物金本金100\n总成本110\n另付现金10').total,'110.00')
 assert.equal(parse('采购成本100\n实付金额110').total,'')
 assert.equal(parse('手机后四位：００２３').f.phoneTail,'0023')
 assert.equal(parse('手机尾号0088\n138****1234').f.phoneTail,undefined)
 assert.equal(parse('订单编号：\n００１２３４５６７８９０１２３４５６７８９').f.orderNo,'001234567890123456789')
 const page=require('./miniprogram/pages/add/fast')
 Object.assign(page,{data:{},setData(x){Object.assign(this.data,x)},extract(){}})
 global.wx={getFileSystemManager:()=>({readFile:r=>r.success({data:r.filePath})})}
 await page.runShots(['A','B'].map(tempFilePath=>({file:{tempFilePath,size:10}})),false,'cloud')
 await page.reviseShots({currentTarget:{dataset:{i:0}}})
 assert.equal(page._raw,'B')
 assert.equal(n,3)
 console.log('PASS reader')
}
test().catch(e=>{console.error(e);process.exitCode=1})

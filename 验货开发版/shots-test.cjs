const assert=require('assert/strict')
const {parse}=require('./miniprogram/utils/purchase')
const ocr=require('./miniprogram/utils/ocr')
const page=require('./miniprogram/pages/add/fast')
const rows=['订单编号：１２３４５６７８９０','手机尾号：1234','快递单号 SF12345678901','货号：AGCW295-1','实付金额\n￥\n128.50','数量2']
let active=0,peak=0,calls=[],preview=0
global.wx={getFileSystemManager:()=>({readFile:r=>r.success({data:r.filePath})})}
ocr.recognize=async id=>{
 calls.push(id)
 peak=Math.max(++active,peak)
 await new Promise(r=>setTimeout(r,id==='0'?20:2))
 active--
 if(calls.filter(x=>x===id).length===1){
   if(id==='1')throw Error('模拟失败')
   if(id==='3')return []
 }
 return [{text:rows[id]}]
}
Object.assign(page,{data:{},setData(x){Object.assign(this.data,x)},extract(){preview++}})
const shots=()=>rows.map((_,i)=>({file:{tempFilePath:String(i),size:60},text:''}))
async function test(){
 await page.runShots(shots(),false,'cloud')
 assert.equal(peak,2)
 assert.equal(page.data.failed,2)
 assert.equal(preview,0)
 await page.runShots(page.data.shots,false,'cloud')
 assert.deepEqual(calls.slice(6),['1','3'])
 assert.equal(preview,1)
 assert.equal(page._raw,rows.join('\n---\n'))
 const {f,total}=parse(page._raw)
 assert.equal(total,'128.50')
 assert.equal(f.orderNo,'1234567890')
 assert.equal(f.phoneTail,'1234')
 assert.equal(f.expressNo,'SF12345678901')
 assert.equal(f.style,'AGCW295-1')
 assert.equal(parse('138****5678').f.phoneTail,'5678')
 assert.equal(parse('成本 99.90').total,'99.90')
 assert.equal(parse('实付¥1,299.00').total,'')
 assert.equal(parse('成本100\n实付99').total,'')
 const pending=page.runShots(shots(),false,'cloud')
 page.clearQuick()
 await pending
 assert.equal(page._raw,'')
 assert.equal(preview,1)
 const stillReading=page.runShots(shots(),false,'cloud')
 page._form={cost:'42.00'}
 page.cancelRead()
 await stillReading
 assert.equal(page.data.busy,false)
 assert.equal(page._form.cost,'42.00')
 assert.equal(preview,1)
 console.log('PASS shots')
}
test().catch(e=>{console.error(e);process.exitCode=1})

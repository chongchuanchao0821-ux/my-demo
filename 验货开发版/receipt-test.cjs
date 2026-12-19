// Run 'node receipt-test.cjs [optional local screenshot.jpg]' after 'node sync-ocr.cjs'.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {parse}=require('./miniprogram/utils/purchase')
const {recognizePixels}=require('./miniprogram/utils/receipt')
const {readLocal,anchorLines,nativeText}=require('./miniprogram/utils/device-ocr')
const ocr=require('./miniprogram/utils/ocr')
const cloud=require('./cloudfunctions/ocr')
const page=require('./miniprogram/pages/add/fast')

const raw=[
  '申通快递 779909900112345 复制',
  '【已揽件】(13500001234) 已揽收',
  '收件人 86-195****0621 号码保护中',
  '天猫 旗舰店',
  '本白-高充绒【男女同款】；170/L[【男码175/L】]',
  'x1','商品总价','¥759','运费','¥0','店铺优惠','-¥500','红包','-¥71.62',
  '实付款','¥187.38','支付方式：支付宝支付','订单编号：','5123000014000000529 复制'
].join('\n')
const row=parse(raw)
assert.equal(row.f.orderNo,'5123000014000000529')
assert.equal(row.f.expressNo,'779909900112345')
assert.equal(row.f.phoneTail,'0621')
assert.equal(row.f.platform,'淘宝')
assert.equal(row.f.color,'本白')
assert.equal(row.f.size,'170/L')
assert.equal(row.f.qty,'1')
assert.equal(row.f.style,undefined)
assert.equal(row.total,'187.38')
assert.equal(parse('尺码 170/L').f.qty,undefined)
assert.equal(parse('实付款 187·38').total,'187.38')
assert.equal(parse('商品总价 ¥759\n运费 ¥0\n店铺优惠 -¥500').total,'')
assert.equal(parse('【揽件】(13500001234)').f.phoneTail,undefined)
assert.equal(parse('揽件 13500001234').f.expressNo,undefined)
assert.equal(parse('下一笔\n运单号 772212345678900\n手机尾号 0042').f.phoneTail,'0042')
assert.throws(()=>parse(raw+'\n订单号 1111111111111111'))
assert.deepEqual(ocr.extractExpressNos(raw.split('\n').map(text=>({text}))),['779909900112345'])
assert.equal(ocr.friendlyError({errMsg:'cloud.callFunction:fail -404012 polling exceed max timeout retry (callId: xyz)'}).includes('xyz'),false)
const anchor=(x,y,text)=>({text,box:[{x,y},{},{x:x+.05,y:y+.02}]})
assert.deepEqual(anchorLines([anchor(.75,.51,'¥87.54'),anchor(.2,.5,'实付款'),anchor(.22,.64,'订单号')]),['实付款 ¥87.54','订单号'])
async function test(){
  let sends=0,stops=0
  const ws=global.wx={
    createVKSession(config){
      assert.equal(config.track.OCR.mode,2)
      const events={}
      return {
        start(cb){cb(null)},
        on(name,fn){events[name]=fn},
        runOCR(){events.updateAnchors([{text:'货号：ABC12345'}])},
        stop(){stops++},destroy(){}
      }
    },
    cloud:{callFunction(){sends++;return Promise.reject({errCode:-404012})}}
  }
  assert.deepEqual(await nativeText({width:1,height:1,data:new Uint8Array(4)}),['货号：ABC12345'])
  assert.equal(stops,1)
  await assert.rejects(ocr.recognize('AAAA'),/超时/)
  await assert.rejects(ocr.recognize('a'.repeat(500001)),/太大/)
  assert.equal(sends,1)
  const wrong=await cloud.main({imageBase64:'not-an-image',diagnostic:'private'})
  assert.equal(wrong.ok,false)
  assert.equal(JSON.stringify(wrong).includes('private'),false)
  assert.equal(JSON.stringify(wrong).includes('not-an-image'),false)
  assert.deepEqual(recognizePixels(new Uint8Array(80*40*4).fill(255),80,40),[])
  if(process.argv[2]){
    const src=fs.readFileSync(process.argv[2])
    const jpg=require('./cloudfunctions/ocr/node_modules/jpeg-js').decode(src,{useTArray:true})
    ws.createOffscreenCanvas=()=>({
      createImage(){return {width:jpg.width,height:jpg.height,set src(s){this.onload()}}},
      getContext:()=>({fillRect(){},drawImage(){},getImageData:()=>jpg})
    })
    const direct=await readLocal('local')
    const parsed=parse(direct.text)
    if(process.argv[3])assert.equal(parsed.f.expressNo,process.argv[3])
    if(/^YT/.test(parsed.f.expressNo)){
      // Exercise the same carrier row with and without a floating phone handle.
      const {width:w,height:h}=jpg
      for(const shade of [255,76]){
        const pixels=new Uint8Array(jpg.data)
        for(let y=Math.floor(h*.08);y<h*.16;y++){
          for(let x=Math.ceil(w*.96);x<w;x++){
            const offset=4*(y*w+x)
            pixels.fill(shade,offset,offset+3)
          }
        }
        const result=parse(recognizePixels(pixels,w,h).join('\n'))
        assert.equal(result.f.expressNo,parsed.f.expressNo)
      }
    }
    const same=await cloud.main({receiptVersion:2,imageBase64:src.toString('base64')})
    assert.equal(same.ok,true)
    const remote=parse(same.texts.map(t=>t.text).join('\n'))
    assert.deepEqual(remote.f,parsed.f)
    assert.equal(remote.total,parsed.total)
    const legacy=await cloud.main({imageBase64:src.toString('base64')})
    assert.equal(legacy.ok,true)
    assert.ok(!legacy.texts.some(x=>/^尺码 \d+\//.test(x.text)))
    assert.ok(parsed.f.orderNo&&parsed.f.expressNo&&parsed.f.phoneTail&&parsed.total)
    let previews=0
    Object.assign(page,{data:{},setData(d){Object.assign(this.data,d)},extract(){previews++}})
    await page.runShots([{file:{tempFilePath:'local',size:src.length},text:''}])
    assert.equal(page._raw,direct.text)
    assert.equal(page.data.failed,0)
    assert.equal(previews,1)
    assert.equal(sends,1,'Automatic read must never upload')
    const late=page.runShots([{file:{tempFilePath:'cancelled'},text:''}])
    page.clearQuick()
    await late
    assert.equal(page._raw,'')
    assert.equal(previews,1)
  }
  console.log('PASS receipt, device OCR, cloud compatibility and privacy')
}
test().catch(e=>{console.error(e);process.exitCode=1})

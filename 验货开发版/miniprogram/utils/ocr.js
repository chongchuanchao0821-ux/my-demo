const cloudSync = require('./cloud-sync')
const {readLocal} = require('./device-ocr')

function choosePhoto() {
  return new Promise((resolve,reject)=>wx.chooseMedia({
    count:1, mediaType:['image'],sourceType:['camera','album'],sizeType:['original'],
    success:r=>{
      const file=(r.tempFiles||[])[0]
      if(file)resolve(file)
      else reject(Error('未选择图片'))
    },
    fail:e=>reject(Error(String(e&&e.errMsg||'').includes('cancel')?'CANCEL':'选择图片失败'))
  }))
}

function readFile(path) {
  return new Promise((resolve,reject)=>wx.getFileSystemManager().readFile({
    filePath:path,encoding:'base64',success:r=>resolve(r.data),fail:()=>reject(Error('图片读取失败'))
  }))
}
function compress(src,width,quality) {
  if(typeof wx.compressImage!=='function')return Promise.resolve(src)
  return new Promise(resolve=>wx.compressImage({
    src,quality,compressedWidth:width,
    success:r=>resolve(r.tempFilePath||src),fail:()=>resolve(src)
  }))
}
async function cloudImage(file) {
  // Bound the entire base64 body, not merely the source JPEG size.
  const src=file.tempFilePath
  const small=file.size>0&&file.size<=350000
  if(small){
    const raw=await readFile(src)
    if(raw.length<=500000)return raw
  }
  for(const [width,quality] of [[1080,83],[900,74],[750,62]]){
    const path=await compress(src,width,quality)
    if(path===src&&file.size>500000)break
    const data=await readFile(path)
    if(data.length<=500000)return data
  }
  throw Error('图片压缩后仍偏大，请裁剪掉无关区域再重试')
}
function chooseImageBase64() {return choosePhoto().then(cloudImage)}

function friendlyError(e) {
  const message=String(e&&(e.message||e.errMsg)||'')
  if(Number(e&&e.errCode)===-404012||/-404012|timeout|timed out|超时/i.test(message)){
    return '云端识别超时。可用本机识别，或从相册提取文字后粘贴'
  }
  if(/cloud\.callFunction|network|request:fail|网络/i.test(message))return '云端暂时无法连接，请改用本机识别或粘贴文字'
  return message.length>0&&message.length<100?message:'识别失败，请换图或粘贴文字'
}
async function recognize(imageBase64) {
  if(!cloudSync.isConfigured()||!wx.cloud||!wx.cloud.callFunction)throw Error('未开启云识别，请用本机识别或粘贴文字')
  if(!imageBase64||imageBase64.length>500000)throw Error('图片太大，请裁剪后重试')
  let response
  try{
    response=await wx.cloud.callFunction({name:'ocr',data:{imageBase64,receiptVersion:2}})
  }catch(err){throw Error(friendlyError(err))}
  const r=response&&response.result
  if(!r||r.imageBase64||r.ok!==true)throw Error(r&&r.error||'云端没有返回识别结果，请用本机识别')
  return r.texts||[]
}

function extractExpressNos(texts) {
  const selected=[],other=[]
  const raw=(texts||[]).map(t=>String(t.text||'').replace(/[ \t]/g,'').toUpperCase()).join('\n')
  const keys=/(?:快递单号|物流单号|运单号|快递编号|快递|速递|速运|邮政):?\n?([A-Z0-9-]{9,35})/g
  let match
  while((match=keys.exec(raw)))if(/\d{6}/.test(match[1])&&!/^1[3-9]\d{9}$/.test(match[1]))selected.push(match[1])
  for(const line of raw.split('\n')){
    if(/订单|收件人|手机号|联系电话/.test(line))continue
    for(const part of line.split(/[^A-Z0-9-]+/)){
      if(/^(JD[A-Z]{0,4}|YT|SF|ZTO|YD|STO)\d{8,20}(-\d+)*$/.test(part))selected.push(part)
      else if(/^\d{10,16}$/.test(part)&&!/^1[3-9]\d{9}$/.test(part))other.push(part)
    }
  }
  return Array.from(new Set(selected.length?selected:other))
}

async function scanAndRecognize(){
  const file=await choosePhoto()
  const {text}=await readLocal(file.tempFilePath,{fullText:true})
  const texts=text.split('\n').filter(Boolean).map(text=>({text}))
  return {texts,candidates:extractExpressNos(texts),fullText:text}
}
module.exports={chooseImageBase64,cloudImage,recognize,friendlyError,extractExpressNos,scanAndRecognize}

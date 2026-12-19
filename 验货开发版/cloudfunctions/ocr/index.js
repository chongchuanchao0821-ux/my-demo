'use strict'
// No logging or echo of requests, no persisted pictures, no API keys.
// The release script copies the same field recognizer used by the client.
const {recognizePixels} = require('./receipt')
const VERSION = 'receipt-1.2.8'
const MAX_BYTES = 1800 * 1024
const MAX_PIXELS = 5300000
function acceptJPEG(buf) {
  let i=2
  while(i+9<buf.length && buf[i]===255) {
    while(i<buf.length&&buf[i]===255)i++
    const tag=buf[i++]
    if(tag===0xda||tag===0xd9||i+7>buf.length)return false
    const size=buf.readUInt16BE(i)
    if(size<2||i+size>buf.length)return false
    if(tag===0xc0||tag===0xc1||tag===0xc2) {
      const w=buf.readUInt16BE(i+5),h=buf.readUInt16BE(i+3)
      return w>=100&&h>=40&&w*h<=MAX_PIXELS&&w<=6000&&h<=10000
    }
    i+=size
  }
  return false
}
let jpeg
async function loadCodec(){
  const decoder = await import('@jsquash/jpeg/decode.js')
  const bin = require('fs').readFileSync(require.resolve('@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm'))
  await decoder.init(await WebAssembly.compile(bin),{print:()=>{},printErr:()=>{}})
  return decoder.default
}
async function decode(source) {
  if(typeof source!=='string'||!source||source.length>MAX_BYTES*4/3||
      source.length%4||/[^a-zA-Z0-9+/=]/.test(source))return null
  const buf = Buffer.from(source,'base64')
  if(buf.length<24||buf.length>MAX_BYTES)return null
  if(buf[0]===255 && buf[1]===216){
    if(!acceptJPEG(buf))return null
    if(!jpeg)jpeg=loadCodec().catch(()=>null)
    const read=await jpeg
    if(read)return read(buf)
    return require('jpeg-js').decode(buf,{
      useTArray:true, maxResolutionInMP:MAX_PIXELS/1000000,
      maxMemoryUsageInMB:76, tolerantDecoding:false
    })
  }
  if(buf.readUInt32BE(0)===0x89504e47 && buf.readUInt32BE(4)===0x0d0a1a0a &&
      buf.readUInt32BE(8)===13 && buf.toString('ascii',12,16)==='IHDR' &&
      buf.readUInt32BE(16)*buf.readUInt32BE(20)<=MAX_PIXELS && buf[24]===8 && buf[28]===0){
    return require('pngjs').PNG.sync.read(buf)
  }
  return null
}
exports.main = async event => {
  const start=Date.now()
  if(!event || !event.imageBase64)
    return {ok:false,version:VERSION,error:'请选择订单截图'}
  try {
    const image=await decode(event.imageBase64)
    if(!image)return {ok:false,version:VERSION,error:'请使用较小的 JPG 或 PNG 截图'}
    const {width,height,data}=image
    const decoded=Date.now()
    const lines=recognizePixels(data,width,height,decoded+1550)
    if(!lines.length)return {ok:false,version:VERSION,error:'未找到清晰的订单字段，请用手机提取文字后粘贴'}
    const texts=lines.slice(0,80).map(line=>{
      // Clients before 1.2.2 interpret a slash as two separate sizes.
      const text=event.receiptVersion===2?line:line.replace(/^尺码 1\d{2}\//,'尺码 ')
      return {text}
    })
    return {ok:true,version:VERSION,texts,decodeMs:decoded-start,readMs:Date.now()-decoded}
  } catch (_) {
    return {ok:false,version:VERSION,error:'无法解码，请裁剪为清晰的订单截图'}
  }
}

const ocr=require('./ocr')
// Keep successful results only for this form. Identical concurrent requests share a promise.
module.exports=function createReader(){
 const cache=new Map()
 return function read(base){
   if(cache.has(base))return {hit:true,result:cache.get(base)}
   let timer
   const timeout=new Promise((_,reject)=>{
     timer=setTimeout(()=>reject(Error('云端识别超时，请改用本机识别或粘贴文字')),11000)
   })
   const result=Promise.race([Promise.resolve().then(()=>ocr.recognize(base)),timeout])
     .then(lines=>{
       const list=Array.isArray(lines)?lines:[lines]
       const text=list.map(l=>typeof l==='string'?l:l&&(l.text||l.DetectedText||l.words)||'').join('\n').trim()
       if(!text)throw Error('没有读到文字，请裁掉空白或换清晰截图')
       return text
     }).then(text=>{clearTimeout(timer);return text},e=>{
       clearTimeout(timer)
       if(cache.get(base)===result)cache.delete(base)
       throw e
     })
   if(base.length<=500000){
     if(cache.size>=6)cache.delete(cache.keys().next().value)
     cache.set(base,result)
   }
   return {hit:false,result}
 }
}

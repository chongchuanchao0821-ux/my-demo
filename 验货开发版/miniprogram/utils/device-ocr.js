const {recognizePixels}=require('./receipt')


// Keep the original aspect ratio. Only rasterize one screenshot per device at once.
let pending=Promise.resolve()
function sequential(operation) {
  const next=pending.then(operation,operation)
  pending=next.then(()=>{},()=>{})
  return next
}

function readCanvas(src) {
  return new Promise((resolve,reject)=>{
    if(typeof wx.createOffscreenCanvas!=='function')return reject(Error('当前微信不支持本机读图'))
    let timer=null,finished=false,canvas,img
    function finish(error,frame){
      if(finished)return
      finished=true
      clearTimeout(timer)
      if(img){img.onload=null;img.onerror=null}
      if(canvas){try{canvas.width=canvas.height=1}catch(_){}}
      if(error)reject(Error(error))
      else resolve(frame)
    }
    timer=setTimeout(()=>finish('手机读图超时，请换用相册里的截图'),5500)
    try {
      canvas=wx.createOffscreenCanvas({type:'2d',width:1,height:1})
      img=canvas.createImage()
      img.onerror=()=>finish('图片无法打开，请选 JPG 或 PNG 截图')
      img.onload=()=>{
        if(finished)return
        try {
          const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height
          if(!w||!h)return finish('没有读取到图片尺寸')
          const scale=Math.min(1,1440/w,4096/h,Math.sqrt(5300000/(w*h)))
          const width=Math.round(w*scale),height=Math.round(h*scale)
          if(width<140||height<60)return finish('图片过长或分辨率过低，请分段截图')
          canvas.width=width
          canvas.height=height
          const ctx=canvas.getContext('2d')
          ctx.fillStyle='#ffffff'
          ctx.fillRect(0,0,width,height)
          ctx.drawImage(img,0,0,width,height)
          const pixels=ctx.getImageData(0,0,width,height)
          finish(null,{width,height,data:pixels.data})
        }catch(_){finish('本机读图失败，请裁剪截图或换图')}
      }
      img.src=src
    }catch(_){finish('当前微信暂时无法读取这张图')}
  })
}

function anchorLines(list) {
  const anchors=(list||[]).filter(a=>a&&String(a.text||'').trim())
  if(!anchors.length)return []
  const plain=()=>anchors.map(a=>String(a.text).trim())
  if(anchors.some(a=>!a.box||!a.box[0]||!a.box[2]))return plain()
  const cells=anchors.map(a=>{
    const p=a.box[0],q=a.box[2]
    return {x:p.x,cy:(p.y+q.y)/2,h:Math.abs(q.y-p.y),text:String(a.text).trim()}
  })
  if(cells.some(c=>!isFinite(c.x)||!isFinite(c.cy)||!c.h))return plain()
  cells.sort((a,b)=>a.cy-b.cy)
  const rows=[]
  for(const c of cells){
    let row=rows[rows.length-1]
    if(!row||c.cy-row.cy>Math.min(c.h,row.h)*.5){
      row={cy:c.cy,h:c.h,cells:[]}
      rows.push(row)
    }
    row.cells.push(c)
  }
  return rows.map(row=>row.cells.sort((a,b)=>a.x-b.x).map(c=>c.text).join(' '))
}

// WeChat's static VK recognition can recover fields outside the order layout.
function nativeText(frame) {
  return new Promise(resolve=>{
    if(typeof wx.createVKSession!=='function')return resolve([])
    let session=null,done=false,started=false,addTimer
    const timer=setTimeout(()=>finish([]),4000)
    function finish(lines) {
      if(done)return
      done=true
      clearTimeout(timer)
      clearTimeout(addTimer)
      if(session){
        if(started){try{session.stop()}catch(_){}}
        try{session.destroy()}catch(_){}
      }
      resolve(lines)
    }
    try{
      session=wx.createVKSession({version:'v1',track:{OCR:{mode:2}}})
      if(!session||!session.runOCR)return finish([])
      session.start(error=>{
        if(done)return
        if(error)return finish([])
        started=true
        try{
          session.on('updateAnchors',anchors=>{
            const lines=anchorLines(anchors)
            if(lines.length)finish(lines)
          })
          session.on('addAnchors',anchors=>{
            const lines=anchorLines(anchors)
            if(lines.length){
              clearTimeout(addTimer)
              addTimer=setTimeout(()=>finish(lines),150)
            }
          })
          const {data,width,height}=frame
          session.runOCR({frameBuffer:data.buffer,width,height})
        }catch(_){finish([])}
      })
    }catch(_){finish([])}
  })
}

function readLocal(path,options) {
  const opts=options||{}
  return sequential(async()=>{
    const active=opts.active||(()=>true)
    if(!active())throw Error('已取消')
    const frame=await readCanvas(path)
    if(!active())throw Error('已取消')
    if(opts.progress)opts.progress('核对订单和金额')
    await new Promise(resolve=>setTimeout(resolve,16))
    if(!active())throw Error('已取消')
    let fields=[]
    try{fields=recognizePixels(frame.data,frame.width,frame.height,Date.now()+1800)}catch(_){}
    const text=fields.join('\n')
    if(!opts.fullText){
      if(text){
        // The pixel parser is fast, but product rows can disappear when the
        // screenshot is tall or the phone OCR font is small. Ask VK OCR for
        // a supplement only in that case, instead of making every scan slow.
        const needsSupplement=!fields.some(x=>/^商品\d+/.test(x)) ||
          !fields.some(x=>/^数量\s+\d+/.test(x)) ||
          !fields.some(x=>/^淘宝$|^京东$/.test(x))
        if(needsSupplement){
          const raw=await nativeText(frame)
          if(raw.length){
            const merged=Array.from(new Set(fields.concat(raw))).join('\n')
            return {text:merged,method:'本机识别 · 已补充商品文字'}
          }
        }
        return {text,method:'本机识别'}
      }
      throw Error('未读到订单字段，可点读文字或粘贴订单文字')
    }
    if(!active())throw Error('已取消')
    if(opts.progress)opts.progress('本机识别更多文字')
    const raw=await nativeText(frame)
    if(raw.length) {
      // Preserve conflicts for review. Never silently substitute a different ID.
      const merged=Array.from(new Set(raw.concat(fields))).join('\n')
      return {text:merged,native:true,method:'微信本机识别'}
    }
    if(text)return {text,method:'本机识别'}
    throw Error('未读到订单字段。请裁剪订单区域，或用相册提取文字后粘贴')
  })
}
module.exports={readLocal,readCanvas,anchorLines,nativeText}

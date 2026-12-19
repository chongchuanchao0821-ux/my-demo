const parser=require('../../utils/purchase')
const ocr=require('../../utils/ocr')
const {readLocal}=require('../../utils/device-ocr')
const createReader=require('../../utils/order-reader')
const store=require('../../utils/store')
const alertText=content=>wx.showModal({title:'录入提示',content,showCancel:false})
function limited(task,ms){
 let timer
 return Promise.race([task,new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('图片处理超时，请重试或粘贴文字')),ms)
 })]).finally(()=>clearTimeout(timer))
}
module.exports={
 cancelRead(){
   this._job={}
   const shots=this.data.shots.map(x=>x.text?x:Object.assign({},x,{status:'已取消'}))
   this._merged=this._raw=Array.from(new Set(shots.map(x=>x.text).filter(Boolean))).join('\n---\n')
   this.setData({shots,raw:this._raw,busy:false,failed:shots.filter(x=>!x.text).length,notice:'已停止识别，表单已保留'})
 },
 saveDraft(){
   const form=Object.assign({},this._form)
   if(!form.orderNo&&!form.style&&!form.expressNo)return alertText('至少填写订单号、货号或运单号')
   const id=this.draftId||Date.now()
   const drafts=[{id,form,mode:this.data.totalMode}].concat(this.data.drafts.filter(x=>x.id!==id))
   wx.setStorageSync(this.draftKey,drafts);this.setData({drafts});this.resetForm()
 },
 dropDraft(id){
   const drafts=this.data.drafts.filter(x=>x.id!==id)
   wx.setStorageSync(this.draftKey,drafts);this.setData({drafts})
 },
 restore(e){
   const d=this.data.drafts[e.currentTarget.dataset.i]
   wx.showModal({title:'继续这笔草稿？',content:'会替换当前输入，请先暂存未完成内容。',success:r=>{
    if(!r.confirm)return
    this.clearQuick();this.draftId=d.id;this.setData({totalMode:d.mode});this.fillForm(d.form);this.updatePreview()
   }})
 },
 forget(e){
   const id=this.data.drafts[e.currentTarget.dataset.i].id
   wx.showModal({title:'移除本机草稿？',success:r=>{if(r.confirm)this.dropDraft(id)}})
 },
 toggleFast(){this.setData({expanded:!this.data.expanded})},
 textChanged(e){this._raw=e.detail.value;if(this.data.applied)this.setData({applied:false})},
 pasteOrder(){
   if(this.data.busy)return
   const job=this._job
   wx.getClipboardData({
     success:r=>{
       if(job!==this._job||this.data.busy)return
       if(!String(r.data||'').trim())return alertText('剪贴板没有可用文字')
       this._reader=null
       this._raw=r.data
       this._merged=''
       this.setData({shots:[],images:[],failed:0,raw:r.data,notice:'',expanded:true,applied:false})
       this.extract()
     },
     fail:()=>alertText('请在文字框中手动粘贴')
   })
 },
 chooseOrders(){
   if(this.data.busy)return
   this.pickScreens([])
 },
 pickScreens(previous){
   const job=this._job
   wx.chooseMedia({
     count:6-previous.length,sizeType:['original'],mediaType:['image'],sourceType:['album'],
     success:r=>{
       if(job!==this._job||this.data.busy||!r.tempFiles||!r.tempFiles.length)return
       const added=r.tempFiles.map((file,i)=>({
         id:Date.now()+i,
         file:{tempFilePath:file.tempFilePath,size:file.size||0},status:'等待中',text:''
       }))
       const shots=previous.concat(added)
       if(!previous.length)this._reader=null
       this._raw=this._merged=''
       this.setData({images:shots.map(s=>s.file.tempFilePath),notice:'',raw:'',expanded:false})
       return this.runShots(shots)
     },
     fail:e=>{if(!/cancel/i.test(e.errMsg||''))alertText('没有选到截图，请确认相册权限后再试')}
   })
 },
 reviseShots(e){
   if(this.data.busy)return
   if(this._raw!==this._merged)return alertText('已编辑原文，请先核对文字，避免覆盖修改')
   const shots=this.data.shots.slice()
   const index=Number(e.currentTarget.dataset.i)
   if(index<0)return this.pickScreens(shots)
   shots.splice(index,1)
   this.setData({images:shots.map(s=>s.file.tempFilePath),notice:''})
   return this.runShots(shots,true)
 },
 retryShots(){
   if(this.data.busy)return
   if(this._raw!==this._merged)return alertText('已编辑原文，请先核对文字，避免覆盖修改')
   return this.runShots(this.data.shots)
 },
 tryCloud(){
   if(this.data.busy||!this.data.failed)return
   if(this._raw!==this._merged)return alertText('已编辑原文，请先核对文字，避免覆盖修改')
   const job=this._job
   wx.showModal({title:'云端重试未识别的图片？',
     content:'仅将未读出的 '+this.data.failed+' 张截图压缩后发给本小程序的微信云函数。可能消耗云额度。也可从相册提取文字后粘贴。',
     confirmText:'云端重试',success:r=>{
       if(r.confirm&&job===this._job&&!this.data.busy&&this._raw===this._merged)
         return this.runShots(this.data.shots,false,'cloud')
     }})
 },
 async runShots(shots,removeOnly=false,mode='local'){
   const job=this._job={}
   const active=()=>this._job===job
   const queue=removeOnly?[]:shots.filter(x=>!x.text)
   this.setData({busy:true,shots,failed:0,notice:'',applied:false})
   const worker=async()=>{
     while(queue.length&&active()){
       const shot=queue.shift()
       const start=Date.now()
       const progress=status=>{
         if(!active())return
         shot.status=status
         this.setData({shots})
       }
       try{
         let method
         if(mode==='cloud'){
           progress('压缩图片')
           const base=await limited(ocr.cloudImage(shot.file),8000)
           if(!active())return
           if(!this._reader)this._reader=createReader()
           const request=this._reader(base)
           method=request.hit?'复用同图结果':'云端识别'
           progress(method)
           const text=await request.result
           if(!active())return
           shot.text=text
         }else{
           progress('本机读取截图')
           const result=await readLocal(shot.file.tempFilePath,{active,progress})
           if(!active())return
           method=result.method
           shot.text=result.text
         }
         progress(method+' · '+((Date.now()-start)/1000).toFixed(1)+' 秒')
       }catch(e){progress(ocr.friendlyError(e))}
     }
   }
   await Promise.all([worker(),worker()])
   if(!active())return
   const failed=shots.filter(x=>!x.text).length
   this._merged=this._raw=Array.from(new Set(shots.map(x=>x.text).filter(Boolean))).join('\n---\n')
   this.setData({busy:false,failed,raw:this._raw,expanded:!!failed&&!!this._raw})
   if(shots.length&&!failed)this.extract()
   else if(failed&&this._raw)this.setData({notice:'已保留成功的图片，可直接核对并填表，或重试未读出的图片'})
 },

 async readMore(e){
   if(this.data.busy)return
   if(this._raw!==this._merged)return alertText('已编辑文字，请先核对当前内容')
   const index=Number(e.currentTarget.dataset.i)
   const shots=this.data.shots.slice()
   const shot=Object.assign({},shots[index])
   const job=this._job={}
   const active=()=>job===this._job
   this.setData({busy:true})
   try{
     const next=await readLocal(shot.file.tempFilePath,{active,fullText:true})
     if(!active())return
     if(!next.native||shot.text===next.text)return alertText('没有找到更多文字。可补一张含货号的商品详情图，或粘贴货号。')
     shots[index]=Object.assign(shot,{text:next.text,status:'微信本机识别 · 已补充文字'})
     return this.runShots(shots,true)
   }catch(e){
     if(active())alertText(ocr.friendlyError(e))
   }finally{if(active())this.setData({busy:false})}
 },
 showShotText(e){
   const shot=this.data.shots[e.currentTarget.dataset.i]
   if(shot&&shot.text)wx.showModal({title:'本张识别结果',content:shot.text,showCancel:false,confirmText:'知道了'})
 },
 viewImage(e){wx.previewImage({urls:this.data.images,current:e.currentTarget.dataset.src})},
 extract(){
 if(this.data.busy)return
 if(!String(this._raw||'').trim())return alertText('请先选图或粘贴订单文字')
 let r
 try{r=parser.parse(this._raw||'')}catch(e){return alertText(e.message)}
 const f=r.f,old=this._form||{}
 const missing=[!f.orderNo&&'订单编号',!f.style&&'货号',!f.phoneTail&&'手机尾号',!f.expressNo&&'快递单号',!r.total&&'总成本'].filter(Boolean)
 if(!r.candidate&&missing.length===1&&missing[0]==='货号')r.warnings.push('未读到货号，可先存为待补货号')
 else if(missing.length&&!(r.candidate&&missing.length===1))r.warnings.push('待补或核对：'+missing.join('、'))
 if(this.data.failed)r.warnings.push('仍有图片未识别，请核对是否漏算成本')
 this.setData({notice:r.warnings.join(' · ')})
 if(!Object.keys(f).some(key=>key!=='platform')&&!r.total)return alertText('未识别到可靠字段，请保留订单编号、货号、实付等标签')
 if(f.expressNo&&this.duplicate(f.expressNo))return
 if(old.orderNo&&f.orderNo&&old.orderNo!==f.orderNo||old.expressNo&&f.expressNo&&store.normalizeExpressNo(old.expressNo)!==store.normalizeExpressNo(f.expressNo))return alertText('单号与当前表单不同，请清空后再录入新单')
 const details=r.items.map((x,i)=>(i+1)+'. '+x.color+(x.detail?'（'+x.detail+'）':'')+' '+x.size+' ×'+(x.qty||'?')+(x.style?' '+x.style:'')+(x.price?' ¥'+x.price:'')+(x.code==='-'?'':' 短码'+x.code))
 const msg=[f.platform,f.phoneTail&&'手机尾号 '+f.phoneTail,!details.length&&f.color&&'颜色 '+f.color,f.orderNo&&'订单 '+f.orderNo,f.expressNo&&'运单 '+f.expressNo,f.style&&'货号 '+f.style,!details.length&&f.size&&'尺码 '+f.size,f.qty&&'数量 '+f.qty,r.principal&&'本金 ¥'+r.principal,r.principal&&r.cash&&'另付 ¥'+r.cash,r.total&&'总成本 ¥'+r.total].filter(Boolean).concat(details,r.warnings)
 const job=this._job
 wx.showModal({title:'核对后填入当前单',content:msg.join('\n')+'\n同名字段会替换，请确认图片属于同一单。',confirmText:'填入表单',success:x=>{
 if(!x.confirm||job!==this._job)return
 if(r.total){f.cost=r.total;this.setData({totalMode:true})}
 this._needsCost=!r.total&&/本金|权益金|明细未对平/.test(this._raw)
 this.setData({candidate:r.candidate||''})
 if(details.length){
   const note=details.join('\n')
   if(!(old.remark||'').includes(note))f.remark=[old.remark,note].filter(Boolean).join('\n')
 }
 this.fillForm(f);this.updatePreview();this.setData({applied:true,notice:r.warnings.join(' · ')||'请核对运单、货号、件数和金额后保存',expanded:false})
 }})
 },
 duplicate(no){
 const old=no&&store.findByExpressNo(no)
 if(!old||old.id===this.data.editId)return false
 wx.showModal({title:'已有这个快递',content:old.style+' '+old.size+' · '+(old.status==='stocked'?'已入库':'未入库'),confirmText:'查看验货',success:r=>{if(r.confirm)wx.navigateTo({url:'/pages/check/check?no='+encodeURIComponent(old.expressNo)})}})
 return true
 },
 checkEarly(e){this.duplicate(e.detail.value)},
 recentStyle(e){this.fillForm({style:e.currentTarget.dataset.s})},
 costMode(){
 const qty=Number(this._form.qty)||1
 const cost=this._form.cost
 if(cost!==''&&this.data.totalMode&&Math.round(Number(cost)*100)%qty)return alertText('总额无法整除件数，请保留按总价模式，或先清空金额。')
 this.fillForm({cost:cost===''?'':(this.data.totalMode?Number(cost)/qty:Number(cost)*qty).toFixed(2)})
 this.setData({totalMode:!this.data.totalMode});this.updatePreview()
 },
 onUnload(){this._job={};this._reader=null},
 clearQuick(){this._needsCost=false;this.setData({candidate:''});this._reader=null;this._job={};this._merged='';this.setData({busy:false,shots:[],failed:0,applied:false});this._raw='';this.setData({raw:'',images:[],notice:'',expanded:false,totalMode:true,average:'0.00'})}
}


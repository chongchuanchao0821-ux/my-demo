const L=require('./logic'), store=require('../../utils/store')
const blank=()=>({sku:'',alias:'',color:'',size:'',order:'',account:'',photo:''})
const money=n=>(n/100).toFixed(2)
const storage='inspection_local_v1'
function toast(title){wx.showToast({title,icon:'none'})}
Page({
 data:{no:'',active:'',form:blank(),rows:[],total:'',average:'',units:[],packs:[],binding:'',message:'',pending:0},
 onLoad(options){
 if(!require('../../utils/auth').ensureLogin())return
 this.key=storage+'_'+require('../../utils/auth').currentUser().username;this.db=wx.getStorageSync(this.key)||{packs:[],bindings:[]}
 this.showPack('');if(options&&options.no)this.open({currentTarget:{dataset:{no:decodeURIComponent(options.no)}}})
 },
 showPack(no){
 const p=this.db.packs.find(x=>x.no===no)
 const units=(p?p.units:[]).map(u=>Object.assign({},u,{price:money(u.cents),actions:(u.state==='已售'?[]:L.next[u.state]||[]).concat(u.state==='已售'?[u.sale?'销售退回':'补录销售']:[],['费用']),history:(u.events||[]).map(e=>new Date(e.at).toLocaleDateString()+' '+e.state+(e.amount!=null?' ¥'+money(e.amount):'')+' '+(e.note||''))}))
 this.setData({no,active:no,units,pending:units.filter(u=>u.state==='待验').length,rows:[],total:'',average:'',form:blank(),message:'',binding:'',packs:this.db.packs.map(p=>({no:p.no,count:p.units.length,states:Array.from(new Set(p.units.map(u=>u.state))).join(' / ')})).reverse()})
 },
 async syncNow(){
 if(this.data.syncing)return
 if(this.data.rows.length||this.data.total||Object.values(this.data.form).some(Boolean))return toast('请先保存或清空草稿')
 const user=require('../../utils/auth').currentUser()
 if(!user||this.key!==storage+'_'+user.username)return
 const before=this.db
 this.setData({syncing:true})
 try{
   const next=await require('./sync').sync(before,async data=>{
     const response=await wx.cloud.callFunction({name:'inspectionSyncV2',data:{...data,user:user.username}})
     return response.result
   })
   if(before!==this.db||this.data.rows.length||this.data.total||Object.values(this.data.form).some(Boolean))throw Error('本机已变化，请重试同步')
   const disk=wx.getStorageSync(this.key)
   if(disk&&JSON.stringify(disk)!==JSON.stringify(before))throw Error('请重新进入验货页再同步')
   wx.setStorageSync(this.key,next)
   this.db=next
   this.showPack(this.data.active)
   this.setData({syncTip:'已同步 '+next.packs.length+' 个包裹'})
 }catch(e){
   this.setData({syncTip:e.errMsg?'同步失败，请检查网络和云环境后重试':e.message})
 }finally{this.setData({syncing:false})}
 },
 write(db,no){
 db.dirty=true
 this.setData({syncTip:'有本机修改，请同步'})
 try{wx.setStorageSync(this.key,db)}catch(e){toast('保存失败，请检查本机空间');return false}
 this.db=db;this.showPack(no);return true
 },
 input(e){this.setData({[e.currentTarget.dataset.k]:e.detail.value});this.preview()},
 open(e){
 const no=store.normalizeExpressNo(e.currentTarget.dataset.no||this.data.no)
 if(!no)return toast('请输入单号')
 if(this.data.rows.length||Object.values(this.data.form).some(Boolean)||this.data.total)return toast('请先保存或清空草稿')
 const old=store.findByExpressNo(no)
 this.showPack(no)
 if(!this.data.units.length&&old){
 this.setData({form:{sku:old.style||'',order:old.orderNo||'',size:old.size||'',color:old.color||'',account:'',alias:'',photo:''},total:(old.qty*old.cost).toFixed(2),message:'原订单 '+old.qty+' 件 · '+(old.status==='stocked'?'已入库，仅作复核':'未入库')+'。请逐件确认尺码，不回写原单。'})
 }
 },
 reset(){wx.showModal({title:'放弃当前草稿？',success:r=>{if(r.confirm)this.showPack('')}})},
 scan(){wx.scanCode({scanType:['barCode'],success:r=>this.open({currentTarget:{dataset:{no:r.result}}})})},
 photo(){wx.chooseImage({count:1,sizeType:['compressed'],success:r=>wx.getFileSystemManager().saveFile({tempFilePath:r.tempFilePaths[0],success:f=>this.setData({'form.photo':f.savedFilePath}),fail:()=>toast('图片未保存，请检查空间')})})},
 preview(){
 try{const n=this.data.rows.length,t=L.cents(this.data.total);this.setData({average:n?money(t/n):''})}catch(e){this.setData({average:''})}
 },
 append(){
 const f=this.data.form
 const sizes=f.size.trim().split(/[，,、\s]+/).filter(Boolean)
 if(!sizes.length)return toast('每件填一个尺码')
 const colors=(f.color||'').split('、')
 if(colors.length>1&&colors.length!==sizes.length)return toast('请按尺码顺序逐件填写颜色')
 const rows=this.data.rows.concat(sizes.map((size,i)=>Object.assign({},f,{size,color:colors[i]||colors[0],state:'待验'})))
 this.setData({rows,form:blank()});this.preview()
 },
 remove(e){this.setData({rows:this.data.rows.filter((_,i)=>i!==e.currentTarget.dataset.i)});this.preview()},
 save(){
 const {active,rows,total,form}=this.data
 if(!active||!rows.length)return toast('请先添加明细')
 if(Object.values(form).some(Boolean))return toast('还有未加入的明细')
 let amounts
 try{amounts=L.split(total,rows.length)}catch(e){return toast(e.message)}
 const db=JSON.parse(JSON.stringify(this.db))
 if(db.packs.some(p=>p.no===active))return toast('此单已存在')
 db.packs.push({no:active,at:Date.now(),units:rows.map((u,i)=>Object.assign({},u,{cents:amounts[i],events:[]}))})
 if(this.write(db,active))toast('已保存，请逐件扫码')
 },
 product(){
 const no=this.data.active
 wx.scanCode({scanType:['barCode'],success:r=>{
 if(this.data.active!==no)return
 const b=r.result.trim()
 if(!b||store.normalizeExpressNo(b)===no)return toast('请扫商品条码')
 const i=L.match(this.data.units,this.db.bindings,b)
 if(i<0){this.setData({binding:i===-2||i===-3?b:'',message:i===-2?'首次扫码，请核对实物并选择对应商品':i===-3?'多笔订单规格相同，请选择实物对应的订单':'没有匹配的待验商品，请检查是否重复扫码或发错货'});return}
 this.accept(i,b)
 }})
 },
 bind(e){this.accept(e.currentTarget.dataset.i,this.data.binding)},
 accept(i,b){
 const u=this.data.units[i],no=this.data.active
 if(!u||!u.sku||!u.size||!b)return toast('先补齐货号和尺码')
 const known=this.db.bindings.find(x=>x.barcode===b)
 if(known&&known.key!==L.key(u)&&(!u.alias||known.key!==L.key(u,u.alias)))return toast('条码与商品不一致')
 wx.showModal({title:known?'条码匹配，确认这件实物？':'确认绑定商品条码？',content:b+'\n'+u.sku+' · '+u.color+' · '+u.size+'\n同码多件请逐件确认。',success:r=>{
 if(!r.confirm||no!==this.data.active)return
 this.change(i,'已验',{barcode:b},!known?{barcode:b,key:L.key(u)}:null)
 }})
 },
 change(i,state,fields,binding){
 const db=JSON.parse(JSON.stringify(this.db)),p=db.packs.find(x=>x.no===this.data.active)
 if(!p||!p.units[i])return
 const u=p.units[i]
 if(state&&!(L.next[u.state]||[]).includes(state))return toast('状态已变化，请重新核对')
 if(binding)db.bindings.push(binding)
 if(fields.event){
   const operator=require('../../utils/auth').currentUser()
   fields.event=Object.assign({operator:operator&&operator.username||''},fields.event)
   const events=(u.events||[]).slice()
   let replaced=false
   if(fields.event.state==='已售'){
     for(let j=events.length-1;j>=0;j--)if(events[j].state==='已售'&&!Number(events[j].amount)){
       events[j]=Object.assign({},events[j],fields.event);replaced=true;break
     }
   }
   u.events=replaced?events:events.concat(fields.event)
   delete fields.event
 }else if(state){
   const operator=require('../../utils/auth').currentUser()
   u.events=(u.events||[]).concat({at:Date.now(),state,note:fields.returnNo||fields.batch||fields.reason||'',amount:fields.refund?L.cents(fields.refund):null,operator:operator&&operator.username||''})
 }
 if(state)u.state=state
 Object.assign(u,fields)
 this.write(db,p.no)
 },
 edit(e){
 const {i,k}=e.currentTarget.dataset,u=this.data.units[i]
 wx.showModal({title:e.currentTarget.dataset.label,editable:true,placeholderText:u[k]||'请输入',success:r=>{
 if(!r.confirm||!r.content.trim())return
 this.change(i,null,{[k]:r.content.trim()})
 }})
 },
 move(e){
 const {i,s}=e.currentTarget.dataset
 const no=this.data.active,u=this.data.units[i]
 if(!u||!u.actions.includes(s))return
 if(['已售','费用','销售退回','补录销售'].includes(s)){
   const fee=s==='费用',back=s==='销售退回'
   const title=fee?'运费或手续费（元）':back?'实际退给买家的金额':'销售收入（元，费用另记）'
   return wx.showModal({title,editable:true,success:r=>{
     if(!r.confirm||no!==this.data.active||this.data.units[i]!==u)return
     let amount
     try{amount=L.cents((r.content||'').trim())}catch(err){return toast(err.message)}
     if(!amount||back&&amount>L.cents(u.sale))return toast('请核对金额')
     wx.showModal({title:fee?'登记费用':back?'确认退款并恢复库存？':'确认销售出库？',content:[u.sku,u.color,u.size,'¥'+money(amount)].join(' '),success:a=>{
       if(!a.confirm||no!==this.data.active||this.data.units[i]!==u)return
       const fields={event:{state:fee||back?s:'已售',amount,at:Date.now()}}
       if(!fee)fields.sale=back?'':money(amount)
       this.change(i,fee||s==='补录销售'?null:back?'已验':'已售',fields)
     }})
   }})
 }
 const title={'退货中':'填写退货快递单号','已退款':'填写实际退款金额','异常':'填写异常原因','寄售在途':'填写寄售批次或运单'}[s]
 wx.showModal({title:title||('确认转为'+s+'？'),editable:!!title,success:r=>{
 if(!r.confirm||no!==this.data.active)return
 let fields={}
 if(title){
 const v=(r.content||'').trim()
 if(!v)return toast('请填写内容')
 if(s==='已退款'){try{fields.refund=money(L.cents(v))}catch(e){return toast(e.message)}}
 else fields[{'异常':'reason','退货中':'returnNo','寄售在途':'batch'}[s]]=v
 }
 this.change(i,s,fields)
 }})
 }
})




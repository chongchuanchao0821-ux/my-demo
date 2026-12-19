// Offline, high-confidence fields only. Derive every value from pixels.
// Keep identifiers as strings. A row needs both a label and a suitable value.
const {scan, scores} = require('./receipt-scan')
const {crop,inkMap} = require('./receipt-ink')

function classify(view, box, kind) {
  if(!box) return ''
  if(box[kind]!==undefined)return box[kind]
  let value=''
  const ratio=box.w/box.h
  if((kind==='digit'&&(ratio<.20||ratio>.91)) ||
     (kind==='han'&&(ratio<.66||ratio>1.28)))return box[kind]=''
  const matches=scores(view.p,view.w,box,[kind])
  const a=matches[0],b=matches[1]
  const minimum=kind==='digit' ? .807 : kind==='han' ? .82 : kind==='mark' ? .82 : .86
  if(a && (a.score>=minimum||(kind==='digit'&&a.score>.76&&b&&a.score-b.score>.115)) && (!b||a.score-b.score>(kind==='digit' ? .018 : .021)))value=a.char
  return box[kind]=value
}

function labels(view,row) {
  let text=''
  const {boxes,height}=row
  for(let i=0;i<boxes.length;i++){
    const b=boxes[i]
    if(i>0&&b.l-boxes[i-1].r>height*.75)text+=' '
    if(b.h<height*.5&&(b.w>height*.5||b.t>row.top+height*.55)){text+=' ';continue}
    // Some Chinese radicals are separated by a column of blank pixels.
    const next=boxes[i+1]
    if(next&&b.w<height*.57&&next.l-b.r<height*.15&&
       next.r-b.l<height*1.18 && next.r-b.l>height*.65){
      const merged=crop(view.p,view.w,b.l,row.top,next.r,row.bottom,view.threshold)
      const combined=classify(view,merged,'han')
      if(combined){text+=combined;i++;continue}
    }
    text+=classify(view,b,'han')||' '
  }
  return text
}

function numbers(view,row) {
  const runs=[]
  const boxes=row.boxes
  let group=null
  for(let i=0;i<boxes.length;i++){
    const b=boxes[i]
    const n=b.h>=row.height*.5?classify(view,b,'digit'):''
    if(!n){group=null;continue}
    if(!group || b.l-boxes[i-1].r>b.h*.68 || Math.abs(group.h-b.h)>b.h*.20){
      group={first:i,last:i,value:'',h:b.h,l:b.l}
      runs.push(group)
    }
    group.last=i
    group.r=b.r
    group.value+=n
  }
  // Never salvage a truncated identifier after a low-confidence digit.
  for(const run of runs) {
    const before=boxes[run.first-1], after=boxes[run.last+1]
    const adjacent=(box,gap)=>box&&gap<run.h*.46&&box.h>run.h*.77&&box.h<run.h*1.18&&box.w<run.h*.94
    run.cut=!!(adjacent(before,before?run.l-before.r:0)||adjacent(after,after?after.l-run.r:0))
  }
  return runs
}

function readMoney(view,row,runs) {
  const boxes=row.boxes
  for(const run of runs){
    const curr=boxes[run.first-1]
    if(!curr||classify(view,curr,'mark')!=='¥'||run.l-curr.r>run.h*.72||
       run.value.length>7||run.l<view.w*.37)continue
    const dot=boxes[run.last+1]
    if(!dot||dot.l-run.r>run.h*.65)return run.value
    if(dot.w>run.h*.32||dot.h>run.h*.32||dot.t<boxes[run.last].t+run.h*.58)return ''
    const fraction=runs.find(x=>x.first===run.last+2)
    if(fraction&&(fraction.value.length===2||fraction.value.length===1&&fraction.last===boxes.length-1)&&fraction.l-dot.r<run.h*.69)
      return run.value+'.'+fraction.value
  }
  return ''
}

function maskedPhone(view,row,runs) {
  const boxes=row.boxes
  for(const run of runs){
    if(run.value.length!==4||run.cut)continue
    const prefix=runs.find(x=>x.last<run.first&&/^1[3-9]\d$/.test(x.value)&&
      run.first-x.last>=4&&run.first-x.last<=7)
    if(!prefix)continue
    const marks=boxes.slice(prefix.last+1,run.first)
    if(marks.every(b=>b.h<run.h*.75&&classify(view,b,'mark')==='*')&&
       run.l-prefix.r<run.h*4)return run.value
  }
  return ''
}

// Skip the floating sidebar and carrier logo. Require both the carrier and
// the printed prefix, with a complete numeric suffix.
function prefixedTracking(rgba,w,h,options,out,right){
  const view=scan(rgba,w,h,Object.assign({},options,{left:.10,right}))
  for(const row of view.rows){
    if(row.boxes.length<12)continue
    const boxes=row.boxes
    for(const run of numbers(view,row)){
      if(!/^\d{10,16}$/.test(run.value)||run.first<2)continue
      const a=boxes[run.first-2],b=boxes[run.first-1],after=boxes[run.last+1]
      if(run.r>=Math.round(right*w)-1||run.l-b.r>run.h*.45||b.l-a.r>run.h*.45||after&&after.l-run.r<run.h*.5)continue
      const prefix=classify(view,a,'letter')+classify(view,b,'letter')
      const carrier={YT:'圆通',SF:'顺丰',JD:'京东',JT:'极兔'}[prefix]
      if(carrier&&labels(view,row).includes(carrier))out.add('快递单号 '+prefix+run.value)
    }
  }
}

// Read adjacent visual lines separately, then join only at the two margins.
function codePart(view,boxes,height){
  let text=''
  for(let j=boxes.length-1;j>=0;j--){
    const b=boxes[j]
    if(b.h<height*.72||b.h>height*1.4||boxes[j+1]&&boxes[j+1].l-b.r>height*.60)break
    const [a,alt]=scores(view.p,view.w,b,['digit','letter','punct'])
    if(!a||a.score<.81||alt&&a.score-alt.score<.025)return ''
    text=a.char+text
  }
  return text
}
function styleSize(view,row,previous,out){
  const boxes=row.boxes
  const adjacent=previous&&row.top-previous.bottom<row.height*.8
  for(let i=1;i<boxes.length-1;i++){
    const sep=boxes[i],height=boxes[i+1].h
    if(sep.w>height*.32||sep.h<height*.55||sep.t<=boxes[i+1].t+height*.15)continue
    let size=''
    for(let j=i+1;j<boxes.length&&j<=i+4;j++){
      const letter=classify(view,boxes[j],'letter')
      if(!/^[XSML]$/.test(letter)||boxes[j].l-boxes[j-1].r>height*.45)break
      size+=letter
    }
    if(!/^(X{0,3}[SL]|M)$/.test(size))continue
    let code=codePart(view,boxes.slice(0,i),height)
    if(adjacent&&boxes[0].l<view.w*.32&&previous.boxes[previous.boxes.length-1].r>view.w*.75){
      const head=codePart(view,previous.boxes,height)
      if(/^[A-Z]{1,4}\d+$/.test(head)&&/^\d/.test(code))code=head+code
    }
    const valid=/^[A-Z]{1,4}\d{4,12}(?:[A-Z]\d{0,3})?(?:\[\/[A-Z]\d{1,3}\])?$/.test(code)
    const context=adjacent?labels(view,previous):''
    const name=context.match(/(?:^|\s)([一-龥]{1,3}[蓝白黑灰红绿粉紫棕]|黑色|白色|灰色)(?=\s|$)/)
    const guide=boxes[i+1+size.length]
    if(!valid&&!(name&&guide&&classify(view,guide,'punct')==='['&&/女款|男款/.test(labels(view,row))))continue
    if(valid)out.add('货号 '+code)
    out.add('尺码 '+size)
    if(name)out.add('颜色 '+name[1])
    return {color:name?name[1]:'',size,style:valid?code:''}
  }
}
function addSpecs(rgba,w,h,options,out,counts) {
  const items=[]
  // Ignore the thumbnail and the overprinted old price at either side.
  const view=scan(rgba,w,h,Object.assign({},options,{left:.28,right:.84}))
  let previous
  for(const row of view.rows){
    if(options&&options.deadline&&Date.now()>options.deadline)break
    const runs=numbers(view,row)
    const jacket=runs.length&&row.boxes.length>=5&&styleSize(view,row,previous,out)
    previous=row
    const count=counts.find(x=>x.top>row.top&&x.top-row.top<w*.115)
    if(jacket&&count){
      items.push(Object.assign(jacket,{anchor:count,qty:count.value,price:count.price}))
      continue
    }
    const shoe=runs.find(x=>/^[2-5]\d$/.test(x.value)&&x.last===row.boxes.length-1&&x.first>=2)
    if(shoe&&count){
      const sep=row.boxes[shoe.first-1]
      if(sep.w<shoe.h*.3&&sep.h>shoe.h*.5&&sep.t>row.top+shoe.h*.22){
        const text=row.boxes.slice(0,shoe.first-1).map(b=>{
          if(b.w<row.height*.55)return ' '
          const best=scores(view.p,w,b,['shade','han'])[0]
          return best&&best.score>.78?best.char:' '
        }).join('').trim()
        const match=text.match(/^(全黑|全白|纯黑|纯白|本白|米白|黑色|白色|灰色|蓝色|红色|[黑白灰蓝红绿粉紫棕]{2,4})/)
        items.push({anchor:count,color:match?match[1]:'',size:shoe.value,qty:count.value,price:count.price,detail:text.includes('黑武士')?'黑武士':''})
        continue
      }
    }
    if(!runs.some(x=>/^1[2-9]\d$/.test(x.value)))continue
    const label=labels(view,row)
    if(/男码|女码/.test(label))continue
    for(const run of runs){
      if(!/^1[2-9]\d$/.test(run.value))continue
      const slash=row.boxes[run.last+1]
      if(slash&&classify(view,slash,'unit')==='c'&&slash.l-run.r<run.h*.35){
        const end=row.boxes.slice(run.last+2)
        if(!end.length||end.length>2)continue
        const m=crop(view.p,w,end[0].l,row.top,end[end.length-1].r,row.bottom,view.threshold)
        if(classify(view,m,'unit')!=='m')continue

        const code=runs.find(x=>x.last===run.first-2&&/^\d{3,8}$/.test(x.value))
        const color=label.trim().match(/^(蓝黑色调|天空蓝|本白|米白|乳白|黑色|白色|灰色|蓝色|红色|浅灰|深灰|藏蓝|粉色|绿色)/)
        const qty=counts.find(x=>x.top>row.top&&x.top-row.top<run.h*4)
        items.push({anchor:qty,price:qty&&qty.price,color:color?color[1]:'',size:run.value+'CM',code:code&&color&&row.boxes[run.first-1].w<run.h*.32?code.value:'',qty:qty?qty.value:''})
        continue
      }
      if(!slash||slash.w<run.h*.28||slash.w>run.h*.9||slash.h<run.h*.9)continue
      // Require a rising diagonal between height and letter.
      let dx=0
      for(let y=slash.t;y<slash.b;y++){
        for(let x=slash.l;x<slash.r;x++)if(view.p[y*w+x]>=view.threshold)
          dx+=(x-(slash.l+slash.r)/2)*((slash.b+slash.t)/2-y)
      }
      if(dx<=0)continue
      let size=''
      for(let k=run.last+2;k<row.boxes.length;k++){
        const b=row.boxes[k],c=classify(view,b,'letter')
        if(!/^[XSML]$/.test(c)||b.l-row.boxes[k-1].r>run.h*.5)break
        size+=c
      }
      if(!/^(X{0,3}[LS]|M)$/.test(size))continue
      const selected=run.value+'/'+size
      const color=label.trim().match(/^(本白|米白|乳白|黑色|白色|灰色|蓝色|红色|浅灰|深灰|藏蓝|粉色|绿色)(?=\s|高|男|女|$)/)
      items.push({anchor:count,size:selected,color:color?color[1]:'',qty:count?count.value:'',price:count&&count.price})
    }
  }
  // A readable quantity must survive a failed size or color recognition.
  if(counts.length>items.length&&items.every(x=>x.anchor)){
    for(const c of counts){
      if(!items.some(x=>x.anchor===c)&&c.price)items.push({anchor:c,qty:c.value,price:c.price,size:'待核对'})
    }
    items.sort((a,b)=>a.anchor.top-b.anchor.top)
  }
  if(items.length){ 
    const rows=items.map((x,i)=>'商品'+(i+1)+' '+(x.color||'待核对')+' '+(x.code||'-')+';'+x.size+' ×'+(x.qty||'?')+(x.price?' ¥'+x.price:'')+(x.detail?' '+x.detail:'')+(x.style?' #'+x.style:''))
    if(options)options.items=rows
    rows.forEach(line=>out.add(line))
  }
  if(items.length>1){
    for(const line of out)if(line.startsWith('数量 '))out.delete(line)
  }else if(items.length){
    const x=items[0]
    if(x.size!=='待核对')out.add('尺码 '+x.size)
    if(x.color)out.add('颜色 '+x.color)
    if(x.code)out.add('规格短码 '+x.code)
  }
}

function readFields(rgba,w,h,options) {
  // Ignore a dark vertical phone handle only when it bridges several rows.
  let edge=0,right=1
  for(let y=0;options&&options.ink&&y<h;y++){
    edge=options.ink[y*w+Math.floor(w*.99)]>110?edge+1:0
    if(edge>w*.09){right=.958;break}
  }
  const view=scan(rgba,w,h,Object.assign({},options,{right}))
  const out=new Set(), discounts=[], principals=[]
  let total='',goods='',shipping='',hasCredit=false,platform=''
  for(const row of view.rows){
    if(options&&options.deadline&&Date.now()>options.deadline)break
    const runs=numbers(view,row)
    const label=labels(view,row)
    if(/天猫/.test(label))platform='淘宝'
    else if(!platform&&/淘宝/.test(label))platform='淘宝'
    else if(/京东/.test(label)&&!/快递/.test(label))platform='京东'
    if(/购物金|购物卡|本金|权益金|赠金/.test(label))hasCredit=true
    const order=/订单(?:编号|号|编码)/.test(label)
    const carrier=label.match(/申通|顺丰|圆通|中通|韵达|极兔|京东|邮政/)
    const express=/(?:快递|运单|物流)(?:单号|编号|号)/.test(label)||
      (carrier&&/快递|速递|速运|通\s?递|东\s?递|丰\s?运/.test(label))
    for(const run of runs){
      if(run.cut||runs.some(x=>x!==run&&x.value.length>=2&&
        Math.max(x.l-run.r,run.l-x.r)<run.h*1.75))continue
      if(order&&/^\d{10,25}$/.test(run.value))out.add('订单编号 '+run.value)
      if(!order&&express&&/^\d{12,16}$/.test(run.value)){
        out.add((carrier?carrier[0]+'快递':'快递单号')+' '+run.value)
      }
    }
    const tail=maskedPhone(view,row,runs)
    if(tail)out.add('手机尾号 '+tail)
    const amount=readMoney(view,row,runs)
    if(amount){
      if(/实付|实际支付|实际付款/.test(label)){
        out.add('实付款 ¥'+amount)
        total=amount
      }
      else if(/品总|商品总价/.test(label))goods=amount
      else if(/运费/.test(label))shipping=amount
      else {
        const minus=row.boxes.find((b,i)=>b.l>w*.55&&b.w>b.h*1.4&&b.h<row.height*.29&&
          classify(view,row.boxes[i+1],'mark')==='¥')
        if(/购物[金卡]本金/.test(label))principals.push(amount)
        if(minus || /购物[金卡]本金/.test(label) || /优惠|红包/.test(label))discounts.push(amount)
      }
    }
    const last=runs[runs.length-1]
    if(last&&last.l>w*.82&&/^[1-9]\d?$/.test(last.value)&&
       classify(view,row.boxes[last.first-1],'letter')==='X'&&
       row.boxes[last.first-1].h>=last.h*.5)out.add('数量 '+last.value)
  }
  // Merchandise rows may overlap a picture. A separate right-hand strip
  // preserves the quantity when the complete row has no white separator.
  const amountStrip=scan(rgba,w,h,Object.assign({},options,{left:.825}))
  let price=null
  const counts=[]
  for(const row of amountStrip.rows){
    const [cross]=row.boxes
    if(row.boxes.length>3){
      const amount=readMoney(amountStrip,row,numbers(amountStrip,row))
      if(amount)price={amount,top:row.top}
    }
    if(row.boxes.length>3||classify(amountStrip,cross,'letter')!=='X')continue
    const q=numbers(amountStrip,row).find(x=>x.first===1&&/^[1-9]\d?$/.test(x.value))
    if(q&&q.l-cross.r<q.h*.38)counts.push({top:row.top,value:q.value,price:price&&row.top-price.top<w*.26?price.amount:''})
  }
  if(counts.length===1)out.add('数量 '+counts[0].value)
  if(total&&hasCredit)out.add('请核对购物金本金')
  if(total&&goods&&discounts.length){
    const cents=x=>Math.round(Number(x)*100)
    if(cents(goods)+cents(shipping)-discounts.reduce((sum,x)=>sum+cents(x),0)!==cents(total)){
      out.delete('实付款 ¥'+total)
      out.add('金额明细未对平，请核对成本')
    }else {
      if(options)options.balanced=total
      if(principals.length===1){
        out.delete('请核对购物金本金')
        out.add('购物金本金 -¥'+principals[0])
      }
    }
  }
  if(!options||!options.deadline||Date.now()<options.deadline)addSpecs(rgba,w,h,options,out,counts)
  if(!Array.from(out).some(x=>x.includes('快递'))&&(!options||!options.deadline||Date.now()<options.deadline))prefixedTracking(rgba,w,h,options,out,right)
  if(!platform&&out.size&&(!options||!options.deadline||Date.now()<options.deadline)){
    const logo=scan(rgba,w,h,Object.assign({},options,{right:.25,threshold:68}))
    if(logo.rows.some(row=>row.boxes[0].l<w*.08&&/^天猫|^淘宝/.test(labels(logo,row))))platform='淘宝'
  }
  if(out.size&&platform)out.add(platform)
  return Array.from(out)
}
function recognizePixels(rgba,w,h,deadline) {
  if(!w||!h||rgba.length!==w*h*4)throw Error('图片像素不完整')
  const dark=[.04,.12,.22,.46,.7,.93].filter(y=>rgba[4*(Math.floor(y*h)*w+Math.floor(w*.025))]<90).length>=4
  const ink=inkMap(rgba,dark)
  const first={ink,deadline,threshold:90}
  const result=readFields(rgba,w,h,first)
  let bestItems=first.items||[]
  let hasMoneyConflict=result.some(line=>line.includes('未对平'))
  for(const threshold of [68,55,112]){
    if(deadline&&Date.now()>deadline)break
    if(!result.includes('请核对购物金本金')&&(!result.some(x=>/^商品\d/.test(x))||result.includes('淘宝')||result.includes('京东'))&&['订单编号','快递','手机尾号','实付款'].every(key=>result.some(line=>line.includes(key))))break
    const view={ink,threshold,deadline}
    const more=readFields(rgba,w,h,view)
    if(hasMoneyConflict&&view.balanced){
      hasMoneyConflict=false
      result.splice(result.findIndex(line=>line.includes('未对平')),1)
    }
    const rank=rows=>rows.reduce((n,x)=>n+10-(x.match(/待核对|×\?/g)||[]).length,0)
    if(view.items&&rank(view.items)>rank(bestItems))bestItems=view.items
    for(const line of more){
      if(/^商品\d/.test(line))continue
      if(line.startsWith('订单编号 ')&&result.some(x=>x.startsWith('订单编号 ')&&x.endsWith(line.slice(5))))continue
      if(line.includes('未对平'))continue
      if(hasMoneyConflict&&line.startsWith('实付款'))continue
      if(result.indexOf(line)<0)result.push(line)
    }
  }
  for(let i=result.length-1;i>=0;i--)if(/^商品\d/.test(result[i]))result.splice(i,1)
  result.push(...bestItems)
  if(result.some(x=>x.startsWith('购物金本金 -')))return result.filter(x=>x!=='请核对购物金本金')
  return result
}
module.exports={readFields,recognizePixels}

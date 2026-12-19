// 仅解析当前一单，不使用数字长度猜测订单和运单的关系
function parse(raw){
 const t=raw.replace(/\\(?=[*\-\r\n]|$)/g,'').replace(/[>›》]+(?=[ \t\r]*(?:\n|$))/g,'').replace(/[！-～]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248)).toUpperCase().replace(/[\u3000\u200b]/g,'').replace(/[•●✱]/g,'*').replace(/[ \t\r]/g,'').replace(/[：]/g,':').replace(/．/g,'.').replace(/￥/g,'¥')
   .replace(/\n+/g,'\n').replace(/\n?:\n?/g,':').replace(/¥\n/g,'¥')
   .replace(/(\d)[·。](\d{2})(?!\d)/g,'$1.$2')
   .replace(/(1[3-9]\d)[*X·]{3,6}\n(\d{4})(?!\d)/g,'$1****$2')
   .replace(/(订单编号|订单号|运单号|快递单号|物流单号|货号|款号)(?:复制|查看)/g,'$1')
 const f={},warnings=[]
 function values(re){
   const list=[];let m
   while((m=re.exec(t)))if(list.indexOf(m[1])<0)list.push(m[1])
   return list
 }
 function one(name,re){
   const a=values(re)
   if(a.length>1)warnings.push(name+'有多个候选，请核对')
   return a.length===1?a[0]:''
 }
 const ids=values(/(?:订单编号|订单号码?|订单ID|订单编码)[:：]?\n?([A-Z]{0,4}\d{10,25}(?:-\d{4,20})?)(?!\d)/g)
 if(ids.length>1)throw Error('检测到多个订单号，请每次只选同一订单')
 if(ids.length)f.orderNo=ids[0]
 const nos=values(/(?:快递单号码?|快递编号|物流单号|物流编号|运单编号|运单号码?|包裹单号|京东快递|韵达快递|中通快递|圆通(?:速递|快递)|申通快递|顺丰(?:速运|快递)|极兔(?:速递|快递)|邮政快递):?\n?([A-Z0-9-]{9,35})/g)
 values(/\b((?:JT|JD[A-Z]{0,4}|SF|YT|ZTO)\d{8,20}(?:-\d+)*)\b/g).forEach(n=>{if(n!==f.orderNo&&!nos.includes(n))nos.push(n)})
 if(nos.length===1)f.expressNo=nos[0]
 if(nos.length>1)warnings.push('多个包裹，请分别填运单和对应成本')
 if(/京东|JD[VX]/.test(t))f.platform='京东'
 else if(/天猫/.test(t))f.platform='淘宝'
 else if(/淘宝/.test(t))f.platform='淘宝'
 const tail=one('手机尾号',/(?:(?:^|[^A-Z0-9])1[3-9]\d[*X·]{3,6}|(?:手机号码?|手机号|收件人|收件电话|联系电话):?\n?1[3-9]\d{5}|(?:手机号码|手机|电话|收件人手机|收件人)(?:号)?(?:尾号|后四位|后4位):?\n?\**)(\d{4})(?!\d)/g)
 if(tail)f.phoneTail=tail
 const splitStyle=t.match(/[-一]([一-龥]{1,5})[,，][^;\n]{0,20}?([A-Z]{1,4}\d{1,11})\n?(\d{1,11}[A-Z]?\d{0,3}(?:\[\/[A-Z]\d{1,3}\])?);(X{0,3}[SL]|M)(?=\[|【|\n|$)/)
 const skus=values(/(?:货号|款号|商品编码|款式编号|款式|商品型号|款式编码|型号):?\n?([A-Z0-9][A-Z0-9-]{4,24}(?:\[\/[A-Z]\d{1,3}\])?)/g)
 if(splitStyle){
   const code=splitStyle[2]+splitStyle[3]
   if(!skus.includes(code))skus.push(code)
   f.color=splitStyle[1]
   f.size=splitStyle[4]
 }
 if(!skus.length)values(/(?:^|[^A-Z0-9])([A-Z]{1,4}\d[A-Z0-9-]{4,16})(?=[，,、\n;；]|$)/g).filter(x=>x!==f.orderNo&&!nos.includes(x)&&!/^JT|^JD|^SF|^YT/.test(x)).forEach(x=>skus.push(x))
 if(skus.length===1)f.style=skus[0]
 if(f.style&&f.style.includes('[/'))warnings.push('货号含可选后缀，请按吊牌核对')
 if(skus.length>1)warnings.push('多款商品，请分行核对')
 const clothing=one('服装尺码',/(?:尺码|尺寸|规格|[;；]|男女同款[】\]]?)[:;]?\n?(1[2-9]\d\/(?:[2-5]?X{0,3}[SL]|M))(?=[\[【,;\n]|$)/g)
 const sizes=values(/(?:尺码|尺寸|码数|规格|中性[,，]|男款[,，]|女款[,，]|[,，;；]):?((?:\d{2,3}(?:\.5)?(?:CM)?|[2-5]?X{0,3}[SL]|M)(?:[、,，/](?:\d{2,3}(?:\.5)?|X{0,3}[SL]|M))*)(?=码|\[|【|$|\n|[,，;；])/g)
 if(sizes.length)f.size=sizes.join(' ').replace(/[、,，/]/g,' ')
 if(clothing)f.size=clothing
 if(warnings.some(w=>w.startsWith('服装尺码有多个')))delete f.size
 if(/(?:男码|女码)1\d{2}\//.test(t)&&clothing)warnings.push('另有男女码对照，请确认所选尺码')
 const specs=values(/(?:男款|女款|中性)[】\]]?([\u4e00-\u9fa5]{1,8}\d{2,6}-\d+[,，]\d{2}(?:\.5)?)(?!\d)/g)
 if(specs.length){
   const names=Array.from(new Set(specs.map(x=>x.split(/[,，]/)[0])))
   if(names.length===1){
     f.color=names[0].replace(/\d.*$/,'')
     f.size=specs.map(x=>x.split(/[,，]/)[1]).join(' ')
     warnings.push('规格中的短编号不是完整货号，请选最近款式或后补')
   }
 }
 const jacket=t.match(/[-一]([一-龥]{1,4}(?:蓝|白|黑|灰|红|绿|粉|紫|棕|色))[,，][^;\n]{0,24}\n?[^;\n]{0,12}?([A-Z]{1,4}\d{4,12}(?:[A-Z]\d{1,3})?);(X{0,3}[SL]|M)(?=\[|【|\n|$)/)
 if(jacket&&skus.length===1&&skus[0]===jacket[2]){f.color=jacket[1];f.size=jacket[3]}
 const variant=t.match(/([A-Z]\d[A-Z0-9-]{5,16})[,，]([\u4e00-\u9fa5]{1,8})[,，]/)
 if(variant)f.color=variant[2]
 const catalogVariant=t.match(/(?:^|\n)([A-Z]\d[A-Z0-9-]{6,20})[,，]([\u4e00-\u9fa5]{1,8})[,，](?:男女同款|男款|女款)[;；,，]?((?:[2-5]?X{0,3}[SL]|M|1\d{2}(?:\/)?(?:[2-5]?X{0,3}[SL]|M)))/)
 if(catalogVariant){
   if(!skus.includes(catalogVariant[1]))skus.push(catalogVariant[1])
   if(skus.length===1)f.style=catalogVariant[1]
   f.color=catalogVariant[2]
   f.size=catalogVariant[3]
 }
 const tb=t.match(/([\u4e00-\u9fa5]{1,6})\d{3,8}[;；](\d{2,3}CM)/)
 if(tb){f.color=tb[1];f.size=tb[2]}
 const shortCodes=values(/(?:规格短码|[\u4e00-\u9fa5]{1,6}(?=\d{3,8};\d{2,3}CM))(\d{3,8})(?!\d)/g)
 let candidate=!f.style&&shortCodes.length===1?shortCodes[0]:''
 if(candidate)warnings.push('规格短码 '+candidate+'，可在货号栏确认或后补')
 const color=one('颜色',/(?:颜色|配色):?([\u4e00-\u9fa5]{1,8})(?=[,，;；\n]|$)/g)
 if(color)f.color=color
 const details=t.match(/(?:^|\n)([\u4e00-\u9fa5]{1,5})[-一][\u4e00-\u9fa5]{1,6}[【〖\[]男女同款/)
 if(!color&&details)f.color=details[1]
 const q=one('数量',/(?:共计|共|总数量|合计):?(\d{1,3})[双件个]/g)
 if(q)f.qty=q
 else if(f.size&&f.size.includes(' '))f.qty=String(f.size.split(' ').length)
 else if((t.match(/数量/g)||[]).length===1){const x=one('数量',/数量:?['×X*]?(\d{1,3})(?!\d)/g);if(x)f.qty=x}
 if(!f.qty){
   const counts=values(/(?:^|\n|退(?:款|货)|价保)[×X]([1-9]\d?)(?=\n|$)/g)
   if(counts.length===1)f.qty=counts[0]
 }
 // Native phone OCR often keeps the quantity at the end of each product row
 // instead of putting ×1 on its own line. Use those row markers as a fallback
 // when structured 商品行 parsing was not possible.
 if(!f.qty){
   const rowCounts=Array.from(t.matchAll(/[×X]([1-9]\d?)(?=\n|$)/g)).map(m=>Number(m[1]))
   if(rowCounts.length>1)f.qty=String(rowCounts.reduce((a,b)=>a+b,0))
 }
 // Keep repeated sizes in order. Only collapse exact repeats across screenshots.
 const groups=t.split('\n---\n').map(part=>{
   const rows=[],lines=part.split('\n')
   lines.forEach((line,i)=>{
     const m=line.match(/^商品\d+([一-龥]{1,8})(\d{3,8}|-);(待核对|X{0,3}[SL]|M|\d{3}CM|\d{2}(?:\.5)?|1\d{2}\/(?:X{0,3}[SL]|M))×(\d{1,2}|\?)(?:¥(\d+(?:\.\d{1,2})?))?([一-龥]*)(?:#([A-Z0-9\[\]\/]+))?$/)
     if(m){rows.push({color:m[1],code:m[2],size:m[3],qty:Number(m[4])||0,price:m[5]||'',detail:m[6],style:m[7]||''});return}
     const spec=line.match(/^([一-龥]{1,8})(\d{3,8});(\d{3}CM)/)
     if(spec){
       const n=lines.slice(i,i+3).join('\n').match(/[X×]([1-9]\d?)(?=\n|$)/)
       rows.push({color:spec[1],code:spec[2],size:spec[3],qty:n?Number(n[1]):0})
     }
   })
   return rows
 }).filter(rows=>rows.length)
 const merged=[]
 const seen=new Set()
 for(const rows of groups){
   const key=JSON.stringify(rows)
   if(seen.has(key))continue
   seen.add(key)
   let overlap=Math.min(merged.length,rows.length)
   while(overlap&&!rows.slice(0,overlap).every((x,i)=>x.price&&JSON.stringify(x)===JSON.stringify(merged[merged.length-overlap+i])))overlap--
   if(overlap)warnings.push('相邻截图存在重叠，已合并，请核对件数')
   merged.push(...rows.slice(overlap))
 }
 if(merged.some(x=>x.color==='待核对'||x.size==='待核对'))warnings.push('部分规格未读清，请按原图补齐')
 const items=merged.length>1?merged:[]
 if(items.length&&items.some(x=>x.style)&&!items.every(x=>x.style===items[0].style))delete f.style
 if(items.length&&nos.length>1)throw Error('检测到不同运单，请按包裹分开选图')
 if(items.length)for(let i=warnings.length-1;i>=0;i--){
   if(/^(服装尺码有多个|颜色有多个|规格短码|数量有多个)/.test(warnings[i]))warnings.splice(i,1)
 }
 if(items.length){
   const count=items.reduce((sum,x)=>sum+x.qty,0)
   candidate=''
   delete f.qty
   delete f.color
   delete f.size
   if(!items.every(x=>x.qty)||count>99){
     warnings.push('商品数量或规格不完整，请逐件核对')
   }else{
     const sizes=[],colors=[]
     for(const x of items)for(let i=0;i<x.qty;i++){sizes.push(x.size);colors.push(x.color)}
     f.size=sizes.join(' ')
     f.color=colors.join('、')
     f.qty=String(count)
     warnings.push('按整单总成本录入，单件成本为均摊值')
   }
 }
 let principal=one('本金',/(?:购物金|购物卡|充值卡|卡)?本金(?:抵扣|支付|扣款)?:?\n?[-−]?\n?¥?\n?(\d{1,7}(?:\.\d{1,2})?)(?![\d.]|,\d{3})/g)
 const creditParts=values(/(?:购物金抵扣|淘金币抵扣|购物金充值权益金|购物金权益金|购物金本金)[^\n]*?(\d{1,7}(?:\.\d{1,2})?)(?![\d.]|,\d{3})/g)
 let cash=one('实付',/(?:实付款金额|实付金额|实付总额|实付款?|实际付款|实际支付(?:金额)?|另付现金|现金支付|支付金额|合计(?!:?\n?\d+[件双个])):?\n?¥?\n?(\d{1,7}(?:\.\d{1,2})?)(?![\d.]|,\d{3})/g)
 const direct=one('总成本',/(?:总成本|采购成本|订单成本|(?:^|\n)成本):?\n?¥?(\d{1,7}(?:\.\d{1,2})?)(?![\d.]|,\d{3})/g)
 // Some album readers emit a block of labels followed by the price column.
 const cents=x=>Math.round(Number(x)*100)
 const gross=one('商品总价',/商品总价:?\n?¥(\d+(?:\.\d{1,2})?)/g)
 const freight=one('运费',/运费(?:\(快递\))?:?\n?¥(\d+(?:\.\d{1,2})?)/g)
 const lines=t.replace(/支付方式:(?=[-−]¥)/g,'支付方式:\n').split('\n')
 const deduction=/^[-−]¥(\d{1,7}(?:\.\d{1,2})?)$/
 const priceLines=lines.filter(x=>deduction.test(x))
 const balanced=paid=>gross&&cents(gross)+cents(freight)===cents(paid)+priceLines.reduce((n,x)=>n+cents(x.slice(2)),0)
 if(!principal&&!cash&&gross&&lines.filter(x=>/本金/.test(x)).length===1){
   const start=lines.findIndex(x=>/^购物[金卡](?:充值)?(?:权益金|赠金|本金)$/.test(x))
   const end=lines.findIndex(x=>/^实付款?:?$/.test(x))
   const labels=lines.slice(start,end)
   const pos=labels.findIndex(x=>/本金$/.test(x))
   const first=end+1+Number(/^支付方式:?$/.test(lines[end+1]))
   const amounts=lines.slice(first,first+labels.length)
   const paid=(lines[first+labels.length]||'').match(/^¥(\d{1,7}(?:\.\d{1,2})?)$/)
   if(start>=0&&end>start&&pos>=0&&labels.every(x=>/^(购物[金卡](充值)?(权益金|赠金|本金)|红包(\(.*\))?|主播折扣券|优惠券|店铺优惠|官方立减)$/.test(x))
     &&amounts.length===labels.length&&amounts.every(x=>deduction.test(x))&&paid&&balanced(paid[1])){
     principal=amounts[pos].slice(2)
     cash=paid[1]
     warnings.push('金额按列匹配，已对平，请核对本金')
   }
 }
 let total=''
 if(principal!==''||cash!==''||creditParts.length){
   if((cash===''||Number(cash)===0)&&creditParts.length)
     total=(creditParts.reduce((n,x)=>n+cents(x),0)/100).toFixed(2)
   if(principal===''&&(/本金|赠金|权益金/.test(t)||Number(cash)===0))warnings.push('未读到本金，不能把零元支付当成成本')
   else if(!warnings.some(w=>/^本金|^实付/.test(w))){
     total=((Math.round(Number(principal)*100)+Math.round(Number(cash)*100))/100).toFixed(2)
     if(cash==='')warnings.push('仅识别到本金，请确认是否另付现金')
   }
 }
 if(creditParts.length&&(!cash||Number(cash)===0))
   total=(creditParts.reduce((n,x)=>n+cents(x),0)/100).toFixed(2)
 if(direct){
   if(total && Number(direct)!==Number(total)){total='';warnings.push('总成本与明细不一致，请手填')}
   else if(Number(direct)>0&&!principal&&!cash)total=Number(direct).toFixed(2)
 }
 if(gross&&cash!==''&&priceLines.length&&!balanced(cash)){
   total='';warnings.push('金额明细未对平，请核对运费、优惠和本金后填写')
 }

 if(warnings.some(w=>/^(本金|实付|总成本)有多个/.test(w)))total=''
 if(/金额明细未对平/.test(t)){total='';warnings.push('明细未对平，请核对总成本')}
 if(merged.length&&merged.every(x=>x.price&&x.qty)&&cash&&Number(cash)>0&&!principal){
   const sum=merged.reduce((n,x)=>n+cents(x.price)*x.qty,0)
   if(sum!==cents(cash))warnings.push('商品行金额与实付不一致，请核对是否缺图或重复')
 }
 if(/查看全部商品/.test(t))warnings.push('请确认商品已全部展开')
 return {f,items,total,warnings,skus,principal,cash,candidate}
}
module.exports={parse}

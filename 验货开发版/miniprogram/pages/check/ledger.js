function money(cents){return (cents/100).toFixed(2)}
function report(packs){
 const result={units:0,available:0,sold:0,unpriced:0,purchase:0,sales:0,returns:0,purchaseRefunds:0,fees:0,cogs:0,profit:0,cash:0,states:[],stock:[],trend:[]}
 const states={},stock=new Map(),months={}
 for(const pack of packs||[])for(const unit of pack.units||[]){
  result.units++
  const cost=Number(unit.cents)||0
  result.purchase+=cost
  states[unit.state]=(states[unit.state]||0)+1
  if(unit.state==='已验'){
   result.available++
   const name=[unit.sku||'待补货号',unit.color||'',unit.size||''].filter(Boolean).join(' · ')
   stock.set(name,(stock.get(name)||0)+1)
  }
  const events=unit.events||[]
  const recordedSale=events.some(event=>event.state==='已售')
  if(unit.state==='已售'&&!unit.sale&&!recordedSale)result.unpriced++
  // Older builds could mark an item sold without writing a monetary event.
  // Include its saved sale amount once so upgrading does not erase revenue.
  const legacySale=unit.state==='已售'&&unit.sale&&!recordedSale
  if(legacySale){
   const amount=Math.round(Number(unit.sale)*100)
   if(Number.isFinite(amount)&&amount>0){
    const date=new Date(unit.soldAt||unit.updatedAt||unit.createdAt||Date.now())
    const key=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')
    const month=months[key]||(months[key]={sales:0,returns:0,fees:0,cogs:0})
    result.sales+=amount;result.sold++;result.cogs+=cost;month.sales+=amount;month.cogs+=cost
   }
  }
  for(const event of events){
   const amount=Number(event.amount)||0
   const date=new Date(event.at||Date.now()),key=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')
   const month=months[key]||(months[key]={sales:0,returns:0,fees:0,cogs:0})
   if(event.state==='已售'){
    result.sales+=amount;result.sold++;result.cogs+=cost;month.sales+=amount;month.cogs+=cost
   }else if(event.state==='销售退回'){
    result.returns+=amount;result.cogs-=cost;month.returns+=amount;month.cogs-=cost
   }else if(event.state==='已退款'){
    result.purchaseRefunds+=amount
   }else if(event.state==='费用'){
    result.fees+=amount;month.fees+=amount
   }
  }
  if(unit.state==='已退款'&&!events.some(event=>event.state==='已退款')&&unit.refund){
   const amount=Math.round(Number(unit.refund)*100);result.purchaseRefunds+=amount
  }
 }
 result.states=Object.keys(states).map(name=>({name,count:states[name]}))
 result.stock=Array.from(stock,([name,count])=>({name,count})).sort((a,b)=>b.count-a.count).slice(0,12)
 result.profit=result.sales-result.returns-result.cogs-result.fees
 result.cash=result.sales-result.returns-result.purchase+result.purchaseRefunds-result.fees
 for(const key of Object.keys(months).sort().slice(-6)){
  const month=months[key],net=month.sales-month.returns-month.cogs-month.fees
  result.trend.push({month:key,net:money(net),positive:net>=0,width:0,raw:Math.abs(net)})
 }
 const peak=Math.max(1,...result.trend.map(item=>item.raw))
 result.trend.forEach(item=>{item.width=Math.max(2,Math.round(item.raw*100/peak));delete item.raw})
 return Object.assign(result,{purchase:money(result.purchase),sales:money(result.sales),returns:money(result.returns),purchaseRefunds:money(result.purchaseRefunds),fees:money(result.fees),cogs:money(result.cogs),profit:money(result.profit),cash:money(result.cash)})
}
module.exports={report}

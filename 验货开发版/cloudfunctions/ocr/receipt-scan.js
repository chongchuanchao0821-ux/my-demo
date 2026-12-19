const {inkMap, crop, vector} = require('./receipt-ink')
const templates = require('./receipt-features')
const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'
let glyphs
function loadGlyphs() {
  const result = []
  Object.keys(templates).forEach(char=>{
    const kind = '全武士纯曜炫拼撞彩橘'.includes(char)?'shade':'[/]'.includes(char)?'punct':/[0-9]/.test(char)?'digit':/[cm]/.test(char)?'unit':/[A-Z]/.test(char)?'letter':/[¥*]/.test(char)?'mark':'han'
    const examples = templates[char].map(str=>{
      const v = new Uint8Array((str.length-1)*2)
      let sum = 0
      for(let i=1;i<str.length;i++) {
        const n=alphabet.indexOf(str[i]), a=n>>3, b=n&7
        v[2*i-2]=a
        v[2*i-1]=b
        sum+=a*a+b*b
      }
      return {aspect:alphabet.indexOf(str[0])/32,v,inv:1/Math.sqrt(sum||1)}
    })
    result.push({char,kind,examples})
  })
  return result
}
function scores(p,w,box,kinds) {
  if(!glyphs)glyphs=loadGlyphs()
  const v = vector(p,w,box)
  let sum=0
  for(let i=0;i<v.length;i++)sum+=v[i]*v[i]
  const inv=1/Math.sqrt(sum||1), aspect=box.w/box.h
  const out=[]
  for(let i=0;i<glyphs.length;i++) {
    const {char,kind,examples}=glyphs[i]
    if(kinds.indexOf(kind)<0)continue
    let best=0
    for(let a=0;a<examples.length;a++) {
      const item=examples[a], diff=Math.abs(item.aspect-aspect)
      if(diff>.40)continue
      let dot=0
      const g=item.v
      for(let j=0;j<v.length;j++)dot+=v[j]*g[j]
      const score=dot*item.inv*inv-diff*diff*.8
      if(score>best)best=score
    }
    if(best)out.push({char,score:best,kind})
  }
  return out.sort((a,b)=>b.score-a.score)
}
function ranges(start,end,hasInk,gap) {
  const out=[]
  let first=-1,last=-1
  for(let i=start;i<end;i++) {
    if(hasInk(i)){
      if(first<0)first=i
      last=i
    }
    if(first>=0&&(i===end-1||i>last+gap)){
      out.push([first,last+1])
      first=-1
    }
  }
  return out
}
function scan(rgba,w,h,options) {
  const opts=options||{}
  const p=opts.ink||inkMap(rgba,opts.dark)
  const left=Math.round((opts.left||0)*w),right=Math.round((opts.right||1)*w)
  const threshold=opts.threshold||68
  const bands=ranges(0,h,y=>{
    let n=0
    for(let x=left;x<right;x++)if(p[y*w+x]>=threshold&&++n>=Math.max(2,w*.002))return true
    return false
  },Math.max(1,Math.round(w/640)))
  const rows=[]
  for(let i=0;i<bands.length;i++){
    const top=bands[i][0],bottom=bands[i][1],height=bottom-top
    if(height<Math.max(8,w*.012)||height>w*.089)continue
    const columns=ranges(left,right,x=>{
      for(let y=top;y<bottom;y++)if(p[y*w+x]>=threshold)return true
      return false
    },0)
    const boxes=[]
    for(let j=0;j<columns.length;j++){
      const [x,end]=columns[j]
      const rough=crop(p,w,x,top,end,bottom,threshold)
      if(!rough||rough.h<2||rough.w>height*5)continue
      // JPEG halos and touching characters can bridge a column. Find a
      // within-glyph valley only for pairs with matching character pitch.
      if(rough.w>rough.h*1.29&&rough.h>height*.55) {
        const n=Math.round(rough.w/(rough.h*.975))
        const pitch=rough.w/Math.max(2,n)
        const count=Math.max(2,n)
        const parts=[]
        let start=x
        for(let k=1;k<=count;k++){
          let stop=k===count?end:Math.round(x+k*pitch)
          if(k<count) {
            const radius=Math.floor(pitch*.09)
            let min=Infinity,sep=stop
            for(let pos=stop-radius;pos<=stop+radius;pos++){
              let cost=0
              for(let y=top;y<bottom;y++)cost+=Math.min(p[y*w+pos],p[y*w+pos-1])
              if(cost<min){min=cost;sep=pos}
            }
            stop=sep
          }
          const part=crop(p,w,start,top,stop,bottom,Math.max(threshold,rough.peak*.5))
          if(part&&part.h>=rough.h*.65)parts.push(part)
          start=stop
        }
        if(parts.length===count){boxes.push(...parts);continue}
      }
      const b=crop(p,w,x,top,end,bottom,Math.max(threshold,rough.peak*.42))
      if(b)boxes.push(b)
    }
    if(boxes.length>=2)rows.push({top,bottom,height,boxes})
  }
  return {p,w,h,rows,threshold}
}
module.exports={scan,scores}

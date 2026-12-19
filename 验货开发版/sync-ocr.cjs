const fs = require('fs')
const path = require('path')
for (const file of ['receipt.js','receipt-scan.js','receipt-ink.js','receipt-features.js']) {
  const from = path.join(__dirname,'miniprogram','utils',file)
  const to = path.join(__dirname,'cloudfunctions','ocr',file)
  if(process.argv.includes('--check')){
    if(!fs.existsSync(to)||!fs.readFileSync(to).equals(fs.readFileSync(from))){
      throw Error('Outdated function module '+file+' — run node sync-ocr.cjs')
    }
  } else fs.copyFileSync(from,to)
}

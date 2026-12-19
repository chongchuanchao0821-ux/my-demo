/**
 * Excel 导出（真正的 .xlsx）
 * 手写最小可用的 ZIP + OpenXML 实现，无需第三方依赖，
 * Excel / WPS / 手机端 wx.openDocument 都能正常打开。
 */
const { formatDateTime, stampForFile } = require('./format')

/* ---------------- UTF-8 编码 ---------------- */
function utf8Bytes(str) {
  const s = String(str == null ? '' : str)
  const bytes = []
  for (let i = 0; i < s.length; i++) {
    let code = s.charCodeAt(i)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      const next = s.charCodeAt(i + 1)
      const cp = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
      i++
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }
  return new Uint8Array(bytes)
}

/* ---------------- CRC32 ---------------- */
const CRC_TABLE = (function () {
  const table = []
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/* ---------------- ZIP（STORE 模式） ---------------- */
function buildZip(files) {
  const chunks = []
  const entries = []
  let offset = 0

  files.forEach(file => {
    const nameBytes = utf8Bytes(file.name)
    const data = file.data
    const crc = crc32(data)

    const local = new Uint8Array(30 + nameBytes.length)
    const dv = new DataView(local.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(4, 20, true)
    dv.setUint16(6, 0x0800, true)
    dv.setUint16(8, 0, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, 0x21, true)
    dv.setUint32(14, crc, true)
    dv.setUint32(18, data.length, true)
    dv.setUint32(22, data.length, true)
    dv.setUint16(26, nameBytes.length, true)
    dv.setUint16(28, 0, true)
    local.set(nameBytes, 30)

    chunks.push(local, data)
    entries.push({ nameBytes, crc, size: data.length, offset })
    offset += local.length + data.length
  })

  const centralStart = offset
  let centralSize = 0

  entries.forEach(entry => {
    const header = new Uint8Array(46 + entry.nameBytes.length)
    const dv = new DataView(header.buffer)
    dv.setUint32(0, 0x02014b50, true)
    dv.setUint16(4, 20, true)
    dv.setUint16(6, 20, true)
    dv.setUint16(8, 0x0800, true)
    dv.setUint16(10, 0, true)
    dv.setUint16(12, 0, true)
    dv.setUint16(14, 0x21, true)
    dv.setUint32(16, entry.crc, true)
    dv.setUint32(20, entry.size, true)
    dv.setUint32(24, entry.size, true)
    dv.setUint16(28, entry.nameBytes.length, true)
    dv.setUint16(30, 0, true)
    dv.setUint16(32, 0, true)
    dv.setUint16(34, 0, true)
    dv.setUint16(36, 0, true)
    dv.setUint32(38, 0, true)
    dv.setUint32(42, entry.offset, true)
    header.set(entry.nameBytes, 46)

    chunks.push(header)
    centralSize += header.length
  })

  const end = new Uint8Array(22)
  const dvEnd = new DataView(end.buffer)
  dvEnd.setUint32(0, 0x06054b50, true)
  dvEnd.setUint16(4, 0, true)
  dvEnd.setUint16(6, 0, true)
  dvEnd.setUint16(8, entries.length, true)
  dvEnd.setUint16(10, entries.length, true)
  dvEnd.setUint32(12, centralSize, true)
  dvEnd.setUint32(16, centralStart, true)
  dvEnd.setUint16(20, 0, true)
  chunks.push(end)

  const total = chunks.reduce((sum, c) => sum + c.length, 0)
  const out = new Uint8Array(total)
  let pos = 0
  chunks.forEach(c => {
    out.set(c, pos)
    pos += c.length
  })
  return out
}

/* ---------------- OpenXML ---------------- */
function escXml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function colName(index) {
  let s = ''
  let n = index + 1
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

// 样式中：0 正文 / 1 表头 / 2 整数 / 3 金额 / 4 合计文本 / 5 合计金额 / 6 合计整数
const COLUMNS = [
  { title: '序号', width: 6, type: 'Number', style: 2, value: (o, i) => i + 1 },
  { title: '快递单号', width: 22, type: 'String', style: 0, value: o => o.expressNo },
  { title: '下单平台', width: 12, type: 'String', style: 0, value: o => o.platform },
  { title: '手机尾号后4位', width: 16, type: 'String', style: 0, value: o => o.phoneTail },
  { title: '平台订单号', width: 22, type: 'String', style: 0, value: o => o.orderNo },
  { title: '款式', width: 24, type: 'String', style: 0, value: o => o.style },
  { title: '尺码', width: 8, type: 'String', style: 0, value: o => o.size },
  { title: '颜色', width: 10, type: 'String', style: 0, value: o => o.color },
  { title: '数量', width: 8, type: 'Number', style: 2, value: o => Number(o.qty) || 0 },
  { title: '成本价', width: 10, type: 'Number', style: 3, value: o => Number(o.cost) || 0 },
  {
    title: '成本合计',
    width: 12,
    type: 'Number',
    style: 3,
    value: o => (Number(o.qty) || 0) * (Number(o.cost) || 0)
  },
  {
    title: '状态',
    width: 10,
    type: 'String',
    style: 0,
    value: o => (o.status === 'stocked' ? '已入库' : '未入库')
  },
  {
    title: '录入时间',
    width: 18,
    type: 'String',
    style: 0,
    value: o => formatDateTime(o.createdAt)
  },
  {
    title: '入库时间',
    width: 18,
    type: 'String',
    style: 0,
    value: o => (o.stockedAt ? formatDateTime(o.stockedAt) : '')
  },
  { title: '备注', width: 30, type: 'String', style: 0, value: o => o.remark },
  {
    title: '录入人',
    width: 12,
    type: 'String',
    style: 0,
    value: o => o.operatorName || o.operator || ''
  }
]

function cellXml(ref, value, type, style) {
  const s = style ? ` s="${style}"` : ''
  if (type === 'Number') {
    const num = Number(value)
    return `<c r="${ref}"${s}><v>${isFinite(num) ? num : 0}</v></c>`
  }
  const text = escXml(value == null ? '' : value)
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`
}

function buildSheetXml(orders) {
  const cols = COLUMNS.map(
    (c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" customWidth="1"/>`
  ).join('')

  let rows = '<row r="1" ht="26" customHeight="1">'
  COLUMNS.forEach((c, i) => {
    rows += cellXml(colName(i) + '1', c.title, 'String', 1)
  })
  rows += '</row>'

  orders.forEach((order, index) => {
    const r = index + 2
    rows += `<row r="${r}" ht="20" customHeight="1">`
    COLUMNS.forEach((c, i) => {
      rows += cellXml(colName(i) + r, c.value(order, index), c.type, c.style)
    })
    rows += '</row>'
  })

  const totalQty = orders.reduce((sum, o) => sum + (Number(o.qty) || 0), 0)
  const totalCost = orders.reduce(
    (sum, o) => sum + (Number(o.qty) || 0) * (Number(o.cost) || 0),
    0
  )
  const tr = orders.length + 2
  const qtyIndex = COLUMNS.findIndex(c => c.title === '数量')
  const totalIndex = COLUMNS.findIndex(c => c.title === '成本合计')
  rows += `<row r="${tr}" ht="22" customHeight="1">`
  rows += cellXml('A' + tr, '合计', 'String', 4)
  rows += cellXml('B' + tr, `${orders.length} 条`, 'String', 4)
  for (let i = 2; i < COLUMNS.length; i++) {
    if (i === qtyIndex) rows += cellXml(colName(i) + tr, totalQty, 'Number', 6)
    else if (i === totalIndex) rows += cellXml(colName(i) + tr, totalCost, 'Number', 5)
    else rows += cellXml(colName(i) + tr, '', 'String', 4)
  }
  rows += '</row>'

  const lastRef = colName(COLUMNS.length - 1) + tr

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<dimension ref="A1:${lastRef}"/>
<sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${cols}</cols>
<sheetData>${rows}</sheetData>
</worksheet>`
}

const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="3">
<font><sz val="10"/><color theme="1"/><name val="Microsoft YaHei"/><charset val="134"/></font>
<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/><charset val="134"/></font>
<font><b/><sz val="10"/><color theme="1"/><name val="Microsoft YaHei"/><charset val="134"/></font>
</fonts>
<fills count="4">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF165DFF"/><bgColor indexed="64"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF2F3F5"/><bgColor indexed="64"/></patternFill></fill>
</fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="7">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="2" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="1" fontId="2" fillId="3" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
</styleSheet>`

function buildXlsx(orders, sheetName) {
  const safeSheetName = String(sheetName || '订单数据').replace(/[\\/:*?\[\]]/g, '').slice(0, 31) || '订单数据'

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${escXml(safeSheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`

  return buildZip([
    { name: '[Content_Types].xml', data: utf8Bytes(contentTypes) },
    { name: '_rels/.rels', data: utf8Bytes(rels) },
    { name: 'xl/workbook.xml', data: utf8Bytes(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(workbookRels) },
    { name: 'xl/styles.xml', data: utf8Bytes(STYLES_XML) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(buildSheetXml(orders)) }
  ])
}

/**
 * 导出订单为 Excel 并打开
 */
function exportOrders(orders, options) {
  const opts = options || {}
  const list = orders || []
  if (!list.length) {
    wx.showToast({ title: opts.emptyTip || '暂无可导出的数据', icon: 'none' })
    return
  }

  let bytes
  try {
    bytes = buildXlsx(list, opts.sheetName)
  } catch (err) {
    wx.showModal({
      title: '生成失败',
      content: (err && err.message) || '数据处理异常',
      showCancel: false
    })
    return
  }

  const fileName = `${opts.fileName || '订单数据'}_${stampForFile()}.xlsx`
  const filePath = `${wx.env.USER_DATA_PATH}/${fileName}`
  const fs = wx.getFileSystemManager()

  wx.showLoading({ title: '正在生成…', mask: true })

  fs.writeFile({
    filePath,
    data: bytes.buffer,
    success: () => {
      wx.hideLoading()
      wx.openDocument({
        filePath,
        fileType: 'xlsx',
        showMenu: true,
        fail: () => {
          wx.showModal({
            title: '文件已生成',
            content: `已保存到本地：${fileName}\n当前环境无法直接预览，可在手机上打开，或用「发送给朋友」转发到电脑查看。`,
            showCancel: false
          })
        }
      })
    },
    fail: err => {
      wx.hideLoading()
      wx.showModal({
        title: '导出失败',
        content: (err && err.errMsg) || '写入文件失败，请重试',
        showCancel: false
      })
    }
  })
}

/** 生成 CSV 文本（复制到剪贴板兜底方案） */
function buildCsv(orders) {
  const header = COLUMNS.map(c => c.title).join(',')
  const rows = (orders || []).map((order, index) =>
    COLUMNS.map(c => {
      const value = c.value(order, index)
      const text = String(value == null ? '' : value)
      return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    }).join(',')
  )
  return [header].concat(rows).join('\n')
}

module.exports = { exportOrders, buildCsv, buildXlsx, COLUMNS }

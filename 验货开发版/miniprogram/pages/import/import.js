const XLSX = require('../../vendor/xlsx.mini.min.js')
const store = require('../../utils/store')
const auth = require('../../utils/auth')
const { formatDateTime, formatMoney } = require('../../utils/format')

/** 支持的表头别名：第 0 个是标准字段名 */
const FIELD_ALIASES = {
  expressNo: ['快递单号', '单号', '运单号', '物流单号', 'expressno', 'express', 'trackingno'],
  platform: ['下单平台', '平台', '来源平台', '订单平台', '平台来源', 'platform', 'source'],
  phoneTail: ['手机尾号后4位', '手机尾号后四位', '手机尾号', '手机号后4位', '手机号后四位', '尾号后4位', '尾号后四位', '尾号', 'phonetail', 'phone'],
  orderNo: ['订单号', '平台订单号', '平台单号', '商家订单号', 'orderno'],
  style: ['款式', '商品', '商品名称', '品名', '名称', 'style'],
  size: ['尺码', '尺寸', 'size'],
  color: ['颜色', '色', 'color'],
  qty: ['数量', '件数', 'qty', 'count'],
  cost: ['成本价', '成本', '单价', '进价', 'cost', 'price'],
  remark: ['备注', '说明', 'remark', 'note'],
  status: ['状态', '入库状态', '订单状态', '是否入库', '入库情况', 'status', 'state'],
  createdAt: ['导入时间', '录入时间', '创建时间', '下单时间', '订单时间', '导入日期', '录入日期', 'createtime', 'createdat'],
  stockedAt: ['入库时间', '入库日期', '完成时间', '已完成时间', 'stockedat', 'stocktime']
}
const FIELD_LABELS = {
  expressNo: '快递单号',
  platform: '下单平台',
  phoneTail: '手机尾号后4位',
  orderNo: '平台订单号',
  style: '款式',
  size: '尺码',
  color: '颜色',
  qty: '数量',
  cost: '成本价',
  remark: '备注',
  status: '入库状态',
  createdAt: '导入时间',
  stockedAt: '入库时间'
}
const FIELD_ORDER = [
  'expressNo',
  'platform',
  'phoneTail',
  'orderNo',
  'style',
  'size',
  'color',
  'qty',
  'cost',
  'remark',
  'status',
  'createdAt',
  'stockedAt'
]

function normalizeHead(value) {
  return String(value == null ? '' : value)
    .replace(/[\s\-_()（）]/g, '')
    .toLowerCase()
}

/** 自动识别表头所在行，返回 { row, map }，map[字段] = 列索引 */
function detectHeader(rows) {
  let best = null
  const limit = Math.min(rows.length, 8)

  for (let r = 0; r < limit; r++) {
    const row = rows[r] || []
    const map = {}
    let matched = 0

    row.forEach((cell, col) => {
      const text = normalizeHead(cell)
      if (!text) return
      FIELD_ORDER.forEach(field => {
        if (map[field] != null) return
        const aliases = FIELD_ALIASES[field]
        for (let i = 0; i < aliases.length; i++) {
          if (text === aliases[i]) {
            map[field] = col
            matched++
            return
          }
        }
      })
    })

    // 至少识别到「快递单号」才认为是表头
    if (map.expressNo != null && (!best || matched > best.count)) {
      best = { row: r, map, count: matched }
    }
  }
  return best
}

function cellText(value) {
  if (value == null) return ''
  if (Array.isArray(value)) return value.map(cellText).join('')
  return String(value).trim()
}

/** 把 Excel / CSV 中常见日期写法转成毫秒时间戳 */
function parseTime(value) {
  if (value == null || value === '') return 0

  if (typeof value === 'number' && isFinite(value)) {
    if (value >= 100000000000) return Math.round(value)
    return Math.round((value - 25569) * 86400000)
  }

  const text = String(value).trim()
  if (!text) return 0
  if (/^\d{10,13}$/.test(text)) {
    const num = Number(text)
    return num >= 100000000000 ? num : num * 1000
  }

  const normalized = text
    .replace(/[年月]/g, '-')
    .replace(/日/g, '')
    .replace(/[/.]/g, '-')
    .trim()
  const ts = Date.parse(normalized)
  return isFinite(ts) ? ts : 0
}

/** 识别入库状态：已入库 / stocked / 是 都视为已入库 */
function parseStatus(value) {
  const text = normalizeHead(value)
  if (/已入库|入库完成|完成入库|已入仓|stocked|done|finished|^是$|^yes$|^true$|^1$/.test(text)) {
    return 'stocked'
  }
  return 'pending'
}

function toRowCells(item) {
  return FIELD_ORDER.map((field, index) => {
    let value
    if (field === 'status') value = item.status === 'stocked' ? '已入库' : '未入库'
    else if (field === 'createdAt') value = item.createdAt ? formatDateTime(item.createdAt) : ''
    else if (field === 'stockedAt') value = item.stockedAt ? formatDateTime(item.stockedAt) : ''
    else value = item[field] == null ? '' : String(item[field])
    return { key: field + '-' + index, value }
  })
}

function parseRows(rows, header) {
  const result = []
  const seen = new Set()

  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] || []
    const get = field => {
      const idx = header.map[field]
      return idx == null ? '' : cellText(row[idx])
    }

    const expressNo = store.normalizeExpressNo(get('expressNo'))
    const style = get('style')

    // 完全空行跳过；合计行也跳过
    if (!expressNo && !style) continue
    if (/^(合计|总计|共计|小计)/.test(expressNo) || /^(合计|总计|共计|小计)/.test(style)) continue

    const qtyRaw = get('qty')
    const costRaw = get('cost')
    const qty = parseInt(qtyRaw, 10)
    const cost = costRaw === '' ? 0 : Number(costRaw)
    const stockedTimeRaw = get('stockedAt')
    const createdAt = parseTime(get('createdAt')) || Date.now()
    let status = parseStatus(get('status'))
    // 没有状态列但有入库时间，也认为是已入库
    if (header.map.status == null && stockedTimeRaw) status = 'stocked'
    const stockedAt =
      status === 'stocked' ? parseTime(stockedTimeRaw) || createdAt : 0
    const phoneTailRaw = get('phoneTail')
    const phoneTail = phoneTailRaw.replace(/\D/g, '')

    const item = {
      expressNo,
      platform: get('platform'),
      phoneTail,
      orderNo: get('orderNo'),
      style,
      size: get('size'),
      color: get('color'),
      qty: isFinite(qty) && qty > 0 ? qty : 1,
      cost: isFinite(cost) && cost >= 0 ? cost : 0,
      remark: get('remark'),
      status,
      createdAt,
      stockedAt,
      errors: []
    }

    if (!item.expressNo) item.errors.push('缺少快递单号')
    if (!item.style) item.errors.push('缺少款式')
    if (phoneTailRaw && phoneTail.length !== 4) item.errors.push('手机尾号需为4位数字')
    if (!isFinite(qty) || qty < 1) item.errors.push('数量无效')
    if (!isFinite(cost) || cost < 0) item.errors.push('成本价无效')
    if (seen.has(store.normalizeNo(item.expressNo))) item.errors.push('表格内单号重复')
    seen.add(store.normalizeNo(item.expressNo))

    const existing = store.findByExpressNo(item.expressNo)
    if (existing) {
      item.errors.push(
        `系统已存在（${existing.status === 'stocked' ? '已入库' : '未入库'}）`
      )
    }

    result.push(item)
  }

  return result
}

Page({
  data: {
    fileName: '',
    sheetNames: [],
    sheetIndex: 0,
    headers: [],
    rows: [],
    totalRows: 0,
    validCount: 0,
    invalidCount: 0,
    importing: false,
    imported: false,
    importedCount: 0,
    skippedCount: 0,
    tip: ''
  },

  onShow() {
    const user = auth.ensureLogin()
    if (!user) return
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 })
    }
  },

  /** 从微信聊天记录里选 Excel / CSV 文件 */
  chooseFile() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['xlsx', 'xls', 'csv'],
      success: res => {
        const file = (res.tempFiles || [])[0]
        if (!file) return
        this.parseFile(file.path, file.name)
      },
      fail: err => {
        if (String(err.errMsg || '').indexOf('cancel') === -1) {
          wx.showToast({ title: '选择文件失败', icon: 'none' })
        }
      }
    })
  },

  parseFile(filePath, fileName) {
    const fs = wx.getFileSystemManager()
    wx.showLoading({ title: '正在读取…', mask: true })

    fs.readFile({
      filePath,
      success: res => {
        try {
          let workbook
          if (/\.csv$/i.test(fileName)) {
            const text = decodeCsv(res.data)
            workbook = XLSX.read(text, { type: 'string' })
          } else {
            workbook = XLSX.read(new Uint8Array(res.data), { type: 'array' })
          }

          const sheetNames = workbook.SheetNames || []
          if (!sheetNames.length) throw new Error('文件里没有工作表')

          this._workbook = workbook
          this.setData({ fileName, sheetNames, sheetIndex: 0, imported: false })
          this.parseSheet(0)
          wx.hideLoading()
        } catch (err) {
          wx.hideLoading()
          wx.showModal({
            title: '解析失败',
            content: (err && err.message) || '文件格式不正确，请用 Excel 另存为 .xlsx 或 .csv 后重试',
            showCancel: false
          })
        }
      },
      fail: () => {
        wx.hideLoading()
        wx.showToast({ title: '读取文件失败', icon: 'none' })
      }
    })
  },

  parseSheet(index) {
    const workbook = this._workbook
    if (!workbook) return

    const name = workbook.SheetNames[index]
    const sheet = workbook.Sheets[name]
    const rows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: '',
      raw: false,
      blankrows: false
    })

    const header = detectHeader(rows)
    if (!header) {
      this.setData({
        rows: [],
        headers: FIELD_ORDER.map(f => FIELD_LABELS[f]),
        totalRows: 0,
        validCount: 0,
        invalidCount: 0,
        tip: '没找到「快递单号」表头。请确认第一行是表头，且包含「快递单号」列。'
      })
      return
    }

    const parsed = parseRows(rows, header).map(item =>
      Object.assign({}, item, {
        errorText: item.errors.join('；'),
        cells: toRowCells(item)
      })
    )
    const validCount = parsed.filter(item => item.errors.length === 0).length
    const invalidCount = parsed.length - validCount
    const headers = FIELD_ORDER.map(f => {
      const col = header.map[f]
      return col == null ? FIELD_LABELS[f] + '（未识别）' : FIELD_LABELS[f]
    })

    this._parsed = parsed
    this.setData({
      sheetIndex: index,
      headers,
      rows: parsed.slice(0, 50),
      totalRows: parsed.length,
      validCount,
      invalidCount,
      tip:
        invalidCount > 0
          ? `有 ${invalidCount} 行存在问题，这些行会被跳过，请检查红色标记`
          : '数据检查通过，可以导入'
    })
  },

  onSheetChange(e) {
    this.parseSheet(Number(e.detail.value))
  },

  /** 下载标准模板：把表头复制到剪贴板，粘到 Excel 第一行即可 */
  copyTemplate() {
    const header = FIELD_ORDER.map(f => FIELD_LABELS[f]).join('\t')
    wx.setClipboardData({
      data: header,
      success: () => {
        wx.showModal({
          title: '模板已复制',
          content: '在 Excel 里新建表格，选中 A1 单元格粘贴，然后从第 2 行开始填写数据。填完另存为 .xlsx 或 .csv，发到微信里再点「选择文件」。',
          showCancel: false
        })
      }
    })
  },

  confirmImport() {
    if (this.data.importing || !this._parsed) return

    const valid = this._parsed.filter(item => item.errors.length === 0)
    if (!valid.length) {
      wx.showToast({ title: '没有可导入的数据', icon: 'none' })
      return
    }

    const me = auth.currentUser() || {}
    const confirmed = valid.length
    const skipped = this._parsed.length - confirmed

    this.setData({ importing: true })
    wx.showLoading({ title: '正在导入…', mask: true })

    let added = 0
    valid.forEach(item => {
      store.create({
        expressNo: item.expressNo,
        platform: item.platform,
        phoneTail: item.phoneTail,
        orderNo: item.orderNo,
        style: item.style,
        size: item.size,
        color: item.color,
        qty: item.qty,
        cost: item.cost,
        remark: item.remark,
        operator: me.username || '',
        operatorName: me.name || '',
        status: item.status,
        createdAt: item.createdAt,
        stockedAt: item.stockedAt
      })
      added++
    })

    wx.hideLoading()
    this._parsed = null
    this.setData({
      importing: false,
      imported: true,
      importedCount: added,
      skippedCount: skipped,
      rows: []
    })
    wx.showToast({ title: `已导入 ${added} 条`, icon: 'success' })
  },

  goList() {
    wx.switchTab({ url: '/pages/list/list' })
  },

  reset() {
    this._workbook = null
    this._parsed = null
    this.setData({
      fileName: '',
      sheetNames: [],
      sheetIndex: 0,
      headers: [],
      rows: [],
      totalRows: 0,
      validCount: 0,
      invalidCount: 0,
      tip: '',
      imported: false
    })
  }
})

/** CSV 文本转 workbook（支持带引号的字段） */
function decodeCsv(data) {
  let text
  if (data instanceof ArrayBuffer) {
    const bytes = new Uint8Array(data)
    // 优先按 UTF-8（Excel 另存的 CSV UTF-8）
    text = decodeUtf8(bytes)
    if (/\ufffd/.test(text.slice(0, 200))) {
      text = decodeGbk(bytes)
    }
  } else {
    text = String(data)
  }
  return text.replace(/^\ufeff/, '')
}

function decodeUtf8(bytes) {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder('utf-8').decode(bytes)
  }
  let result = ''
  for (let i = 0; i < bytes.length; i++) {
    result += String.fromCharCode(bytes[i])
  }
  return decodeURIComponent(escape(result))
}

function decodeGbk(bytes) {
  // 小程序环境通常没有 GBK 解码器，提示用户另存为 CSV UTF-8
  return decodeUtf8(bytes)
}

// 供本地自动化测试使用；小程序运行时不受影响
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FIELD_ORDER,
    FIELD_LABELS,
    detectHeader,
    parseRows,
    parseTime,
    parseStatus
  }
}

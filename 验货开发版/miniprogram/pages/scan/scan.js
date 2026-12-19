const store = require('../../utils/store')
const auth = require('../../utils/auth')
const ocr = require('../../utils/ocr')
const { formatDateTime, formatMoney } = require('../../utils/format')

function decorate(order) {
  if (!order) return null
  const qty = Number(order.qty) || 0
  const cost = Number(order.cost) || 0
  return Object.assign({}, order, {
    costText: formatMoney(cost),
    totalText: formatMoney(qty * cost),
    createdAtText: formatDateTime(order.createdAt),
    stockedAtText: order.stockedAt ? formatDateTime(order.stockedAt) : ''
  })
}

Page({
  data: {
    manualNo: '',
    notFoundNo: '',
    showPanel: false,
    order: null,
    justStocked: false,
    matchTip: '',
    ocrLoading: false,
    showOcrPanel: false,
    ocrCandidates: [],
    ocrTexts: [],
    ocrRawText: '',
    recent: []
  },

  onShow() {
    const user = auth.ensureLogin()
    if (!user) return

    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 })
    }
    this.loadRecent()
  },

  onCloudDataUpdated() {
    this.loadRecent()
    if (this.data.order && this.data.order.id) {
      const latest = store.findById(this.data.order.id)
      if (latest) this.setData({ order: decorate(latest) })
    }
  },

  loadRecent() {
    const recent = store
      .getAll()
      .filter(item => item.status === 'stocked')
      .sort((a, b) => (b.stockedAt || 0) - (a.stockedAt || 0))
      .slice(0, 5)
      .map(item => ({
        id: item.id,
        expressNo: item.expressNo,
        style: item.style,
        qty: item.qty,
        stockedAtText: formatDateTime(item.stockedAt)
      }))
    this.setData({ recent })
  },

  doScan() {
    wx.scanCode({
      scanType: ['barCode', 'qrCode'],
      success: res => {
        this.query(res.result)
      },
      fail: err => {
        if (String(err.errMsg || '').indexOf('cancel') === -1) {
          wx.showToast({ title: '扫码失败，可手动输入', icon: 'none' })
        }
      }
    })
  },

  onManualInput(e) {
    this.setData({ manualNo: e.detail.value })
  },

  /** 拍照识别快递单号 */
  doOcr() {
    if (this.data.ocrLoading) return
    this.setData({ ocrLoading: true })
    ocr.scanAndRecognize()
      .then(result => {
        this.setData({ ocrLoading: false })
        const candidates = result.candidates || []
        if (candidates.length === 1) {
          // 只有一个候选，直接查单
          this.query(candidates[0])
          return
        }
        this.setData({
          showOcrPanel: true,
          ocrCandidates: candidates,
          ocrTexts: result.texts || [],
          ocrRawText: result.fullText || ''
        })
      })
      .catch(err => {
        this.setData({ ocrLoading: false })
        const msg = String((err && err.message) || err || '')
        if (msg === 'CANCEL') return
        wx.showToast({ title: msg || '识别失败，请手动输入', icon: 'none' })
      })
  },

  closeOcrPanel() {
    this.setData({ showOcrPanel: false })
  },

  pickOcrNo(e) {
    const no = e.currentTarget.dataset.no
    if (!no) return
    this.setData({ showOcrPanel: false })
    this.query(no)
  },

  queryByInput() {
    const no = String(this.data.manualNo || '').trim()
    if (!no) {
      wx.showToast({ title: '请输入快递单号', icon: 'none' })
      return
    }
    this.query(no)
  },

  query(no) {
    const expressNo = store.normalizeExpressNo(no)
    if (!expressNo) return

    const hit = store.findForStockDetail(expressNo)
    if (!hit || !hit.order) {
      wx.vibrateShort && wx.vibrateShort({ type: 'heavy' })
      this.setData({ order: null, showPanel: false, notFoundNo: expressNo, matchTip: '' })
      return
    }

    let matchTip = ''
    if (hit.via === 'ancestor') {
      matchTip = `扫码单号 ${expressNo}，已匹配母单号 ${store.normalizeExpressNo(hit.order.expressNo)}`
    } else if (hit.via === 'descendant') {
      matchTip = `扫码单号 ${expressNo}，已匹配子单号 ${store.normalizeExpressNo(hit.order.expressNo)}`
    } else if (hit.via === 'family') {
      matchTip = `扫码单号 ${expressNo} 未单独录入，已匹配同族单号 ${store.normalizeExpressNo(hit.order.expressNo)}，请核对`
    }

    this.setData({
      notFoundNo: '',
      order: decorate(hit.order),
      matchTip,
      justStocked: false,
      showPanel: true,
      manualNo: ''
    })
  },

  confirmStock() {
    const order = this.data.order
    if (!order) return
    if (order.status === 'stocked') {
      wx.showToast({ title: '该单已入库', icon: 'none' })
      return
    }

    store.markStocked(order.id)
    wx.vibrateShort && wx.vibrateShort({ type: 'medium' })

    const updated = decorate(store.findById(order.id))
    this.setData({ order: updated, justStocked: true })
    wx.showToast({ title: '入库成功', icon: 'success' })

    this.loadRecent()
    setTimeout(() => this.closePanel(), 1500)
  },

  closePanel() {
    this.setData({ showPanel: false })
  },

  /** 阻止弹层下方页面滚动 */
  noop() {},

  goAdd() {
    const app = getApp()
    app.globalData.prefillExpressNo = this.data.notFoundNo || ''
    this.setData({ notFoundNo: '' })
    wx.switchTab({ url: '/pages/add/add' })
  }
})

const store = require('../../utils/store')
const auth = require('../../utils/auth')
const ocr = require('../../utils/ocr')
const { formatMoney } = require('../../utils/format')

const PLATFORM_OPTIONS = ['', '淘宝', '拼多多', '抖音', '京东', '快手', '小红书', '视频号', '其他', '天猫']
const PLATFORM_LABELS = ['请选择下单平台'].concat(PLATFORM_OPTIONS.slice(1))

const EMPTY_FORM = {
  expressNo: '',
  platform: '',
  phoneTail: '',
  orderNo: '',
  style: '',
  size: '',
  color: '',
  qty: '1',
  cost: '',
  remark: ''
}

function emptyForm() {
  return Object.assign({}, EMPTY_FORM)
}

function platformIndexOf(value) {
  const index = PLATFORM_OPTIONS.indexOf(value || '')
  return index < 0 ? 0 : index
}

Page(Object.assign({},require('./fast'),{
  data: {
    isEdit: false,
    editId: '',
    form: emptyForm(), totalMode:true,average:'0.00',images:[],raw:'',recent:[],
    platformOptions: PLATFORM_LABELS,
    platformIndex: 0,
    focusExpressNo: false,
    totalPreview: '0.00',
    ocrLoading: false,
    showOcrPanel: false,
    ocrTexts: [],
    ocrExpressNo: ''
  },

  onLoad() {
    // 输入过程中的真实值存在实例上，避免每次按键 setData 打断输入法
    this._form = emptyForm()
  },

  onShow() {
    const user = auth.ensureLogin()
    if (!user) return
    this.draftKey='quick_order_'+user.username;this.setData({drafts:wx.getStorageSync(this.draftKey)||[]});this._user = user;this.setData({recent:Array.from(new Set(store.getAll().slice().reverse().map(x=>x.style).filter(s=>s&&s!=='待补货号'))).slice(0,6)})

    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 })
    }
    if (!this._form) this._form = Object.assign({}, this.data.form)

    const app = getApp()
    if (app.globalData.editOrderId) {
      const id = app.globalData.editOrderId
      app.globalData.editOrderId = ''
      this.loadForEdit(id)
      return
    }
    if (app.globalData.prefillExpressNo) {
      const no = app.globalData.prefillExpressNo
      app.globalData.prefillExpressNo = ''
      this.fillForm({ expressNo: no })
      wx.showToast({ title: '已带入单号，请补充信息', icon: 'none' })
    }
  },

  /** 统一入口：同时更新渲染数据和输入草稿 */
  fillForm(patch) {
    const next = Object.assign(emptyForm(), this._form || {}, patch)
    this._form = Object.assign({}, next)
    this.setData({ form: next, platformIndex: platformIndexOf(next.platform) })
  },

  loadForEdit(id) {
    this.draftId=null;this.clearQuick();const order = store.findById(id)
    if (!order) {
      wx.showToast({ title: '记录不存在', icon: 'none' })
      return
    }
    const form = {
      expressNo: store.normalizeExpressNo(order.expressNo),
      platform: order.platform || '',
      phoneTail: order.phoneTail || '',
      orderNo: order.orderNo || '',
      style: order.style || '',
      size: order.size || '',
      color: order.color || '',
      qty: String(order.qty || 1),
      cost: order.cost ? (order.cost*order.qty).toFixed(2) : '',
      remark: order.remark || ''
    }
    this._form = Object.assign({}, form)
    this.setData({
      isEdit: true,totalMode:true,
      editId: id,
      form,
      platformIndex: platformIndexOf(form.platform)
    })
    this.updatePreview()
    wx.setNavigationBarTitle({ title: '编辑预订单' })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    if (!this._form) this._form = Object.assign({}, this.data.form)
    this._form[field] = e.detail.value
    // 只刷新成本预览，不回写输入框本身
    if (field === 'qty' || field === 'cost') this.updatePreview()
  },

  onPlatformChange(e) {
    const index = Number(e.detail.value) || 0
    const platform = PLATFORM_OPTIONS[index] || ''
    if (!this._form) this._form = Object.assign({}, this.data.form)
    this._form.platform = platform
    this.setData({ 'form.platform': platform, platformIndex: index })
  },

  updatePreview() {
    const form = this._form || this.data.form
    const qty = Number(form.qty) || 0
    const cost = Number(form.cost) || 0
    this.setData({ totalPreview: formatMoney(this.data.totalMode?cost:qty*cost),average:formatMoney(this.data.totalMode?cost/(qty||1):cost) })
  },

  changeQty(e) {
    const delta = Number(e.currentTarget.dataset.delta)
    if (!this._form) this._form = Object.assign({}, this.data.form)
    let qty = parseInt(this._form.qty, 10)
    if (!Number.isInteger(qty) || qty < 1) qty = 1
    qty = Math.max(1, Math.min(9999, qty + delta))
    this._form.qty = String(qty)
    this.setData({ 'form.qty': String(qty) })
    this.updatePreview()
  },

  /** 扫快递面单，直接把单号填进表单 */
  scanExpressNo() {
    wx.scanCode({
      scanType: ['barCode', 'qrCode'],
      success: res => {
        if(this.duplicate(res.result))return;this.fillForm({ expressNo: res.result || '' })
        wx.showToast({ title: '单号已填入', icon: 'none' })
      },
      fail: err => {
        if (String(err.errMsg || '').indexOf('cancel') === -1) {
          wx.showToast({ title: '扫码失败，请手动输入', icon: 'none' })
        }
      }
    })
  },

  /** 拍照识别面单，填入单号或点选文字填入其它字段 */
  ocrExpressNo() {
    if (this.data.ocrLoading) return
    this.setData({ ocrLoading: true })
    ocr.scanAndRecognize()
      .then(result => {
        this.setData({ ocrLoading: false })
        this._ocrTexts = (result.texts || []).map(t => t.text).filter(Boolean)
        this.setData({
          showOcrPanel: true,
          ocrTexts: this._ocrTexts,
          ocrExpressNo: (result.candidates || [])[0] || ''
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

  fillOcrExpressNo() {
    const no = this.data.ocrExpressNo
    if (!no) return
    this.fillForm({ expressNo: no })
    this.setData({ showOcrPanel: false })
    wx.showToast({ title: '单号已填入', icon: 'none' })
  },

  fillOcrText(e) {
    const text = e.currentTarget.dataset.text
    if (!text) return
    // 填入款式字段，用户可再修改
    this.fillForm({ style: text })
    this.setData({ showOcrPanel: false })
    wx.showToast({ title: '已填入款式', icon: 'none' })
  },

  /** 清空表单：先同步当前输入值再置空，确保输入框真正被清掉 */
  resetForm() { this.draftId=null;this.clearQuick()
    const current = Object.assign(emptyForm(), this._form || {})
    this.setData({ form: current }, () => {
      this._form = emptyForm()
      this.setData({ form: emptyForm(), platformIndex: 0, totalPreview: '0.00' })
    })
  },

  save() {
    const form = Object.assign(emptyForm(), this._form || this.data.form)
    const expressNo = store.normalizeExpressNo(form.expressNo)

    if (!expressNo) {
      wx.showToast({ title: '请输入快递单号', icon: 'none' })
      return
    }
    if (!String(form.style || '').trim()) {
      wx.showModal({title:'货号暂缺',content:'是否先记为待补货号，到货再补？',success:r=>{if(r.confirm){this.fillForm({style:'待补货号'});this.save()}}})
      return
    }

    const qty = Number(form.qty)
    if (!Number.isInteger(qty) || qty < 1) {
      wx.showToast({ title: '数量需为大于 0 的整数', icon: 'none' })
      return
    }

    const costRaw = String(form.cost == null ? '' : form.cost).trim()
    if(this._needsCost&&!costRaw)return wx.showToast({title:'请先核对并填写成本',icon:'none'})
    const cost = costRaw === '' ? 0 : Number(costRaw)/(this.data.totalMode?qty:1)
    if (!isFinite(cost) || cost < 0 || (costRaw && !/^\d{1,7}(\.\d{1,2})?$/.test(costRaw))) {
      wx.showToast({ title: '成本价格式不正确', icon: 'none' })
      return
    }

    const phoneTailRaw = String(form.phoneTail == null ? '' : form.phoneTail).trim()
    const phoneTail = phoneTailRaw.replace(/\D/g, '')
    if (phoneTailRaw && phoneTail.length !== 4) {
      wx.showToast({ title: '手机尾号需为4位数字', icon: 'none' })
      return
    }

    const exist = store.findByExpressNo(expressNo)
    if (exist && exist.id !== this.data.editId) {
      wx.showModal({
        title: '快递单号重复',
        content: `单号 ${expressNo} 已录入过（${exist.style || '未知款式'} · ${
          exist.status === 'stocked' ? '已入库' : '未入库'
        }），同一单号只能录入一次。`,
        showCancel: false,
        confirmText: '知道了'
      })
      return
    }

    const user = this._user || auth.currentUser() || {}
    const payload = {
      expressNo,
      platform: form.platform || '',
      phoneTail,
      orderNo: form.orderNo,
      style: form.style,
      size: form.size,
      color: form.color,
      qty,
      cost,
      remark: form.remark,
      operator: user.username || '',
      operatorName: user.name || user.username || ''
    }

    if (this.data.isEdit) {
      store.update(this.data.editId, payload)
      wx.showToast({ title: '修改已保存', icon: 'success' })
      this.resetForm()
      this.setData({ isEdit: false, editId: '' })
      wx.setNavigationBarTitle({ title: '新增预订单' })
      setTimeout(() => {
        wx.switchTab({ url: '/pages/list/list' })
      }, 600)
      return
    }

    store.create(payload);if(this.draftId)this.dropDraft(this.draftId);this.setData({recent:Array.from(new Set([payload.style].concat(this.data.recent))).filter(s=>s!=='待补货号').slice(0,6)})
    wx.vibrateShort && wx.vibrateShort({ type: 'light' })
    wx.showToast({ title: '已保存', icon: 'success' })
    this.resetForm()
    this.setData({ focusExpressNo: true })
    setTimeout(() => this.setData({ focusExpressNo: false }), 600)
  },

  cancelEdit() {
    this.resetForm()
    this.setData({ isEdit: false, editId: '' })
    wx.setNavigationBarTitle({ title: '新增预订单' })
    wx.switchTab({ url: '/pages/list/list' })
  }
}))


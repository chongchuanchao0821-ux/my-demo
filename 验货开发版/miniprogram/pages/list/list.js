const store = require('../../utils/store')
const auth = require('../../utils/auth')
const { formatDateTime, formatListTime, formatMoney } = require('../../utils/format')

function decorate(order, me) {
  const qty = Number(order.qty) || 0
  const cost = Number(order.cost) || 0
  // 管理员可管理全部记录；普通成员只能管理自己录入的（历史数据没有录入人时放开）
  const canManage = !order.operator || !me || me.role === 'admin' || order.operator === me.username
  return Object.assign({}, order, {
    canManage,
    operatorName: order.operatorName || order.operator || '',
    statusText: order.status === 'stocked' ? '已入库' : '未入库',
    createdAtText: formatListTime(order.createdAt),
    createdAtFull: formatDateTime(order.createdAt),
    stockedAtText: order.stockedAt ? formatDateTime(order.stockedAt) : '',
    costText: formatMoney(cost),
    totalText: formatMoney(qty * cost)
  })
}

Page({
  data: {
    keyword: '',
    filter: 'all',
    all: [],
    list: [],
    total: 0,
    segments: [
      { key: 'all', label: '全部', count: 0 },
      { key: 'pending', label: '未入库', count: 0 },
      { key: 'stocked', label: '已入库', count: 0 }
    ],
    expandedId: ''
  },

  onShow() {
    const user = auth.ensureLogin()
    if (!user) return

    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 })
    }
    this.load()
  },

  onCloudDataUpdated() {
    this.load()
  },

  onPullDownRefresh() {
    this.load()
    wx.stopPullDownRefresh()
  },

  load() {
    const me = auth.currentUser()
    const all = store.getAll().map(item => decorate(item, me))
    this.setData({ all, total: all.length })
    this.applyFilter()
  },

  applyFilter() {
    const { keyword, filter, all } = this.data
    const kw = String(keyword || '').trim().toLowerCase()

    let result = all
    if (filter === 'pending' || filter === 'stocked') {
      result = result.filter(item => item.status === filter)
    }
    if (kw) {
      result = result.filter(item => {
        const haystack = [item.expressNo, item.style, item.orderNo, item.platform, item.phoneTail, item.color, item.size]
          .join(' ')
          .toLowerCase()
        if (haystack.indexOf(kw) !== -1) return true
        // 京东子母单号：母号 ↔ 子号互相可搜
        return store.matchExpressFamily(kw, item.expressNo)
      })
    }

    const segments = [
      { key: 'all', label: '全部', count: all.length },
      {
        key: 'pending',
        label: '未入库',
        count: all.filter(item => item.status === 'pending').length
      },
      {
        key: 'stocked',
        label: '已入库',
        count: all.filter(item => item.status === 'stocked').length
      }
    ]

    this.setData({ list: result, segments })
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value })
    if (this._searchTimer) clearTimeout(this._searchTimer)
    this._searchTimer = setTimeout(() => this.applyFilter(), 160)
  },

  clearKeyword() {
    this.setData({ keyword: '' })
    this.applyFilter()
  },

  onFilter(e) {
    this.setData({ filter: e.currentTarget.dataset.key })
    this.applyFilter()
  },

  toggleExpand(e) {
    const id = e.currentTarget.dataset.id
    this.setData({ expandedId: this.data.expandedId === id ? '' : id })
  },

  openEdit(e) {
    const id = e.currentTarget.dataset.id
    const app = getApp()
    app.globalData.editOrderId = id
    wx.switchTab({ url: '/pages/add/add' })
  },

  removeOrder(e) {
    const id = e.currentTarget.dataset.id
    const order = this.data.all.find(item => item.id === id)
    if (!order) return

    wx.showModal({
      title: '删除记录',
      content: `确定删除快递单号 ${order.expressNo} 的记录吗？删除后不可恢复。`,
      confirmText: '删除',
      confirmColor: '#F53F3F',
      success: res => {
        if (!res.confirm) return
        store.remove(id)
        wx.showToast({ title: '已删除', icon: 'success' })
        this.load()
      }
    })
  }
})

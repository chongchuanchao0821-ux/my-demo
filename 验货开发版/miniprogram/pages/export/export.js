const store = require('../../utils/store')
const auth = require('../../utils/auth')
const { formatMoney, formatListTime } = require('../../utils/format')
const { exportOrders, buildCsv } = require('../../utils/excel')
const ledger = require('../check/ledger')

Page({
  data: {
    hasData: false,
    stats: {
      total: 0,
      totalQty: 0,
      totalCost: 0,
      pendingCount: 0,
      pendingQty: 0,
      stockedCount: 0,
      stockedQty: 0
    },
    totalCostText: '0.00',
    percent: 0,
    pendingList: [],
    pendingRest: 0
  },

  onShow() {
    const user = auth.ensureLogin()
    if (!user) return

    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 })
    }
    this.load()
  },

  onCloudDataUpdated() {
    this.load()
  },

  load() {
    const all = store.getAll()
    const stats = store.stats(all)
    const pending = all.filter(item => item.status === 'pending')
    const user = auth.currentUser()
    const inspection = user && wx.getStorageSync('inspection_local_v1_' + user.username)
    const trade = ledger.report(inspection && inspection.packs || [])

    this.setData({
      hasData: all.length > 0,
      stats,
      totalCostText: formatMoney(stats.totalCost),
      percent: stats.total ? Math.round((stats.stockedCount / stats.total) * 100) : 0,
      pendingList: pending.slice(0, 5).map(item => ({
        id: item.id,
        expressNo: item.expressNo,
        style: item.style,
        qty: item.qty,
        createdAtText: formatListTime(item.createdAt)
      })),
      pendingRest: Math.max(0, pending.length - 5),
      trade
    })
  },

  exportAll() {
    exportOrders(store.getAll(), {
      fileName: '全部预订单',
      sheetName: '全部订单',
      emptyTip: '还没有可导出的订单'
    })
  },

  exportPending() {
    const list = store.getAll().filter(item => item.status === 'pending')
    exportOrders(list, {
      fileName: '未入库清单',
      sheetName: '未入库',
      emptyTip: '没有未入库的订单'
    })
  },

  exportStocked() {
    const list = store.getAll().filter(item => item.status === 'stocked')
    exportOrders(list, {
      fileName: '已入库清单',
      sheetName: '已入库',
      emptyTip: '还没有已入库的订单'
    })
  },

  goImport() {
    wx.navigateTo({ url: '/pages/import/import' })
  },

  copyCsv() {
    const all = store.getAll()
    if (!all.length) {
      wx.showToast({ title: '还没有数据', icon: 'none' })
      return
    }
    wx.setClipboardData({
      data: buildCsv(all),
      success: () => {
        wx.showToast({ title: '已复制，可粘贴到表格', icon: 'none' })
      }
    })
  },

  clearAll() {
    if (!auth.isAdmin()) {
      wx.showToast({ title: '仅管理员可清空数据', icon: 'none' })
      return
    }
    if (!this.data.stats.total) {
      wx.showToast({ title: '暂无数据', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清空全部数据',
      content: `将删除 ${this.data.stats.total} 条订单记录，且无法恢复。建议先导出备份。`,
      confirmText: '确认清空',
      confirmColor: '#F53F3F',
      success: res => {
        if (!res.confirm) return
        store.clearAll()
        wx.showToast({ title: '已清空', icon: 'success' })
        this.load()
      }
    })
  }
})

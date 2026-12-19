const auth = require('../../utils/auth')
const store = require('../../utils/store')
const cloudSync = require('../../utils/cloud-sync')
const { formatDateTime } = require('../../utils/format')

Page({
  data: {
    user: null,
    initial: '',
    roleText: '普通成员',
    isAdmin: false,
    myCount: 0,
    myQty: 0,
    myCost: '0.00',
    syncing: false,
    syncStatus: '',
    showPwd: false,
    pwdOld: '',
    pwdNew: '',
    pwdConfirm: '',
    showPwdText: false,
    submitting: false
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 4 })
    }
    const user = auth.ensureLogin()
    if (!user) return

    this._pwd = { old: '', next: '', confirm: '' }

    this.setData({
      user,
      initial: String(user.name || user.username).slice(0, 1).toUpperCase(),
      roleText: user.role === auth.ROLE_ADMIN ? '管理员' : '普通成员',
      isAdmin: user.role === auth.ROLE_ADMIN
    })
    this.refreshStats()
    this.refreshSyncStatus()
  },

  /** 刷新"我录入的单"统计，数据取自本机（云同步落盘后的最新值） */
  refreshStats() {
    const user = auth.currentUser()
    if (!user) return
    const mine = store.getAll().filter(item => item.operator === user.username)
    let qty = 0
    let cost = 0
    mine.forEach(item => {
      const q = Number(item.qty) || 0
      qty += q
      cost += q * (Number(item.cost) || 0)
    })
    this.setData({
      myCount: mine.length,
      myQty: qty,
      myCost: (Math.round(cost * 100) / 100).toFixed(2)
    })
  },

  /** 构造同步状态文案 */
  refreshSyncStatus() {
    const sync = cloudSync.status()
    if (!sync.configured) {
      this.setData({ syncStatus: '云同步未开启' })
      return
    }
    if (sync.lastError) {
      this.setData({ syncStatus: '最近同步失败：' + sync.lastError })
      return
    }
    if (sync.pendingCount > 0) {
      this.setData({ syncStatus: '有 ' + sync.pendingCount + ' 条待上传' })
      return
    }
    if (sync.lastSyncAt) {
      this.setData({ syncStatus: '最近同步：' + formatDateTime(sync.lastSyncAt) })
      return
    }
    this.setData({ syncStatus: '尚未完成首次同步' })
  },

  /** 立即同步：上传本地待同步数据 + 拉取云端全量，完成后刷新统计 */
  syncNow() {
    if (this.data.syncing) return
    if (!cloudSync.isConfigured()) {
      wx.showToast({ title: '云同步未开启', icon: 'none' })
      return
    }
    this.setData({ syncing: true, syncStatus: '正在同步…' })

    cloudSync.refreshAll().then(() => {
      // pull 落盘时会通知页面，但这里主动再刷一次，确保统计是最新的
      this.refreshStats()
      this.setData({ syncing: false })
      this.refreshSyncStatus()
      const sync = cloudSync.status()
      if (sync.lastError) {
        wx.showToast({ title: '同步失败：' + sync.lastError, icon: 'none' })
      } else if (sync.pendingCount > 0) {
        wx.showToast({ title: '数据已更新，仍有记录待上传', icon: 'none' })
      } else {
        wx.showToast({ title: '同步完成，统计已更新', icon: 'success' })
      }
    }).catch(() => {
      this.setData({ syncing: false })
      this.refreshSyncStatus()
      wx.showToast({ title: '同步失败，请检查网络', icon: 'none' })
    })
  },

  onCloudDataUpdated() {
    if (auth.currentUser()) {
      this.refreshStats()
      this.refreshSyncStatus()
    }
  },

  goAdmin() {
    wx.navigateTo({ url: '/pages/admin/admin' })
  },

  openPwd() {
    this._pwd = { old: '', next: '', confirm: '' }
    this.setData({ showPwd: true, pwdOld: '', pwdNew: '', pwdConfirm: '', showPwdText: false })
  },

  closePwd() {
    this.setData({ showPwd: false })
  },

  noop() {},

  onPwdInput(e) {
    const field = e.currentTarget.dataset.field
    if (!this._pwd) this._pwd = {}
    this._pwd[field] = e.detail.value
  },

  togglePwdText() {
    this.setData({ showPwdText: !this.data.showPwdText })
  },

  submitPwd() {
    if (this.data.submitting) return
    const pwd = this._pwd || {}
    const oldValue = String(pwd.old || '')
    const nextValue = String(pwd.next || '')
    const confirmValue = String(pwd.confirm || '')

    if (!oldValue) return wx.showToast({ title: '请输入原密码', icon: 'none' })
    if (!nextValue) return wx.showToast({ title: '请输入新密码', icon: 'none' })
    if (nextValue !== confirmValue) return wx.showToast({ title: '两次输入不一致', icon: 'none' })

    this.setData({ submitting: true })
    const result = auth.changePassword(oldValue, nextValue)
    this.setData({ submitting: false })
    if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })

    wx.showToast({ title: '密码已修改', icon: 'success' })
    this.setData({ showPwd: false })
  },

  aboutData() {
    const sync = cloudSync.status()
    const title = sync.enabled ? '数据说明（云同步已开启）' : '数据说明（仅本机）'
    const content = sync.enabled
      ? `订单和账号会先缓存在本机，再自动同步到云数据库；多台设备使用同一环境即可共享数据。\n\n最近同步：${
          sync.lastSyncAt ? '正常' : '等待完成'
        }\n待同步：${sync.pendingCount} 条${
          sync.lastError ? `\n\n最近错误：${sync.lastError}` : ''
        }\n\n建议仍定期从「统计」页导出 Excel 备份。`
      : '当前未开启云同步。账号与订单数据只保存在本机微信中，换手机或清理缓存会丢失。\n\n如需多人共用数据，需先在微信公众平台开通云开发并填写环境 ID。'
    wx.showModal({
      title,
      content,
      showCancel: false,
      confirmText: '知道了'
    })
  },

  logout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后需要重新输入账号密码，本机数据不会删除。',
      confirmText: '退出',
      confirmColor: '#F53F3F',
      success: res => {
        if (!res.confirm) return
        auth.logout()
        wx.reLaunch({ url: '/pages/login/login' })
      }
    })
  }
})

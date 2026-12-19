const auth = require('../../utils/auth')
const { formatDate, formatListTime } = require('../../utils/format')

Page({
  data: {
    me: null,
    users: [],
    adminCount: 0,
    showReset: false,
    resetTarget: null,
    submitting: false
  },

  onShow() {
    const me = auth.ensureAdmin()
    if (!me) return
    this.setData({ me })
    this.load()
  },

  onCloudDataUpdated() {
    if (auth.isAdmin()) this.load()
  },

  load() {
    const me = this.data.me
    const raw = auth.listUsers()
    const users = raw.map(item => ({
      id: item.id,
      username: item.username,
      name: item.name,
      role: item.role,
      roleText: item.role === auth.ROLE_ADMIN ? '管理员' : '普通成员',
      enabled: item.enabled,
      initial: String(item.name || item.username).slice(0, 1).toUpperCase(),
      createdAtText: formatDate(item.createdAt),
      lastLoginText: item.lastLoginAt ? formatListTime(item.lastLoginAt) : '',
      isMe: !!me && item.id === me.id
    }))

    this.setData({
      users,
      adminCount: raw.filter(item => item.role === auth.ROLE_ADMIN && item.enabled).length
    })
  },

  findUser(id) {
    return this.data.users.find(item => item.id === id) || null
  },

  toggleRole(e) {
    const id = e.currentTarget.dataset.id
    const target = this.findUser(id)
    if (!target) return

    const toAdmin = target.role !== auth.ROLE_ADMIN
    wx.showModal({
      title: toAdmin ? '设为管理员' : '取消管理员',
      content: toAdmin
        ? `将「${target.name}」设为管理员后，TA 可以管理所有成员和查看全部数据。`
        : `取消「${target.name}」的管理员身份后，TA 将无法进入用户管理。`,
      confirmText: '确定',
      success: res => {
        if (!res.confirm) return
        const result = auth.updateUser(id, { role: toAdmin ? auth.ROLE_ADMIN : auth.ROLE_USER })
        if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })
        wx.showToast({ title: '已更新', icon: 'success' })
        this.load()
      }
    })
  },

  toggleEnabled(e) {
    const id = e.currentTarget.dataset.id
    const target = this.findUser(id)
    if (!target) return

    const enable = !target.enabled
    wx.showModal({
      title: enable ? '启用账号' : '禁用账号',
      content: enable
        ? `启用后「${target.name}」可以重新登录使用。`
        : `禁用后「${target.name}」将无法登录，已录入的数据仍会保留。`,
      confirmText: enable ? '启用' : '禁用',
      confirmColor: enable ? '#165DFF' : '#F53F3F',
      success: res => {
        if (!res.confirm) return
        const result = auth.updateUser(id, { enabled: enable })
        if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })
        wx.showToast({ title: enable ? '已启用' : '已禁用', icon: 'success' })
        this.load()
      }
    })
  },

  openReset(e) {
    const id = e.currentTarget.dataset.id
    const target = this.findUser(id)
    if (!target) return
    this._resetPwd = ''
    this.setData({ showReset: true, resetTarget: target })
  },

  closeReset() {
    this.setData({ showReset: false, resetTarget: null })
  },

  noop() {},

  onResetInput(e) {
    this._resetPwd = e.detail.value
  },

  submitReset() {
    if (this.data.submitting) return
    const target = this.data.resetTarget
    if (!target) return
    const password = String(this._resetPwd || '')

    const error = auth.validatePassword(password)
    if (error) return wx.showToast({ title: error, icon: 'none' })

    this.setData({ submitting: true })
    const result = auth.resetPassword(target.id, password)
    this.setData({ submitting: false })
    if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })

    wx.showToast({ title: '密码已重置', icon: 'success' })
    this.setData({ showReset: false, resetTarget: null })
    wx.showModal({
      title: '重置成功',
      content: `「${target.name}」的新密码为：${password}\n请通过安全方式告知对方，并提醒其登录后修改。`,
      showCancel: false,
      confirmText: '知道了'
    })
  },

  removeUser(e) {
    const id = e.currentTarget.dataset.id
    const target = this.findUser(id)
    if (!target) return

    wx.showModal({
      title: '删除账号',
      content: `确定删除「${target.name}（@${target.username}）」吗？删除后该账号无法登录，其录入的订单记录仍会保留。`,
      confirmText: '删除',
      confirmColor: '#F53F3F',
      success: res => {
        if (!res.confirm) return
        const result = auth.removeUser(id)
        if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })
        wx.showToast({ title: '已删除', icon: 'success' })
        this.load()
      }
    })
  }
})

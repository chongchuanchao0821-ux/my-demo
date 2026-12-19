const auth = require('../../utils/auth')

Page({
  data: {
    mode: 'login',
    username: '',
    name: '',
    password: '',
    confirm: '',
    showPassword: false,
    submitting: false,
    showDefaultTip: false
  },

  onLoad() {
    auth.ensureSeed()
    if (auth.currentUser()) {
      wx.switchTab({ url: '/pages/add/add' })
      return
    }
    this._form = { username: '', name: '', password: '', confirm: '' }
    this.refreshTip()
  },

  onShow() {
    this.refreshTip()
  },

  refreshTip() {
    const users = auth.listUsers()
    const onlyDefault =
      users.length === 1 && users[0].username === auth.DEFAULT_ADMIN.username && !users[0].lastLoginAt
    this.setData({ showDefaultTip: onlyDefault })
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field
    if (!this._form) this._form = {}
    this._form[field] = e.detail.value
  },

  togglePassword() {
    this.setData({ showPassword: !this.data.showPassword })
  },

  switchMode() {
    const next = this.data.mode === 'login' ? 'register' : 'login'
    this._form = { username: '', name: '', password: '', confirm: '' }
    this.setData({
      mode: next,
      username: '',
      name: '',
      password: '',
      confirm: '',
      showPassword: false
    })
  },

  submit() {
    if (this.data.submitting) return
    const form = this._form || {}
    const username = String(form.username || '').trim()
    const password = String(form.password || '')

    if (!username) return wx.showToast({ title: '请输入账号', icon: 'none' })
    if (!password) return wx.showToast({ title: '请输入密码', icon: 'none' })

    if (this.data.mode === 'register') {
      const name = String(form.name || '').trim()
      const confirm = String(form.confirm || '')
      const usernameError = auth.validateUsername(username)
      if (usernameError) return wx.showToast({ title: usernameError, icon: 'none' })
      const passwordError = auth.validatePassword(password)
      if (passwordError) return wx.showToast({ title: passwordError, icon: 'none' })
      if (password !== confirm) return wx.showToast({ title: '两次密码不一致', icon: 'none' })

      this.setData({ submitting: true })
      const result = auth.register({ username, name, password })
      if (!result.ok) {
        this.setData({ submitting: false })
        return wx.showToast({ title: result.message, icon: 'none' })
      }
      const loginResult = auth.login(username, password)
      this.setData({ submitting: false })
      if (!loginResult.ok) return wx.showToast({ title: loginResult.message, icon: 'none' })
      wx.showToast({ title: '注册成功', icon: 'success' })
      setTimeout(() => this.enter(), 600)
      return
    }

    this.setData({ submitting: true })
    const result = auth.login(username, password)
    this.setData({ submitting: false })
    if (!result.ok) return wx.showToast({ title: result.message, icon: 'none' })

    wx.showToast({ title: '登录成功', icon: 'success' })
    setTimeout(() => this.enter(), 500)
  },

  enter() {
    wx.switchTab({ url: '/pages/add/add' })
  }
})

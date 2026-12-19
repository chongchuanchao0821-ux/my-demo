const auth = require('./utils/auth')
const cloudSync = require('./utils/cloud-sync')

App({
  globalData: {
    // 扫码页查询不到时，带着单号跳到录入页
    prefillExpressNo: '',
    // 列表页点「编辑」时，带着 id 跳到录入页
    editOrderId: ''
  },

  onLaunch() {
    // 云同步配置未填时不会发起任何网络请求；先初始化，首屏数据仍走本地缓存
    cloudSync.init()
    // 首次运行时创建默认管理员 admin / 123456
    auth.ensureSeed()
    this._startCloudTimer()
  },

  onShow() {
    cloudSync.refreshAll()
    this._startCloudTimer()
  },

  onHide() {
    if (this._cloudTimer) {
      clearInterval(this._cloudTimer)
      this._cloudTimer = null
    }
  },

  _startCloudTimer() {
    if (!cloudSync.isEnabled() || this._cloudTimer) return
    this._cloudTimer = setInterval(() => cloudSync.refreshAll(), 20000)
  }
})

Component({
  data: {
    selected: 0,
    list: [
      { pagePath: '/pages/add/add', text: '录入' },
      { pagePath: '/pages/scan/scan', text: '扫码入库' },
      { pagePath: '/pages/list/list', text: '订单' },
      { pagePath: '/pages/export/export', text: '统计' },
      { pagePath: '/pages/mine/mine', text: '我的' }
    ]
  },

  methods: {
    switchTab(e) {
      const { index, path } = e.currentTarget.dataset
      if (index === this.data.selected) return
      wx.switchTab({ url: path })
    }
  }
})

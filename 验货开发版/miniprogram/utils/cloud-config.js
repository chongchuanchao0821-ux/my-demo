/**
 * 云开发配置
 *
 * 把云开发环境 ID 填到 ENV_ID 里，并把 ENABLED 设为 true，
 * 小程序就会启用云同步；保持 false 则纯本地运行。
 *
 * 环境 ID 获取：mp.weixin.qq.com → 云开发 → 环境列表 → 环境ID
 *
 * 启用前还需在云开发控制台创建集合：orders、users。
 * 多人共用数据时，两个集合权限需要允许所有用户读写；
 * 这意味着角色控制目前只在小程序界面层生效，若要服务端强校验需改用云函数。
 */
module.exports = {
  ENV_ID: 'cloud1-d9g31c4tle8e0f81f',
  ENABLED: true,
  // 云数据库集合名
  ORDERS_COLLECTION: 'orders',
  USERS_COLLECTION: 'users'
}

/**
 * 云开发同步层
 *
 * 设计原则：
 * 1. 本地 Storage 仍是页面直接读取的数据源，保证离线可用、原页面改动最小。
 * 2. 本地写入后把变更放入待同步队列，异步写云数据库；失败会保留，下次重试。
 * 3. 启动/切后台回来/定时从云端拉取，云端与本地按 id 合并。
 * 4. ENV_ID 未填或 ENABLED=false 时，所有云操作自动变成空操作。
 */
const config = require('./cloud-config')

const COLLECTIONS = {
  ORDERS: config.ORDERS_COLLECTION,
  USERS: config.USERS_COLLECTION
}

const LOCAL_KEYS = {}
LOCAL_KEYS[COLLECTIONS.ORDERS] = 'express_orders_v1'
LOCAL_KEYS[COLLECTIONS.USERS] = 'app_users_v1'

const PENDING_KEY = 'cloud_sync_pending_v1'
const MIGRATED_PREFIX = 'cloud_sync_migrated_v1_'

const state = {
  initialized: false,
  syncing: false,
  lastError: '',
  lastSyncAt: 0
}

/* ---------------- 本地小工具 ---------------- */

function genToken() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function safeRead(key, fallback) {
  try {
    const value = wx.getStorageSync(key)
    return value === '' || value == null ? fallback : value
  } catch (err) {
    return fallback
  }
}

function safeWrite(key, value) {
  try {
    wx.setStorageSync(key, value)
    return true
  } catch (err) {
    return false
  }
}

function readLocal(collection) {
  const data = safeRead(LOCAL_KEYS[collection], [])
  return Array.isArray(data) ? data : []
}

function writeLocal(collection, list) {
  return safeWrite(LOCAL_KEYS[collection], list)
}

function readPending() {
  const data = safeRead(PENDING_KEY, [])
  return Array.isArray(data) ? data : []
}

function writePending(list) {
  return safeWrite(PENDING_KEY, list)
}

function migratedKey(collection) {
  return MIGRATED_PREFIX + collection
}

function isMigrated(collection) {
  return safeRead(migratedKey(collection), false) === true
}

function markMigrated(collection) {
  safeWrite(migratedKey(collection), true)
}

function stripCloudFields(record) {
  if (!record) return {}
  const out = {}
  Object.keys(record).forEach(key => {
    if (key !== '_id' && key !== '_openid') out[key] = record[key]
  })
  if (!out.id && record._id) out.id = record._id
  return out
}

function normalizeDoc(record) {
  const out = stripCloudFields(record)
  if (!out.id && record && record._id) out.id = record._id
  return out
}

function uniqueById(list) {
  const seen = {}
  const result = []
  ;(list || []).forEach(item => {
    if (!item || !item.id || seen[item.id]) return
    seen[item.id] = true
    result.push(item)
  })
  return result
}

function sortByCreatedAt(list) {
  return (list || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
}

function sortForCompare(list) {
  return (list || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))
}

function setError(err, fallback) {
  let message = fallback || '云同步失败'
  if (err && (err.errMsg || err.message)) message = err.errMsg || err.message
  if (message.indexOf('collection not exists') !== -1 || message.indexOf('collection not exist') !== -1) {
    message = '云数据库集合不存在，请在云开发控制台创建 orders 和 users 集合'
  }
  state.lastError = String(message)
  console.warn('[cloud-sync]', state.lastError)
}

/* ---------------- 对外状态 ---------------- */

function isConfigured() {
  return !!(config.ENABLED && config.ENV_ID)
}

function isEnabled() {
  return !!(
    isConfigured() &&
    state.initialized &&
    typeof wx !== 'undefined' &&
    wx.cloud &&
    typeof wx.cloud.database === 'function'
  )
}

function status() {
  return {
    configured: isConfigured(),
    enabled: isEnabled(),
    lastSyncAt: state.lastSyncAt,
    lastError: state.lastError,
    pendingCount: readPending().length
  }
}

function notifyPages(collection) {
  if (typeof getCurrentPages !== 'function') return
  let pages = []
  try {
    pages = getCurrentPages() || []
  } catch (err) {
    return
  }
  pages.forEach(page => {
    if (!page || typeof page.onCloudDataUpdated !== 'function') return
    try {
      page.onCloudDataUpdated(collection)
    } catch (err) {
      console.warn('[cloud-sync] page refresh failed', err)
    }
  })
}

/* ---------------- 初始化 ---------------- */

function init() {
  if (!isConfigured()) return Promise.resolve(false)
  if (typeof wx === 'undefined' || !wx.cloud || typeof wx.cloud.init !== 'function') {
    setError(null, '当前环境不支持 wx.cloud，请在微信开发者工具或真机中验证云同步')
    return Promise.resolve(false)
  }

  try {
    wx.cloud.init({ env: config.ENV_ID, traceUser: true })
    state.initialized = true
  } catch (err) {
    setError(err, '云开发初始化失败')
    return Promise.resolve(false)
  }

  return refreshAll()
}

/* ---------------- 写入队列 ---------------- */

function enqueue(op) {
  if (!isEnabled() || !op || !op.collection || !op.id) return
  const item = Object.assign({ token: genToken(), createdAt: Date.now() }, op)
  if (item.kind === 'put') item.data = stripCloudFields(item.data)
  const list = readPending()
  list.push(item)
  writePending(list)
  flushPending()
}

function put(collection, record) {
  if (!record || !record.id) return
  enqueue({ kind: 'put', collection: collection, id: record.id, data: record })
}

function remove(collection, id) {
  if (!id) return
  enqueue({ kind: 'remove', collection: collection, id: id })
}

function removeMany(collection, ids) {
  ;(ids || []).forEach(id => remove(collection, id))
}

function removeOpToken(token) {
  const list = readPending().filter(item => item.token !== token)
  writePending(list)
}

function findCloudDuplicate(op) {
  if (!op.data) return Promise.resolve(null)

  let condition = null
  if (op.collection === COLLECTIONS.USERS && op.data.username) {
    condition = { username: op.data.username }
  }
  if (op.collection === COLLECTIONS.ORDERS && op.data.expressNoKey) {
    condition = { expressNoKey: op.data.expressNoKey }
  }
  if (!condition) return Promise.resolve(null)

  const db = wx.cloud.database()
  return db
    .collection(op.collection)
    .where(condition)
    .limit(2)
    .get()
    .then(res => (res.data && res.data[0]) || null)
    .catch(() => null)
}

function cleanLocalDuplicate(op, cloudDoc) {
  if (!cloudDoc) return
  const next = readLocal(op.collection).filter(item => item.id !== op.id)
  writeLocal(op.collection, next)
  notifyPages(op.collection)
  if (op.collection === COLLECTIONS.ORDERS) {
    wx.showToast && wx.showToast({ title: '该单号云端已存在，已保留云端记录', icon: 'none' })
  }
}

function applyPendingOp(db, op) {
  if (op.kind === 'put') {
    return findCloudDuplicate(op).then(duplicate => {
      if (duplicate && duplicate.id !== op.id) {
        cleanLocalDuplicate(op, duplicate)
        return null
      }
      return db.collection(op.collection).doc(op.id).set({ data: op.data })
    })
  }

  if (op.kind === 'remove') {
    return db
      .collection(op.collection)
      .doc(op.id)
      .remove()
      .catch(err => {
        const message = String((err && err.errMsg) || '')
        if (message.indexOf('not exist') !== -1 || message.indexOf('does not exist') !== -1) return null
        throw err
      })
  }

  return Promise.resolve(null)
}

/** 把本地待同步队列写入云端；失败项保留，等待下次重试 */
function flushPending() {
  if (!isEnabled() || state.syncing) return Promise.resolve(false)

  const pending = readPending()
  if (!pending.length) return Promise.resolve(false)

  state.syncing = true
  let db
  try {
    db = wx.cloud.database()
  } catch (err) {
    state.syncing = false
    setError(err, '云数据库初始化失败')
    return Promise.resolve(false)
  }

  let chain = Promise.resolve()
  pending.forEach(op => {
    chain = chain
      .then(() => applyPendingOp(db, op))
      .then(() => removeOpToken(op.token))
  })

  return chain
    .then(() => {
      state.syncing = false
      // 处理期间可能有新的本地写入，继续把队列清空
      if (readPending().length) return flushPending()
      return true
    })
    .catch(err => {
      state.syncing = false
      setError(err, '云数据写入失败')
      return false
    })
}

/* ---------------- 云端读取与合并 ---------------- */

function fetchCollection(collection) {
  const db = wx.cloud.database()
  const all = []
  // 小程序端云数据库单次 get 最多返回 20 条，必须连续翻页才能拉全量数据
  const PAGE_SIZE = 20
  const MAX_SKIP = 9980

  function fetch(skip) {
    return db
      .collection(collection)
      .skip(skip)
      .limit(PAGE_SIZE)
      .get()
      .then(res => {
        const items = Array.isArray(res && res.data) ? res.data : []
        all.push.apply(all, items)
        if (items.length < PAGE_SIZE || skip >= MAX_SKIP) return all
        return fetch(skip + PAGE_SIZE)
      })
  }

  return fetch(0)
}

function refreshCollection(collection) {
  if (!isEnabled()) return Promise.resolve(false)

  const localBefore = readLocal(collection)

  return fetchCollection(collection)
    .then(docs => {
      const cloudList = uniqueById((docs || []).map(normalizeDoc))
      const pending = readPending().filter(item => item.collection === collection)
      const pendingRemoveIds = {}
      const pendingPutOps = []

      pending.forEach(item => {
        if (item.kind === 'remove') pendingRemoveIds[item.id] = true
        if (item.kind === 'put') pendingPutOps.push(item)
      })

      // 首次启用：云端为空而本机已有数据，则把本机数据作为初始数据上传
      if (!isMigrated(collection) && !cloudList.length) {
        markMigrated(collection)
        if (localBefore.length) {
          localBefore.forEach(item => {
            const record = stripCloudFields(item)
            if (record.id) put(collection, record)
          })
        }
        return localBefore.slice()
      }

      markMigrated(collection)

      let merged = cloudList.filter(item => !pendingRemoveIds[item.id])

      // 本地尚未同步成功的修改优先于云端旧值
      pendingPutOps.forEach(op => {
        if (pendingRemoveIds[op.id]) return
        const local = readLocal(collection).find(item => item.id === op.id)
        if (!local) return
        const index = merged.findIndex(item => item.id === op.id)
        if (index === -1) merged.push(stripCloudFields(local))
        else merged[index] = stripCloudFields(local)
      })

      return uniqueById(merged)
    })
    .then(merged => {
      const next = sortByCreatedAt(uniqueById(merged || []))
      const before = JSON.stringify(sortForCompare(localBefore))
      const after = JSON.stringify(sortForCompare(next))
      if (before !== after) {
        writeLocal(collection, next)
        notifyPages(collection)
      }
      return true
    })
    .catch(err => {
      setError(err, '云数据读取失败')
      return false
    })
}

/** 拉取两个集合的最新数据；本地未同步的修改会先尝试上传 */
function refreshAll() {
  if (!isEnabled()) return Promise.resolve(false)

  state.lastError = ''
  const results = []

  return flushPending()
    .then(() => refreshCollection(COLLECTIONS.ORDERS))
    .then(ok => {
      results.push(ok)
      return refreshCollection(COLLECTIONS.USERS)
    })
    .then(ok => {
      results.push(ok)
      return flushPending()
    })
    .then(() => {
      if (results.length === 2 && results.every(Boolean) && !state.lastError) {
        state.lastSyncAt = Date.now()
      }
      return true
    })
    .catch(err => {
      setError(err, '云同步失败')
      return false
    })
}

module.exports = {
  COLLECTIONS,
  init,
  isConfigured,
  isEnabled,
  status,
  put,
  remove,
  removeMany,
  flushPending,
  refreshAll
}

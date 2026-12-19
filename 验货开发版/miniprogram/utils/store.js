/**
 * 订单数据层：本地 Storage 持久化
 * 单条数据结构：
 * {
 *   id, expressNo, platform, phoneTail, orderNo, style, size, color, qty, cost, remark,
 *   status: 'pending' | 'stocked',
 *   createdAt: 时间戳, stockedAt: 时间戳(0 表示未入库)
 * }
 */
const STORAGE_KEY = 'express_orders_v1'
const cloudSync = require('./cloud-sync')

/** 存储/比较用单号：去空格、去掉末尾多余连字符、转大写；保留 -1、-1-1 等子母单号层级 */
function normalizeExpressNo(value) {
  return String(value == null ? '' : value)
    .replace(/\s/g, '')
    .replace(/-+$/, '')
    .toUpperCase()
}

/** 比较/查重用的单号规范化 */
function normalizeNo(value) {
  return normalizeExpressNo(value)
}

/**
 * 母单号：京东子母单去掉末尾连续的 -数字 层级
 * JD…-1-1 → JD…，JD…-2 → JD…；非京东单号原样返回
 */
function expressFamilyNo(value) {
  const key = normalizeExpressNo(value)
  const matched = key.match(/^(JD[A-Z0-9]+)(-\d+)+$/)
  return matched ? matched[1] : key
}

/** 是否属于同一子母单（母号与子号互相视为同族） */
function sameExpressFamily(a, b) {
  const fa = expressFamilyNo(a)
  const fb = expressFamilyNo(b)
  return !!fa && fa === fb
}

/** a 是否为 b 的祖先单号（如 X 是 X-1-1 的祖先） */
function isExpressAncestor(base, child) {
  const b = normalizeExpressNo(base)
  const c = normalizeExpressNo(child)
  return !!b && !!c && b !== c && c.indexOf(b + '-') === 0
}

/** 手机尾号规范化：只保留 4 位数字，留空表示未填写 */
function normalizePhoneTail(value) {
  const tail = String(value == null ? '' : value).replace(/\D/g, '')
  return tail.length === 4 ? tail : ''
}

function genId() {
  return 'o' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

function readAll() {
  try {
    const data = wx.getStorageSync(STORAGE_KEY)
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

function writeAll(list) {
  try {
    wx.setStorageSync(STORAGE_KEY, list)
    return true
  } catch (err) {
    return false
  }
}

/** 全部订单，按录入时间倒序 */
function getAll() {
  return readAll()
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
}

function findById(id) {
  return readAll().find(item => item.id === id) || null
}

/** 按快递单号精确查找（忽略空格与大小写，子母单号各算独立单号） */
function findByExpressNo(expressNo) {
  const key = normalizeNo(expressNo)
  if (!key) return null
  return (
    readAll().find(item => normalizeNo(item.expressNo) === key) || null
  )
}

/**
 * 扫码/查单用：先精确命中；没有则按子母单层级命中。
 * X-1-1 → X-1 → X（祖先，取最接近的一层）
 * X → X-1 → X-1-1（后代，取最短的一层）
 * 都取不到时，退回同族其它单号（最近录入），由调用方提示用户核对
 */
function findForStockDetail(expressNo) {
  const key = normalizeExpressNo(expressNo)
  if (!key) return null
  const list = readAll()

  // 1. 精确命中
  const exact = list.find(item => normalizeNo(item.expressNo) === key)
  if (exact) return { order: exact, via: 'exact' }

  // 2. 祖先命中：子单号向上找母单号
  const ancestors = list.filter(item =>
    isExpressAncestor(item.expressNo, key)
  )
  if (ancestors.length) {
    ancestors.sort(
      (a, b) =>
        normalizeExpressNo(b.expressNo).length -
        normalizeExpressNo(a.expressNo).length
    )
    return { order: ancestors[0], via: 'ancestor' }
  }

  // 3. 后代命中：母单号向下找子单号
  const descendants = list.filter(item =>
    isExpressAncestor(key, item.expressNo)
  )
  if (descendants.length) {
    descendants.sort(
      (a, b) =>
        normalizeExpressNo(a.expressNo).length -
        normalizeExpressNo(b.expressNo).length
    )
    return { order: descendants[0], via: 'descendant' }
  }

  // 4. 同族兜底：同一母单下的其它子单，取最近录入的
  const family = expressFamilyNo(key)
  const relatives = list.filter(
    item => expressFamilyNo(item.expressNo) === family
  )
  if (relatives.length) {
    relatives.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    return { order: relatives[0], via: 'family' }
  }

  return null
}

/** 扫码/查单用：精确 → 祖先 → 后代 */
function findForStock(expressNo) {
  const hit = findForStockDetail(expressNo)
  return hit ? hit.order : null
}

/**
 * 关键词与记录单号是否属于同一子母单族（母号 ↔ 子号互相命中）
 * 仅对完整的京东单号生效，其他快递单号与半截关键词不受影响
 */
function matchExpressFamily(keyword, expressNo) {
  const kw = normalizeExpressNo(keyword)
  const target = normalizeExpressNo(expressNo)
  if (!kw || !target) return false
  if (!/^JD[A-Z0-9]+(-\d+)*$/.test(kw)) return false
  return expressFamilyNo(kw) === expressFamilyNo(target)
}

function create(payload) {
  const list = readAll()
  const expressNo = normalizeExpressNo(payload.expressNo)
  const status = payload.status === 'stocked' ? 'stocked' : 'pending'
  const createdAt = Number(payload.createdAt) > 0 ? Number(payload.createdAt) : Date.now()
  const stockedAt =
    status === 'stocked'
      ? Number(payload.stockedAt) > 0
        ? Number(payload.stockedAt)
        : createdAt
      : 0
  const order = {
    id: genId(),
    expressNo,
    expressNoKey: normalizeNo(expressNo),
    platform: String(payload.platform || '').trim(),
    phoneTail: normalizePhoneTail(payload.phoneTail),
    orderNo: String(payload.orderNo || '').trim(),
    style: String(payload.style || '').trim(),
    size: String(payload.size || '').trim(),
    color: String(payload.color || '').trim(),
    qty: Number(payload.qty) > 0 ? Number(payload.qty) : 1,
    cost: Number(payload.cost) > 0 ? Number(payload.cost) : 0,
    remark: String(payload.remark || '').trim(),
    operator: String(payload.operator || '').trim(),
    operatorName: String(payload.operatorName || '').trim(),
    status,
    createdAt,
    stockedAt
  }
  list.push(order)
  writeAll(list)
  cloudSync.put(cloudSync.COLLECTIONS.ORDERS, order)
  return order
}

function update(id, patch) {
  const list = readAll()
  const index = list.findIndex(item => item.id === id)
  if (index === -1) return null
  const nextPatch = Object.assign({}, patch)
  if (nextPatch.expressNo != null) {
    nextPatch.expressNoKey = normalizeNo(nextPatch.expressNo)
  }
  if (nextPatch.phoneTail != null) {
    nextPatch.phoneTail = normalizePhoneTail(nextPatch.phoneTail)
  }
  list[index] = Object.assign({}, list[index], nextPatch)
  writeAll(list)
  cloudSync.put(cloudSync.COLLECTIONS.ORDERS, list[index])
  return list[index]
}

function remove(id) {
  const list = readAll()
  const next = list.filter(item => item.id !== id)
  if (next.length === list.length) return false
  writeAll(next)
  cloudSync.remove(cloudSync.COLLECTIONS.ORDERS, id)
  return true
}

/** 标记入库，记录入库时间 */
function markStocked(id) {
  return update(id, { status: 'stocked', stockedAt: Date.now() })
}

function clearAll() {
  const ids = readAll().map(item => item.id)
  writeAll([])
  cloudSync.removeMany(cloudSync.COLLECTIONS.ORDERS, ids)
}

/** 汇总统计 */
function stats(list) {
  const source = list || readAll()
  const result = {
    total: source.length,
    totalQty: 0,
    totalCost: 0,
    pendingCount: 0,
    pendingQty: 0,
    pendingCost: 0,
    stockedCount: 0,
    stockedQty: 0,
    stockedCost: 0
  }
  source.forEach(item => {
    const qty = Number(item.qty) || 0
    const amount = qty * (Number(item.cost) || 0)
    result.totalQty += qty
    result.totalCost += amount
    if (item.status === 'stocked') {
      result.stockedCount += 1
      result.stockedQty += qty
      result.stockedCost += amount
    } else {
      result.pendingCount += 1
      result.pendingQty += qty
      result.pendingCost += amount
    }
  })
  return result
}

module.exports = {
  STORAGE_KEY,
  normalizeNo,
  normalizeExpressNo,
  normalizePhoneTail,
  expressFamilyNo,
  sameExpressFamily,
  isExpressAncestor,
  matchExpressFamily,
  getAll,
  findById,
  findByExpressNo,
  findForStock,
  findForStockDetail,
  create,
  update,
  remove,
  markStocked,
  clearAll,
  stats
}

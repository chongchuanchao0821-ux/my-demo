/**
 * 账号体系（本地 Storage 版）
 * - 密码使用 SHA-256 加盐哈希存储，不保存明文
 * - 默认内置管理员：admin / 123456
 * - 注意：账号与数据都保存在本机，换设备不同步
 */
const sha256 = require('./sha256')
const cloudSync = require('./cloud-sync')

const USERS_KEY = 'app_users_v1'
const SESSION_KEY = 'app_session_v1'
const SALT = 'express-stock-v1'

const ROLE_ADMIN = 'admin'
const ROLE_USER = 'user'
const DEFAULT_ADMIN = { username: 'admin', password: '123456', name: '管理员' }

/* ---------------- 基础存储 ---------------- */
function genId() {
  return 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
}

function readUsers() {
  try {
    const data = wx.getStorageSync(USERS_KEY)
    return Array.isArray(data) ? data : []
  } catch (err) {
    return []
  }
}

function writeUsers(list) {
  try {
    wx.setStorageSync(USERS_KEY, list)
    return true
  } catch (err) {
    return false
  }
}

/** 写入本地账号并同步到云端；删除的账号会同步移除 */
function commitUsers(list) {
  const previous = readUsers()
  writeUsers(list)
  const nextIds = {}
  ;(list || []).forEach(user => {
    if (!user || !user.id) return
    nextIds[user.id] = true
    cloudSync.put(cloudSync.COLLECTIONS.USERS, user)
  })
  previous.forEach(user => {
    if (user && user.id && !nextIds[user.id]) {
      cloudSync.remove(cloudSync.COLLECTIONS.USERS, user.id)
    }
  })
}

function normalizeUsername(value) {
  return String(value == null ? '' : value).trim().toLowerCase()
}

function hashPassword(username, password) {
  return sha256(`${SALT}|${normalizeUsername(username)}|${password}`)
}

/** 对外暴露的用户信息（不含密码哈希） */
function sanitize(user) {
  if (!user) return null
  return {
    id: user.id,
    username: user.username,
    name: user.name || user.username,
    role: user.role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_USER,
    enabled: user.enabled !== false,
    createdAt: user.createdAt || 0,
    lastLoginAt: user.lastLoginAt || 0
  }
}

/* ---------------- 校验 ---------------- */
function validateUsername(username) {
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    return '账号需为 3-20 位字母、数字或下划线'
  }
  return ''
}

function validatePassword(password) {
  if (String(password || '').length < 6) return '密码至少 6 位'
  if (String(password || '').length > 20) return '密码不超过 20 位'
  return ''
}

/* ---------------- 初始化 ---------------- */
/** 首次运行创建默认管理员 */
function ensureSeed() {
  const list = readUsers()
  if (list.length > 0) return list
  const now = Date.now()
  const admin = {
    id: genId(),
    username: DEFAULT_ADMIN.username,
    name: DEFAULT_ADMIN.name,
    role: ROLE_ADMIN,
    enabled: true,
    passwordHash: hashPassword(DEFAULT_ADMIN.username, DEFAULT_ADMIN.password),
    createdAt: now,
    lastLoginAt: 0
  }
  commitUsers([admin])
  return [admin]
}

function hasAnyUser() {
  return readUsers().length > 0
}

/* ---------------- 查询 ---------------- */
function listUsers() {
  return readUsers()
    .slice()
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map(sanitize)
}

function findRawByUsername(username) {
  const key = normalizeUsername(username)
  return readUsers().find(item => normalizeUsername(item.username) === key) || null
}

function findRawById(id) {
  return readUsers().find(item => item.id === id) || null
}

function countAdmins(list) {
  const source = list || readUsers()
  return source.filter(item => item.role === ROLE_ADMIN && item.enabled !== false).length
}

/* ---------------- 会话 ---------------- */
function readSession() {
  try {
    return wx.getStorageSync(SESSION_KEY) || null
  } catch (err) {
    return null
  }
}

function writeSession(session) {
  try {
    if (session) wx.setStorageSync(SESSION_KEY, session)
    else wx.removeStorageSync(SESSION_KEY)
  } catch (err) {}
}

/** 当前登录用户（已校验状态），未登录返回 null */
function currentUser() {
  const session = readSession()
  if (!session || !session.userId) return null
  const raw = findRawById(session.userId)
  if (!raw || raw.enabled === false) {
    writeSession(null)
    return null
  }
  return sanitize(raw)
}

function isAdmin() {
  const user = currentUser()
  return !!user && user.role === ROLE_ADMIN
}

/* ---------------- 登录 / 注册 / 登出 ---------------- */
function login(username, password) {
  const key = normalizeUsername(username)
  if (!key) return { ok: false, message: '请输入账号' }
  if (!password) return { ok: false, message: '请输入密码' }

  const list = readUsers()
  const index = list.findIndex(item => normalizeUsername(item.username) === key)
  if (index === -1) return { ok: false, message: '账号不存在' }

  const user = list[index]
  if (user.enabled === false) return { ok: false, message: '账号已被禁用，请联系管理员' }
  if (user.passwordHash !== hashPassword(key, password)) {
    return { ok: false, message: '密码错误' }
  }

  user.lastLoginAt = Date.now()
  list[index] = user
  commitUsers(list)
  writeSession({ userId: user.id, loginAt: Date.now() })
  return { ok: true, user: sanitize(user) }
}

function register(payload) {
  const username = normalizeUsername(payload && payload.username)
  const password = String((payload && payload.password) || '')
  const name = String((payload && payload.name) || '').trim() || username

  const usernameError = validateUsername(username)
  if (usernameError) return { ok: false, message: usernameError }
  const passwordError = validatePassword(password)
  if (passwordError) return { ok: false, message: passwordError }
  if (findRawByUsername(username)) return { ok: false, message: '该账号已被注册' }

  const list = readUsers()
  const user = {
    id: genId(),
    username,
    name,
    role: ROLE_USER,
    enabled: true,
    passwordHash: hashPassword(username, password),
    createdAt: Date.now(),
    lastLoginAt: 0
  }
  list.push(user)
  commitUsers(list)
  return { ok: true, user: sanitize(user) }
}

function logout() {
  writeSession(null)
}

/* ---------------- 管理操作 ---------------- */
function updateUser(id, patch) {
  const list = readUsers()
  const index = list.findIndex(item => item.id === id)
  if (index === -1) return { ok: false, message: '用户不存在' }

  const target = list[index]
  const next = Object.assign({}, target)

  if (patch.name != null) next.name = String(patch.name).trim() || next.username

  if (patch.role && patch.role !== target.role) {
    const me = currentUser()
    if (me && me.id === id) return { ok: false, message: '不能修改自己的角色' }
    if (target.role === ROLE_ADMIN && patch.role !== ROLE_ADMIN) {
      if (countAdmins(list) <= 1) return { ok: false, message: '至少需要保留一名管理员' }
    }
    next.role = patch.role === ROLE_ADMIN ? ROLE_ADMIN : ROLE_USER
  }

  if (patch.enabled != null && patch.enabled !== target.enabled) {
    if (patch.enabled === false) {
      if (target.role === ROLE_ADMIN && countAdmins(list) <= 1) {
        return { ok: false, message: '不能禁用唯一的管理员' }
      }
      const me = currentUser()
      if (me && me.id === id) return { ok: false, message: '不能禁用自己的账号' }
    }
    next.enabled = !!patch.enabled
  }

  list[index] = next
  commitUsers(list)
  return { ok: true, user: sanitize(next) }
}

function removeUser(id) {
  const list = readUsers()
  const target = list.find(item => item.id === id)
  if (!target) return { ok: false, message: '用户不存在' }

  const me = currentUser()
  if (me && me.id === id) return { ok: false, message: '不能删除自己的账号' }
  if (target.role === ROLE_ADMIN && countAdmins(list) <= 1) {
    return { ok: false, message: '至少需要保留一名管理员' }
  }

  commitUsers(list.filter(item => item.id !== id))
  return { ok: true }
}

/** 管理员重置他人密码 */
function resetPassword(id, newPassword) {
  const passwordError = validatePassword(newPassword)
  if (passwordError) return { ok: false, message: passwordError }

  const list = readUsers()
  const index = list.findIndex(item => item.id === id)
  if (index === -1) return { ok: false, message: '用户不存在' }

  list[index].passwordHash = hashPassword(list[index].username, newPassword)
  commitUsers(list)
  return { ok: true }
}

/** 本人修改密码 */
function changePassword(oldPassword, newPassword) {
  const me = currentUser()
  if (!me) return { ok: false, message: '登录状态已失效' }

  const list = readUsers()
  const index = list.findIndex(item => item.id === me.id)
  if (index === -1) return { ok: false, message: '用户不存在' }
  if (list[index].passwordHash !== hashPassword(list[index].username, oldPassword)) {
    return { ok: false, message: '原密码不正确' }
  }
  const passwordError = validatePassword(newPassword)
  if (passwordError) return { ok: false, message: passwordError }
  if (oldPassword === newPassword) return { ok: false, message: '新密码不能与原密码相同' }

  list[index].passwordHash = hashPassword(list[index].username, newPassword)
  commitUsers(list)
  return { ok: true }
}

/* ---------------- 页面守卫 ---------------- */
/** 未登录则跳登录页，返回 null */
function ensureLogin() {
  const user = currentUser()
  if (!user) {
    wx.reLaunch({ url: '/pages/login/login' })
    return null
  }
  return user
}

/** 非管理员则拦截 */
function ensureAdmin() {
  const user = ensureLogin()
  if (!user) return null
  if (user.role !== ROLE_ADMIN) {
    wx.showToast({ title: '仅管理员可操作', icon: 'none' })
    setTimeout(() => wx.navigateBack(), 800)
    return null
  }
  return user
}

module.exports = {
  ROLE_ADMIN,
  ROLE_USER,
  DEFAULT_ADMIN,
  ensureSeed,
  hasAnyUser,
  listUsers,
  currentUser,
  isAdmin,
  login,
  register,
  logout,
  updateUser,
  removeUser,
  resetPassword,
  changePassword,
  ensureLogin,
  ensureAdmin,
  validateUsername,
  validatePassword
}

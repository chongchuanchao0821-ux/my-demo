function pad2(n) {
  return n < 10 ? '0' + n : '' + n
}

/** 2026-10-29 14:30 */
function formatDateTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return (
    d.getFullYear() +
    '-' +
    pad2(d.getMonth() + 1) +
    '-' +
    pad2(d.getDate()) +
    ' ' +
    pad2(d.getHours()) +
    ':' +
    pad2(d.getMinutes())
  )
}

/** 2026-10-29 */
function formatDate(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}

/** 保留两位小数，用于金额展示 */
function formatMoney(value) {
  const num = Number(value) || 0
  return (Math.round(num * 100) / 100).toFixed(2)
}

/** 金额展示（去掉整数的 .00 更清爽） */
function formatMoneyShort(value) {
  const num = Math.round((Number(value) || 0) * 100) / 100
  return Number.isInteger(num) ? String(num) : num.toFixed(2)
}

/** 20261029_1430 用于文件名 */
function stampForFile(ts) {
  const d = new Date(ts || Date.now())
  return (
    '' +
    d.getFullYear() +
    pad2(d.getMonth() + 1) +
    pad2(d.getDate()) +
    '_' +
    pad2(d.getHours()) +
    pad2(d.getMinutes())
  )
}

/** 列表用：今天 14:30 / 昨天 14:30 / 10-27 14:30 */
function formatListTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  const time = pad2(d.getHours()) + ':' + pad2(d.getMinutes())
  if (sameDay) return '今天 ' + time
  const yesterday = new Date(now.getTime() - 86400000)
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  if (isYesterday) return '昨天 ' + time
  if (d.getFullYear() === now.getFullYear()) {
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + time
  }
  return formatDate(ts)
}

module.exports = {
  formatDateTime,
  formatDate,
  formatMoney,
  formatMoneyShort,
  formatListTime,
  stampForFile
}

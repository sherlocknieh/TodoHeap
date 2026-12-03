// 时间值转选择器与原生 datetime-local 共用的本地格式
export const toDateTimeLocalValue = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (num) => String(num).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// 截止时间的口语化标签：最近一周说「x 天后」，更远只给月日；任务行与添加栏共用
export const formatDeadlineLabel = (value) => {
  if (!value) return ''
  const date = new Date(value)
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(date)
  target.setHours(0, 0, 0, 0)

  const diffDays = Math.floor((target - today) / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return '今天'
  if (diffDays === 1) return '明天'
  if (diffDays === -1) return '昨天'
  if (diffDays > 0 && diffDays <= 7) return `${diffDays}天后`
  if (diffDays < 0 && diffDays >= -7) return `${Math.abs(diffDays)}天前`

  return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

// 截止时间到本地自然日的剩余天数，逾期为负；无值或非法日期返回 null
const calendarDaysUntil = (value, now) => {
  if (!value) return null
  const due = new Date(value)
  if (Number.isNaN(due.getTime())) return null
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  due.setHours(0, 0, 0, 0)
  return Math.round((due - today) / (1000 * 60 * 60 * 24))
}

// 截止标签按「距今天数」分级着色，临近与刚过期同一档红，逾期越久越淡：
// 3 天内（含刚过期 3 天）红、7 天内橙、30 天内黄、更远蓝；过期超过 30 天转中性灰退出强调
// 机制说明见 docs/src/content/docs/dev/logic/deadline-color.md
export const deadlineChipClass = (value, now = new Date()) => {
  if (!value) return ''
  const due = new Date(value)
  if (Number.isNaN(due.getTime())) return ''

  const days = calendarDaysUntil(value, now)
  // 过期方向：天数取绝对值，超过 30 天不再提醒
  if (days < 0) {
    const overdue = -days
    if (overdue <= 3) {
      return 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:border-rose-500/50'
    }
    if (overdue <= 7) {
      return 'border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-300 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:border-amber-500/50'
    }
    if (overdue <= 30) {
      return 'border-yellow-200 bg-yellow-50 text-yellow-700 hover:border-yellow-300 dark:border-yellow-500/30 dark:bg-yellow-950/40 dark:text-yellow-300 dark:hover:border-yellow-500/50'
    }
    return 'border-neutral-200 bg-neutral-50 text-neutral-500 hover:border-neutral-300 dark:border-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-400 dark:hover:border-neutral-600'
  }

  // 未到期方向：3 天内红、7 天内橙、30 天内黄，更远蓝
  if (days <= 3) {
    return 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-300 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:border-rose-500/50'
  }
  if (days <= 7) {
    return 'border-amber-200 bg-amber-50 text-amber-700 hover:border-amber-300 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:border-amber-500/50'
  }
  if (days <= 30) {
    return 'border-yellow-200 bg-yellow-50 text-yellow-700 hover:border-yellow-300 dark:border-yellow-500/30 dark:bg-yellow-950/40 dark:text-yellow-300 dark:hover:border-yellow-500/50'
  }
  return 'border-blue-200 bg-blue-50 text-blue-700 hover:border-blue-300 dark:border-blue-500/30 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:border-blue-500/50'
}

// 任务图勾选框的紧急度分级：3 天内（含刚过期）critical、7 天内 urgent、30 天内 soon；
// 过期超过 30 天视为远去而不再强调，与更远的未来日期、无截止日期一起返回 null
export const deadlineUrgency = (value, now = new Date()) => {
  const days = calendarDaysUntil(value, now)
  if (days == null) return null

  if (days < 0) {
    const overdue = -days
    if (overdue <= 3) return 'critical'
    if (overdue <= 7) return 'urgent'
    if (overdue <= 30) return 'soon'
    return null
  }

  if (days <= 3) return 'critical'
  if (days <= 7) return 'urgent'
  if (days <= 30) return 'soon'
  return null
}

// 紧急圆点浮层里的截止时间：月日 + 时分，例如「11月21日 23:59」
export const formatDeadlineDateTime = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

// 紧急圆点浮层里的倒数日：逾期/今天/明天/还剩 N 天
export const deadlineCountdown = (value, now = new Date()) => {
  const days = calendarDaysUntil(value, now)
  if (days == null) return ''
  if (days < 0) return `已逾期 ${-days} 天`
  if (days === 0) return '今天到期'
  if (days === 1) return '明天到期'
  return `还剩 ${days} 天`
}

// 节点右区的简短倒数：逾期/今天/明天/N天，只用于一周内的紧急任务
export const formatDeadlineShort = (value, now = new Date()) => {
  const days = calendarDaysUntil(value, now)
  if (days == null) return ''
  if (days < 0) return '逾期'
  if (days === 0) return '今天'
  if (days === 1) return '明天'
  return `${days}天`
}

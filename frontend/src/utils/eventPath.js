// 点击外部判定：Vue 事件处理里的重渲染微任务可能在事件冒泡到 document 前移除被点节点，
// 此时 target 已脱离 DOM、closest 找不到原容器；composedPath 保留事件派发时的完整路径。
export const isEventInside = (event, selector) => {
  const path = typeof event?.composedPath === 'function' ? event.composedPath() : []
  if (path.some((node) => node && typeof node.matches === 'function' && node.matches(selector))) {
    return true
  }
  return Boolean(event?.target?.closest?.(selector))
}

export const isEventInNode = (event, node) => {
  if (!node) return false
  const path = typeof event?.composedPath === 'function' ? event.composedPath() : []
  if (path.includes(node)) return true
  return Boolean(node.contains?.(event?.target))
}

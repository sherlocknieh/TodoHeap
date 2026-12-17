import { describe, expect, it } from 'vitest'
import { isEventInNode, isEventInside } from './eventPath'

describe('isEventInside', () => {
  it('节点已被重渲染移除时，仍按事件派发路径判定在容器内', () => {
    const button = {
      matches: (selector) => selector === '[data-left-sidebar]',
      closest: () => null
    }
    // 点击后按钮被 v-if 移除，target 已脱离 DOM，closest 找不到侧栏
    const detachedTarget = { closest: () => null }
    const event = {
      target: detachedTarget,
      composedPath: () => [button, detachedTarget, {}, {}]
    }

    expect(isEventInside(event, '[data-left-sidebar]')).toBe(true)
  })

  it('路径中没有容器时返回 false，并兼容无 composedPath 的事件', () => {
    const outsideTarget = { closest: () => null }
    expect(isEventInside({ target: outsideTarget, composedPath: () => [outsideTarget] }, '[data-left-sidebar]')).toBe(false)
    expect(isEventInside({ target: outsideTarget }, '[data-left-sidebar]')).toBe(false)

    const insideTarget = {
      matches: (selector) => selector === '[data-left-sidebar]',
      closest: (selector) => (selector === '[data-left-sidebar]' ? {} : null)
    }
    expect(isEventInside({ target: insideTarget }, '[data-left-sidebar]')).toBe(true)
  })
})

describe('isEventInNode', () => {
  it('节点被移除后仍按派发路径判定在节点内', () => {
    const node = { contains: () => false }
    const detached = {}
    const event = { target: detached, composedPath: () => [detached, node] }
    expect(isEventInNode(event, node)).toBe(true)
    expect(isEventInNode({ target: detached, composedPath: () => [detached] }, node)).toBe(false)
    expect(isEventInNode(event, null)).toBe(false)
  })
})

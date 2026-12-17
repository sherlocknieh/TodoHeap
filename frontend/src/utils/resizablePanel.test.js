import { describe, expect, it } from 'vitest'
import { panelMaxWidth } from './resizablePanel'

describe('panelMaxWidth', () => {
  it('宽屏停靠时给中栏留出空间，最多 720px', () => {
    expect(panelMaxWidth(1280, 200)).toBe(720)
    expect(panelMaxWidth(1024, 200)).toBe(544)
  })

  it('窄屏浮层按视口 85% 设上限，不再被中栏预留压到最小值', () => {
    expect(panelMaxWidth(390, 200)).toBe(332)
    expect(panelMaxWidth(600, 200)).toBe(510)
    // 极窄视口下仍不低于最小值
    expect(panelMaxWidth(180, 200)).toBe(200)
  })

  it('刚好到断点时按常驻栏处理', () => {
    expect(panelMaxWidth(768, 200)).toBe(288)
  })
})

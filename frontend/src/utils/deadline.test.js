import { describe, expect, it } from 'vitest'
import { deadlineChipClass, deadlineCountdown, deadlineUrgency, formatDeadlineShort } from './deadline'

const now = new Date('2026-11-20T14:34:00')
const at = (value) => new Date(value).toISOString()

describe('deadlineUrgency', () => {
  it('无截止日期或非法日期不提示', () => {
    expect(deadlineUrgency(null, now)).toBe(null)
    expect(deadlineUrgency('', now)).toBe(null)
    expect(deadlineUrgency('not-a-date', now)).toBe(null)
  })

  it('三天内（含刚过期）为 critical', () => {
    expect(deadlineUrgency(at('2026-11-18T09:00:00'), now)).toBe('critical')
    expect(deadlineUrgency(at('2026-11-20T23:59:00'), now)).toBe('critical')
    expect(deadlineUrgency(at('2026-11-21T23:59:00'), now)).toBe('critical')
    expect(deadlineUrgency(at('2026-11-23T23:59:00'), now)).toBe('critical')
  })

  it('一周内为 urgent，一个月内为 soon（前后方向一致）', () => {
    expect(deadlineUrgency(at('2026-11-24T09:00:00'), now)).toBe('urgent')
    expect(deadlineUrgency(at('2026-11-27T23:59:00'), now)).toBe('urgent')
    expect(deadlineUrgency(at('2026-11-28T09:00:00'), now)).toBe('soon')
    expect(deadlineUrgency(at('2026-12-20T23:59:00'), now)).toBe('soon')
    expect(deadlineUrgency(at('2026-11-16T09:00:00'), now)).toBe('urgent')
    expect(deadlineUrgency(at('2026-11-13T09:00:00'), now)).toBe('urgent')
    expect(deadlineUrgency(at('2026-11-12T09:00:00'), now)).toBe('soon')
    expect(deadlineUrgency(at('2026-10-21T09:00:00'), now)).toBe('soon')
  })

  it('更远的未来与过期超过一个月的任务不再强调', () => {
    expect(deadlineUrgency(at('2026-12-21T09:00:00'), now)).toBe(null)
    expect(deadlineUrgency(at('2026-10-19T09:00:00'), now)).toBe(null)
  })
})

describe('deadlineCountdown', () => {
  it('按自然日给出逾期与倒数文案', () => {
    expect(deadlineCountdown(at('2026-11-18T09:00:00'), now)).toBe('已逾期 2 天')
    expect(deadlineCountdown(at('2026-11-20T23:59:00'), now)).toBe('今天到期')
    expect(deadlineCountdown(at('2026-11-21T09:00:00'), now)).toBe('明天到期')
    expect(deadlineCountdown(at('2026-11-25T09:00:00'), now)).toBe('还剩 5 天')
  })

  it('无截止日期返回空串', () => {
    expect(deadlineCountdown(null, now)).toBe('')
  })
})

describe('formatDeadlineShort', () => {
  it('节点右区只放简短倒数', () => {
    expect(formatDeadlineShort(at('2026-11-18T09:00:00'), now)).toBe('逾期')
    expect(formatDeadlineShort(at('2026-11-20T23:59:00'), now)).toBe('今天')
    expect(formatDeadlineShort(at('2026-11-21T09:00:00'), now)).toBe('明天')
    expect(formatDeadlineShort(at('2026-11-25T09:00:00'), now)).toBe('5天')
  })

  it('无截止日期返回空串', () => {
    expect(formatDeadlineShort(null, now)).toBe('')
  })
})

describe('deadlineChipClass', () => {
  it('根据距今天数分色：3 天内（含刚过期）红、7 天内橙、30 天内黄、更远蓝', () => {
    expect(deadlineChipClass(at('2026-11-18T09:00:00'), now)).toContain('rose')
    expect(deadlineChipClass(at('2026-11-20T23:59:00'), now)).toContain('rose')
    expect(deadlineChipClass(at('2026-11-23T09:00:00'), now)).toContain('rose')
    expect(deadlineChipClass(at('2026-11-24T09:00:00'), now)).toContain('amber')
    expect(deadlineChipClass(at('2026-11-27T23:59:00'), now)).toContain('amber')
    expect(deadlineChipClass(at('2026-11-28T09:00:00'), now)).toContain('yellow')
    expect(deadlineChipClass(at('2026-12-20T23:59:00'), now)).toContain('yellow')
    expect(deadlineChipClass(at('2026-12-21T09:00:00'), now)).toContain('blue')
  })

  it('过期越久越淡：橙、黄，超过一个月转中性灰', () => {
    expect(deadlineChipClass(at('2026-11-16T09:00:00'), now)).toContain('amber')
    expect(deadlineChipClass(at('2026-11-13T09:00:00'), now)).toContain('amber')
    expect(deadlineChipClass(at('2026-11-12T09:00:00'), now)).toContain('yellow')
    const faded = deadlineChipClass(at('2026-10-19T09:00:00'), now)
    expect(faded).toContain('neutral')
    expect(faded).not.toContain('rose')
  })
})

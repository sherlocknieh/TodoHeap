import { describe, expect, it } from 'vitest'
import {
  ALWAYS_GLOBAL_TOOLS,
  TOOL_GROUP_GLOBAL,
  TOOL_GROUP_LAZY,
  defaultToolGroup,
  isAlwaysGlobalTool,
  isGlobalTool,
  normalizeToolGroups,
  toolGroupOf
} from './agentToolGroups'

describe('agentToolGroups', () => {
  it('懒加载入口工具与高频工具默认在全局组，其余工具默认懒加载', () => {
    ALWAYS_GLOBAL_TOOLS.forEach((name) => expect(defaultToolGroup(name)).toBe(TOOL_GROUP_GLOBAL))
    expect(defaultToolGroup('list_todos')).toBe(TOOL_GROUP_GLOBAL)
    expect(defaultToolGroup('create_schedule')).toBe(TOOL_GROUP_LAZY)
    expect(defaultToolGroup('mcp__weather__forecast')).toBe(TOOL_GROUP_LAZY)
  })

  it('入口工具始终全局，不受手动分组覆盖', () => {
    expect(isAlwaysGlobalTool('list_tools')).toBe(true)
    expect(toolGroupOf('list_tools', { list_tools: TOOL_GROUP_LAZY })).toBe(TOOL_GROUP_GLOBAL)
    expect(isGlobalTool('load_tools', { load_tools: TOOL_GROUP_LAZY })).toBe(true)
  })

  it('手动覆盖优先于默认分组', () => {
    expect(toolGroupOf('create_schedule', { create_schedule: TOOL_GROUP_GLOBAL })).toBe(TOOL_GROUP_GLOBAL)
    expect(toolGroupOf('list_todos', { list_todos: TOOL_GROUP_LAZY })).toBe(TOOL_GROUP_LAZY)
  })

  it('只保留合法的分组覆盖，入口工具与非法值被丢弃', () => {
    expect(normalizeToolGroups({
      create_schedule: TOOL_GROUP_GLOBAL,
      list_trash: TOOL_GROUP_LAZY,
      list_tools: TOOL_GROUP_LAZY,
      bad: 'unknown',
      ' ': TOOL_GROUP_GLOBAL
    })).toEqual({ create_schedule: TOOL_GROUP_GLOBAL, list_trash: TOOL_GROUP_LAZY })
    expect(normalizeToolGroups(null)).toEqual({})
    expect(normalizeToolGroups(['create_schedule'])).toEqual({})
  })
})

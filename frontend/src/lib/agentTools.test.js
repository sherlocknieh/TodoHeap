import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

// 设置工具会读用户设置与日历令牌，测试里用桩替代网络请求
vi.mock('./userSettings', () => ({
  fetchUserSettings: vi.fn(async () => ({ success: true, data: {} })),
  saveUserSettings: vi.fn(async () => ({ success: true, data: {} }))
}))
vi.mock('./calendarTransfer', () => ({
  rotateCalendarFeedToken: vi.fn(async () => ({ success: true, token: 'new-token' })),
  disableCalendarFeed: vi.fn(async () => ({ success: true }))
}))
// 外部 MCP 服务的网络调用换成桩，其余名称映射仍用真实实现
vi.mock('./mcpServers', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, callMcpTool: vi.fn(async () => ({ temperature: 21 })) }
})

import { AGENT_TOOL_NAMES, CHOICE_TOOLS, CONFIRM_TOOLS, createAgentToolRunner, DESTRUCTIVE_TOOLS } from './agentTools'
import { callMcpTool } from './mcpServers'

let nextTempId

const createTodoRow = (overrides = {}) => ({
  id: 1,
  title: '根任务',
  details: '',
  deadline: null,
  duration: null,
  completed_at: null,
  child_ids: [],
  ...overrides
})

const makeTodoStore = (initial = []) => {
  const todosRef = ref(initial.map((item) => ({ ...item, child_ids: [...(item.child_ids || [])] })))
  const trashTodosRef = ref([])

  return {
    get todos() {
      return todosRef.value
    },
    get trashTodos() {
      return trashTodosRef.value
    },
    isFetched: true,
    fetchTodos: vi.fn(async () => {}),
    fetchTrash: vi.fn(async () => {}),
    addTodo: vi.fn(async (title, options = {}) => {
      const id = nextTempId--
      const todo = createTodoRow({
        id,
        title,
        details: options.details ?? null,
        deadline: options.deadline ?? null,
        duration: options.duration ?? null,
        completed_at: null,
        child_ids: []
      })
      todosRef.value.push(todo)
      if (options.parent_id != null) {
        const parent = todosRef.value.find((item) => item.id === options.parent_id)
        if (parent) parent.child_ids = [...parent.child_ids, id]
      }
      return { success: true, data: todo }
    }),
    updateTodo: vi.fn(async (id, updates) => {
      const index = todosRef.value.findIndex((item) => item.id === id)
      if (index === -1) return { success: false, error: '任务不存在' }
      todosRef.value[index] = { ...todosRef.value[index], ...updates }
      return { success: true, data: todosRef.value[index] }
    }),
    unlinkTodo: vi.fn(async (parentId, childId) => {
      const parent = todosRef.value.find((item) => item.id === parentId)
      if (!parent) return { success: false, error: '父任务不存在' }
      const previousChildIds = [...(parent.child_ids || [])]
      const nextChildIds = previousChildIds.filter((id) => id !== childId)
      if (nextChildIds.length === previousChildIds.length) {
        return { success: true, data: { unchanged: true } }
      }
      parent.child_ids = nextChildIds
      return { success: true, data: { previousChildIds, rootChildIds: null } }
    }),
    deleteTodo: vi.fn(async () => ({ success: true })),
    deleteCompletedTodos: vi.fn(async () => ({ success: true, count: 2 })),
    restoreTodo: vi.fn(async () => ({ success: true })),
    permanentDeleteTodo: vi.fn(async () => ({ success: true })),
    emptyTrash: vi.fn(async () => ({ success: true }))
  }
}

const makeScheduleStore = (initial = []) => {
  const schedulesRef = ref([...initial])
  return {
    get schedules() {
      return schedulesRef.value
    },
    isFetched: true,
    fetchSchedules: vi.fn(async () => {}),
    createSchedules: vi.fn(async (events) => {
      const created = events.map((event, index) => ({
        id: 100 + index,
        title: event.title,
        notes: event.notes ?? null,
        start_at: event.start_at,
        end_at: event.end_at,
        todo_id: event.todo_id ?? null
      }))
      schedulesRef.value = [...schedulesRef.value, ...created]
      return { success: true, data: created }
    }),
    updateSchedule: vi.fn(async (id, updates) => {
      const index = schedulesRef.value.findIndex((item) => item.id === id)
      if (index === -1) return { success: false, error: '日程不存在' }
      schedulesRef.value[index] = { ...schedulesRef.value[index], ...updates }
      return { success: true, data: schedulesRef.value[index] }
    }),
    deleteSchedule: vi.fn(async (id) => {
      schedulesRef.value = schedulesRef.value.filter((item) => item.id !== id)
      return { success: true }
    })
  }
}

describe('createAgentToolRunner', () => {
  let todoStore
  let scheduleStore
  let llmStore
  let agentStore
  let runner

  beforeEach(() => {
    nextTempId = -1
    // 设置工具依赖本地存储与技能列表，用内存实现隔离测试
    const store = new Map()
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
      removeItem: (key) => store.delete(key)
    }
    const skills = ref([{ id: 'global-optimize', name: '全局任务优化', icon: 'target', prompt: '优化任务', mode: 'build' }])
    llmStore = { config: { temperature: 0.2 }, update: vi.fn() }
    agentStore = {
      get skills() {
        return skills.value
      },
      addSkill: vi.fn((draft) => {
        const skill = { id: `skill_${skills.value.length + 1}`, name: draft.name, icon: draft.icon || 'sparkles', prompt: draft.prompt, mode: draft.mode || '' }
        skills.value = [...skills.value, skill]
        return skill
      }),
      updateSkill: vi.fn((id, patch) => {
        const current = skills.value.find((skill) => skill.id === id)
        if (!current) return null
        const next = { ...current, ...patch }
        skills.value = skills.value.map((skill) => (skill.id === id ? next : skill))
        return next
      }),
      deleteSkill: vi.fn((id) => {
        const before = skills.value.length
        skills.value = skills.value.filter((skill) => skill.id !== id)
        return skills.value.length < before
      }),
      systemPrompt: '',
      customPrompt: '',
      saveSystemPrompt: vi.fn(async (value) => {
        const text = String(value ?? '').trim()
        agentStore.systemPrompt = text === '你是 TodoHeap 的任务管理 Agent，可以直接读写当前登录用户的全部数据：任务（树形结构与回收站）、日程事件，以及应用设置。' ? '' : text
        return agentStore.systemPrompt
      }),
      saveCustomPrompt: vi.fn(async (value) => {
        agentStore.customPrompt = String(value ?? '').trim()
        return agentStore.customPrompt
      })
    }
    todoStore = makeTodoStore([
      createTodoRow({ id: 1, title: '根任务', child_ids: [2] }),
      createTodoRow({ id: 2, title: '子任务', child_ids: [3], deadline: '2026-11-01T10:00:00Z' }),
      createTodoRow({ id: 3, title: '孙任务', completed_at: '2026-11-02T10:00:00Z' }),
      createTodoRow({ id: 4, title: '另一个根任务' })
    ])
    scheduleStore = makeScheduleStore([
      { id: 9, title: '评审会', notes: null, start_at: '2026-11-10T07:00:00Z', end_at: '2026-11-10T08:00:00Z', todo_id: null }
    ])
    runner = createAgentToolRunner({
      todoStore,
      scheduleStore,
      authStore: { user: { id: 'user-1' } },
      llmStore,
      agentStore
    })
  })

  it('列出任务时带出完整路径与父任务', async () => {
    const result = await runner.run('list_todos', { completed: 'all' })

    expect(result.ok).toBe(true)
    expect(result.matching).toBe(4)
    const grandChild = result.tasks.find((task) => task.id === 3)
    expect(grandChild.path).toBe('根任务 / 子任务 / 孙任务')
    expect(grandChild.parent_id).toBe(2)
    expect(grandChild.completed).toBe(true)
  })

  it('根任务不出现在任务列表，也不能被当作普通任务改写', async () => {
    todoStore.todos.push(createTodoRow({ id: 99, title: '全部任务', is_root: true, child_ids: [1, 4] }))

    const listed = await runner.run('list_todos', { completed: 'all' })
    expect(listed.tasks.some((task) => task.id === 99)).toBe(false)
    expect(listed.matching).toBe(4)
    // 根任务不出现在路径与父级字段里，顶层任务对模型仍是「无父级」
    const topLevel = listed.tasks.find((task) => task.id === 1)
    expect(topLevel.path).toBe('根任务')
    expect(topLevel.parent_id).toBeNull()
    expect(topLevel.parent_ids).toEqual([])

    const read = await runner.run('get_todo', { id: 99 })
    expect(read.ok).toBe(false)
    expect(read.error).toContain('根任务')

    const renamed = await runner.run('update_todo', { id: 99, title: '改名' })
    expect(renamed.ok).toBe(false)
    expect(todoStore.todos.find((item) => item.id === 99).title).toBe('全部任务')
  })

  it('移动到根层级时挂到根任务下', async () => {
    todoStore.todos.push(createTodoRow({ id: 99, title: '全部任务', is_root: true }))

    const result = await runner.run('move_todo', { id: 3, new_parent_id: null })

    expect(result.ok).toBe(true)
    expect(result.parent_id).toBeNull()
    expect(todoStore.todos.find((item) => item.id === 99).child_ids).toContain(3)
    expect(todoStore.todos.find((item) => item.id === 2).child_ids).not.toContain(3)
  })

  it('没有根任务时不把根层级操作变成孤儿', async () => {
    const result = await runner.run('move_todo', { id: 3, new_parent_id: null })

    expect(result.ok).toBe(true)
    // 旧数据环境没有根任务，任务回到无父级状态，与改造前一致
    expect(todoStore.todos.find((item) => item.id === 2).child_ids).not.toContain(3)
  })

  it('外部 MCP 工具随配置注册进工具表并能执行', async () => {
    const mcpServer = {
      id: 'mcp_1',
      name: 'Weather',
      endpoint: 'https://weather.test/mcp',
      enabled: true,
      tools: [{ name: 'forecast', description: '查天气', readOnly: true, inputSchema: { type: 'object', properties: { city: { type: 'string' } } } }]
    }
    const withMcp = createAgentToolRunner({
      todoStore,
      scheduleStore,
      authStore: { user: { id: 'user-1' } },
      llmStore,
      agentStore,
      mcpServers: () => [mcpServer]
    })

    expect(withMcp.definitions.some((item) => item.function.name === 'mcp__weather__forecast')).toBe(true)

    const result = await withMcp.run('mcp__weather__forecast', { city: '杭州' })
    expect(result).toEqual({ ok: true, data: { temperature: 21 } })
    expect(callMcpTool).toHaveBeenCalledWith({ server: mcpServer, toolName: 'forecast', args: { city: '杭州' } })

    // 服务停用后工具不再下发给模型
    const disabled = createAgentToolRunner({
      todoStore,
      scheduleStore,
      authStore: { user: { id: 'user-1' } },
      llmStore,
      agentStore,
      mcpServers: () => [{ ...mcpServer, enabled: false }]
    })
    expect(disabled.definitions.some((item) => item.function.name === 'mcp__weather__forecast')).toBe(false)
  })

  it('默认只看未完成任务，并支持关键词筛选', async () => {
    const active = await runner.run('list_todos', {})
    expect(active.tasks.map((task) => task.id)).toEqual([1, 2, 4])

    const search = await runner.run('list_todos', { query: '孙' })
    expect(search.tasks).toHaveLength(0)

    const searchAll = await runner.run('list_todos', { query: '孙', completed: 'all' })
    expect(searchAll.tasks).toHaveLength(1)
  })

  it('一次性创建任务与子任务并挂到父节点', async () => {
    const result = await runner.run('create_todo', {
      title: '准备季度汇报',
      parent_id: 1,
      duration: 3,
      subtasks: [{ title: '收集数据' }, { title: '写提纲' }]
    })

    expect(result.ok).toBe(true)
    expect(result.subtasks).toHaveLength(2)
    const parent = todoStore.todos.find((item) => item.id === 1)
    expect(parent.child_ids).toContain(result.task.id)
    const created = todoStore.todos.find((item) => item.id === result.task.id)
    expect(created.child_ids).toEqual(result.subtasks.map((task) => task.id))
  })

  it('更新任务时允许清空截止时间', async () => {
    const result = await runner.run('update_todo', { id: 2, deadline: null })

    expect(result.ok).toBe(true)
    expect(result.task.deadline).toBeNull()
    expect(todoStore.todos.find((item) => item.id === 2).deadline).toBeNull()
  })

  it('拒绝把任务移动到自己的后代下', async () => {
    const result = await runner.run('move_todo', { id: 1, new_parent_id: 3 })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('子任务')
    expect(todoStore.updateTodo).not.toHaveBeenCalled()
  })

  it('移动任务时同步维护新旧父节点的子列表', async () => {
    const result = await runner.run('move_todo', { id: 2, new_parent_id: 4 })

    expect(result.ok).toBe(true)
    expect(todoStore.todos.find((item) => item.id === 1).child_ids).not.toContain(2)
    expect(todoStore.todos.find((item) => item.id === 4).child_ids).toContain(2)
  })

  it('批量完成时跳过已完成任务并汇总失败项', async () => {
    const result = await runner.run('complete_todo', { ids: [1, 3, 999], completed: true })

    expect(result.ok).toBe(true)
    expect(result.updated.map((item) => item.id)).toEqual([1])
    expect(result.unchanged.map((item) => item.id)).toEqual([3])
    expect(result.failed).toHaveLength(1)
    expect(todoStore.todos.find((item) => item.id === 1).completed_at).toBeTruthy()
  })

  it('未提供任务 id 时提示需要 id 或 ids', async () => {
    const result = await runner.run('complete_todo', { completed: true })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('ids')
  })

  it('链接任务时保留原有父任务，重复链接不重复写入', async () => {
    const linked = await runner.run('link_todo', { parent_id: 4, child_id: 2 })
    expect(linked.ok).toBe(true)
    expect(todoStore.todos.find((item) => item.id === 4).child_ids).toContain(2)
    expect(todoStore.todos.find((item) => item.id === 1).child_ids).toContain(2)

    const listed = await runner.run('list_todos', { completed: 'all' })
    expect(listed.tasks.find((task) => task.id === 2).parent_ids).toEqual([1, 4])

    const again = await runner.run('link_todo', { parent_id: 1, child_id: 2 })
    expect(again.unchanged).toBe(true)
    expect(todoStore.updateTodo).toHaveBeenCalledTimes(1)
  })

  it('取消链接只移除父任务引用，任务本身保留', async () => {
    const result = await runner.run('unlink_todo', { parent_id: 1, child_id: 2 })

    expect(result.ok).toBe(true)
    expect(todoStore.todos.find((item) => item.id === 1).child_ids).not.toContain(2)
    expect(todoStore.todos.find((item) => item.id === 2)).toBeTruthy()
  })

  it('拒绝把父任务链接到自己的后代下', async () => {
    const result = await runner.run('link_todo', { parent_id: 3, child_id: 1 })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('子任务')
    expect(todoStore.updateTodo).not.toHaveBeenCalled()
  })

  it('拒绝把任务链接到自己', async () => {
    const result = await runner.run('link_todo', { parent_id: 1, child_id: 1 })

    expect(result.ok).toBe(false)
    expect(result.error).toContain('自己')
    expect(todoStore.updateTodo).not.toHaveBeenCalled()
  })

  it('创建日程时校验时间顺序', async () => {
    const invalid = await runner.run('create_schedule', {
      title: '倒序日程',
      start_at: '2026-11-10T09:00:00Z',
      end_at: '2026-11-10T08:00:00Z'
    })
    expect(invalid.ok).toBe(false)
    expect(scheduleStore.createSchedules).not.toHaveBeenCalled()

    const valid = await runner.run('create_schedule', {
      title: '晨会',
      start_at: '2026-11-10T01:00:00Z',
      end_at: '2026-11-10T02:00:00Z'
    })
    expect(valid.ok).toBe(true)
    expect(valid.schedule.id).toBe(100)
  })

  it('破坏性工具集中声明，交由界面确认', () => {
    expect([...DESTRUCTIVE_TOOLS]).toEqual([
      'delete_todo',
      'delete_completed_todos',
      'permanent_delete_todo',
      'empty_trash',
      'rotate_calendar_feed',
      'disable_calendar_feed',
      'delete_skill'
    ])
  })

  it('改系统提示词影响后续回复，走确认流程', () => {
    expect([...CONFIRM_TOOLS]).toEqual(['switch_mode', 'update_system_prompt'])
    expect(AGENT_TOOL_NAMES).toContain('update_system_prompt')
  })

  it('选择类工具集中声明，由界面弹出选项面板', () => {
    expect([...CHOICE_TOOLS]).toEqual(['ask_user'])
    expect(AGENT_TOOL_NAMES).toContain('ask_user')
  })

  it('列出应用设置时包含界面偏好、模型参数与技能', async () => {
    const result = await runner.run('list_app_settings', {})

    expect(result.ok).toBe(true)
    expect(result.settings.some((item) => item.key === 'mindmap-direction')).toBe(true)
    expect(result.settings.some((item) => item.key === 'temperature')).toBe(true)
    expect(result.skills.map((skill) => skill.name)).toContain('全局任务优化')
  })

  it('修改界面偏好写入本地状态，非法取值被拒绝', async () => {
    const ok = await runner.run('update_app_setting', { key: 'mindmap-direction', value: 'left' })
    expect(ok.ok).toBe(true)
    expect(JSON.parse(localStorage.getItem('todoheap:ui:mindmap-direction'))).toBe('left')

    const invalid = await runner.run('update_app_setting', { key: 'mindmap-direction', value: 'diagonal' })
    expect(invalid.ok).toBe(false)
    expect(invalid.error).toContain('只能是')

    const unknown = await runner.run('update_app_setting', { key: 'apiKey', value: 'x' })
    expect(unknown.ok).toBe(false)
    expect(unknown.error).toContain('未知设置项')
  })

  it('修改模型参数走 llm store，不触碰密钥与地址', async () => {
    const result = await runner.run('update_app_setting', { key: 'temperature', value: 0.7 })

    expect(result.ok).toBe(true)
    expect(llmStore.update).toHaveBeenCalledWith({ temperature: 0.7 })

    const outOfRange = await runner.run('update_app_setting', { key: 'temperature', value: 5 })
    expect(outOfRange.ok).toBe(false)
  })

  it('系统提示词可读写，空字符串恢复默认', async () => {
    const listed = await runner.run('list_app_settings', {})
    expect(listed.ok).toBe(true)
    expect(listed.systemPrompt).toBe('')
    expect(listed.customPrompt).toBe('')

    const saved = await runner.run('update_system_prompt', { prompt: '你是任务教练。' })
    expect(saved.ok).toBe(true)
    expect(saved.systemPrompt).toBe('你是任务教练。')
    expect(agentStore.systemPrompt).toBe('你是任务教练。')

    const custom = await runner.run('update_system_prompt', { custom_prompt: '回答先列结论' })
    expect(custom.ok).toBe(true)
    expect(custom.customPrompt).toBe('回答先列结论')
    expect(agentStore.customPrompt).toBe('回答先列结论')
    // 只改自定义提示词时角色定义保持不变
    expect(agentStore.systemPrompt).toBe('你是任务教练。')

    const reset = await runner.run('update_system_prompt', { prompt: '' })
    expect(reset.ok).toBe(true)
    expect(reset.systemPrompt).toBe('')
    expect(reset.custom).toBe(true)

    const resetCustom = await runner.run('update_system_prompt', { custom_prompt: '' })
    expect(resetCustom.ok).toBe(true)
    expect(resetCustom.customPrompt).toBe('')
    expect(resetCustom.custom).toBe(false)

    const missing = await runner.run('update_system_prompt', {})
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain('prompt')
  })

  it('懒加载入口工具默认存在，未接分组上下文时给出可读错误', async () => {
    expect(AGENT_TOOL_NAMES).toContain('list_tools')
    expect(AGENT_TOOL_NAMES).toContain('load_tools')

    const listed = await runner.run('list_tools', {})
    expect(listed.ok).toBe(false)
    expect(listed.error).toContain('工具懒加载不可用')

    const loaded = await runner.run('load_tools', { names: ['create_schedule'] })
    expect(loaded.ok).toBe(false)
  })

  it('按真实定义列表下发时，list_tools 与 load_tools 始终是工具名清单的一部分', () => {
    expect([...DESTRUCTIVE_TOOLS].every((name) => AGENT_TOOL_NAMES.includes(name))).toBe(true)
    expect([...CONFIRM_TOOLS].every((name) => AGENT_TOOL_NAMES.includes(name))).toBe(true)
  })

  it('技能可增删改，删除后从列表消失', async () => {
    const created = await runner.run('create_skill', { name: '周复盘', prompt: '总结本周完成情况' })
    expect(created.ok).toBe(true)

    const updated = await runner.run('update_skill', { id: created.skill.id, name: '周复盘 v2' })
    expect(updated.ok).toBe(true)
    expect(updated.skill.name).toBe('周复盘 v2')

    const removed = await runner.run('delete_skill', { id: created.skill.id })
    expect(removed.ok).toBe(true)
    expect(agentStore.skills.some((skill) => skill.id === created.skill.id)).toBe(false)
  })
})

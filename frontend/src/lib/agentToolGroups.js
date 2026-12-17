// 工具分组：决定每次请求直接下发哪些工具，其余工具由模型通过 list_tools / load_tools 按需加载
// 用户可在侧栏「工具」分区手动改分组，覆盖值存 user_settings.settings.toolGroups
export const TOOL_GROUP_GLOBAL = 'global'
export const TOOL_GROUP_LAZY = 'lazy'

export const TOOL_GROUP_OPTIONS = [
  { id: TOOL_GROUP_GLOBAL, label: '全局', hint: '每次请求都直接提供给模型' },
  { id: TOOL_GROUP_LAZY, label: '懒加载', hint: '模型需要时再通过 load_tools 加载' }
]

// 懒加载入口工具本身必须始终可用，否则模型无法发现和加载其他工具
export const ALWAYS_GLOBAL_TOOLS = ['list_tools', 'load_tools']

// 默认全局组：日常最高频的读取与新建入口，保证常见请求不必额外调用 load_tools
export const DEFAULT_GLOBAL_TOOLS = [
  'list_todos',
  'get_todo',
  'create_todo',
  'update_todo',
  'complete_todo',
  'list_schedules',
  'ask_user',
  'switch_mode'
]

const GLOBAL_SET = new Set([...ALWAYS_GLOBAL_TOOLS, ...DEFAULT_GLOBAL_TOOLS])
const GROUP_VALUES = new Set([TOOL_GROUP_GLOBAL, TOOL_GROUP_LAZY])

export const isAlwaysGlobalTool = (name) => ALWAYS_GLOBAL_TOOLS.includes(name)

export const defaultToolGroup = (name) => (GLOBAL_SET.has(name) ? TOOL_GROUP_GLOBAL : TOOL_GROUP_LAZY)

// 读取分组：入口工具强制全局；覆盖值优先，其余按默认分组（MCP 等未知工具默认懒加载）
export const toolGroupOf = (name, overrides = {}) => {
  if (isAlwaysGlobalTool(name)) return TOOL_GROUP_GLOBAL
  const value = overrides && typeof overrides === 'object' ? overrides[name] : undefined
  if (GROUP_VALUES.has(value)) return value
  return defaultToolGroup(name)
}

export const isGlobalTool = (name, overrides = {}) => toolGroupOf(name, overrides) === TOOL_GROUP_GLOBAL

// 只保留合法的「工具名 → 分组」覆盖；入口工具不参与覆盖
export const normalizeToolGroups = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return Object.entries(value).reduce((groups, [name, group]) => {
    if (typeof name !== 'string' || !name.trim() || isAlwaysGlobalTool(name)) return groups
    if (!GROUP_VALUES.has(group)) return groups
    groups[name] = group
    return groups
  }, {})
}

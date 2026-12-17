// 工作模式：不同模式发送不同的工具集与提示词，减少无关工具占用的 token
import { AGENT_TOOL_NAMES } from './agentTools'
import { ALWAYS_GLOBAL_TOOLS } from './agentToolGroups'

// 只读工具：只读模式只允许查看，不产生任何写入
export const READ_ONLY_TOOLS = [
  'list_todos',
  'get_todo',
  'list_trash',
  'list_schedules',
  'list_app_settings'
]

// 切换模式本身在所有模式下都可用，否则受限模式无法请求放开权限
export const MODE_SWITCH_TOOL = 'switch_mode'

// 提问面板在所有模式下都可用：受限模式也要能向用户确认方案
export const ASK_USER_TOOL = 'ask_user'

export const AGENT_MODES = [
  {
    id: 'plan',
    label: '只读模式',
    description: '只读分析，先给方案再动手',
    tools: [...READ_ONLY_TOOLS, MODE_SWITCH_TOOL],
    prompt: `当前处于只读模式：只能读取数据，不能修改任何内容。
- 不要调用写入类工具；需要改动时，把方案写清楚交给用户确认。
- 方案要具体：涉及哪些任务、改成什么、先后顺序如何。
- 方案写完后，在同一条回复里立即调用 switch_mode 请求切到 build，不要只说“你确认后我再切”然后停下等用户再发消息；用户点确认后本轮继续执行。
- 本轮任务正常完成后会自动回到只读模式，不需要再调用 switch_mode 切回来；只有还需要用户拍板的动作时才把后续步骤留给下一轮。
- 方案里有需要用户拍板的点（时间、对象、范围）时，用 ask_user 给出可直接执行的选项，不要只在正文里提问。`
  },
  {
    id: 'build',
    label: '全能模式',
    description: '可读写任务、日程与设置',
    tools: null,
    prompt: ''
  }
]

// 默认先规划：新会话从只读模式开始，避免模型直接改数据
export const DEFAULT_AGENT_MODE = 'plan'

// 已删除的模式：历史会话与技能仍带着旧 id，落到全能模式避免丢掉原有权限
export const LEGACY_MODE_ALIASES = {
  'list-schedule': 'build',
  list: 'build',
  schedule: 'build',
  settings: 'build'
}

export const findAgentMode = (id) => (
  AGENT_MODES.find((mode) => mode.id === id)
  || AGENT_MODES.find((mode) => mode.id === LEGACY_MODE_ALIASES[id])
  || AGENT_MODES.find((mode) => mode.id === DEFAULT_AGENT_MODE)
  || AGENT_MODES[0]
)

// 只读模式：内置工具都被限制在读取范围内，外部 MCP 工具也只保留声明只读的那些
export const READ_ONLY_MODE_IDS = ['plan']

export const isReadOnlyMode = (modeId) => READ_ONLY_MODE_IDS.includes(findAgentMode(modeId).id)

// 模式决定本轮可用工具：null 表示不限制；提问、切换与懒加载入口始终保留
export const resolveAllowedTools = (modeId) => {
  const mode = findAgentMode(modeId)
  return mode.tools ? new Set([...mode.tools, ASK_USER_TOOL, ...ALWAYS_GLOBAL_TOOLS]) : null
}

// 工具名必须真实存在，避免模式配置写错后静默失效
export const isValidModeTools = () => AGENT_MODES.every((mode) => (
  !mode.tools || mode.tools.every((name) => AGENT_TOOL_NAMES.includes(name))
))

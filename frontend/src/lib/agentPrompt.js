// 系统提示词角色定义：内置默认值可被用户在 AI 侧栏编辑替换，存 user_settings
export const MAX_SYSTEM_PROMPT = 4000

export const DEFAULT_ROLE_PROMPT = '你是 TodoHeap 的任务管理 Agent，可以直接读写当前登录用户的全部数据：任务（树形结构与回收站）、日程事件，以及应用设置。'

export const normalizeSystemPrompt = (value) => String(value ?? '').trim().slice(0, MAX_SYSTEM_PROMPT)

// 第二区域：用户自定义系统提示词，追加在默认提示末尾，是日常编辑的主要区域
export const normalizeCustomPrompt = (value) => String(value ?? '').trim().slice(0, MAX_SYSTEM_PROMPT)

export const formatCustomPrompt = (value) => {
  const text = normalizeCustomPrompt(value)
  if (!text) return ''
  return `\n\n用户自定义系统提示词（优先遵守）：\n${text}\n`
}

// 保存为空或与默认一致时回退到内置默认角色定义
export const resolveRolePrompt = (value) => {
  const text = normalizeSystemPrompt(value)
  return !text || text === DEFAULT_ROLE_PROMPT ? DEFAULT_ROLE_PROMPT : text
}

export const isCustomRolePrompt = (value) => {
  const text = normalizeSystemPrompt(value)
  return Boolean(text) && text !== DEFAULT_ROLE_PROMPT
}

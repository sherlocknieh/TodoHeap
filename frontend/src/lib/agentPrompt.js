// 用户自定义系统提示词：追加在默认系统提示之后，随用户设置保存
export const MAX_SYSTEM_PROMPT = 8000

export const normalizeSystemPrompt = (value) => String(value ?? '').trim().slice(0, MAX_SYSTEM_PROMPT)

export const formatSystemPrompt = (value) => {
  const text = normalizeSystemPrompt(value)
  if (!text) return ''
  return `\n用户自定义系统提示词（优先遵守）：\n${text}\n`
}

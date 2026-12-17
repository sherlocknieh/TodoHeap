---
title: "AI 能力"
---
# AI 能力

本页说明对话 Agent、技能、MCP、模型接入与上下文面板的当前实现。使用方法见 [AI 智能功能](../user/ai-features.md)。

## AI 侧栏分区栈

AI 入口的左侧栏按「对话 / MCP 服务 / 技能 / 系统提示词」四段折叠栈排列，与任务、日程侧栏共用同一套折叠逻辑（机制见 [侧栏开合与窗口宽度](../dev/logic/layout-sidebar.md)）：

- 全部折叠时四行标题贴顶显示，下方留白；
- 只有一个分区展开时占满侧栏剩余高度；
- 多个分区展开时，按顺序第一个展开的分区占满剩余高度，其余分区使用统一的 192px 高度并各自滚动（空间不足时首个分区至少保留标题行）；
- 技能区非首位展开时可拖拽上缘分隔条调高，排首位展开时隐藏分隔条；
- 展开与折叠有约 200ms 的高度过渡，相邻分区同步让位；拖动分隔条时关闭过渡以保持跟手；
- 折叠状态保存在本地 `sidebar-sections`，刷新后保持。

关键落点：`components/LeftSidebar.vue` 的 `SIDEBAR_SECTIONS`、`collapsedSections`、`sectionClass`、`sectionStyle`、`measureSectionHeights`、`showSkillsResize`。

## 系统提示词

「系统提示词」分区允许用户编辑一段长期指令，追加在默认系统提示末尾，随每次请求下发。

- 内容存在 `user_settings.settings.systemPrompt`，与技能共用同一份用户设置 JSON；读写前先拉取最新值，避免覆盖其他字段；
- 侧栏分区内点铅笔图标打开编辑表单，保存后以纯文本卡片展示，可再次点击编辑或清空后保存；
- 拼接格式见 `lib/agentPrompt.js` 的 `formatSystemPrompt`：非空时以「用户自定义系统提示词（优先遵守）」标注追加；
- 状态与动作在 `stores/agent.js`：`systemPrompt`、`systemPromptError`、`saveSystemPrompt`，登录初始化时随技能一起加载。

## 对话上下文面板

AI 视图右栏的上下文面板按真实请求快照展示参数、上下文构成、工具定义、原始消息与完整请求体。

- 面板头部的换行图标切换所有 JSON 源码块的自动换行，默认关闭：`codeWrap` 为真时给 `pre` 追加 `whitespace-pre-wrap break-words`，长行按面板宽度折行。
- 该偏好用 `persistedRef('ai-context-wrap', false)` 保存在本地，与面板宽度一样刷新后沿用。
- 源码块排版统一走 `style.css` 的 `.code-block` / `.code-block-flush`，开关只改空白处理，不改字号与最大高度。
- 面板内容按「请求参数 / 上下文构成 / 可用工具 / 原始消息 / 完整请求体」折叠栈排列：参数、上下文与请求体按内容定高，可用工具固定 192px，原始消息占满剩余高度；标题行可折叠，状态存本地 `ai-context-sections`。

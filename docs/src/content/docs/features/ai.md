---
title: "AI 能力"
---
# AI 能力

本页说明对话 Agent、技能、MCP、模型接入与上下文面板的当前实现。使用方法见 [AI 智能功能](../user/ai-features.md)。

## 对话会话列表与跨设备同步

AI 侧栏「对话」分区列出已发送过消息的会话；点「新建对话」创建的空会话只作为当前输入状态，不显示在列表中，发送第一条消息后才生成一条记录。

- 空会话不落盘（`stores/agent.js` 的 `persist` 只过滤有消息的会话写入 localStorage）。
- 连续点「新建对话」时，当前未动过的空会话（无消息、默认标题、无草稿、默认模式）会被复用，不会累积隐形空会话；会新建前顺手清理其它空会话（`newSession`）。
- 会话通过 `agent_sessions` 表（Supabase）跨设备同步：`lib/agentSessions.js` 读写远端，`stores/agent.js` 的 `mergeRemoteSessions` 按 `updatedAt` 新者覆盖合并、远端墓碑（`deleted_at`）优先删除本地会话，`syncSessions` 在进入 AI 视图时重新拉取一次。
- 会话删除与淘汰不直接删远端行，而是写入 `deletedAt` 墓碑，避免其他设备把旧会话又传回来。
- 图片本体仍只存本机 IndexedDB，远端 `messages` 只保留文字与图片元数据（请求快照与 `dataUrl` 不上传）。
- 关键落点：`components/LeftSidebar.vue` 的 `visibleSessions`（过滤 `messages.length > 0` 且未删除），以及同文件「对话会话：新建、切换、重命名、删除」模板。

## AI 侧栏分区栈

AI 入口的左侧栏按「对话 / MCP 服务 / 技能 / 工具 / 系统提示词」五段折叠栈排列，与任务、日程侧栏共用同一套折叠逻辑（机制见 [侧栏开合与窗口宽度](../dev/logic/layout-sidebar.md)）：

- 全部折叠时五行标题贴顶显示，下方留白；
- 只有一个分区展开时占满侧栏剩余高度；
- 多个分区展开时，按顺序第一个展开的分区占满剩余高度，其余分区使用统一的 192px 高度并各自滚动（空间不足时首个分区至少保留标题行）；
- 技能区非首位展开时可拖拽上缘分隔条调高，排首位展开时隐藏分隔条；
- 展开与折叠有约 200ms 的高度过渡，相邻分区同步让位；拖动分隔条时关闭过渡以保持跟手；
- 折叠状态保存在本地 `sidebar-sections`，刷新后保持。

关键落点：`components/LeftSidebar.vue` 的 `SIDEBAR_SECTIONS`、`collapsedSections`、`sectionClass`、`sectionStyle`、`measureSectionHeights`、`showSkillsResize`。

## 工具分组与懒加载

每次请求只直接下发「全局组」工具，其余「懒加载组」工具由模型通过 `list_tools`、`load_tools` 按需加载，减少工具定义占用的上下文。

- 分组：`lib/agentToolGroups.js`。默认全局组为 `list_todos`、`get_todo`、`create_todo`、`update_todo`、`complete_todo`、`list_schedules`、`ask_user`、`switch_mode` 与入口工具 `list_tools`、`load_tools`；其余内置工具与 MCP 工具默认懒加载。
- 入口工具在任何模式都保留，且不受手动分组影响，始终全局。
- 懒加载工具只在当前模式允许的范围内加载：只读模式只能加载只读工具。
- `list_tools` 返回当前可加载但尚未加载的工具名、中文名与用途；`load_tools` 按名称加载，加载后本轮后续请求即可调用，下一轮重新按全局组 + 入口工具下发。
- 用户可在 AI 侧栏「工具」分区逐个工具切换「全局 / 懒加载」，右上角按钮一键恢复默认；覆盖项存 `user_settings.settings.toolGroups`，与默认分组相同的选择不写入。
- 状态与动作：`stores/agent.js` 的 `toolGroups`、`setToolGroup`、`resetToolGroups`，初始化时随技能与系统提示词一起加载。

## 系统提示词

「系统提示词」分区分为两个区域：

1. **角色定义**（区域一）：内置角色定义（「你是 TodoHeap 的任务管理 Agent…」），可编辑替换，留空或恢复默认回到内置文本；存 `user_settings.settings.systemPrompt`，为空或与 `DEFAULT_ROLE_PROMPT` 一致时不写该字段。
2. **自定义提示词**（区域二，日常主要编辑区）：用户自己的长期指令，追加在系统提示末尾（以「用户自定义系统提示词（优先遵守）」标注）；存 `user_settings.settings.customPrompt`，为空时不写该字段。

- 默认角色文本为 `lib/agentPrompt.js` 的 `DEFAULT_ROLE_PROMPT`；拼接与归一化在 `normalizeSystemPrompt`、`resolveRolePrompt`、`normalizeCustomPrompt`、`formatCustomPrompt`；
- 两个区域各自独立编辑保存，互不覆盖；与技能共用同一份用户设置 JSON，读写前先拉取最新值避免覆盖其他字段；
- 状态与动作在 `stores/agent.js`：`systemPrompt`、`customPrompt`、`systemPromptError`、`saveSystemPrompt`、`saveCustomPrompt`，登录初始化时随技能一起加载；
- Agent 工具 `update_system_prompt` 可分别传 `prompt`（角色定义，空串恢复默认）与 `custom_prompt`（自定义提示词，空串清空），属于 `CONFIRM_TOOLS`，需用户确认后才执行；`list_app_settings` 同时返回 `systemPrompt` 与 `customPrompt`；该工具只在全能模式可用。

## 对话上下文面板

AI 视图右栏的上下文面板按真实请求快照展示参数、上下文构成、工具定义、原始消息与完整请求体。

- 面板头部的换行图标切换所有 JSON 源码块的自动换行，默认关闭：`codeWrap` 为真时给 `pre` 追加 `whitespace-pre-wrap break-words`，长行按面板宽度折行。
- 该偏好用 `persistedRef('ai-context-wrap', false)` 保存在本地，与面板宽度一样刷新后沿用。
- 源码块排版统一走 `style.css` 的 `.code-block` / `.code-block-flush`，开关只改空白处理，不改字号与最大高度。
- 面板内容按「请求参数 / 上下文构成 / 可用工具 / 原始消息 / 完整请求体」折叠栈排列：参数、上下文与请求体按内容定高，可用工具固定 192px，原始消息占满剩余高度；标题行可折叠，状态存本地 `ai-context-sections`。

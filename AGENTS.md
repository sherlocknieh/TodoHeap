# 全局规则

项目 AGENTS.md 是必须遵守的规则，随对话迭代。改 `[询问]` / `[待定]` 前先弹框确认，再按答复把标记改写为 `[必须]` / `[跳过]` 或具体内容。

## 项目基本认知

TodoHeap 任务堆：用 AI Agent 管理任务清单与日程的在线 WEB 应用。详见 [README](./README.md)。

- [前端](./frontend/) | Vue 3
- [后端](./supabase/) | Supabase
- [文档](./docs/) | Astro Starlight

```bash
nub run dev            # 前端 + 文档开发服务器
nub run check:keywords # 校验关键词索引锚点是否仍存在
nub run db:push        # 推送迁移到远程（读 .env.local，自带 --yes --remote）
npx supabase login     # 登录 Supabase
```

环境与全部命令见 [setup](./docs/src/content/docs/dev/setup.md)、[代码地图](./docs/src/content/docs/dev/code-map.md)。

## 开发流程

1. 用户提需求；只发截图无描述时，弹框协助补充。
2. 按[定位流程](#定位流程文档优先)先查文档、再查代码，方案开头写「已查阅: <文档>; 结论: …」。
3. [询问]用户确认或补充方案。
4. 实现，遵守[实现约定](#实现约定)。
5. [询问]Agent 自动检验，用户再手动检验。
6. [询问]更新文档：机制与根因进 `logic/`，新需求进 `features/`。
7. [询问]自动提交，见[自动提交](#自动提交)。

## 定位流程（文档优先）

先文档后代码，复用已有结论。

0. 会话首条工具调用先读本文件。
1. 取 1–3 个关键词，到[关键词索引](docs/src/content/docs/dev/keyword-index.md)搜索。
2. 命中则读指向的 logic/features 文档；未命中先读[逻辑文档索引](docs/src/content/docs/dev/logic/index.md)与[代码地图](docs/src/content/docs/dev/code-map.md)。
3. 回复先写「已查阅: <文档>; 结论: …」；文档已覆盖的不再读代码，只在缺细节、与代码不符或需行号时打开源码。
4. 文档缺失或过期时，按[记忆落点](#记忆落点自动执行不需要用户提醒)在同一任务内补齐并登记索引。
5. 改动核心机制时，在代码注释写明对应文档路径。

自检：结论全部来自重读代码、未引用任何文档，视为流程未执行。

## 实现约定

### 注释约定

- UI 按用户原话命名控件并就近注释，如 `<!-- 「底部操作提示」：键盘快捷键与长按说明 -->`；函数/类/组件顶部写明作用、依赖与调用方。
- 流程/机制每步上方一句目的描述；只写现状，不写变更史。

### 调试约定

不要自行启动浏览器调试；启动浏览器或对已共享页面做操作前先问用户，简单视觉变化由用户自查。

## 记忆落点（自动执行，不需要用户提醒）

| 发生了什么 | 写到哪里 |
| --- | --- |
| 用户用现象描述界面 | `keyword-index.md`：说法 → 文件 + 锚点 |
| 新需求 | `features/`：日期 / 需求 / 实现要点与文件 |
| 机制与根因 | `logic/`：受影响的机制、根因与修正后的现状逻辑 |
| 目录、命令、数据模型变化 | 本文件与[代码地图](docs/src/content/docs/dev/code-map.md) |

只记现状（改写原条目，功能删减即删）；同一对象的新说法并入同一条「用户可能说」，用 ` / ` 分隔；缺陷结论留 `logic/`，新篇目在该目录 `index.md` 登记。

## 自动提交

改完代码总是自动提交（含单处细节改动）。仓库有发布脚本时走发布脚本，不先单独 `git commit`；发现会话外改动先弹框问用户，选项须含「直接提交」。

## 文档导航

入口见 [开发指南](docs/src/content/docs/dev/index.md)；高频：[关键词索引](docs/src/content/docs/dev/keyword-index.md)、[代码地图](docs/src/content/docs/dev/code-map.md)、[逻辑文档](docs/src/content/docs/dev/logic/index.md)。

## 其它约定

- 数据库本地验证用 PGlite。
- 设计取舍与 UI 取舍按 `coding-rules` 技能执行，注释按 `comment-rules` 技能执行（项目内已安装，见 `.agents/skills/`）。

## 自动记录

- 每轮改动完成后，询问是否把获得的新信息、新状态写入文档。

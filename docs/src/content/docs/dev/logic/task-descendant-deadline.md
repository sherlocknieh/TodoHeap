---
title: "父行的后代最近截止"
---
# 父行的后代最近截止

任务表父任务行上的淡化胶囊：让收起的子树也能在父行上暴露最近的截止时间，并从这里直接跳到那条任务。功能行为见[任务与层级](../../features/tasks.md)。

## 挑选口径

- 只看渲染子树里未完成（`completed_at` 为空）且有截止时间的后代；已完成的后代本身跳过，但其下未完成的孙任务继续参与。
- 取截止时间的时间戳最小者，逾期同样参与（越早越急）；非法日期忽略。没有符合条件时返回 `null`，父行不渲染胶囊。
- 计算在 `TodoListItem.vue` 的 `visibleRows` 里做：每行对整棵渲染子树调用 `utils/taskGraph.js` 的 `findNearestIncompleteDeadline`。它直接走 `children`，被折叠的分支无需先展开，也不依赖列表当前的可见行。
- 回边行（`_isRef`）使用它复制出的子树，返回的 `id` 是引用路径 ID；胶囊因此指向当前这次展开里的副本。

## 展示

- 复用任务行截止胶囊的 `.chip` 与 `deadlineChipClass`，另加 `opacity-60`、悬停 `opacity-100`；父任务自己也有截止时两个胶囊并排显示。
- 文案用 `formatDeadlineLabel`，与普通胶囊一致；行内编辑态隐藏。

## 点击跳转

- 从目标行沿 `flatList` 的 `parent_id` 向上走到被点击行，收集这一路的节点；对被点击行和整条链调用 `setTaskCollapsed(id, false)`，让目标行重新渲染。
- 用 `selectableIdOf` 选中目标（回边副本落回真实任务 ID，与行内其它写操作一致），由上层打开详情右栏。
- `nextTick` 后在组件根 `ul` 内按 `data-task-id` 找到目标行，`scrollIntoView({ block: 'center', behavior: 'smooth' })` 滚到可视区中部；滚动由列表的 `overflow-auto` 容器承担，页面本身不滚动。

## 边界

- 日期筛选会把树拍平成无层级的叶子行（`children` 置空），因此没有父行，也就不会出现该胶囊；叶子筛选只保留没有未完成子任务的任务，同样不会命中。
- 目标行不会被祖先的完成状态藏住：列表只隐藏已完成行本身，未完成子任务照常渲染，展开链也照常生效。

## 验证

- `frontend`: `npx vitest run src/utils/taskGraph.test.js`。
- 手动：在 `/TodoHeap/app/#/list` 收起含未完成子任务的父级，父行应出现淡化胶囊；点击后祖先展开、该任务被选中并在右栏打开、列表滚到该行。

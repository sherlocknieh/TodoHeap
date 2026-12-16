---
title: "移动端视口与底部安全区"
---
# 移动端视口与底部安全区

手机浏览器会随地址栏与底部工具栏收放改变可视高度，刘海屏与手势条还会占用底部安全区。应用整体高度与贴底区域按动态视口和安全区计算，避免底栏与待办底栏被浏览器界面遮挡。

## 视口高度

- `frontend/index.html` 的 viewport 带 `viewport-fit=cover`，让安全区变量在刘海屏与手势条设备上生效。
- `frontend/src/style.css` 让 `html`、`body`、`#app` 先写 `height: 100%` 兜底，再用 `height: 100dvh` 跟随动态视口高度；`100dvh` 取当前浏览器工具栏显隐后的实际可视高度，不再按较大的 `100vh` 撑出屏幕。
- `frontend/src/pages/Todo.vue` 工作区外壳根容器用 `h-full flex flex-col overflow-hidden` 承接 `#app` 高度；中栏 `flex-1 min-h-0`，底栏 `shrink-0`，保证主内容滚动而底栏始终留在可视区域内。

## 底部安全区与整屏页面

- 工作区底栏 `footer` 高度为 `calc(2rem + env(safe-area-inset-bottom, 0px))`，底部内边距为 `env(safe-area-inset-bottom, 0px)`：内容行保持原有 32px，手势条占用的高度由底部内边距补上。
- 操作反馈轻提示固定在底栏上方，`bottom` 为 `calc(6rem + env(safe-area-inset-bottom, 0px))`，避开底栏与安全区。
- 其他整屏页面（登录、重置密码、404、设置整页）使用 `min-h-dvh`，与工作区外壳共享同一动态视口口径。

## 验证

1. 手机浏览器中打开应用，地址栏显示与收起时底栏、列表页「待办底栏」都完整可见，不被浏览器工具栏盖住；
2. 刘海屏/手势条设备上，底栏内容位于手势条上方，底部留出安全区内边距；
3. 触发删除等轻提示时，提示位于底栏上方且不与手势条重叠；
4. 旋转或缩放浏览器工具栏后布局随可视高度变化，主内容区仍可滚动。

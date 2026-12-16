<template>
  <!-- 自研思维导图：SVG 渲染，支持滚轮缩放、拖拽平移与键盘增删改 -->
  <div ref="container" tabindex="0"
    class="mindmap-canvas relative w-full h-full overflow-hidden outline-none select-none"
    :class="[panning || dragState.active ? 'cursor-grabbing' : marquee.active ? 'cursor-crosshair' : 'cursor-grab', dotGrid && 'mindmap-dots']"
    :style="dotGrid ? dotGridStyle : undefined"
    @wheel.prevent="onWheel" @gesturestart.prevent="onGestureStart" @gesturechange.prevent="onGestureChange"
    @gestureend.prevent="onGestureEnd" @pointerdown.capture="onCanvasPointerDownCapture"
    @pointermove.capture="onPinchPointerMove" @pointerup.capture="onPinchPointerEnd"
    @pointercancel.capture="onPinchPointerEnd" @pointerdown="onPointerDown" @pointermove="onPointerMove"
    @pointerup="endPan" @pointercancel="endPan" @pointerleave="onCanvasLeave"
    @click.capture="onCanvasClickCapture" @click.stop="onCanvasClick" @keydown="onKeydown" @paste="onPaste">
    <svg class="block w-full h-full touch-none" :viewBox="`0 0 ${size.width} ${size.height}`">
      <defs>
        <!-- 箭头继承连线颜色；userSpaceOnUse 让箭头尺寸不随线宽变化 -->
        <marker id="mm-arrow" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="8" markerHeight="8"
          markerUnits="userSpaceOnUse" orient="auto-start-reverse">
          <path d="M1 2.6 L9 5 L1 7.4z" fill="context-stroke" />
        </marker>
      </defs>

      <!-- 坐标网格：铺在内容下层，线条与刻度按当前视口换算，跟随平移与缩放但线宽、字号不变 -->
      <g v-if="coordinateGrid" class="pointer-events-none select-none">
        <line v-for="(line, index) in gridLayer.minorLines" :key="`minor-${index}`" :x1="line.x1" :y1="line.y1"
          :x2="line.x2" :y2="line.y2" stroke-width="1" class="mindmap-grid-minor" />
        <line v-for="(line, index) in gridLayer.majorLines" :key="`major-${index}`" :x1="line.x1" :y1="line.y1"
          :x2="line.x2" :y2="line.y2" stroke-width="1" class="mindmap-grid-major" />
        <line v-if="gridLayer.xAxis" x1="0" :y1="gridLayer.xAxis.y" :x2="size.width" :y2="gridLayer.xAxis.y"
          stroke-width="1.4" class="mindmap-grid-axis" />
        <line v-if="gridLayer.yAxis" :x1="gridLayer.yAxis.x" y1="0" :x2="gridLayer.yAxis.x" :y2="size.height"
          stroke-width="1.4" class="mindmap-grid-axis" />
        <line v-for="(tick, index) in gridLayer.ticks" :key="`tick-${index}`" :x1="tick.x1" :y1="tick.y1"
          :x2="tick.x2" :y2="tick.y2" stroke-width="1.2" class="mindmap-grid-axis" />
        <text v-for="(label, index) in gridLayer.labels" :key="`label-${index}`" :x="label.x" :y="label.y"
          :text-anchor="label.anchor" :dominant-baseline="label.anchor === 'end' ? 'middle' : 'auto'"
          class="mindmap-grid-label">{{ label.text }}</text>
      </g>

      <g :transform="`translate(${view.x} ${view.y}) scale(${view.scale})`">
        <!-- 连线铺在节点下层，节点框与折叠/展开按钮压住线头；选中节点的祖先链用强调色 -->
        <path v-for="edge in baseEdges" :key="edge.key" :d="edge.d" fill="none" stroke-linecap="round"
          :class="highlightedEdges.has(edge.key)
            ? 'stroke-accent-500 dark:stroke-accent-400'
            : 'stroke-neutral-300 dark:stroke-neutral-600'"
          :stroke-width="highlightedEdges.has(edge.key) ? 1.8 : 1.2"
          marker-end="url(#mm-arrow)" />

        <!-- 选中连线：与普通连线同层，避免盖住节点外侧的折叠/展开按钮；中点删除按钮在上层单独绘制 -->
        <path v-if="selectedEdge" :d="selectedEdge.d" fill="none" stroke-linecap="round"
          class="pointer-events-none stroke-accent-600 dark:stroke-accent-400" stroke-width="2.4"
          marker-end="url(#mm-arrow)" />

        <!-- 连线热区：透明加宽描边，便于点中细线；data-mm-edge 供滚轮判断是否缩放 -->
        <path v-for="edge in layout.edges" :key="`hit-${edge.key}`" :d="edge.d" fill="none"
          stroke="transparent" stroke-width="14" stroke-linecap="round" :data-mm-edge="edge.key"
          :class="edge.deletable ? 'cursor-pointer' : 'cursor-default'"
          @pointerdown.stop @click.stop="selectEdge(edge)" />

        <!-- 拉线预览：只在从折叠/加号按钮建链接时画；曲线规则与正式连线一致，拖动期间用强调色 -->
        <path v-if="dragState.active && dragState.preview" :d="dragState.preview" fill="none"
          class="stroke-accent-600 dark:stroke-accent-400" stroke-width="2.4"
          stroke-linecap="round" marker-end="url(#mm-arrow)" />

        <!-- 节点 -->
        <g v-for="node in renderNodes" :key="node.renderKey || node.id" :transform="`translate(${node.x} ${node.y})`"
          :opacity="nodeOpacity(node)" :data-mm-node="node.id"
          class="group cursor-pointer"
          @pointerdown.stop="onNodePointerDown($event, node)" @dblclick.stop="startEdit(node)"
          @pointerenter="onNodePointerEnter(node)" @pointerleave="onNodePointerLeave()"
          @contextmenu.stop="openNodeMenuAt(node, $event)"
          @click.stop="selectNode(node, $event)">
          <!-- 悬停与选中用同一个绿色、同样粗细，只靠透明度分强弱：悬停是半透明绿框，选中是实绿框加淡底 -->
          <rect :width="nodeWidth" :height="node.height" rx="8"
            :fill-opacity="node.isRoot ? 0.9 : 0.72"
            class="transition-colors" :class="[
              isDropInside(node)
                ? 'stroke-2 stroke-accent-600 dark:stroke-accent-400'
                : node.selected
                  ? 'stroke-2 stroke-accent-600 dark:stroke-accent-400'
                  : 'stroke-1 stroke-neutral-200 group-hover:stroke-2 group-hover:stroke-accent-600/45 dark:stroke-neutral-700 dark:group-hover:stroke-accent-400/45',
              node.isRoot
                ? 'fill-accent-700 dark:fill-accent-500'
                : isDropInside(node)
                  ? 'fill-accent-100 dark:fill-accent-500/25'
                  : node.selected
                    ? 'fill-accent-50 dark:fill-neutral-800'
                    : 'fill-white dark:fill-neutral-900'
            ]" />
          <!-- 勾选框：点击切换完成状态，与列表视图的两态复选一致；
               未完成时描边按紧急度着色（红=三天内/刚过期、橙=一周内、黄=一个月内），
               远处未来、过期超过一个月或无截止沿用中性灰，已完成仍是绿色实心 -->
          <g v-if="node.hasCheckbox" :transform="`translate(${paddingX} ${paddingTop + fontSize - 1})`"
            @pointerdown.stop @click.stop="toggleDone(node)">
            <rect :width="checkboxSize" :height="checkboxSize" :y="-checkboxSize + 3" rx="3.5"
              stroke-width="1.2" class="cursor-pointer transition-colors" :class="node.completed_at
                ? 'fill-accent-600 stroke-accent-600 dark:fill-accent-500 dark:stroke-accent-500'
                : node.urgency
                  ? `${URGENCY_CHECK_CLASS[node.urgency]} fill-white dark:fill-neutral-900`
                  : 'fill-white stroke-neutral-300 hover:stroke-accent-500 dark:fill-neutral-900 dark:stroke-neutral-600 dark:hover:stroke-accent-400'" />
            <path v-if="node.completed_at" :d="`M3.2 ${-checkboxSize + 9.8} L5.8 ${-checkboxSize + 12.6} L10.8 ${-checkboxSize + 7.4}`"
              fill="none" class="pointer-events-none stroke-white" stroke-width="1.5" stroke-linecap="round"
              stroke-linejoin="round" />
            <title>{{ node.completed_at ? '标记为未完成' : '标记为已完成' }}</title>
          </g>
          <!-- 节点文字：常驻输入框承载，平时只读，双击后原地编辑。
               高度与节点框同步取内容行数，编辑时随输入增长，不靠内部滚动 -->
          <foreignObject :x="node.textX" :y="paddingTop + 1" :width="node.textWidth"
            :height="node.lines.length * lineHeight">
            <textarea :ref="(el) => setEditInput(el, node)"
              :value="editingId === Number(node.id) ? editingText : node.lines.join('\n')"
              :readonly="editingId !== Number(node.id)"
              :tabindex="editingId === Number(node.id) ? 0 : -1"
              spellcheck="false" :style="editTextStyle(node)"
              class="block h-full w-full resize-none overflow-hidden border-0 bg-transparent p-0 font-medium outline-none"
              :class="[
                node.isRoot
                  ? 'text-white'
                  : editingId === Number(node.id)
                    ? 'text-neutral-800 dark:text-neutral-100'
                    : node.completed_at
                      ? 'text-neutral-400 line-through group-hover:text-neutral-800 dark:text-neutral-500 dark:group-hover:text-neutral-100'
                      : 'text-neutral-800 dark:text-neutral-100',
                editingId === Number(node.id) ? 'pointer-events-auto' : 'pointer-events-none'
              ]"
              @input="onEditInput($event)"
              @pointerdown.stop @click.stop @dblclick.stop @dragstart.prevent
              @keydown.stop="onEditKeydown" @blur="commitEdit" />
          </foreignObject>
          <!-- 根节点副标题：说明这张图代表什么，与参考图的「作品集导航」同位 -->
          <text v-if="node.subtitle" :x="node.textX"
            :y="paddingTop + node.lines.length * lineHeight + 12" class="text-[11px]"
            :class="node.isRoot ? 'fill-white/70' : 'fill-neutral-500 dark:fill-neutral-400'">
            {{ node.subtitle }}
          </text>
          <!-- 「截止胶囊」：与任务行同款 chip，贴在三点按钮左侧；点开日期面板，悬停露出 × 直接清除 -->
          <foreignObject v-if="node.deadlineLabel" :x="node.deadlineX"
            :y="(node.height - chipHeight) / 2" :width="node.deadlineWidth" :height="chipHeight"
            class="overflow-visible" @pointerdown.stop @click.stop @dblclick.stop>
            <div xmlns="http://www.w3.org/1999/xhtml"
              class="flex h-full items-center justify-end">
              <DateTimePicker :model-value="toDateTimeLocalValue(node.deadline)" quick-dates trigger-clear
                @confirm="applyNodeDeadline(node, $event)">
                <template #trigger="{ open, toggle }">
                  <button type="button"
                    class="chip gap-[3px] font-medium text-[10px] leading-[14px]"
                    :class="deadlineChipClass(node.deadline)" :aria-expanded="open"
                    :title="`修改截止时间（${formatDeadlineLabel(node.deadline)}）`" @click.stop="toggle">
                    <AppIcon name="clock" :size="9" class="transition-opacity group-hover/picker:opacity-0 group-has-[:focus-visible]/picker:opacity-0" />{{ formatDeadlineLabel(node.deadline) }}
                  </button>
                </template>
              </DateTimePicker>
            </div>
          </foreignObject>
          <!-- 「设置截止时间」：没有截止时在胶囊原位显示日历图标按钮，与任务行一致、常驻可点 -->
          <foreignObject v-if="node.showCalendar" :x="node.deadlineX"
            :y="(node.height - chipHeight) / 2" :width="node.deadlineWidth" :height="chipHeight"
            class="overflow-visible" @pointerdown.stop @click.stop @dblclick.stop>
            <div xmlns="http://www.w3.org/1999/xhtml"
              class="flex h-full items-center justify-end">
              <DateTimePicker :model-value="''" quick-dates @confirm="applyNodeDeadline(node, $event)">
                <template #trigger="{ open, toggle }">
                  <button type="button"
                    class="grid h-5 w-5 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-accent-50 hover:text-accent-800 dark:text-neutral-500 dark:hover:bg-accent-500/10 dark:hover:text-accent-200"
                    title="设置截止时间" aria-label="设置截止时间" :aria-expanded="open" @click.stop="toggle">
                    <AppIcon name="calendar" :size="12" />
                  </button>
                </template>
              </DateTimePicker>
            </div>
          </foreignObject>

          <!-- 出边按钮：有子任务时是折叠开关（折叠显计数、展开显减号）；
               叶子节点悬停或选中时显示加号，离开后短暂保留，指针移向按钮时不会消失。
               单击折叠/新建子任务，拖到别的节点上则把那个任务挂成当前节点的子任务 -->
          <g v-if="node.childCount > 0 || (node.selected && !node.isRoot) || isLeafHovered(node)"
            :transform="`translate(${node.controlX} ${node.controlY})`"
            @pointerenter="holdLeafControl(node)" @pointerleave="releaseLeafControl()"
            @pointerdown.stop="onTogglePointerDown($event, node)" @click.stop="onToggleClick(node)">
            <!-- 透明热区：命中范围略大于可见圆，指针稍偏也能点到，又不至于抢走节点边缘的点击 -->
            <!-- 按钮挂在节点外侧的画布上，配色统一按画布底走，根节点也不跟着节点底色变化 -->
            <circle :r="toggleRadius + 3" class="cursor-pointer fill-transparent" />
            <!-- 折叠开关走中性灰；叶子节点是新建子任务入口，绿色实心圆 + 白加号，跟折叠开关区分 -->
            <circle :r="toggleRadius" stroke-width="1" class="cursor-pointer transition-colors"
              :class="node.childCount > 0
                ? 'fill-white stroke-neutral-300 hover:fill-neutral-50 dark:fill-neutral-900 dark:stroke-neutral-600 dark:hover:fill-neutral-800'
                : 'stroke-none fill-accent-700 hover:fill-accent-800 dark:fill-accent-500 dark:hover:fill-accent-600'" />
            <template v-if="node.childCount > 0">
              <text v-if="node.collapsed" y="0" text-anchor="middle" dominant-baseline="central"
                class="pointer-events-none text-[10px] tabular-nums fill-neutral-500 dark:fill-neutral-400">{{ node.childCount }}</text>
              <path v-else d="M-3 0 H3" fill="none" stroke-width="1.3" stroke-linecap="round"
                class="pointer-events-none stroke-neutral-500 dark:stroke-neutral-300" />
              <title>{{ node.collapsed ? `展开此节点的 ${node.childCount} 条子链接` : `折叠此节点的 ${node.childCount} 条子链接` }}</title>
            </template>
            <template v-else>
              <path d="M-3 0 H3 M0 -3 V3" fill="none" stroke-width="1.3" stroke-linecap="round"
                class="pointer-events-none stroke-white" />
              <title>新建子任务，或拖到其它节点建立链接</title>
            </template>
          </g>

          <!-- 节点更多操作按钮：竖三点常驻在节点右侧（根节点没有），悬停只把图标加深、菜单打开时转绿；
               透明热区承担点击与悬停判定 -->
          <g v-if="!node.isRoot"
            data-mm-more-trigger
            :transform="`translate(${nodeWidth - paddingX - moreSize / 2} ${node.height / 2})`"
            class="cursor-pointer transition-colors"
            :class="menuNodeId === String(node.id)
              ? 'text-accent-600 dark:text-accent-400'
              : 'text-neutral-400 hover:text-neutral-800 dark:text-neutral-500 dark:hover:text-neutral-200'"
            @pointerdown.stop @click.stop="toggleNodeMenu(node)">
            <circle r="9" class="fill-transparent" />
            <g transform="translate(-6 -6)" class="pointer-events-none">
              <AppIcon name="moreVertical" :size="12" />
            </g>
            <title>更多操作</title>
          </g>
        </g>

        <!-- 选中连线：在连线中点显示删除按钮，置于节点之上以免被遮挡；根任务的边不可删，只高亮 -->
        <g v-if="selectedEdge?.deletable && selectedEdge.midpoint"
          :transform="`translate(${selectedEdge.midpoint.x} ${selectedEdge.midpoint.y})`"
          @pointerdown.stop @click.stop="onUnlinkClick">
          <circle r="12" class="cursor-pointer fill-transparent stroke-transparent" />
          <circle r="6" class="cursor-pointer transition-colors" stroke-width="1.1" :class="confirmUnlink
            ? 'fill-danger-600 stroke-danger-600 dark:fill-danger-500 dark:stroke-danger-500'
            : 'fill-white stroke-accent-600 hover:fill-accent-50 dark:fill-neutral-900 dark:stroke-accent-400 dark:hover:fill-neutral-800'">
            <title>{{ confirmUnlink ? '再次点击删除连接线' : '删除连接线' }}</title>
          </circle>
          <path d="M-1.8 -1.8 L1.8 1.8 M1.8 -1.8 L-1.8 1.8" fill="none"
            class="pointer-events-none" stroke-width="1.3" stroke-linecap="round"
            :class="confirmUnlink ? 'stroke-white' : 'stroke-accent-600 dark:stroke-accent-400'" />
        </g>

        <!-- 落点空位底：虚节点的浅底，画在影子下层，让兄弟让出的位置看得出来 -->
        <g v-if="dropPlaceholderNode"
          :transform="`translate(${dropPlaceholderNode.x} ${dropPlaceholderNode.y})`"
          class="pointer-events-none">
          <rect :width="nodeWidth" :height="dropPlaceholderNode.height" rx="6"
            class="fill-accent-100/80 dark:fill-accent-500/20" />
        </g>

        <!-- 拖拽影子：实节点卡片跟着指针走，抓取点与原件保持同一相对位置，原位置的节点淡出；
             空隙命中父节点时，槽位另画虚线虚节点与虚线链接作为插入位置预览 -->
        <g v-if="dragState.shadow" :transform="`translate(${dragState.shadow.x} ${dragState.shadow.y})`"
          class="pointer-events-none">
          <rect :width="nodeWidth" :height="dragState.shadow.node.height" rx="8" fill-opacity="0.97"
            stroke-width="1.2"
            class="fill-white stroke-accent-500/70 dark:fill-neutral-900 dark:stroke-accent-400/70" />
          <text v-for="(line, index) in dragState.shadow.node.lines" :key="index"
            :x="dragState.shadow.node.textX" :y="paddingTop + fontSize + index * lineHeight"
            :style="textStyle" class="fill-neutral-800 font-medium dark:fill-neutral-100">{{ line }}</text>
        </g>

        <!-- 落点虚线轮廓：画在实节点影子之上，重合时也能看清插入位置的边框 -->
        <g v-if="dropPlaceholderNode"
          :transform="`translate(${dropPlaceholderNode.x} ${dropPlaceholderNode.y})`"
          class="pointer-events-none">
          <rect :width="nodeWidth" :height="dropPlaceholderNode.height" rx="6" fill="none"
            stroke-width="1.4" stroke-dasharray="6 4"
            class="stroke-accent-500 dark:stroke-accent-400" />
        </g>

        <!-- [拖到子节点之间]：空隙命中父节点时，从父节点到虚节点的虚线，预览插入后的链接线 -->
        <path v-if="dropPreviewLink" :d="dropPreviewLink" fill="none"
          class="stroke-accent-600 dark:stroke-accent-400" stroke-width="1.8" stroke-dasharray="6 4"
          stroke-linecap="round" marker-end="url(#mm-arrow)" />
      </g>
    </svg>

    <!-- Ctrl/⌘ 框选：矩形只做视觉提示，命中在松手时计算 -->
    <div v-if="marquee.active" aria-hidden="true"
      class="pointer-events-none absolute z-[5] rounded-sm border border-accent-500/80 bg-accent-500/10 dark:border-accent-400/80 dark:bg-accent-400/10"
      :style="marqueeStyle"></div>

    <!-- 节点更多操作菜单：点三点按钮时贴在按钮下方，右键时从指针处展开，都按屏幕位置定位并随缩放平移跟随；
         菜单内点击不再冒泡到画布，避免刚打开就被当成点空白取消 -->
    <div v-if="menuNode" data-mm-more-menu
      class="absolute z-20 panel cursor-default py-1 shadow-lg overflow-hidden"
      :style="{ left: `${menuPosition.left}px`, top: `${menuPosition.top}px`, width: `${menuWidth}px` }"
      @pointerdown.stop @click.stop @contextmenu.prevent>
      <button v-for="item in menuItems" :key="item.key" type="button"
        class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm transition-colors"
        :class="item.danger
          ? 'text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40'
          : 'text-neutral-700 hover:bg-accent-50 dark:text-neutral-300 dark:hover:bg-accent-500/10'"
        @click="runMenuAction(item.key)">
        <AppIcon :name="item.icon" :size="13" />
        <span class="flex-1">{{ item.label }}</span>
        <span class="text-[10px] text-neutral-400 dark:text-neutral-500">{{ item.hint }}</span>
      </button>
    </div>

    <!-- 「菜单设置日期」：节点菜单里的「设置日期」复用同一枚日期面板，锚点落在菜单原位置，
         触发器是 0 尺寸占位，面板即从菜单处展开 -->
    <div v-if="dateAnchor" class="absolute z-30"
      :style="{ left: `${dateAnchor.left}px`, top: `${dateAnchor.top}px` }"
      @pointerdown.stop @click.stop>
      <DateTimePicker ref="datePickerRef" :model-value="dateValue" quick-dates @confirm="applyMenuDate">
        <template #trigger><span class="block h-0 w-0"></span></template>
      </DateTimePicker>
    </div>

    <!-- 「缩放控件/百分比」：画布右上角的 − | 100% | + 分段胶囊，百分比实时读 view.scale，点数字回到 100%；
         右栏浮起时同样按面板宽度左移避让 -->
    <div class="absolute top-3 right-3 z-10 flex items-center" :style="controlsStyle"
      data-mm-view-controls @pointerdown.stop>
      <div
        class="flex items-stretch overflow-hidden rounded border border-hairline bg-white text-neutral-500 dark:border-hairline-dark dark:bg-neutral-900 dark:text-neutral-400">
        <button type="button" title="缩小" aria-label="缩小"
          class="flex items-center px-2 transition-colors hover:bg-neutral-50 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          @click.stop="zoomOut">
          <AppIcon name="minus" :size="14" />
        </button>
        <button type="button" title="重置为 100%" aria-label="重置为 100%"
          class="flex min-w-[3.25rem] items-center justify-center border-x border-hairline px-2 py-1.5 text-xs tabular-nums transition-colors hover:bg-neutral-50 hover:text-neutral-900 dark:border-hairline-dark dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          @click.stop="resetZoom">
          {{ zoomPercent }}%
        </button>
        <button type="button" title="放大" aria-label="放大"
          class="flex items-center px-2 transition-colors hover:bg-neutral-50 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          @click.stop="zoomIn">
          <AppIcon name="plus" :size="14" />
        </button>
      </div>
    </div>

    <!-- 视图控件：布局方向切换、适应视图与操作提示，提示收进按钮浮层以免遮挡画布；
         右栏浮起时按面板宽度左移，避免盖住按钮 -->
    <div class="absolute bottom-3 right-3 z-10 flex items-center gap-1" :style="controlsStyle" data-mm-view-controls
      @pointerdown.stop @keydown.stop @keydown.escape.stop="helpOpen = false">
      <button
        class="bg-white dark:bg-neutral-900 border border-hairline dark:border-hairline-dark rounded p-1.5 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
        :title="allExpanded ? '收起全部' : '展开全部'" @click.stop="toggleAllCollapse">
        <AppIcon :name="allExpanded ? 'collapseArrows' : 'expandArrows'" :size="14" />
      </button>
      <button
        class="bg-white dark:bg-neutral-900 border border-hairline dark:border-hairline-dark rounded p-1.5 text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
        :title="`布局方向：${currentDirection.label}（点击切换）`" @click.stop="cycleDirection">
        <AppIcon :name="currentDirection.icon" :size="14" />
      </button>
      <button
        class="rounded border border-hairline bg-white p-1.5 text-neutral-500 transition-colors hover:bg-neutral-50 hover:text-neutral-900 dark:border-hairline-dark dark:bg-neutral-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
        :title="`布局模式：${currentLayoutMode.label}（点击切换）`" @click.stop="cycleLayoutMode">
        <AppIcon :name="currentLayoutMode.icon" :size="14" />
      </button>
      <button type="button"
        class="flex rounded border p-1.5 transition-colors"
        :class="viewMode === 'root'
          ? 'bg-accent-50 border-accent-300 text-accent-800 dark:bg-accent-500/15 dark:border-accent-500/40 dark:text-accent-200'
          : 'bg-white dark:bg-neutral-900 border-hairline dark:border-hairline-dark text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800'"
        :title="viewMode === 'fit' ? '切换到聚焦根节点' : '切换到全景视图'"
        :aria-label="viewMode === 'fit' ? '切换到聚焦根节点' : '切换到全景视图'"
        @click.stop="toggleViewMode">
        <AppIcon name="target" :size="14" />
      </button>
      <!-- 「底纹按钮」：点阵与坐标网格互斥，合并成一个按钮循环 点阵 → 坐标网格 → 关闭 -->
      <button type="button" :aria-label="backgroundLabel" :title="backgroundLabel"
        class="flex rounded border p-1.5 transition-colors"
        :class="dotGrid || coordinateGrid
          ? 'bg-accent-50 border-accent-300 text-accent-800 dark:bg-accent-500/15 dark:border-accent-500/40 dark:text-accent-200'
          : 'bg-white dark:bg-neutral-900 border-hairline dark:border-hairline-dark text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800'"
        @click.stop="cycleBackground">
        <AppIcon :name="coordinateGrid ? 'axes' : 'grid'" :size="14" />
      </button>
      <div ref="helpRef" class="relative">
        <button type="button" :aria-expanded="helpOpen" :aria-label="helpOpen ? '收起操作提示' : '操作提示'"
          :title="helpOpen ? '收起操作提示' : '操作提示'"
          class="flex rounded border p-1.5 transition-colors"
          :class="helpOpen
            ? 'bg-accent-50 border-accent-300 text-accent-800 dark:bg-accent-500/15 dark:border-accent-500/40 dark:text-accent-200'
            : 'bg-white dark:bg-neutral-900 border-hairline dark:border-hairline-dark text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800'"
          @click.stop="helpOpen = !helpOpen">
          <AppIcon name="info" :size="14" />
        </button>
        <Transition enter-active-class="transition ease-out duration-100"
          enter-from-class="opacity-0 scale-95" enter-to-class="opacity-100 scale-100"
          leave-active-class="transition ease-in duration-75" leave-from-class="opacity-100 scale-100"
          leave-to-class="opacity-0 scale-95">
          <div v-if="helpOpen"
            class="absolute bottom-full right-0 mb-2 w-max origin-bottom-right panel p-2.5 text-[11px] leading-5 text-neutral-600 shadow-lg dark:text-neutral-400"
            @keydown.escape.stop="helpOpen = false">
            <p class="mb-1.5 eyebrow">操作提示</p>
            <div class="grid grid-cols-[auto_1fr] gap-x-3">
              <span class="font-medium text-neutral-800 dark:text-neutral-200">Ctrl+滚轮</span>
              <span>缩放</span>
              <span class="font-medium text-neutral-800 dark:text-neutral-200">Enter</span>
              <span>新建同级节点</span>
              <span class="font-medium text-neutral-800 dark:text-neutral-200">Tab</span>
              <span>新建子节点</span>
              <span class="font-medium text-neutral-800 dark:text-neutral-200">Ctrl+V</span>
              <span>粘贴为子节点</span>
            </div>
          </div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import AppIcon from '@/components/AppIcon.vue'
import DateTimePicker from '@/components/DateTimePicker.vue'
import { persistedRef, readUiState, writeUiState } from '@/utils/uiState'
import { detailPanelInset } from '@/utils/detailPanelContext'
import { resolveEditRequest } from '@/utils/mindmapEdit'
import { revealView } from '@/utils/mindmapView'
import { childEdgeBand, findChildGapTarget, findLeafEdgeTarget, findVerticalDropTarget, keepsOriginalOrder } from '@/utils/mindmapDrag'
import { parsePastedTasks } from '@/utils/taskPaste'
import { buildCoordinateGrid } from '@/utils/canvasGrid'
import { toggleSelection } from '@/utils/taskSelection'
import { deadlineChipClass, deadlineUrgency, formatDeadlineLabel, toDateTimeLocalValue } from '@/utils/deadline'
import { NODE_WIDTH, computeGraphPositions } from '@/utils/mindmapLayout'
import {
  collapsedTaskSet,
  isTaskCollapsed,
  pruneTaskCollapseTree,
  setTaskCollapsed,
  setTasksCollapsed
} from '@/utils/taskCollapse'

const props = defineProps({
  nodes: { type: Array, default: () => [] },
  selectedTaskId: { type: Number, default: null },
  // 新建任务后由父级指定要立即重命名的节点
  editTaskId: { type: Number, default: null },
  // 新建立的链接，形如 { parentId, childId }；引用变化即按点击连线选中它
  newEdge: { type: Object, default: null },
  // 「在任务图中查看」的目标：挂载后一次性把它居中并固定 100% 缩放
  focusTaskId: { type: String, default: null }
})

const emit = defineEmits(['task-selected', 'create-task', 'rename-task', 'delete-task', 'delete-tasks', 'toggle-done', 'complete-tree', 'set-deadline', 'drop-task', 'unlink-task', 'notify', 'background-click'])

const nodeWidth = NODE_WIDTH
const fontSize = 13
const lineHeight = 16
const paddingTop = 10
const paddingX = 10
const maxLines = 3
// 出边按钮：有子任务时是折叠开关（折叠显计数、展开显减号），叶子节点悬停时变为加号；
// 与出边一侧的节点边框外切：圆心外移半径，再让开两个半描边，使外边框贴合、互不压线
const toggleRadius = 8
const toggleStroke = 1
// 节点边框描边：选中时加粗到 2，出边按钮随之多让半像素
const nodeStroke = 1
const selectedNodeStroke = 2
const toggleOffset = (selected) =>
  toggleRadius + (toggleStroke + (selected ? selectedNodeStroke : nodeStroke)) / 2
// 勾选框：真实任务左侧的完成开关，根节点没有
const checkboxSize = 14
const checkboxGap = 8
const checkboxReserve = checkboxSize + checkboxGap
// 选中节点右侧的更多操作按钮，与折叠控件同排；预留宽度含两枚按钮之间的间隔
const moreSize = 16
const moreGap = 4
const moreReserve = moreSize + moreGap * 2
// 更多操作菜单的宽度与估算高度：贴住画布右/下边缘时据此翻到左侧或向上夹紧
const menuWidth = 168
const menuHeight = 172

const container = ref(null)
const size = reactive({ width: 0, height: 0 })
// 避让宽度：画布保持整宽，右侧浮层面板盖住的部分不算可用视野，
// 供适应视图、选中项可见性修正、编辑可读档位与菜单边界使用
const visibleWidth = computed(() => Math.max(160, size.width - detailPanelInset.value))
const view = reactive({ x: 0, y: 0, scale: 1 })

// 右下角目标按钮的两档视角：null=自由视角，fit=全景，root=聚焦根节点；点按钮在 fit/root 间来回切
const viewMode = ref(null)
const panning = ref(false)

// 根节点是真实任务：它的 id 就是根任务的 id；根任务还没拉到时用合成根 'root' 占位
const rootNodeId = computed(() => {
  const root = (props.nodes || []).find((node) => node.isRoot)
  return root ? String(root.id) : null
})

// 节点 id 在图里都是字符串；合成根没有真实任务 id，新建时不带父级
const toTaskId = (id) => (id != null && Number.isFinite(Number(id)) ? Number(id) : null)

// 根节点选中状态只在图内维护：根任务不进入任务详情面板
const rootSelected = ref(false)

// 节点多选：Ctrl/⌘ 切换、Shift 按图的可见顺序连选；右键选中的节点时菜单切换为批量操作
const multiSelectedKeys = ref(new Set())
const multiAnchor = ref(null)
const isMultiSelected = (id) => multiSelectedKeys.value.has(String(id))
const clearMultiSelection = () => {
  multiSelectedKeys.value = new Set()
  multiAnchor.value = null
}

// 多选起点：已有选择就沿用；否则把当前单选节点带进来，
// 避免「图上看起来选了两个，多选集合里其实只有 Ctrl 点到的那个」
const beginMultiSelection = () => {
  if (multiSelectedKeys.value.size > 0) return multiSelectedKeys.value
  const current = selectedId.value
  if (current && current !== rootNodeId.value) return new Set([current])
  return new Set()
}

// Ctrl/⌘ + 拖拽框选：边画边选，矩形只做视觉提示
const marquee = reactive({
  active: false,
  startX: 0,
  startY: 0,
  currentX: 0,
  currentY: 0,
  startNodeKey: null,
  // 开始框选时的选择，缩框时回退到它，只保留本次仍命中的节点
  baseKeys: null,
  lastHitKey: null
})

const marqueeStyle = computed(() => {
  const left = Math.min(marquee.startX, marquee.currentX)
  const top = Math.min(marquee.startY, marquee.currentY)
  return {
    left: `${left}px`,
    top: `${top}px`,
    width: `${Math.abs(marquee.currentX - marquee.startX)}px`,
    height: `${Math.abs(marquee.currentY - marquee.startY)}px`
  }
})

// 正在原地编辑的节点与其输入内容：布局测量要用它撑高节点，因此声明在布局之前
const editingId = ref(null)
const editingText = ref('')

// 叶子节点的加号在指针靠近按钮位置时出现，不必先进入节点；指针离开节点与邻近半径后立即消失。
// 从加号拉线期间由 draggingLeafId 保持显示，指针移远也不消失。
const hoveredLeafId = ref(null)
const draggingLeafId = ref(null)
// 邻近判定半径（屏幕像素）：按缩放折算到图内，保持不同缩放下手感一致
const LEAF_CONTROL_REVEAL = 32

const onNodePointerEnter = (node) => {
  holdLeafControl(node)
}

const onNodePointerLeave = () => {
  releaseLeafControl()
}

const holdLeafControl = (node) => {
  if (!node.isRoot && node.childCount === 0) hoveredLeafId.value = String(node.id)
}

const releaseLeafControl = () => {
  hoveredLeafId.value = null
}

const clearLeafControlHover = () => {
  hoveredLeafId.value = null
}

const isLeafHovered = (node) => !node.isRoot && node.childCount === 0
  && (hoveredLeafId.value === String(node.id) || draggingLeafId.value === String(node.id))

// 操作提示浮层：点按钮开关，点浮层或画布之外收起
const helpOpen = ref(false)
const helpRef = ref(null)
const onHelpOutside = (event) => {
  if (!helpOpen.value || helpRef.value?.contains(event.target)) return
  helpOpen.value = false
}
watch(helpOpen, (open) => {
  if (open) document.addEventListener('pointerdown', onHelpOutside)
  else document.removeEventListener('pointerdown', onHelpOutside)
})

// 只有横向布局：根节点在左时向右展开，在右时向左展开
const directionOptions = [
  { value: 'right', icon: 'chevronRight', label: '从左到右' },
  { value: 'left', icon: 'chevronLeft', label: '从右到左' }
]

// 布局方向属于阅读偏好，刷新后沿用上次选择
const direction = persistedRef('mindmap-direction', 'right', {
  validate: (value) => directionOptions.some((option) => option.value === value)
})

// 布局模式同样属于阅读偏好：紧凑布局按树居中后回收空白，标准布局保留原算法
const layoutModeOptions = [
  { value: 'compact', icon: 'layers', label: '紧凑布局' },
  { value: 'standard', icon: 'mindmap', label: '标准布局' },
  { value: 'balanced', icon: 'sliders', label: '平衡布局' }
]
const layoutMode = persistedRef('mindmap-layout-mode', 'compact', {
  validate: (value) => layoutModeOptions.some((option) => option.value === value)
})

// 点阵底纹同属阅读偏好：开关状态本地保存，默认开启
const dotGrid = persistedRef('mindmap-dot-grid', true, {
  validate: (value) => typeof value === 'boolean'
})

// 坐标网格带世界坐标刻度，和点阵底纹互斥：同时铺两层纹理太花，切换时关掉另一层
const coordinateGrid = persistedRef('mindmap-coordinate-grid', false, {
  validate: (value) => typeof value === 'boolean'
})

// 点阵底纹跟随平移与缩放：点距按缩放倍率放大，整层位置跟随视口偏移。
// 只处理过密：屏幕点距低于阈值时把世界点距按 2 的幂翻倍（抽稀），点仍落在世界坐标整数倍上；
// 放大导致点距变大时不做任何调整
const DOT_GRID_GAP = 24
const DOT_GRID_MIN_SCREEN_GAP = 16
const dotGridStyle = computed(() => {
  let level = 1
  while (DOT_GRID_GAP * view.scale * level < DOT_GRID_MIN_SCREEN_GAP) level *= 2
  const gap = DOT_GRID_GAP * level * view.scale
  return {
    backgroundSize: `${gap}px ${gap}px`,
    backgroundPosition: `${view.x - gap / 2}px ${view.y - gap / 2}px`
  }
})

// 底纹按钮：两种底纹互斥，循环 点阵 → 坐标网格 → 关闭 → 点阵；
// 标题描述下一次点击的动作，图标显示当前底纹（关闭时用点阵图标）
const backgroundLabel = computed(() => {
  if (dotGrid.value) return '切换到坐标网格'
  if (coordinateGrid.value) return '关闭底纹'
  return '显示点阵背景'
})

const cycleBackground = () => {
  if (dotGrid.value) {
    dotGrid.value = false
    coordinateGrid.value = true
  } else if (coordinateGrid.value) {
    coordinateGrid.value = false
  } else {
    dotGrid.value = true
  }
}

// 坐标原点取根节点出边按钮的圆心：布局仍以根节点左上角为基准，只把网格读数平移到按钮中心
const gridOrigin = computed(() => {
  const root = layout.value.nodes.find((node) => node.isRoot)
  return root
    ? { x: root.x + root.controlX, y: root.y + root.controlY }
    : { x: 0, y: 0 }
})

// 网格几何随视口、缩放与原点重算；未测量出画布尺寸时为空，不渲染任何线条
const gridLayer = computed(() => buildCoordinateGrid({
  width: size.width,
  height: size.height,
  offsetX: view.x,
  offsetY: view.y,
  scale: view.scale,
  originX: gridOrigin.value.x,
  originY: gridOrigin.value.y
}))

const currentDirection = computed(() =>
  directionOptions.find((option) => option.value === direction.value) ?? directionOptions[0])

const currentLayoutMode = computed(() =>
  layoutModeOptions.find((option) => option.value === layoutMode.value) ?? layoutModeOptions[0])

// 视图控件跟随浮层右栏左移：面板多宽就右偏多少，面板收起时回到常规右下角
const controlsStyle = computed(() => ({
  right: `calc(0.75rem + ${detailPanelInset.value}px)`
}))

// 折叠状态按任务 ID 与列表、回收站共享：折叠后只隐藏子节点，任务本身与其它父级链接不受影响
const collapsedSet = collapsedTaskSet

// 可折叠的任务：含根节点在内，凡是有子任务的节点
const collapsibleIds = computed(() => {
  const ids = []
  const walk = (node) => {
    if (node.isRef) return
    if ((node.children || []).length) ids.push(String(node.id))
    ;(node.children || []).forEach(walk)
  }
  ;(props.nodes || []).forEach(walk)
  return ids
})

// 当前图里的真实任务 ID 变化时清理已删除任务的折叠记录；空图跳过，避免数据未到时清空
watch(() => props.nodes, (nodes) => {
  pruneTaskCollapseTree(nodes, { keep: rootNodeId.value ? [rootNodeId.value] : [] })
}, { immediate: true })

const allExpanded = computed(() =>
  collapsibleIds.value.every((id) => !collapsedSet.value.has(id)))

// 工具栏的展开/收起全部：只改折叠标记，任务数据不受影响；
// 收起时连根节点一起折叠，画布上只剩根节点，并聚焦根节点；展开后回到全景
// 根节点由布局钉在原点，切换后不会跳动
const toggleAllCollapse = () => {
  if (allExpanded.value) {
    setTasksCollapsed(collapsibleIds.value, true)
    // 选中任务被收起隐藏后，选中回到根节点，详情面板随之收起
    if (selectedId.value !== rootNodeId.value) {
      rootSelected.value = true
      localSelection = true
      emit('task-selected', null)
      nextTick(() => { localSelection = false })
    }
    // 等折叠后的布局落到 layout 上再聚焦，避免按旧包围盒计算
    nextTick(focusRoot)
    return
  }
  setTasksCollapsed(collapsibleIds.value, false)
  // 展开全部后整图落进视口
  nextTick(fitView)
}

// 单个按钮在左右两个方向之间轮换
const cycleDirection = () => {
  const index = directionOptions.findIndex((option) => option.value === direction.value)
  direction.value = directionOptions[(index + 1) % directionOptions.length].value
}

// 布局模式在 紧凑 → 标准 之间轮换
const cycleLayoutMode = () => {
  const index = layoutModeOptions.findIndex((option) => option.value === layoutMode.value)
  layoutMode.value = layoutModeOptions[(index + 1) % layoutModeOptions.length].value
}

// 主方向是层级展开方向（横向），交叉方向是同层节点的排列方向（纵向）
const isForward = computed(() => direction.value === 'right')

// 折叠按钮位置：沿出边方向外切于节点边框，正对连线起点，参考图形软件的挂点样式
const controlPointFor = (height, selected) => {
  const gap = toggleOffset(selected)
  return direction.value === 'left'
    ? { x: -gap, y: height / 2 }
    : { x: nodeWidth + gap, y: height / 2 }
}

// 截止胶囊的占位：1px 描边 ×2、左右内边距 6、时钟图标 9 与图标间距 3；
// 清除 × 悬停时直接盖在图标上，不额外占宽，正文按这个宽度避让
const chipHeight = 20
const chipChrome = 2 + 6 + 6 + 9 + 3
// 「设置截止时间」日历图标按钮的占位：与胶囊同高，方形，无截止时顶替胶囊位置
const calendarWidth = 20
const textWidthFor = (hasCheckbox, deadlineWidth) => Math.max(fontSize * 4,
  nodeWidth - paddingX * 2 - (hasCheckbox ? checkboxReserve : 0) - moreReserve - deadlineWidth)
// 胶囊右缘贴着三点按钮，与原先文字标签的位置一致
const chipRight = nodeWidth - paddingX - moreSize - 4

// 量宽用的 canvas：显示态由这里折行、编辑态由浏览器折行，两边必须用同一套字体与宽度，
// 断行位置才会一致。字体取容器（未挂载时退回 body）的计算值，与输入框的 font-medium 对应
let measureCtx = null
let measureFont = ''
const measureContext = () => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureFont) {
    const el = container.value ?? document.body
    measureFont = getComputedStyle(el).fontFamily
    measureCtx.font = `500 ${fontSize}px ${measureFont}`
    // 字体串无法解析时回退到通用无衬线，避免按默认 10px 量出偏小的宽度
    if (!measureCtx.font.includes(`${fontSize}px`)) {
      measureFont = 'sans-serif'
      measureCtx.font = `500 ${fontSize}px ${measureFont}`
    }
  }
  return measureCtx
}

// 单个词/字的宽度缓存：每次输入都要重排所有节点，按字符串缓存能省掉重复测量
const widthCache = new Map()
const widthOf = (text) => {
  const cached = widthCache.get(text)
  if (cached !== undefined) return cached
  const width = measureContext().measureText(text).width
  if (widthCache.size > 4000) widthCache.clear()
  widthCache.set(text, width)
  return width
}

// 胶囊文案的宽度缓存：按节点胶囊的 10px 字号量，量完把 canvas 字体还原成正文的 13px
const chipTextCache = new Map()
const chipTextWidth = (text) => {
  const cached = chipTextCache.get(text)
  if (cached !== undefined) return cached
  const ctx = measureContext()
  const bodyFont = ctx.font
  ctx.font = `500 10px ${measureFont}`
  const width = ctx.measureText(text).width
  ctx.font = bodyFont
  chipTextCache.set(text, width)
  return width
}

// 按真实像素宽度折行，规则与输入框里的浏览器排版对齐：
// CJK 与全角逐字可断、西文按词断、手工换行（Shift+Enter）是硬换行，空白行也占一行
const wrapLines = (text, maxWidth, limit = maxLines) => {
  const source = String(text || '未命名任务')
  const tokens = (source.match(/[\u2e80-\u9fff\uff00-\uffef]|[^\s\u2e80-\u9fff\uff00-\uffef]+|[ ]+|\n/g) ?? [])
    // 比整行还长的词（链接、长串）按字拆开，对应输入框的 break-word 行为
    .flatMap((token) => (token !== '\n' && token.trim() && widthOf(token) > maxWidth
      ? [...token]
      : [token]))
  const lines = []
  let line = ''
  let width = 0
  const flush = () => {
    lines.push(line)
    line = ''
    width = 0
  }

  tokens.forEach((token) => {
    if (token === '\n') {
      flush()
      return
    }
    const tokenWidth = widthOf(token)
    // 行尾空白不触发换行，与浏览器行为一致
    if (line && width + tokenWidth > maxWidth && token.trim()) flush()
    line += token
    width += tokenWidth
  })
  if (line) lines.push(line)

  if (lines.length <= limit) return lines
  const visible = lines.slice(0, limit)
  visible[limit - 1] = `${visible[limit - 1].replace(/.$/, '')}…`
  return visible
}

// 节点文案与高度统一在这里计算，布局只负责摆放。
// 编辑中的节点按输入内容实时撑高、不做行数截断：节点框与输入框同步长高，布局跟着重排，
// 长标题不会挤成内部滚动条；编辑结束后再回到常规的截断显示
const measureNode = (raw) => {
  // 落点虚节点不显示文字与控件，按自身高度参与布局：空隙与子节点边缘槽位都用被拖节点高度
  if (raw.isPlaceholder) {
    const height = raw.height ?? dropPlaceholderHeight
    return {
      ...raw,
      lines: [],
      subtitle: '',
      hasCheckbox: false,
      completed: false,
      textX: paddingX,
      textWidth: 0,
      controlX: nodeWidth,
      controlY: height / 2,
      height,
      selected: false
    }
  }

  const hasCheckbox = !raw.isRoot
  const completed = Boolean(raw.completed_at)
  // 选中态决定是否显示更多操作按钮：根节点不是真实任务，选中也不给操作菜单
  const selected = String(raw.id) === String(props.selectedTaskId)
    || (raw.isRoot && rootSelected.value)
    || (!raw.isRoot && isMultiSelected(raw.id))
  // 紧急度分级：已完成与根节点（没有勾选框）都不着色，无截止时也为 null
  const urgency = completed || raw.isRoot ? null : deadlineUrgency(raw.deadline)
  // 截止胶囊：有截止就显示（与任务行一致），文案用同一套口语化标签，宽度按胶囊占位算出；
  // 没有截止时留出日历图标按钮的位置（根节点两者都不显示）
  const deadlineLabel = raw.isRoot ? '' : formatDeadlineLabel(raw.deadline)
  const showCalendar = !raw.isRoot && !deadlineLabel
  const deadlineWidth = deadlineLabel
    ? Math.ceil(chipChrome + chipTextWidth(deadlineLabel))
    : (showCalendar ? calendarWidth : 0)
  // 文字可用宽度：右侧让出更多操作按钮与截止胶囊/日历按钮，选中时不再重排
  const textWidth = textWidthFor(hasCheckbox, deadlineWidth)
  const lines = editingId.value === Number(raw.id)
    ? wrapLines(editingText.value, textWidth, Infinity)
    : wrapLines(raw.title, textWidth)
  const subtitle = raw.subtitle || ''
  const height = paddingTop + lines.length * lineHeight + 12 + (subtitle ? 14 : 0)
  const control = controlPointFor(height, selected)
  return {
    ...raw,
    lines,
    subtitle,
    hasCheckbox,
    completed,
    // 勾选框描边与截止胶囊共用的紧急度分级，无截止日期为 null
    urgency,
    deadlineLabel,
    // 无截止时显示的日历图标按钮，与胶囊共用同一块位置
    showCalendar,
    // 胶囊在节点内的左上角与宽度：右缘固定，宽度随文案变化
    deadlineX: chipRight - deadlineWidth,
    deadlineWidth,
    // 勾选框占位后文字整体右移，根节点保持原位
    textX: paddingX + (hasCheckbox ? checkboxReserve : 0),
    textWidth,
    // 折叠控件挂在出边一侧的节点外，压在连线起点上，不占正文宽度
    controlX: control.x,
    controlY: control.y,
    height,
    selected
  }
}

// 父节点出边从折叠按钮中心出发，子节点入边落在边框上
const outAnchor = (node) => {
  const x = node.x + node.controlX
  const y = node.y + node.controlY
  return direction.value === 'left'
    ? { x, y, dx: -1, dy: 0 }
    : { x, y, dx: 1, dy: 0 }
}

const inAnchor = (node) => (direction.value === 'left'
  ? { x: node.x + nodeWidth, y: node.y + node.height / 2, dx: 1, dy: 0 }
  : { x: node.x, y: node.y + node.height / 2, dx: -1, dy: 0 })

// 交叉方向恒为纵向：同层节点上下排开
const crossVector = () => ({ x: 0, y: 1 })

// 折线转圆角路径：拐点用二次曲线过渡，避免生硬直角
const roundedPath = (points, radius = 8) => {
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y)
  let d = `M${points[0].x} ${points[0].y}`

  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1]
    const cur = points[i]
    const next = points[i + 1]
    const lenIn = dist(prev, cur) || 1
    const lenOut = dist(cur, next) || 1
    const r = Math.min(radius, lenIn / 2, lenOut / 2)
    const inX = cur.x + (prev.x - cur.x) / lenIn * r
    const inY = cur.y + (prev.y - cur.y) / lenIn * r
    const outX = cur.x + (next.x - cur.x) / lenOut * r
    const outY = cur.y + (next.y - cur.y) / lenOut * r
    d += ` L${inX} ${inY} Q${cur.x} ${cur.y} ${outX} ${outY}`
  }

  const last = points[points.length - 1]
  return `${d} L${last.x} ${last.y}`
}

// 箭头长度（userSpaceOnUse）：线止于箭头尾部，箭头尖端正好落在节点边缘
const arrowLength = 6.4

// 三次贝塞尔 t=0.5 处的点，用于把删除按钮放在连线正中
const cubicMidpoint = (p0, c1, c2, p3) => ({
  x: (p0.x + 3 * c1.x + 3 * c2.x + p3.x) / 8,
  y: (p0.y + 3 * c1.y + 3 * c2.y + p3.y) / 8
})

// 统一生成连线路径：正向走平滑曲线，逆向绕到内容外侧
const createEdge = (from, to, key, backward = false, laneCross = null) => {
  const start = outAnchor(from)
  const tip = inAnchor(to)
  // dx/dy 是节点向外的法线，线端沿法线后退一个箭头长度，箭头尖端正好落在节点边缘
  const end = {
    x: tip.x + tip.dx * arrowLength,
    y: tip.y + tip.dy * arrowLength,
    dx: tip.dx,
    dy: tip.dy
  }
  const cross = crossVector()
  let d
  let midpoint

  if (from.id === to.id) {
    const half = 18
    const bulge = 42
    const startX = start.x - cross.x * half
    const startY = start.y - cross.y * half
    const endX = start.x + cross.x * half
    const endY = start.y + cross.y * half
    const c1 = { x: startX + start.dx * bulge - cross.x * bulge, y: startY + start.dy * bulge - cross.y * bulge }
    const c2 = { x: endX + start.dx * bulge + cross.x * bulge, y: endY + start.dy * bulge + cross.y * bulge }
    d = `M${startX} ${startY} C${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${endX} ${endY}`
    midpoint = cubicMidpoint({ x: startX, y: startY }, c1, c2, { x: endX, y: endY })
  } else if (backward) {
    // 回边绕到内容外侧再折回，入线方向与箭头一致
    const lane = laneCross ?? 0
    const stub = 26
    const crossOf = (point) => point.x * cross.x + point.y * cross.y
    const at = (point, mainOffset, crossValue) => ({
      x: point.x + point.dx * mainOffset + cross.x * (crossValue - crossOf(point)),
      y: point.y + point.dy * mainOffset + cross.y * (crossValue - crossOf(point))
    })

    const laneStart = at(start, stub, lane)
    const laneEnd = at(end, stub, lane)
    d = roundedPath([
      start,
      at(start, stub, crossOf(start)),
      laneStart,
      laneEnd,
      at(end, stub, crossOf(end)),
      end
    ])
    // 外围通道段的中心，属于连线中最容易辨认的位置
    midpoint = { x: (laneStart.x + laneEnd.x) / 2, y: (laneStart.y + laneEnd.y) / 2 }
  } else {
    // 两端控制点都沿主方向，曲线在节点处水平进出，箭头与线自然同向
    const distance = Math.abs(end.x - start.x)
    const bend = Math.max(20, distance * 0.5)
    const c1 = { x: start.x + start.dx * bend, y: start.y + start.dy * bend }
    const c2 = { x: end.x + end.dx * bend, y: end.y + end.dy * bend }
    d = `M${start.x} ${start.y} C${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`
    midpoint = cubicMidpoint(start, c1, c2, end)
  }

  return { key, d, midpoint, from: from.id, to: to.id, deletable: from.id !== rootNodeId.value }
}

// 从展开森林还原唯一节点与全部边：回边节点折叠成指向目标的边
// 多父节点只要还有一条未折叠的父链就保持可见
const buildGraphData = (forest, collapsed) => {
  const allNodes = new Map()
  const edges = []
  const roots = []

  // 先完整遍历森林收集节点与边，折叠只影响可见性判定，不参与收集
  const walk = (node, parentId) => {
    const id = String(node.id)
    const children = node.children || []
    if (!node.isRef && !allNodes.has(id)) {
      // 插入预览的占位节点不算子级数量：折叠计数与叶子/折叠按钮样式不应因拖动本身变化
      allNodes.set(id, {
        ...node,
        childCount: children.filter((child) => !child.isPlaceholder).length,
        collapsed: collapsed.has(id)
      })
    }
    if (parentId === null) {
      if (!node.isRef) roots.push(id)
    } else {
      edges.push({ from: parentId, to: node.isRef ? String(node.targetId) : id, isRef: !!node.isRef })
    }
    if (!node.isRef) children.forEach((child) => walk(child, id))
  }

  ;(forest || []).forEach((root) => walk(root, null))

  // 从根沿未折叠的边扩散：任一父链展开即可见，避免多父节点被单支折叠隐藏
  const outgoing = new Map()
  edges.forEach((edge) => {
    if (!outgoing.has(edge.from)) outgoing.set(edge.from, [])
    outgoing.get(edge.from).push(edge.to)
  })

  const visible = new Set(roots)
  const queue = [...roots]
  while (queue.length) {
    const id = queue.shift()
    const collapsedParent = Boolean(allNodes.get(id)?.collapsed)
    ;(outgoing.get(id) || []).forEach((to) => {
      // 折叠父级保持折叠：只额外放出插入预览的占位节点，原有子级仍不显示
      if (collapsedParent && !allNodes.get(to)?.isPlaceholder) return
      if (visible.has(to)) return
      visible.add(to)
      queue.push(to)
    })
  }

  // 折叠父节点不再展开子节点：布局只吃可见节点，子节点才能贴着父节点排布；
  // 折叠节点的出边也一并去掉，避免共享子节点经由另一父级可见时仍被折叠支拉深、拉偏；
  // 但要保留折叠父级到占位节点的边，否则预览虚节点找不到父级、会被排到根层
  const nodeList = [...allNodes.values()].filter((node) => visible.has(node.id))
  const edgeList = edges.filter((edge) => visible.has(edge.from) && visible.has(edge.to)
    && (!collapsed.has(edge.from) || allNodes.get(String(edge.to))?.isPlaceholder))

  return { nodes: nodeList, edges: edgeList }
}

// 拖拽状态必须在布局计算之前声明：占位槽预览让布局依赖它，而 watch(layout) 在 setup 阶段就会求值。
// 两种起点——拖节点表示「它将成为落点节点的子任务或排到它前后」，
// 拖折叠/加号按钮表示「落点节点将成为它的子任务」，方向相反；
// 节点拖拽是移动、重排还是新增链接由调用方按落点与父级数量决定，按钮拖拽只建链接。
// shadow 是拖节点时跟随指针的影子副本，grab 记录按下点相对节点左上角的偏移
const dragState = reactive({
  active: false,
  sourceId: null,
  targetId: null,
  // 落点语义：inside 成为子任务；before/after 插到目标节点的兄弟序列前后
  dropPosition: 'inside',
  preview: null,
  shadow: null,
  grab: { x: 0, y: 0 },
  // 空隙命中父节点时的插入槽位：beforeId/afterId 是父级下的直接子级锚点
  childBand: null,
  // 虚节点占位高度与被拖节点一致，预览插入后的真实占地
  sourceHeight: 0,
  // 源任务的全部父级：拖到其中任一节点上视为原地不动
  parentIds: [],
  moved: false,
  fromToggle: false
})
let dragStart = { x: 0, y: 0 }
let lastDragEndAt = 0
// 框选松手后的 click 抑制窗口，与平移互不影响
let lastMarqueeEndAt = 0

// 拖拽排序的占位槽：在目标兄弟序列里临时插入一个假节点，让布局真正腾出空位。
// 只用于显示；拖拽命中检测仍用不含占位槽的布局，避免目标节点被顶走后反复抖动
const DROP_PLACEHOLDER_ID = '__drop-placeholder__'
const dropPlaceholderHeight = 20

const createDropPlaceholder = (height) => ({
  id: DROP_PLACEHOLDER_ID,
  title: '',
  isPlaceholder: true,
  height,
  children: []
})

// 空隙命中父节点：虚节点按被拖节点高度插到父级子级列表的槽位，兄弟节点真实让位
const insertChildGapPlaceholder = (forest, band) => {
  const parentId = String(band.parentId)
  const placeholder = createDropPlaceholder(dragState.sourceHeight)
  let inserted = false

  const walk = (nodes) => {
    let changed = false
    const next = nodes.map((node) => {
      if (inserted || node.isRef) return node
      if (String(node.id) === parentId) {
        inserted = true
        changed = true
        const children = [...(node.children || [])]
        const anchorId = band.beforeId ?? band.afterId
        const anchorIndex = children.findIndex((child) => String(child.isRef ? child.targetId : child.id) === String(anchorId))
        const at = anchorIndex === -1
          ? children.length
          : anchorIndex + (band.beforeId != null ? 0 : 1)
        children.splice(at, 0, placeholder)
        return { ...node, children }
      }
      const children = node.children || []
      if (!children.length) return node
      const nextChildren = walk(children)
      if (nextChildren === children) return node
      changed = true
      return { ...node, children: nextChildren }
    })
    return changed ? next : nodes
  }

  return walk(forest || [])
}

// 落点占位：只认父级兄弟槽位（空隙或子节点上/下四分之一），统一插入与被拖节点等高的虚节点，
// 旧的 20px 前后插序小槽不再单独画
const insertDropPlaceholder = (forest) => {
  if (!dragState.active || !dragState.moved || dragState.fromToggle) return forest
  if (!dragState.childBand) return forest
  return insertChildGapPlaceholder(forest, dragState.childBand)
}

const dropPreviewForest = computed(() => insertDropPlaceholder(props.nodes))

// 有向图：按强连通分量分层，环内节点顺序排列，回边绕行展示
// 只用可见节点参与布局：折叠后兄弟节点收拢到折叠父节点周围，展开后子节点重新贴回父节点
const computeGraphLayout = (forest, collapsed = collapsedSet.value) => {
  const { nodes: rawNodes, edges: rawEdges } = buildGraphData(forest, collapsed)
  if (rawNodes.length === 0) {
    return { nodes: [], edges: [], contentWidth: 0, contentHeight: 0, minX: 0, minY: 0 }
  }

  const nodes = rawNodes.map(measureNode)
  const { positions, layers, contentWidth, contentHeight, minX, minY, crossMax } = computeGraphPositions({
    nodes,
    edges: rawEdges,
    direction: direction.value,
    mode: layoutMode.value
  })

  nodes.forEach((node) => {
    const point = positions.get(String(node.id))
    if (!point) return
    node.x = point.x
    node.y = point.y
  })

  const byId = new Map(nodes.map((node) => [String(node.id), node]))

  // 占位槽只参与布局，不画连线
  const routedEdges = rawEdges
    .filter((edge) => edge.from !== DROP_PLACEHOLDER_ID && edge.to !== DROP_PLACEHOLDER_ID)
    .map((edge, index) => {
      const from = byId.get(String(edge.from))
      const to = byId.get(String(edge.to))
      if (!from || !to) return null
      const backward = (layers.get(String(to.id)) ?? 0) <= (layers.get(String(from.id)) ?? 0)
      // 回边绕到内容外侧，通道按边序号错开避免重叠
      const laneCross = backward
        ? crossMax + 24 + (index % 4) * 14
        : null
      return createEdge(from, to, `${edge.from}->${edge.to}-${index}`, backward, laneCross)
    }).filter(Boolean)

  // 只渲染可见节点与两端都可见的边
  return {
    nodes,
    edges: routedEdges,
    contentWidth,
    contentHeight,
    // 内容左上角在图坐标里的位置，供适应视图对齐
    minX,
    minY
  }
}

// 拖拽命中与键盘/选中判断都用不含虚节点的布局；渲染用带虚节点的布局。
// 落点父级若是折叠状态，布局只放出占位节点、不展开原有子树，预览与叶子节点上的表现一致
const hitLayout = computed(() => computeGraphLayout(props.nodes))
const layout = computed(() => computeGraphLayout(dropPreviewForest.value))
const renderNodes = computed(() => layout.value.nodes.filter((node) => !node.isPlaceholder))
const dropPlaceholderNode = computed(() =>
  layout.value.nodes.find((node) => node.isPlaceholder) ?? null)

// 空隙命中父节点时画虚线预览：从父节点到虚节点，曲线规则与正式连线一致
const dropPreviewLink = computed(() => {
  const band = dragState.childBand
  if (!band) return null
  const placeholder = dropPlaceholderNode.value
  if (!placeholder) return null
  const parent = layout.value.nodes.find((node) => String(node.id) === String(band.parentId))
  return parent ? createEdge(parent, placeholder, 'drop-preview').d : null
})

let hasInteracted = false

// 上次离开时的平移与缩放：尺寸未变时直接沿用，不重新适配
const savedView = readUiState('mindmap-view:v2', null)
const restoredView = Boolean(savedView
  && Number.isFinite(savedView.x)
  && Number.isFinite(savedView.y)
  && Number.isFinite(savedView.scale)
  && savedView.scale > 0)
if (restoredView) {
  Object.assign(view, savedView)
  hasInteracted = true
}

// 平移缩放后记住视口；连续操作时合并成一次写入。
// 键名带 v2：布局坐标原点改到根节点，旧的平移量与新区间不通用
let saveViewTimer = null
watch(view, () => {
  if (!hasInteracted) return
  clearTimeout(saveViewTimer)
  saveViewTimer = setTimeout(() => writeUiState('mindmap-view:v2', { ...view }), 200)
}, { deep: true })

const fitView = () => {
  const el = container.value
  if (!el) return
  const { contentWidth, contentHeight, minX, minY } = layout.value
  if (!contentWidth || !size.width || !size.height) return

  const pad = 48
  const scale = Math.max(0.15, Math.min(
    (visibleWidth.value - pad * 2) / contentWidth,
    (size.height - pad * 2) / contentHeight,
    1.25
  ))
  viewMode.value = 'fit'
  animateView({
    scale,
    // 内容左上角不在原点：按 minX / minY 把包围盒摆到可见区中央
    x: (visibleWidth.value - contentWidth * scale) / 2 - minX * scale,
    y: (size.height - contentHeight * scale) / 2 - minY * scale
  })
}

// 缩放控件：加减按 1.2 倍等比，围绕画布可见区中心缩放，右栏盖住的部分不作中心；
// 范围与滚轮一致（0.15~2.5），手动缩放即离开目标按钮档位，并记住新视口
const ZOOM_STEP = 1.2
const ZOOM_MIN = 0.15
const ZOOM_MAX = 2.5
const zoomPercent = computed(() => Math.round(view.scale * 100))

const zoomTo = (nextScale) => {
  if (!size.width || !size.height) return
  const target = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, nextScale))
  if (Math.abs(target - view.scale) < 0.001) return
  viewMode.value = null
  hasInteracted = true
  closeNodeMenu()
  // 锚点下的世界坐标保持不动：按新旧比例反算平移
  const anchorX = visibleWidth.value / 2
  const anchorY = size.height / 2
  const ratio = target / view.scale
  animateView({
    x: anchorX - (anchorX - view.x) * ratio,
    y: anchorY - (anchorY - view.y) * ratio,
    scale: target
  }, 180)
}

const zoomIn = () => zoomTo(view.scale * ZOOM_STEP)
const zoomOut = () => zoomTo(view.scale / ZOOM_STEP)
const resetZoom = () => zoomTo(1)

// 折叠开关：只切换该节点的展开状态，子任务数据不受影响
const toggleCollapse = (node) => {
  const id = String(node.id)
  const collapsing = !isTaskCollapsed(id)
  const next = new Set(collapsedSet.value)
  if (collapsing) next.add(id)
  else next.delete(id)

  // 折叠后选中项确实被藏起来时，选中落到折叠节点上，避免详情面板指向看不见的任务；
  // 多父任务仍可经由其它父链显示，这种情况下保持选中不动
  const selected = selectedId.value
  if (collapsing && selected && selected !== id && selected !== rootNodeId.value) {
    const stillVisible = buildGraphData(props.nodes, next).nodes
      .some((node) => node.id === selected)
    if (!stillVisible) {
      if (id === rootNodeId.value) {
        // 折叠根节点后选中回到根节点自身，不把根任务交给详情面板
        rootSelected.value = true
        localSelection = true
        emit('task-selected', null)
        nextTick(() => { localSelection = false })
      } else {
        rootSelected.value = false
        emit('task-selected', Number(id))
      }
    }
  }

  // 布局以根节点为原点，重排不会带动视口，展开/折叠只改变其它节点的位置
  setTaskCollapsed(id, collapsing)
}

// 勾选框：切换完成状态，根节点不是真实任务，不参与
const toggleDone = (node) => {
  if (node.isRoot) return
  emit('toggle-done', Number(node.id))
}

// 截止胶囊：确定与清除都走同一条出口，转 ISO 与落库交给父级
const applyNodeDeadline = (node, value) => {
  emit('set-deadline', {
    id: Number(node.id),
    deadline: value ? new Date(value).toISOString() : null
  })
}

// 图内删除的统一出口：菜单项与快捷键共用
const emitDelete = (id) => {
  emit('delete-task', Number(id))
}

// 选中节点的更多操作菜单：只给真实任务，位置跟着当前节点走
const menuNodeId = ref(null)
const menuNode = computed(() => menuNodeId.value == null
  ? null
  : layout.value.nodes.find((node) => String(node.id) === menuNodeId.value) ?? null)

// 右键唤出时的锚点，存图内坐标，缩放平移时菜单跟着指针位置一起走；为空表示从三点按钮展开
const menuAnchor = ref(null)

// 菜单模式：选中多个节点后右键其中任一节点，菜单换成批量操作
const menuBatch = ref(false)

// 菜单项全部复用已有能力，右侧标注对应快捷键，方便用户之后直接用键盘
const MENU_ITEMS = [
  { key: 'complete-tree', label: '完成任务树', hint: '', icon: 'checks' },
  { key: 'date', label: '设置日期', hint: '', icon: 'calendar' },
  { key: 'child', label: '新建子任务', hint: 'Tab', icon: 'plus' },
  { key: 'copy', label: '复制节点树', hint: 'Ctrl+C', icon: 'copy' },
  { key: 'delete', label: '删除任务', hint: 'Del', icon: 'trash', danger: true }
]

// 批量菜单只放对多个节点有意义的操作
const BATCH_MENU_ITEMS = [
  { key: 'batch-copy', label: '复制选中节点', hint: 'Ctrl+C', icon: 'copy' },
  { key: 'batch-delete', label: '删除选中任务', hint: 'Del', icon: 'trash', danger: true }
]

const menuItems = computed(() => (menuBatch.value ? BATCH_MENU_ITEMS : MENU_ITEMS))

const closeNodeMenu = () => {
  menuNodeId.value = null
  menuAnchor.value = null
  menuBatch.value = false
}

// 三点按钮开合菜单；锚点清空，菜单回到按钮下方
const toggleNodeMenu = (node) => {
  const id = String(node.id)
  menuAnchor.value = null
  // 三点按钮永远打开单节点菜单，不沿用上一次的批量模式
  menuBatch.value = false
  menuNodeId.value = menuNodeId.value === id ? null : id
}

// 右键节点直接唤出菜单：不改变当前选中，避免顺带切换详情面板与视野；
// 锚点取指针在图内的坐标，菜单像系统右键菜单一样从这里展开
const openNodeMenuAt = (node, event) => {
  // 原地编辑保留浏览器右键菜单，选词与粘贴要用；根节点没有可操作的菜单，同样放行
  if (editingId.value != null || node.isRoot || !container.value || marquee.active) return
  event.preventDefault()

  // 右键的是已多选节点且不止一个：菜单切到批量操作；否则退出多选，保持菜单与高亮一致
  const batch = multiSelectedKeys.value.size > 1 && multiSelectedKeys.value.has(String(node.id))
  if (!batch) clearMultiSelection()
  menuBatch.value = batch

  const rect = container.value.getBoundingClientRect()
  menuAnchor.value = {
    x: (event.clientX - rect.left - view.x) / view.scale,
    y: (event.clientY - rect.top - view.y) / view.scale
  }
  menuNodeId.value = String(node.id)
}

// 菜单定位：右键从指针处展开，点按钮则贴在按钮正下方居中；
// 放不下时翻到上方，再夹进画布可见区域
const menuPosition = computed(() => {
  const node = menuNode.value
  if (!node) return { left: 0, top: 0 }
  const anchor = menuAnchor.value
  const anchorX = anchor
    ? view.x + anchor.x * view.scale
    : view.x + (node.x + nodeWidth - paddingX - moreSize / 2) * view.scale
  const anchorY = anchor
    ? view.y + anchor.y * view.scale
    : view.y + (node.y + node.height / 2) * view.scale
  const left = Math.max(8, Math.min(anchorX - (anchor ? 0 : menuWidth / 2), visibleWidth.value - menuWidth - 8))
  const gap = anchor ? 4 : 14
  const below = anchorY + gap
  const top = below + menuHeight > size.height - 8
    ? Math.max(8, anchorY - gap - menuHeight)
    : below
  return { left, top }
})

const runMenuAction = (key) => {
  const id = menuNodeId.value
  const node = menuNode.value
  const batch = menuBatch.value
  // 菜单收起会清掉定位依据，先把当前位置留给「设置日期」的面板锚点
  const pos = menuPosition.value
  closeNodeMenu()
  if (batch) {
    if (key === 'batch-copy') copySelectedAsMarkdown()
    else if (key === 'batch-delete') deleteSelectedNodes()
    return
  }
  if (id == null) return
  if (key === 'complete-tree') emit('complete-tree', Number(id))
  else if (key === 'date' && node) openMenuDatePicker(node, pos)
  else if (key === 'child') createChild(id)
  else if (key === 'copy') copySubtreeAsMarkdown(id)
  else if (key === 'delete') emitDelete(id)
}

// 点菜单外任意位置收起；菜单与触发器自身的按下都不冒泡到文档，所以这里只处理外部点击
const onMenuOutside = () => {
  closeNodeMenu()
}

// 菜单「设置日期」：把共用面板挂到菜单原位置，有截止时带出当前值，确定/清除都写回该任务
const dateAnchor = ref(null)
const dateTargetId = ref(null)
const dateValue = ref('')
const datePickerRef = ref(null)

const openMenuDatePicker = async (node, pos) => {
  dateTargetId.value = Number(node.id)
  dateValue.value = toDateTimeLocalValue(node.deadline)
  dateAnchor.value = { left: pos.left + menuWidth / 2, top: pos.top + 8 }
  await nextTick()
  datePickerRef.value?.open()
}

const applyMenuDate = (value) => {
  if (dateTargetId.value == null) return
  applyNodeDeadline({ id: dateTargetId.value }, value)
  dateTargetId.value = null
}

watch(menuNodeId, (id) => {
  if (id == null) document.removeEventListener('pointerdown', onMenuOutside)
  else document.addEventListener('pointerdown', onMenuOutside)
})

// 勾选框的紧急度描边：红=三天内（含刚过期）、橙=一周内、黄=一个月内，深色下同色系提亮
const URGENCY_CHECK_CLASS = {
  critical: 'stroke-rose-500 hover:stroke-rose-600 dark:stroke-rose-400 dark:hover:stroke-rose-300',
  urgent: 'stroke-amber-500 hover:stroke-amber-600 dark:stroke-amber-400 dark:hover:stroke-amber-300',
  soon: 'stroke-yellow-500 hover:stroke-yellow-600 dark:stroke-yellow-400 dark:hover:stroke-yellow-300'
}

// 根节点「全部任务」不是真实任务，选中状态只在图内维护
const selectNode = (node, event) => {
  // 拖拽建链接、框选或双指捏合松手后紧跟的 click 不应改变选中
  if (Date.now() - lastDragEndAt < 250 || Date.now() - lastMarqueeEndAt < 250
    || Date.now() - lastPinchEndAt < 250) return

  // 多选：根节点不参与；Shift 从锚点按图的可见顺序连选，Ctrl/⌘ 切换单个节点
  if (!node.isRoot && event && (event.metaKey || event.ctrlKey || event.shiftKey)) {
    event.preventDefault()
    closeNodeMenu()
    selectedEdgeKey.value = null
    container.value?.focus({ preventScroll: true })

    if (event.shiftKey) {
      // Shift 与 Ctrl 一样是累加：以上一次选中的节点为锚点，把兄弟区间并入现有选择
      const target = String(node.id)
      const anchor = multiAnchor.value
        || (selectedId.value && selectedId.value !== rootNodeId.value ? selectedId.value : null)
      const next = new Set(beginMultiSelection())
      const range = anchor && anchor !== target ? siblingRangeSelection(anchor, target) : null
      if (range) range.forEach(id => next.add(id))
      next.add(target)
      multiSelectedKeys.value = next
      // 锚点前进到本次点击的节点，下一次 Shift 从这里继续
      multiAnchor.value = target
      return
    }

    multiSelectedKeys.value = toggleSelection(beginMultiSelection(), String(node.id))
    multiAnchor.value = String(node.id)
    return
  }

  clearMultiSelection()
  // 普通点击也记住锚点：下一次 Shift 可直接从该节点连选
  if (!node.isRoot) multiAnchor.value = String(node.id)
  closeNodeMenu()
  selectedEdgeKey.value = null
  container.value?.focus({ preventScroll: true })

  if (node.isRoot) {
    rootSelected.value = true
    // 图内点击本身就在可见区，标记一下让 watch 跳过可见性修正
    localSelection = true
    emit('task-selected', null)
    nextTick(() => { localSelection = false })
    return
  }

  rootSelected.value = false
  // 图内点击本身就在可见区，标记一下让 watch 跳过可见性修正
  localSelection = true
  emit('task-selected', Number(node.id))
  nextTick(() => { localSelection = false })
}

// 连线选中：与节点选中互斥，选中连线时收起任务详情
const selectedEdgeKey = ref(null)

// 当前选中的连线，用于定位中点上的删除按钮
const selectedEdge = computed(() =>
  layout.value.edges.find((edge) => edge.key === selectedEdgeKey.value) ?? null)

// 当前选中的连线从普通连线里拆出单独高亮，但仍与它们同层铺在节点下层，避免遮挡折叠/展开按钮
const baseEdges = computed(() =>
  layout.value.edges.filter((edge) => edge.key !== selectedEdgeKey.value))

// 选中节点的祖先链：沿入边回溯到根，用强调色标出当前任务所在分支
const highlightedEdges = computed(() => {
  const id = selectedId.value
  const keys = new Set()
  if (!id) return keys

  const incoming = new Map()
  layout.value.edges.forEach((edge) => {
    if (!incoming.has(edge.to)) incoming.set(edge.to, [])
    incoming.get(edge.to).push(edge)
  })

  const visited = new Set([id])
  const queue = [id]
  while (queue.length > 0) {
    const current = queue.shift()
    ;(incoming.get(current) || []).forEach((edge) => {
      keys.add(edge.key)
      if (!visited.has(edge.from)) {
        visited.add(edge.from)
        queue.push(edge.from)
      }
    })
  }
  return keys
})

const selectEdge = (edge) => {
  if (!edge.deletable) return
  closeNodeMenu()
  container.value?.focus({ preventScroll: true })
  selectedEdgeKey.value = selectedEdgeKey.value === edge.key ? null : edge.key
  if (selectedEdgeKey.value) emit('task-selected', null)
}

// 新建立的链接直接走点击选线的同一条路径：强调色、加粗与中点删除按钮一起出现，
// 用户不必在一堆细灰线里找刚连上的那条。等布局更新完再找边，避免刚展开父节点时还看不到它
watch(() => props.newEdge, (link) => {
  if (!link) return
  const edge = layout.value.edges.find((item) =>
    item.from === String(link.parentId) && item.to === String(link.childId))
  if (!edge) return

  if (edge.deletable) {
    selectEdge(edge)
    return
  }
  // 根任务发出的边没有中点删除按钮，无法走点击路径，仍给出同款高亮
  selectedEdgeKey.value = edge.key
  emit('task-selected', null)
}, { flush: 'post' })

// 删除选中连线：只解除父子引用，任务本身保留
const deleteSelectedEdge = () => {
  const edge = selectedEdge.value
  if (!edge || !edge.deletable) return
  selectedEdgeKey.value = null
  emit('unlink-task', { parentId: Number(edge.from), childId: Number(edge.to) })
}

// 删除按钮两段式确认：首次点击变成待确认，再次点击才真正删除
const confirmUnlink = ref(false)

const onUnlinkClick = () => {
  if (!confirmUnlink.value) {
    confirmUnlink.value = true
    return
  }
  confirmUnlink.value = false
  deleteSelectedEdge()
}

// 切换到别的连线或取消选中时，收起待确认状态
watch(selectedEdgeKey, () => {
  confirmUnlink.value = false
})

// 布局变化后旧连线、旧节点可能已不存在，清掉悬空的选中与菜单
watch(layout, () => {
  if (selectedEdgeKey.value != null
    && !layout.value.edges.some((edge) => edge.key === selectedEdgeKey.value)) {
    selectedEdgeKey.value = null
  }
  if (menuNodeId.value != null && menuNode.value == null) closeNodeMenu()
})

// 森林索引：键盘导航与新建需要知道每个任务的父级与同级顺序
// 多父链接等价，引用节点也要计入父级的子列表，否则从第二个父级无法导航到该任务
const nodeIndex = computed(() => {
  const parentOf = new Map()
  const parentsOf = new Map()
  // null 键存放根层级任务，供同级导航使用
  const childrenOf = new Map([[null, []]])

  const walk = (node, parentId) => {
    const id = node.isRef ? String(node.targetId) : String(node.id)
    if (!childrenOf.has(id)) childrenOf.set(id, [])
    if (parentId !== null) {
      childrenOf.get(parentId)?.push(id)
      const parents = parentsOf.get(id) || []
      if (!parents.includes(parentId)) parents.push(parentId)
      parentsOf.set(id, parents)
    }
    if (node.isRef) return

    if (!parentOf.has(id)) parentOf.set(id, parentId)
    ;(node.children || []).forEach((child) => walk(child, id))
  }

  ;(props.nodes || []).forEach((root) => walk(root, null))
  return { parentOf, parentsOf, childrenOf }
})

// 多父任务在图上只画一份节点；交互优先选当前可见且展开的父级，避免跳回被折叠的分支
const visibleParentOf = (id) => {
  const parents = nodeIndex.value.parentsOf.get(String(id)) || []
  const visible = new Set(layout.value.nodes.map((node) => node.id))
  return parents.find((parentId) => visible.has(parentId) && !collapsedSet.value.has(parentId))
    ?? parents.find((parentId) => visible.has(parentId))
    ?? null
}

// Shift 连选口径：同父只取连续兄弟；跨父级只保留两端，避免把无关分支卷进来
// Shift 连选的兄弟区间：同父才取两端之间的连续兄弟，跨父级交给调用方只追加点击节点
const siblingRangeSelection = (anchorKey, targetKey) => {
  const anchorParent = visibleParentOf(anchorKey)
  if (anchorParent !== visibleParentOf(targetKey)) return null

  const visible = new Set(layout.value.nodes.map((node) => node.id))
  const siblings = [...new Set(nodeIndex.value.childrenOf.get(anchorParent) || [])]
    .filter((id) => visible.has(id))
  const start = siblings.indexOf(anchorKey)
  const end = siblings.indexOf(targetKey)
  if (start === -1 || end === -1) return null

  const [from, to] = start <= end ? [start, end] : [end, start]
  return new Set(siblings.slice(from, to + 1))
}

const selectedId = computed(() => {
  if (rootSelected.value) return rootNodeId.value
  return props.selectedTaskId == null ? null : String(props.selectedTaskId)
})

// 选中项变化时收起更多操作菜单，避免菜单残留在别的节点旁；
// 外部切换任务（列表、侧栏）时同步退出多选，避免高亮与详情不一致
watch(selectedId, () => {
  closeNodeMenu()
  if (!localSelection) clearMultiSelection()
})

// 视口动画：居中与适应视图都走同一套缓动，避免画面瞬移
let viewAnimation = null

const stopViewAnimation = () => {
  if (viewAnimation == null) return
  cancelAnimationFrame(viewAnimation)
  viewAnimation = null
}

// 缓出曲线：起步快、收尾稳，长距离移动也不会显得拖沓
const easeOutCubic = (t) => 1 - (1 - t) ** 3

const animateView = (target, duration = 320) => {
  stopViewAnimation()
  const from = { x: view.x, y: view.y, scale: view.scale }
  const start = performance.now()

  const step = (now) => {
    const progress = Math.min(1, (now - start) / duration)
    const eased = easeOutCubic(progress)
    view.x = from.x + (target.x - from.x) * eased
    view.y = from.y + (target.y - from.y) * eased
    view.scale = from.scale + (target.scale - from.scale) * eased
    if (progress < 1) {
      viewAnimation = requestAnimationFrame(step)
    } else {
      viewAnimation = null
    }
  }

  viewAnimation = requestAnimationFrame(step)
}

// 编辑时的可读档位：宽视口最多放大到 100%，够看清即可；
// 窄视口退让到刚好放得下节点，避免被裁切；基准扣掉右栏，避免放大后落在面板下面
const EDIT_SCALE = 1
const readableScale = () => Math.max(ZOOM_MIN, Math.min(
  EDIT_SCALE,
  (visibleWidth.value - 96) / nodeWidth
))

// 聚焦根节点：把根节点摆到可见区中央，缩放固定 100%；
// 可见区比节点还窄时按可用宽度缩小，避免节点被裁切；与选中项的可见性修正无关
const focusRoot = () => {
  const root = layout.value.nodes.find((node) => node.isRoot)
  if (!root || !size.width || !size.height) return
  const scale = Math.max(ZOOM_MIN, Math.min(1, (visibleWidth.value - 96) / nodeWidth))
  animateView({
    scale,
    x: visibleWidth.value / 2 - (root.x + nodeWidth / 2) * scale,
    y: size.height / 2 - (root.y + root.height / 2) * scale
  })
  viewMode.value = 'root'
}

// 右下角目标按钮：全景与聚焦根节点来回切；自由视角或停在根节点时先回到全景
const toggleViewMode = () => {
  if (viewMode.value === 'fit') focusRoot()
  else fitView()
}

// 选中项只做可见性修正（「点节点画面会跳」「选中后自动居中」）：完整可见就完全不动，
// 出界时最小平移带回；节点比可见区还大时才缩小。可见区扣掉右侧浮层，避免停在面板下面
const ensureNodeVisible = (id) => {
  const node = layout.value.nodes.find((item) => item.id === String(id))
  if (!node || !size.width || !size.height) return
  const target = revealView({
    view,
    node: { x: node.x, y: node.y, width: nodeWidth, height: node.height },
    viewport: { width: visibleWidth.value, height: size.height },
    minScale: ZOOM_MIN
  })
  if (!target) return
  viewMode.value = null
  stopViewAnimation()
  animateView(target)
}

// 「在任务图中查看」跳转定位：与选中项的可见性修正不同，这是一次显式导航，
// 目标节点居中、缩放固定 100%（不因可见区变窄而缩小），可见区扣掉右侧浮层
const centerNodeAtFullScale = (id) => {
  const node = layout.value.nodes.find((item) => item.id === String(id))
  if (!node || !size.width || !size.height) return
  const scale = 1
  viewMode.value = null
  stopViewAnimation()
  animateView({
    scale,
    x: visibleWidth.value / 2 - (node.x + nodeWidth / 2) * scale,
    y: size.height / 2 - (node.y + node.height / 2) * scale
  })
}

// 从别处选中任务时，若它被折叠隐藏，自动展开祖先链，保证选中项可见
// 图内点击本身就在可见区，由 localSelection 跳过这里的修正
let localSelection = false

watch(selectedId, (id) => {
  if (!id) return
  // 选中项已被任一父链显示时不再展开，避免选中多父任务时把用户刚折叠的父级重新打开
  if (!layout.value.nodes.some((node) => node.id === id)) {
    const { parentOf } = nodeIndex.value
    const toExpand = []
    let current = parentOf.get(id)
    // 收起全部会把根节点也折叠，展开到选中项可见为止
    while (current != null) {
      if (isTaskCollapsed(current)) toExpand.push(String(current))
      current = parentOf.get(String(current))
    }
    if (toExpand.length > 0) setTasksCollapsed(toExpand, false)
  }
  if (localSelection) {
    localSelection = false
    return
  }
  // 展开后布局会重算，等节点落位再修正可见性
  nextTick(() => ensureNodeVisible(id))
})

// 「在任务图中查看」的一次性定位：图挂载时已存在的选中态不会触发上面的修正，用 focus 目标补一次。
// 被折叠隐藏时先展开祖先链；居中到 100% 后清掉目标，避免后续重排再次把视口拉回去
const pendingFocusId = ref(props.focusTaskId == null ? null : String(props.focusTaskId))
watch([layout, () => size.width, () => size.height], () => {
  const id = pendingFocusId.value
  if (id == null) return
  if (!layout.value.nodes.some((node) => node.id === id)) {
    // 目标在整棵树里也不存在（已被删除或数据未到）时不再等待
    const { parentOf, parentsOf } = nodeIndex.value
    if (!parentOf.has(id) && !parentsOf.has(id)) {
      pendingFocusId.value = null
      return
    }
    const toExpand = []
    let current = parentOf.get(id)
    while (current != null) {
      if (isTaskCollapsed(current)) toExpand.push(String(current))
      current = parentOf.get(String(current))
    }
    if (toExpand.length > 0) setTasksCollapsed(toExpand, false)
    return
  }
  if (!size.width || !size.height) return
  pendingFocusId.value = null
  nextTick(() => centerNodeAtFullScale(id))
})

// 主方向键沿层级深入/返回，交叉方向键在同级之间移动
const axisKeys = computed(() => (direction.value === 'left'
  ? { forward: 'ArrowLeft', backward: 'ArrowRight' }
  : { forward: 'ArrowRight', backward: 'ArrowLeft' }))

const focusTask = (id) => {
  if (id == null) return
  selectedEdgeKey.value = null
  rootSelected.value = false
  emit('task-selected', Number(id))
}

const navigate = (key) => {
  const id = selectedId.value
  if (!id) return
  const { parentOf, childrenOf } = nodeIndex.value
  const { forward, backward } = axisKeys.value

  if (key === forward) {
    const children = childrenOf.get(id) || []
    if (children.length === 0) return
    // 折叠状态下向前导航先展开，避免选中看不见的节点
    if (collapsedSet.value.has(id)) {
      const node = layout.value.nodes.find((item) => item.id === id)
      if (node) toggleCollapse(node)
    }
    focusTask(children[0])
    return
  }

  if (key === backward) {
    const parent = visibleParentOf(id)
    if (parent && parent !== rootNodeId.value) focusTask(parent)
    return
  }

  const siblingParent = visibleParentOf(id) ?? parentOf.get(id)
  const siblings = childrenOf.get(siblingParent) || []
  const index = siblings.indexOf(id)
  if (index === -1) return
  const step = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
  focusTask(siblings[index + step])
}

// 新建任务：同级插到当前节点之后，子级挂到当前节点下
// 选中根节点时两者都落到顶层，父级就是根任务
const createSibling = () => {
  const id = selectedId.value
  const atRoot = id == null || id === rootNodeId.value
  const parent = atRoot
    ? rootNodeId.value
    : (visibleParentOf(id) ?? nodeIndex.value.parentOf.get(id))
  emit('create-task', {
    parentId: toTaskId(parent),
    afterId: atRoot ? null : toTaskId(id)
  })
}

// 新建子任务：默认挂在当前选中节点下，菜单从右键唤出时按菜单所属节点建
const createChild = (targetId = selectedId.value) => {
  if (!targetId) return
  emit('create-task', { parentId: toTaskId(targetId), afterId: null })
}

// 已消费的新建标记，避免提交后又被父级传入的 id 重新打开
let consumedEditId = null
// 节点文字输入框按节点 ID 收集，编辑时聚焦对应那个
const editInputs = new Map()
// 正在编辑的输入框本身：节点重建会换掉元素，结束时按它清选区比按 ID 查更可靠
let editEl = null
// 待恢复的选区：新建时全选、重建后沿用原光标位置
let editSelection = null
// 临时 ID 换成真实 ID 会让节点元素整体重建，这段窗口里的 blur 不算用户离开
let remapEdit = false
const setEditInput = (el, node) => {
  if (el) editInputs.set(String(node.id), el)
  else editInputs.delete(String(node.id))
  // 编辑中的输入框被重建后，新元素接管焦点与选区
  if (el && editingId.value === Number(node.id) && el !== editEl) {
    nextTick(() => focusEditInput(Number(node.id)))
  }
}

// 输入框与节点文字同字号同行高，随 SVG 一起缩放
const textStyle = {
  fontSize: `${fontSize}px`,
  lineHeight: `${lineHeight}px`
}

// 编辑态的行数由 measureNode 依据输入内容算出，节点与输入框一起长高，不再有行数上限
const onEditInput = (event) => {
  editingText.value = event.target.value
}

// 编辑态必须显式声明可选文本：画布容器是 select-none，继承下来会让拖选失效
const editTextStyle = (node) => ({
  ...textStyle,
  userSelect: editingId.value === Number(node.id) ? 'text' : 'none'
})

// 编辑前把过小的缩放提到可读档位（「双击后变大」），避免原地编辑时字号看不清；
// 以节点中心为锚点只缩放不移动，编辑框仍贴在节点上
const ensureEditScale = (node) => {
  const target = readableScale()
  if (view.scale >= target) return
  viewMode.value = null
  const centerX = node.x + nodeWidth / 2
  const centerY = node.y + node.height / 2
  animateView({
    x: view.x + centerX * view.scale - centerX * target,
    y: view.y + centerY * view.scale - centerY * target,
    scale: target
  })
}

// 聚焦编辑中的输入框并恢复选区。延迟执行期间编辑可能已结束或换了目标，必须复核
const focusEditInput = (id) => {
  if (id == null || editingId.value !== id) return
  const input = editInputs.get(String(id))
  if (!input) return
  // 已经由这里聚焦过就不再重设选区，否则会覆盖刚应用的全选/光标位置
  if (input === editEl && document.activeElement === input) return
  editEl = input
  input.focus({ preventScroll: true })
  const end = input.value.length
  const [start, stop] = editSelection ?? [end, end]
  input.setSelectionRange(Math.min(start, end), Math.min(stop, end))
  editSelection = null
}

// selectText 只在预填占位文字（新建任务）时全选，直接输入即可覆盖；
// 编辑已有文字时保留内容、光标落在末尾，避免误输把原文冲掉
const startEdit = (node, { selectText = false } = {}) => {
  if (!node || node.isRoot || node.isRef) return
  stopViewAnimation()
  const id = Number(node.id)
  editingId.value = id
  editingText.value = node.title
  editSelection = selectText ? [0, node.title.length] : null
  ensureEditScale(node)
  nextTick(() => focusEditInput(id))
}

const startEditById = (id) => {
  const node = layout.value.nodes.find((item) => item.id === String(id))
  if (node) startEdit(node)
}

// 结束编辑时清掉输入框与文档残留的选区：blur 不会自动取消全选，
// 否则离开节点后文字仍显示成选中态
const releaseSelection = (el) => {
  try {
    el?.setSelectionRange(0, 0)
  } catch {
    // 少数浏览器在失焦后不允许改选区，忽略即可
  }
  window.getSelection()?.removeAllRanges()
}

const finishEdit = (el) => {
  const id = editingId.value
  editingId.value = null
  editEl = null
  editSelection = null
  releaseSelection(el)
  // 交还焦点，键盘操作可以继续
  container.value?.focus({ preventScroll: true })
  return id
}

const commitEdit = (event) => {
  // 节点重建期间旧输入框会失焦，编辑交给新元素继续
  if (remapEdit) return
  const el = event?.target ?? editEl
  if (editingId.value == null) {
    releaseSelection(el)
    return
  }
  // 行内空白压成单个空格，但保留 Shift+Enter 的手工换行；首尾空行丢弃
  const title = editingText.value
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
  const id = finishEdit(el)
  if (!title) return
  const node = layout.value.nodes.find((item) => item.id === String(id))
  if (node && node.title === title) return
  emit('rename-task', { id, title })
}

const cancelEdit = () => {
  finishEdit(editEl)
}

const onEditKeydown = (event) => {
  if (event.key === 'Enter') {
    // Shift+Enter 插入手工换行，交给输入框默认行为；单独回车仍然提交
    if (event.shiftKey) return
    event.preventDefault()
    commitEdit(event)
  } else if (event.key === 'Escape') {
    event.preventDefault()
    cancelEdit()
  }
}

// 新建任务的临时 ID → 真实 ID：sync:id-replaced 给出替换关系，
// 用来区分「同一次新建换号」与「又新建了一条」
const editIdAliases = new Map()
const handleEditIdReplaced = (event) => {
  const { tempId, realId } = event.detail || {}
  if (tempId == null || realId == null) return
  if (editIdAliases.size > 50) editIdAliases.clear()
  editIdAliases.set(String(tempId), String(realId))
}

// 新建后父级指定要重命名的任务，等它出现在布局里再打开输入框
watch([() => props.editTaskId, layout], ([id], [prevId]) => {
  const previousKey = prevId == null ? null : String(prevId)
  const aliasTarget = previousKey == null ? null : editIdAliases.get(previousKey)
  if (aliasTarget != null) editIdAliases.delete(previousKey)

  const { remap, consumedId, shouldStart } = resolveEditRequest({
    id,
    prevId,
    consumedId: consumedEditId,
    editingPrev: editingId.value === Number(prevId),
    replaced: aliasTarget != null && aliasTarget === String(id)
  })

  if (remap) {
    consumedEditId = consumedId
    // 把旧输入框当前的选区带到重建后的新元素上，全选与已输入内容都不丢
    const el = editEl
    editSelection = el && document.activeElement === el
      ? [el.selectionStart, el.selectionEnd]
      : null
    editingId.value = Number(id)
    remapEdit = true
    nextTick(() => { remapEdit = false })
  }
  if (!shouldStart) return
  // 新节点还没进布局时先不消费，等布局补齐后同一次请求再试
  const node = layout.value.nodes.find((item) => item.id === String(id))
  if (!node) return
  consumedEditId = id
  startEdit(node, { selectText: true })
})

// 剪辑板写入：优先异步剪贴板 API，局域网 http 等非安全上下文退回隐藏输入框 + execCommand，
// 避免复制功能在这些环境下静默失效；返回是否写入成功，供轻提示区分成功与失败
const writeClipboard = async (text) => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 权限被拒或被策略拦截时继续走兜底方案
  }
  const input = document.createElement('textarea')
  try {
    input.value = text
    input.setAttribute('readonly', '')
    input.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(input)
    input.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    input.remove()
  }
}

// 复制为 Markdown 树状列表：选中节点连同全部后代，只取标题，不受折叠影响。
// 多父任务在图里只画一份、以引用节点出现在其它父级下，向下遍历时跳过引用，避免重复与成环
const buildMarkdownLines = (ids) => {
  const byId = new Map()
  const collect = (node) => {
    if (node.isRef) return
    const nodeId = String(node.id)
    if (!byId.has(nodeId)) byId.set(nodeId, node)
    ;(node.children || []).forEach(collect)
  }
  ;(props.nodes || []).forEach(collect)

  const lines = []
  const visited = new Set()
  const render = (node, depth) => {
    const nodeId = String(node.id)
    if (visited.has(nodeId)) return
    visited.add(nodeId)
    // 节点标题可能含手工换行，复制成 Markdown 时压成一行，避免打断列表结构
    lines.push(`${'  '.repeat(depth)}- ${(node.title || '未命名任务').replace(/\s*\n\s*/g, ' ')}`)
    ;(node.children || []).forEach((child) => {
      if (!child.isRef) render(child, depth + 1)
    })
  }

  ids.forEach((id) => {
    const start = byId.get(String(id))
    if (start) render(start, 0)
  })
  return lines
}

const copySubtreeAsMarkdown = async (id) => {
  const lines = buildMarkdownLines([id])
  if (!lines.length) return
  const copied = await writeClipboard(lines.join('\n'))
  emit('notify', {
    message: copied ? `已复制 ${lines.length} 个任务为 Markdown` : '复制失败，请检查浏览器剪贴板权限'
  })
}

// 多选复制：多个子树按选择顺序拼接，重复与父子重叠由 visited 去重
// 多选复制：只复制选中的节点本身，不展开子节点；顺序按选择顺序，重复 ID 自动去重
const copySelectedAsMarkdown = async () => {
  const byId = new Map()
  const collect = (node) => {
    if (node.isRef) return
    const nodeId = String(node.id)
    if (!byId.has(nodeId)) byId.set(nodeId, node)
    ;(node.children || []).forEach(collect)
  }
  ;(props.nodes || []).forEach(collect)

  const lines = [...multiSelectedKeys.value]
    .map(id => byId.get(String(id)))
    .filter(Boolean)
    .map(node => `- ${(node.title || '未命名任务').replace(/\s*\n\s*/g, ' ')}`)

  if (!lines.length) return
  const copied = await writeClipboard(lines.join('\n'))
  emit('notify', {
    message: copied ? `已复制 ${lines.length} 个任务为 Markdown` : '复制失败，请检查浏览器剪贴板权限'
  })
}

// 批量删除：交给上层一次性落库并整批撤销；父子同选时上层跳过已被祖先带走的后代
const deleteSelectedNodes = () => {
  const ids = [...multiSelectedKeys.value]
    .map(id => Number(id))
    .filter(id => Number.isFinite(id))
  clearMultiSelection()
  if (ids.length === 0) return
  emit('delete-tasks', ids)
}

// 粘贴目标：多选时取第一个选中节点，否则取当前单选节点；根节点等于顶层任务的父级
const pasteTargetId = () => {
  for (const id of multiSelectedKeys.value) return id
  return selectedId.value
}

// 把剪贴板文本在选中节点下建子树：列表还原层级，其它纯文本建一个子节点
// 机制见 docs/src/content/docs/dev/logic/graph-paste.md
const pasteFromText = (text) => {
  const target = pasteTargetId()
  if (target == null) return false
  const trees = parsePastedTasks(text)
  if (!trees.length) return false
  emit('create-task', { parentId: toTaskId(target), afterId: null, paste: trees })
  return true
}

// 剪贴板事件读取无需权限；记下是否已处理，供 keydown 判断要不要走异步读取兜底
let pasteHandled = false

const onPaste = (event) => {
  // 节点内编辑、日期面板输入框等可编辑元素自己处理粘贴
  if (editingId.value != null) return
  if (event.target?.closest?.('input, textarea, [contenteditable="true"]')) return
  if (!pasteFromText(event.clipboardData?.getData('text/plain') ?? '')) return
  event.preventDefault()
  pasteHandled = true
}

// 画布快捷键：选中节点后按 Ctrl/Cmd+C 复制子树为 Markdown，其余组合键留给浏览器
const onKeydown = (event) => {
  const id = selectedId.value
  // 部分浏览器不在非编辑区派发 paste 事件，Ctrl+V 后补一次异步读取兜底
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'v') {
    if (pasteTargetId() == null || !navigator.clipboard?.readText) return
    pasteHandled = false
    setTimeout(() => {
      if (pasteHandled || editingId.value != null) return
      navigator.clipboard.readText()
        .then((text) => { pasteFromText(text) })
        .catch(() => emit('notify', { message: '无法读取剪贴板，请允许读取权限后重试' }))
    }, 0)
    return
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'c') {
    // 多选时一次复制所有选中子树；单节点沿用原有复制
    if (multiSelectedKeys.value.size > 1) {
      event.preventDefault()
      copySelectedAsMarkdown()
      return
    }
    if (!id) return
    event.preventDefault()
    copySubtreeAsMarkdown(id)
    return
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return

  switch (event.key) {
    case 'Enter':
      event.preventDefault()
      createSibling()
      return
    case 'Tab':
      event.preventDefault()
      createChild()
      return
    case 'F2':
      event.preventDefault()
      if (id && id !== rootNodeId.value) startEditById(id)
      return
    case 'Delete':
    case 'Backspace':
      // 选中连线时优先删除连线，否则删除任务
      if (selectedEdgeKey.value != null) {
        event.preventDefault()
        deleteSelectedEdge()
        return
      }
      // 多选时一次删除所有选中任务
      if (multiSelectedKeys.value.size > 1) {
        event.preventDefault()
        deleteSelectedNodes()
        return
      }
      if (!id || id === rootNodeId.value) return
      event.preventDefault()
      emitDelete(id)
      return
    case ' ':
      if (!id || id === rootNodeId.value) return
      event.preventDefault()
      emit('toggle-done', Number(id))
      return
    case 'Escape':
      if (multiSelectedKeys.value.size > 0) {
        clearMultiSelection()
        return
      }
      if (selectedEdgeKey.value != null) {
        selectedEdgeKey.value = null
        return
      }
      rootSelected.value = false
      emit('task-selected', null)
      return
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight':
      event.preventDefault()
      navigate(event.key)
      return
    default:
  }
}

// 点击空白画布取消选中：连线选中与节点选中一并清掉。
// 拖动平移松手后浏览器仍会补发 click，这里按位移与时间窗识别并忽略，避免拖动画布丢选中
const onCanvasClick = () => {
  if (Date.now() - lastPanEndAt < 250 || Date.now() - lastPinchEndAt < 250) return
  selectedEdgeKey.value = null
  rootSelected.value = false
  clearMultiSelection()
  closeNodeMenu()
  if (selectedId.value != null) emit('task-selected', null)
  // 画布点击会 stop 冒泡，外部点击收起浮层侧栏需要这个事件来补
  emit('background-click')
}

// 滚轮模式在一次连续滚动序列内锁定：起始落在选中项上就缩放，否则平移，
// 中途指针扫过节点也不切换，避免滚动过程中画面突然变焦
let wheelMode = null
let wheelIdleTimer = null

const resetWheelMode = () => {
  wheelMode = null
  clearTimeout(wheelIdleTimer)
  wheelIdleTimer = null
}

// 指针是否落在当前选中项上：选中节点看节点本身，选中连线看连线热区
const isOnSelection = (target) => {
  if (!(target instanceof Element)) return false
  const nodeEl = target.closest('[data-mm-node]')
  if (nodeEl) return selectedId.value != null && nodeEl.dataset.mmNode === selectedId.value
  const edgeEl = target.closest('[data-mm-edge]')
  if (edgeEl) return selectedEdgeKey.value != null && edgeEl.dataset.mmEdge === selectedEdgeKey.value
  return false
}

// 滚轮：指针在选中项上时缩放，其余位置上下平移画布
const onWheel = (event) => {
  const el = container.value
  if (!el) return
  closeNodeMenu()
  hasInteracted = true
  // 手动缩放/平移即离开目标按钮档位
  viewMode.value = null
  // 手动缩放/平移优先，打断正在进行的视口动画
  stopViewAnimation()

  // 行/页模式滚轮（部分鼠标与触控板）换算成像素
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? (size.height || 800) : 1
  const deltaX = event.deltaX * unit
  const deltaY = event.deltaY * unit

  // 指针停在右下角视图控件上时按缩放处理（与 ± 按钮一致，围绕可见区中心）；
  // Ctrl/Cmd + 滚轮在任意位置缩放（触控板双指捏合也会带上 ctrlKey），
  // 其余位置沿用「选中项上缩放、空白处平移」的既有手势
  const onControls = event.target instanceof Element
    && !!event.target.closest('[data-mm-view-controls]')
  const zoomModifier = event.ctrlKey || event.metaKey
  if (zoomModifier || onControls) {
    wheelMode = 'zoom'
  } else if (wheelMode === null) {
    wheelMode = isOnSelection(event.target) ? 'zoom' : 'pan'
  }

  // 停止滚动一小段时间后解锁，下一次滚动重新按落点判定
  clearTimeout(wheelIdleTimer)
  wheelIdleTimer = setTimeout(resetWheelMode, 220)

  if (wheelMode === 'pan') {
    view.x -= deltaX
    view.y -= deltaY
    return
  }

  // 触摸板捏合走 ctrlKey + 小增量 wheel，灵敏度比鼠标滚轮高一档，并限制单次跳变；
  // 普通滚轮与 Ctrl+鼠标滚轮继续沿用原先的滚轮速率
  const trackpadPinch = zoomModifier && event.deltaMode === 0 && Math.abs(event.deltaY) < 50
  const zoomDelta = trackpadPinch ? Math.max(-40, Math.min(40, event.deltaY)) : deltaY
  const zoomRate = trackpadPinch ? 0.01 : 0.0015

  // 以指针位置为中心缩放，避免缩放后视线漂移；在视图控件上则围绕可见区中心缩放
  const rect = el.getBoundingClientRect()
  const pointerX = onControls ? visibleWidth.value / 2 : event.clientX - rect.left
  const pointerY = onControls ? size.height / 2 : event.clientY - rect.top
  const nextScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.scale * Math.exp(-zoomDelta * zoomRate)))
  const ratio = nextScale / view.scale

  view.x = pointerX - (pointerX - view.x) * ratio
  view.y = pointerY - (pointerY - view.y) * ratio
  view.scale = nextScale
}

let panStart = { x: 0, y: 0, originX: 0, originY: 0 }
let panMoved = false
// 本次平移是否从根节点按起：松手后按位移分派选中或平移
let panFromRoot = false
let lastPanEndAt = 0

// 双指捏合手势：只跟踪从画布开始的触点；第二指落下时进入捏合，
// 结束后等所有手指抬起再恢复单指操作，期间抑制合成点击
const pinchPointers = new Map()
const pinch = {
  active: false,
  ids: [],
  startDistance: 1,
  baseScale: 1,
  worldX: 0,
  worldY: 0
}
let lastPinchEndAt = 0
let pinchSuppressUntilRelease = false
// Safari 触摸板捏合使用 gesture 事件而不是带 ctrlKey 的 wheel
let gestureBase = null

// 只有 inside 才算「拖进节点」，槽位落点由虚节点提示，目标父节点高亮
const isDropInside = (node) => dragState.targetId === node.id && dragState.dropPosition === 'inside'

// 拖拽中的源节点淡出，视线交给影子节点；拉线建链接时源节点保持原样。
// 编辑中的节点不套完成态的变暗，否则输入时读不清文字
const nodeOpacity = (node) => {
  if (editingId.value === Number(node.id)) return 1
  if (dragState.active && dragState.moved && !dragState.fromToggle && node.id === dragState.sourceId) return 0.3
  return node.completed_at ? 0.55 : 1
}

// 屏幕坐标换算成画布坐标，供命中检测、拉线与拖拽影子使用
const toGraphPoint = (event) => {
  const rect = container.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return {
    x: (event.clientX - rect.left - view.x) / view.scale,
    y: (event.clientY - rect.top - view.y) / view.scale
  }
}

// 按钮拉线的落点：以指针点到节点矩形的间距判定，按屏幕像素外扩一圈，
// 指针不必精确压在目标上。多个节点同时进入范围时取中心最近的，避免在两者之间抖动。
// 余量按屏幕像素折算，缩小时仍保持手感，但设上限，防止缩小后跨到相邻节点。
// 拖节点不走这里：拖节点的落点只由指针所在位置决定（节点内 / 子级列空隙）。
const LINK_HIT_PADDING = 24
const LINK_HIT_PADDING_MAX = 48
const linkHitPadding = () => Math.min(LINK_HIT_PADDING / view.scale, LINK_HIT_PADDING_MAX)
const linkTargetAtRect = (rect) => {
  const padding = linkHitPadding()
  let nearest = null
  let nearestDistance = Infinity
  for (const node of hitLayout.value.nodes) {
    if (node.id === dragState.sourceId || node.isRef || node.isPlaceholder) continue
    // 两矩形之间的空隙：相交或接触时为 0，否则取横向/纵向最近的一段
    const gapX = Math.max(node.x - (rect.x + rect.width), rect.x - (node.x + nodeWidth), 0)
    const gapY = Math.max(node.y - (rect.y + rect.height), rect.y - (node.y + node.height), 0)
    if (Math.hypot(gapX, gapY) > padding) continue
    // 同时进入余量范围的节点可能不止一个，取中心最近的
    const dx = node.x + nodeWidth / 2 - (rect.x + rect.width / 2)
    const dy = node.y + node.height / 2 - (rect.y + rect.height / 2)
    const distance = Math.hypot(dx, dy)
    if (distance >= nearestDistance) continue
    nearest = node
    nearestDistance = distance
  }
  return nearest
}

// 点是否落在节点矩形内
const insideNode = (node, point) => point.x >= node.x && point.x <= node.x + nodeWidth
  && point.y >= node.y && point.y <= node.y + node.height

// 源节点在指定父级下的兄弟顺序（child_ids 顺序，引用节点不占位）；找不到父级返回 null
const siblingIdsOf = (parentId) => {
  const target = String(parentId)
  let result = null
  const walk = (nodes) => {
    for (const node of nodes) {
      if (result) return
      if (node.isRef) continue
      if (String(node.id) === target) {
        // 多父任务在其它父链上以引用节点出现，按被引用任务 id 计入顺序
        result = (node.children || []).map((child) => String(child.isRef ? child.targetId : child.id))
        return
      }
      walk(node.children || [])
    }
  }
  walk(props.nodes || [])
  return result
}

// 按锚点插入后顺序与现在一致时视为没有落点：从自己位置开始拖动不该立刻出现预览
const insertKeepsOrder = (band, sourceId) => keepsOriginalOrder(siblingIdsOf(band.parentId), band, sourceId)

// 指针靠近叶子节点的加号位置就显示：按到控制点的屏幕距离判定，不必先进入节点。
// 指针仍在节点矩形内时沿用原来的悬停显示，避免停在节点中间反而把加号收掉。
// 平移或拖拽期间不参与判定，避免画布移动时按钮闪烁。
const updateLeafControlHover = (event) => {
  if (panning.value || dragState.active) return
  const point = toGraphPoint(event)
  const radius = LEAF_CONTROL_REVEAL / view.scale
  const radiusSq = radius * radius
  let inside = null
  let nearest = null
  let nearestDistance = Infinity
  for (const node of hitLayout.value.nodes) {
    if (node.isRoot || node.childCount > 0) continue
    if (point.x >= node.x && point.x <= node.x + nodeWidth
      && point.y >= node.y && point.y <= node.y + node.height) {
      inside = node
      continue
    }
    const dx = point.x - (node.x + node.controlX)
    const dy = point.y - (node.y + node.controlY)
    const distance = dx * dx + dy * dy
    if (distance > radiusSq || distance >= nearestDistance) continue
    nearest = node
    nearestDistance = distance
  }
  const target = inside || nearest
  if (target) holdLeafControl(target)
  else releaseLeafControl()
}

const onNodePointerDown = (event, node) => {
  if (event.button !== 0 || node.isRef) return
  // 根节点不参与建链接：按住它等同按住空白处，直接拖动整张图
  if (node.isRoot) {
    onPointerDown(event, true)
    return
  }
  // 编辑中不启动拖拽建链接，避免在节点内拖选文字时被拖走
  if (editingId.value != null) return
  startDrag(event, node.id, false)
}

// 出边按钮按下：可能是单击折叠/新建，也可能拖出链接，先按拖拽跟踪，移动超过阈值才算拖拽
const onTogglePointerDown = (event, node) => {
  if (event.button !== 0 || node.isRoot) return
  startDrag(event, node.id, true)
}

// 拖拽结束后的 click 不再触发折叠或新建，避免拖完顺手多建一个任务
// 有子任务时是折叠开关，叶子节点上用来新建子任务
const onToggleClick = (node) => {
  if (Date.now() - lastDragEndAt < 250 || Date.now() - lastPinchEndAt < 250) return
  if (node.childCount > 0) {
    toggleCollapse(node)
    return
  }
  emit('create-task', { parentId: Number(node.id), afterId: null })
}

// 源任务在森林里的全部父级：真实节点的 parent_id 与各路引用节点的 parent_id 都算，
// 多父任务拖到任一条父链的父节点上都视为原地不动
const collectParentIds = (forest, sourceId) => {
  const id = String(sourceId)
  const ids = new Set()
  const walk = (nodes) => {
    for (const node of nodes) {
      const matches = node.isRef ? String(node.targetId) === id : String(node.id) === id
      if (matches && node.parent_id != null) ids.add(String(node.parent_id))
      walk(node.children || [])
    }
  }
  walk(forest || [])
  return [...ids]
}

// 多父任务的兄弟命中：在它所有父级里选视图位置离影子中心最近的，插到那条父链的兄弟序列。
// 父级不在视图里（折叠或不在可见集）就不参与，找不到时退回显示父级。
const nearestVisibleParentId = (target, center) => {
  const ids = collectParentIds(props.nodes, target.id)
  if (ids.length <= 1) return ids[0] ?? target.parent_id ?? null
  let best = null
  let bestDistance = Infinity
  for (const id of ids) {
    const node = hitLayout.value.nodes.find((item) => String(item.id) === id)
    if (!node) continue
    const distance = Math.hypot(
      center.x - (node.x + nodeWidth / 2),
      center.y - (node.y + node.height / 2)
    )
    if (distance >= bestDistance) continue
    best = id
    bestDistance = distance
  }
  return best ?? ids[0] ?? target.parent_id ?? null
}

const startDrag = (event, sourceId, fromToggle) => {
  closeNodeMenu()
  hasInteracted = true
  draggingLeafId.value = fromToggle ? String(sourceId) : null
  dragStart = { x: event.clientX, y: event.clientY }
  // 记录按下点在源节点内的位置，影子节点全程保持这个偏移，指针就像捏着原件在拖
  const source = layout.value.nodes.find((node) => node.id === sourceId)
  const origin = source ? toGraphPoint(event) : null
  dragState.grab = origin ? { x: origin.x - source.x, y: origin.y - source.y } : { x: 0, y: 0 }
  dragState.active = true
  dragState.sourceId = sourceId
  dragState.targetId = null
  dragState.dropPosition = 'inside'
  dragState.preview = null
  dragState.shadow = null
  dragState.childBand = null
  dragState.sourceHeight = source?.height ?? 0
  dragState.parentIds = collectParentIds(props.nodes, sourceId)
  dragState.moved = false
  dragState.fromToggle = fromToggle
  // 不用 pointer capture：它会把 click 改派到画布，节点自身的选中与双击会失效
  window.addEventListener('pointermove', onDragMove)
  window.addEventListener('pointerup', onDragEnd)
  window.addEventListener('pointercancel', onDragEnd)
}

// 拉线预览复用正式连线的三次贝塞尔规则：起点沿出边法线离开，终点水平收尾，
// 与真实连线进入子节点的方向一致；控制点与终点同高，箭头因此始终水平
const previewCurve = (start, end) => {
  const bend = Math.max(20, Math.abs(end.x - start.x) * 0.5)
  const c1 = { x: start.x + start.dx * bend, y: start.y + start.dy * bend }
  // 终点切线朝指针一侧的水平方向，控制点落在终点后方
  const approach = Math.sign(end.x - start.x) || start.dx
  const c2 = { x: end.x - approach * bend, y: end.y }
  return `M${start.x} ${start.y} C${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${end.x} ${end.y}`
}

// 拖拽中的实时反馈：按钮拉线从出边连向指针并画预览线；
// 拖节点让实节点卡片跟随指针，落点只按指针位置判定（节点内 / 子级列空隙）
const updateDrag = (event) => {
  const source = layout.value.nodes.find((node) => node.id === dragState.sourceId)
  if (!source) return
  const point = toGraphPoint(event)

  // 从折叠/加号按钮拉线：终点就是指针位置，按指针到节点的距离判定落点
  if (dragState.fromToggle) {
    dragState.preview = previewCurve(outAnchor(source), point)
    const hit = linkTargetAtRect({ x: point.x, y: point.y, width: 0, height: 0 })
    dragState.childBand = null
    dragState.targetId = hit ? hit.id : null
    // 按钮拉线只建链接，落点语义固定为「成为它子级」
    dragState.dropPosition = 'inside'
    return
  }

  // 拖节点：实节点卡片跟着指针走；落点判定以被拖节点的中心为准，而不是鼠标位置
  dragState.preview = null
  dragState.shadow = {
    node: source,
    x: point.x - dragState.grab.x,
    y: point.y - dragState.grab.y
  }
  const center = {
    x: dragState.shadow.x + nodeWidth / 2,
    y: dragState.shadow.y + source.height / 2
  }

  // 中心还在源节点原位置：拖动尚未离开，不产生落点预览
  const origin = hitLayout.value.nodes.find((node) => node.id === dragState.sourceId)
  if (origin && insideNode(origin, center)) {
    dragState.childBand = null
    dragState.targetId = null
    dragState.dropPosition = 'inside'
    return
  }

  // 拖到节点上：按影子与节点的竖直重叠度判定，达到阈值即命中该节点（成为它的子级），
  // 与面积/交并比无关。拖到自己的父节点上直接无操作，不预览也不提醒
  const overlap = findVerticalDropTarget({
    nodes: hitLayout.value.nodes,
    rect: { x: dragState.shadow.x, y: dragState.shadow.y, width: nodeWidth, height: source.height },
    nodeWidth,
    sourceId: dragState.sourceId,
    direction: direction.value
  })
  if (overlap) {
    const { node: target, inside } = overlap
    if (inside) {
      // 根节点不接受落点；拖到自己的任一父节点上等同于原地不动，静默无操作
      if (target.isRoot || dragState.parentIds.includes(String(target.id))) {
        dragState.childBand = null
        dragState.targetId = null
        dragState.dropPosition = 'inside'
        return
      }
      // 拖进该节点：虚节点作为它的最后一个子级，虚线链接一起显示插入后的效果，
      // 与插序槽位、叶子出边区共用同一套预览
      dragState.childBand = { parentId: String(target.id), index: null, beforeId: null, afterId: null }
      dragState.targetId = target.id
      dragState.dropPosition = 'inside'
      return
    }

    // 竖直重叠不足阈值：算插到它前/后，按影子中心在它上半还是下半决定方向。
    // 多父任务选视图里最近的父级，插到那条父链的兄弟序列
    const position = center.y < target.y + target.height / 2 ? 'before' : 'after'
    const edgeBand = childEdgeBand(target, position, nearestVisibleParentId(target, center))
    const keeps = edgeBand ? insertKeepsOrder(edgeBand, dragState.sourceId) : false
    dragState.childBand = keeps ? null : edgeBand
    dragState.targetId = keeps ? null : (edgeBand?.parentId ?? null)
    dragState.dropPosition = 'inside'
    return
  }

  // 中心在叶子节点出边区（右侧/左侧一小段）：命中该叶子，落点语义为成为它的子级
  const leaf = findLeafEdgeTarget({
    nodes: hitLayout.value.nodes,
    point: center,
    nodeWidth,
    direction: direction.value,
    padding: linkHitPadding(),
    sourceId: dragState.sourceId
  })
  if (leaf) {
    dragState.childBand = { parentId: String(leaf.id), index: 0, beforeId: null, afterId: null }
    dragState.targetId = String(leaf.id)
    dragState.dropPosition = 'inside'
    return
  }

  // 中心在父级可见子级列的空隙里：命中父节点（子级列两侧之外不算）
  const band = findChildGapTarget({
    nodes: hitLayout.value.nodes,
    rect: { x: center.x, y: center.y, width: 0, height: 0 },
    nodeWidth,
    sourceId: dragState.sourceId,
    padding: linkHitPadding()
  })
  const keeps = band ? insertKeepsOrder(band, dragState.sourceId) : false
  dragState.childBand = keeps ? null : band
  dragState.targetId = keeps ? null : (band?.parentId ?? null)
  dragState.dropPosition = 'inside'
}

const onDragMove = (event) => {
  if (!dragState.active) return
  if (!dragState.moved) {
    const distance = Math.hypot(event.clientX - dragStart.x, event.clientY - dragStart.y)
    if (distance < 4) return
    dragState.moved = true
  }
  updateDrag(event)
}

const removeDragListeners = () => {
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
}

// 清掉拖拽状态并返回结束前的落点信息；双指捏合介入时不提交落点
const resetDragState = (event) => {
  const { active, sourceId, targetId, dropPosition, moved, fromToggle, childBand } = dragState
  dragState.active = false
  dragState.sourceId = null
  dragState.targetId = null
  dragState.dropPosition = 'inside'
  dragState.preview = null
  dragState.shadow = null
  dragState.childBand = null
  dragState.moved = false
  dragState.fromToggle = false
  draggingLeafId.value = null
  // 松手后按指针位置重新判定加号，避免拉线结束时按钮状态停在源节点上
  if (event?.type === 'pointerup') updateLeafControlHover(event)
  return { active, sourceId, targetId, dropPosition, moved, fromToggle, childBand }
}

const cancelDragForPinch = () => {
  removeDragListeners()
  resetDragState(null)
}

const onDragEnd = (event) => {
  removeDragListeners()
  const { active, sourceId, targetId, dropPosition, moved, fromToggle, childBand } = resetDragState(event)
  const dragged = active && moved
  if (!dragged) return

  // 拖拽结束后紧跟的 click 不应再改变选中或触发折叠
  lastDragEndAt = Date.now()
  if (!targetId) return
  // 拖节点：落点成为父或兄弟；拖折叠/加号按钮：源节点成为父，且只建立链接。
  // 带出两侧父级，前后插序才能落在用户看到的那条兄弟序列里
  const source = layout.value.nodes.find((node) => node.id === sourceId)
  const target = layout.value.nodes.find((node) => node.id === targetId)

  // 槽位落点：按锚点插入到父级子级列表；插回原位置时顺序不变，不必提交。
  // 无锚点说明父级当前没有可见子级（叶子出边区），直接成为它的子任务
  if (childBand) {
    const anchorId = childBand.beforeId ?? childBand.afterId
    if (anchorId == null) {
      emit('drop-task', {
        parentId: Number(childBand.parentId),
        childId: Number(sourceId),
        position: 'inside',
        sourceParentId: source?.parent_id ?? null
      })
      return
    }
    if (insertKeepsOrder(childBand, sourceId)) return
    emit('drop-task', {
      parentId: Number(childBand.parentId),
      childId: Number(sourceId),
      position: 'inside',
      insertBeforeId: childBand.beforeId != null ? Number(childBand.beforeId) : null,
      insertAfterId: childBand.afterId != null ? Number(childBand.afterId) : null,
      sourceParentId: source?.parent_id ?? null
    })
    return
  }

  emit('drop-task', fromToggle
    ? { parentId: Number(sourceId), childId: Number(targetId), linkOnly: true }
    : {
      parentId: Number(targetId),
      childId: Number(sourceId),
      position: dropPosition,
      sourceParentId: source?.parent_id ?? null,
      targetParentId: target?.parent_id ?? null
    })
}

const onPointerDown = (event, fromRoot = false) => {
  if (event.button !== 0) return
  if (pinch.active || pinchSuppressUntilRelease) return
  // 平移画布时收起更多操作菜单，避免菜单悬在原地
  closeNodeMenu()
  confirmUnlink.value = false
  hasInteracted = true
  // 拖拽平移会改变视口，目标按钮档位不再成立
  viewMode.value = null
  // 拖拽平移优先，打断正在进行的视口动画
  stopViewAnimation()
  panning.value = true
  panMoved = false
  panFromRoot = fromRoot
  panStart = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
  container.value?.setPointerCapture(event.pointerId)
}

const onPointerMove = (event) => {
  if (pinch.active || pinchSuppressUntilRelease) return
  updateLeafControlHover(event)
  // 框选期间只更新矩形与命中，不触发画布平移
  if (marquee.active) {
    const rect = container.value?.getBoundingClientRect()
    if (rect) {
      marquee.currentX = event.clientX - rect.left
      marquee.currentY = event.clientY - rect.top
      if (Math.hypot(marquee.currentX - marquee.startX, marquee.currentY - marquee.startY) >= 4) {
        updateMarqueeSelection()
      }
    }
    return
  }
  if (!panning.value) return
  if (!panMoved) {
    const distance = Math.hypot(event.clientX - panStart.x, event.clientY - panStart.y)
    if (distance < 4) return
    panMoved = true
  }
  view.x = panStart.originX + (event.clientX - panStart.x)
  view.y = panStart.originY + (event.clientY - panStart.y)
}

// Ctrl/⌘ + 按下开始框选；原地短按仍按 Ctrl 点击切换节点
const onMarqueePointerDown = (event) => {
  if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return
  if (editingId.value != null || !container.value) return
  // 只在画布上开始框选，菜单与视图控件保持原交互
  if (!event.target.closest?.('svg')) return

  event.preventDefault()
  event.stopPropagation()
  closeNodeMenu()
  selectedEdgeKey.value = null
  confirmUnlink.value = false
  hasInteracted = true

  const rect = container.value.getBoundingClientRect()
  marquee.active = true
  marquee.startX = event.clientX - rect.left
  marquee.startY = event.clientY - rect.top
  marquee.currentX = marquee.startX
  marquee.currentY = marquee.startY
  marquee.startNodeKey = event.target.closest('[data-mm-node]')?.dataset.mmNode ?? null
  marquee.baseKeys = new Set(beginMultiSelection())
  marquee.lastHitKey = null
  container.value.setPointerCapture(event.pointerId)
}

// 框选实时命中：以开始框选时的选择为底，节点框与矩形有交集就加入
const updateMarqueeSelection = () => {
  if (!container.value) return
  // 屏幕坐标换回图内坐标
  const toWorld = (x, y) => ({ x: (x - view.x) / view.scale, y: (y - view.y) / view.scale })
  const a = toWorld(marquee.startX, marquee.startY)
  const b = toWorld(marquee.currentX, marquee.currentY)
  const left = Math.min(a.x, b.x)
  const right = Math.max(a.x, b.x)
  const top = Math.min(a.y, b.y)
  const bottom = Math.max(a.y, b.y)

  const next = new Set(marquee.baseKeys || [])
  let lastHitKey = null
  layout.value.nodes.forEach((node) => {
    if (node.isPlaceholder || node.isRoot) return
    const overlaps = node.x < right && node.x + nodeWidth > left && node.y < bottom && node.y + node.height > top
    if (!overlaps) return
    const key = String(node.id)
    next.add(key)
    lastHitKey = key
  })
  multiSelectedKeys.value = next
  marquee.lastHitKey = lastHitKey
}

// 框选结束：拖动过就保留实时命中结果；未拖动则按 Ctrl 点击处理
const finishMarquee = () => {
  const moved = Math.hypot(marquee.currentX - marquee.startX, marquee.currentY - marquee.startY) >= 4
  const { startNodeKey: nodeKey } = marquee
  marquee.active = false
  marquee.startNodeKey = null
  // 松手后浏览器补发的 click 不再参与选择
  lastPanEndAt = Date.now()
  lastMarqueeEndAt = Date.now()
  if (!container.value) {
    marquee.baseKeys = null
    marquee.lastHitKey = null
    return
  }

  if (!moved) {
    marquee.baseKeys = null
    marquee.lastHitKey = null
    if (!nodeKey || nodeKey === rootNodeId.value) return
    multiSelectedKeys.value = toggleSelection(beginMultiSelection(), nodeKey)
    multiAnchor.value = nodeKey
    container.value.focus({ preventScroll: true })
    return
  }

  // 补齐最后一次指针位置，锚点落到最后一个命中的节点
  updateMarqueeSelection()
  if (marquee.lastHitKey) multiAnchor.value = marquee.lastHitKey
  marquee.baseKeys = null
  marquee.lastHitKey = null
  container.value.focus({ preventScroll: true })
}

const endPan = () => {
  if (marquee.active) {
    finishMarquee()
    return
  }
  if (!panning.value) return
  panning.value = false
  if (panMoved) {
    // 真正发生过平移才记录时间，纯点击仍按点击处理
    lastPanEndAt = Date.now()
  } else if (panFromRoot) {
    // 指针捕获会把 click 改派到画布，按在根节点上的点击在这里补成选中
    lastPanEndAt = Date.now()
    const root = layout.value.nodes.find((node) => node.isRoot)
    if (root) selectNode(root)
  }
  panMoved = false
  panFromRoot = false
}

// 指针离开画布：结束平移并清掉加号；拖拽中由 window 监听延续，不移除拉线源
const onCanvasLeave = () => {
  endPan()
  if (!dragState.active) clearLeafControlHover()
}

// 双指捏合与触摸板 gesture：只跟踪从 SVG 画布内开始的触点，避免影响菜单与控件
const isCanvasSvgTarget = (event) => event.target instanceof Element && !!event.target.closest('svg')

const cancelActivePointerGestures = () => {
  if (panning.value) {
    panning.value = false
    panMoved = false
    panFromRoot = false
  }
  if (dragState.active) cancelDragForPinch()
  if (marquee.active) {
    marquee.active = false
    marquee.startNodeKey = null
    marquee.baseKeys = null
    marquee.lastHitKey = null
  }
  closeNodeMenu()
  confirmUnlink.value = false
  stopViewAnimation()
}

const pinchPair = () => {
  const entries = [...pinchPointers.entries()]
  if (entries.length < 2) return null
  const [[firstId, first], [secondId, second]] = entries
  return { firstId, first, secondId, second }
}

// 两指落下开始捏合：记下两指中点对应的世界坐标与指距，供后续等比缩放并跟随中点平移
const beginPinch = () => {
  const el = container.value
  const pair = pinchPair()
  if (!el || !pair) return
  cancelActivePointerGestures()
  const rect = el.getBoundingClientRect()
  const midX = (pair.first.x + pair.second.x) / 2 - rect.left
  const midY = (pair.first.y + pair.second.y) / 2 - rect.top
  pinch.ids = [pair.firstId, pair.secondId]
  pinch.startDistance = Math.max(
    Math.hypot(pair.second.x - pair.first.x, pair.second.y - pair.first.y),
    1
  )
  pinch.baseScale = view.scale
  pinch.worldX = (midX - view.x) / view.scale
  pinch.worldY = (midY - view.y) / view.scale
  pinch.active = true
  pinchSuppressUntilRelease = false
  hasInteracted = true
  viewMode.value = null
}

const updatePinch = () => {
  const el = container.value
  const pair = pinchPair()
  if (!el || !pair || !pinch.active) return
  const rect = el.getBoundingClientRect()
  const midX = (pair.first.x + pair.second.x) / 2 - rect.left
  const midY = (pair.first.y + pair.second.y) / 2 - rect.top
  const distance = Math.hypot(pair.second.x - pair.first.x, pair.second.y - pair.first.y)
  const nextScale = Math.min(
    ZOOM_MAX,
    Math.max(ZOOM_MIN, pinch.baseScale * (distance / pinch.startDistance))
  )
  view.scale = nextScale
  view.x = midX - pinch.worldX * nextScale
  view.y = midY - pinch.worldY * nextScale
}

const trackPinchPointerDown = (event) => {
  if (event.pointerType !== 'touch' || !isCanvasSvgTarget(event)) return false
  if (pinchPointers.has(event.pointerId)) return true
  if (pinchPointers.size >= 2) {
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (pinchPointers.size < 2) return false
  // 第二指落下：接管手势，不让它继续触发节点拖拽或画布平移
  beginPinch()
  event.preventDefault()
  event.stopPropagation()
  return true
}

const onCanvasPointerDownCapture = (event) => {
  if (trackPinchPointerDown(event)) return
  onMarqueePointerDown(event)
}

const onPinchPointerMove = (event) => {
  if (event.pointerType !== 'touch' || !pinchPointers.has(event.pointerId)) return
  pinchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
  if (!pinch.active) return
  updatePinch()
  event.preventDefault()
  event.stopPropagation()
}

const onPinchPointerEnd = (event) => {
  if (event.pointerType !== 'touch' || !pinchPointers.has(event.pointerId)) return
  const wasPinching = pinch.active
  const wasSuppressed = pinchSuppressUntilRelease
  pinchPointers.delete(event.pointerId)
  if (wasPinching) {
    pinch.active = false
    pinch.ids = []
    lastPinchEndAt = Date.now()
    pinchSuppressUntilRelease = pinchPointers.size > 0
    event.preventDefault()
    event.stopPropagation()
  }
  if (pinchPointers.size === 0) pinchSuppressUntilRelease = false
  if (wasSuppressed && !wasPinching) {
    // 捏合后剩下的最后一指抬起也不产生点击
    lastPinchEndAt = Date.now()
    event.preventDefault()
    event.stopPropagation()
  }
}

// 捏合松手后紧随的 click 不再传给节点、折叠按钮或画布
const onCanvasClickCapture = (event) => {
  if (Date.now() - lastPinchEndAt >= 300) return
  event.preventDefault()
  event.stopPropagation()
}

// Safari 触摸板捏合：gesture 的 scale 相对手势开始累计，锚定指针位置缩放
const onGestureStart = (event) => {
  const el = container.value
  if (!el) return
  closeNodeMenu()
  confirmUnlink.value = false
  hasInteracted = true
  viewMode.value = null
  stopViewAnimation()
  resetWheelMode()
  const rect = el.getBoundingClientRect()
  const pointerX = Number.isFinite(event.clientX) ? event.clientX - rect.left : visibleWidth.value / 2
  const pointerY = Number.isFinite(event.clientY) ? event.clientY - rect.top : size.height / 2
  gestureBase = {
    scale: view.scale,
    worldX: (pointerX - view.x) / view.scale,
    worldY: (pointerY - view.y) / view.scale
  }
}

const onGestureChange = (event) => {
  const el = container.value
  if (!el || !gestureBase) return
  const rect = el.getBoundingClientRect()
  const pointerX = Number.isFinite(event.clientX) ? event.clientX - rect.left : visibleWidth.value / 2
  const pointerY = Number.isFinite(event.clientY) ? event.clientY - rect.top : size.height / 2
  const nextScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, gestureBase.scale * (event.scale || 1)))
  view.scale = nextScale
  view.x = pointerX - gestureBase.worldX * nextScale
  view.y = pointerY - gestureBase.worldY * nextScale
}

const onGestureEnd = () => {
  gestureBase = null
}

let resizeObserver = null

onMounted(() => {
  resizeObserver = new ResizeObserver((entries) => {
    const box = entries[0]?.contentRect
    if (!box) return
    size.width = box.width
    size.height = box.height
    // 只有未交互过的首屏才按新尺寸自动适配，之后视口由用户控制
    if (!hasInteracted) fitView()
  })
  if (container.value) resizeObserver.observe(container.value)
  if (!restoredView) nextTick(fitView)
  window.addEventListener('sync:id-replaced', handleEditIdReplaced)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  document.removeEventListener('pointerdown', onHelpOutside)
  document.removeEventListener('pointerdown', onMenuOutside)
  window.removeEventListener('sync:id-replaced', handleEditIdReplaced)
  stopViewAnimation()
  if (saveViewTimer) clearTimeout(saveViewTimer)
  clearTimeout(wheelIdleTimer)
  window.removeEventListener('pointermove', onDragMove)
  window.removeEventListener('pointerup', onDragEnd)
  window.removeEventListener('pointercancel', onDragEnd)
  pinchPointers.clear()
  pinch.active = false
  pinchSuppressUntilRelease = false
  gestureBase = null
})

// 只有布局方向切换会整体重排、需要重新适配；任务增删与折叠都是局部重排，
// 保持当前视口，避免新建或删除一个任务就把画面拉回全景
watch(direction, () => nextTick(fitView))
</script>

<style scoped>
/* 画布底色跟随全局主题：与页面画布同色，深浅模式由根元素的 data-theme 决定 */
.mindmap-canvas {
  background-color: var(--color-canvas);
}

html[data-theme='dark'] .mindmap-canvas {
  background-color: var(--color-canvas-dark);
}

/* 点阵底纹：开关打开后铺一层网格点；点距与位置由 dotGridStyle 按当前平移缩放写入 inline 样式 */
.mindmap-canvas.mindmap-dots {
  background-image: radial-gradient(circle, rgba(20, 20, 40, 0.10) 1px, transparent 1px);
}

/* 深色主题下点色反相，否则点阵沉进底色看不出来 */
html[data-theme='dark'] .mindmap-canvas.mindmap-dots {
  background-image: radial-gradient(circle, rgba(255, 255, 255, 0.16) 1px, transparent 1px);
}

/* 坐标网格：细线托底、主刻度略深、坐标轴与刻度最醒目，标签保持弱化 */
.mindmap-grid-minor {
  stroke: rgba(20, 20, 40, 0.07);
}

.mindmap-grid-major {
  stroke: rgba(20, 20, 40, 0.14);
}

.mindmap-grid-axis {
  stroke: rgba(20, 20, 40, 0.32);
}

.mindmap-grid-label {
  fill: rgba(20, 20, 40, 0.5);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}

/* 深色主题下线条与标签反相，保持同样的层次 */
html[data-theme='dark'] .mindmap-grid-minor {
  stroke: rgba(255, 255, 255, 0.07);
}

html[data-theme='dark'] .mindmap-grid-major {
  stroke: rgba(255, 255, 255, 0.13);
}

html[data-theme='dark'] .mindmap-grid-axis {
  stroke: rgba(255, 255, 255, 0.35);
}

html[data-theme='dark'] .mindmap-grid-label {
  fill: rgba(255, 255, 255, 0.5);
}
</style>

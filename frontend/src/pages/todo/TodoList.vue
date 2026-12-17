<template>
  <div class="flex h-full min-h-0 flex-col text-neutral-900 dark:text-neutral-100"
    @click.capture="handleRowClickCapture" @mousedown.capture="handleRowMouseDownCapture">
    <!-- 快速添加 / 搜索：同一个输入框复用，固定在列表底部（Teleport 到 Todo.vue 的「待办底栏」），左侧圆钮切换新建与搜索；min-h 保持两种模式同高 -->
    <Teleport defer to="#main-bottom-bar">
      <!-- 外层内距与列表内容一致，卡片再用 ml-[22px] 与任务行左缘对齐 -->
      <div class="mx-auto w-full max-w-3xl px-8 pb-4">
        <!-- 搜索结果数：贴着底部输入框提示命中，不挤占列表 -->
        <p v-if="isSearching" class="mb-1.5 ml-[22px] text-xs text-neutral-400 dark:text-neutral-500">
          找到 <span class="font-mono">{{ searchMatchCount }}</span> 项匹配任务
        </p>
        <div
          class="ml-[22px] flex min-h-[42px] items-center gap-2.5 rounded-lg border border-hairline bg-surface py-1.5 pl-2 pr-1.5 shadow-[0_1px_2px_rgb(6_80_48/0.05)] transition-[border-color,box-shadow] focus-within:border-accent-500 focus-within:shadow-[0_3px_10px_rgb(6_80_48/0.09)] dark:border-hairline-dark dark:bg-surface-dark dark:shadow-none dark:focus-within:border-accent-500/60">
          <!-- 「模式切换」：虚线圈里的 + 表示新建，放大镜表示搜索 -->
          <button type="button"
            class="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-dashed transition-colors"
            :class="addMode === 'search'
              ? 'border-accent-500 text-accent-700 dark:border-accent-400 dark:text-accent-300'
              : 'border-neutral-300 text-neutral-400 hover:border-accent-500 hover:text-accent-700 dark:border-neutral-600 dark:text-neutral-500 dark:hover:border-accent-400 dark:hover:text-accent-200'"
            :title="addMode === 'search' ? '切回新建任务' : '搜索任务'"
            :aria-label="addMode === 'search' ? '切回新建任务' : '搜索任务'"
            :aria-pressed="addMode === 'search'" @click="toggleAddMode">
            <AppIcon :name="addMode === 'search' ? 'search' : 'plus'" :size="9" />
          </button>
          <input ref="addInputRef" v-model="addInputModel" @keyup.enter="handleAddEnter" @keyup.esc="handleAddEsc"
            :placeholder="addMode === 'search' ? '搜索任务，回车选中' : '添加任务，回车保存'"
            class="h-5 min-w-0 flex-1 bg-transparent text-sm leading-5 text-neutral-800 outline-none placeholder:text-neutral-400 dark:text-neutral-200 dark:placeholder:text-neutral-500" />
          <!-- 新建模式：截止时间与提交；搜索模式：有内容时给清空 -->
          <template v-if="addMode === 'add'">
            <!-- 截止时间：未设置时是日历按钮，设置后变成任务行同款标签，随任务一起创建 -->
            <DateTimePicker :model-value="newTaskDeadline ? toDateTimeLocalValue(newTaskDeadline) : ''" quick-dates
              trigger-clear @confirm="applyAddDeadline">
              <template #trigger="{ open, toggle }">
                <button v-if="!newTaskDeadline" type="button"
                  class="grid h-7 w-7 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-accent-50 hover:text-accent-800 dark:text-neutral-500 dark:hover:bg-accent-500/10 dark:hover:text-accent-200"
                  title="设置截止时间" aria-label="设置截止时间" :aria-expanded="open" @click="toggle">
                  <AppIcon name="calendar" :size="14" />
                </button>
                <button v-else type="button" class="chip gap-1 font-medium" :class="deadlineChipClass(newTaskDeadline)"
                  :title="`修改截止时间（${formatDeadlineLabel(newTaskDeadline)}）`" :aria-expanded="open" @click="toggle">
                  <AppIcon name="clock" :size="10"
                    class="transition-opacity group-hover/picker:opacity-0 group-has-[:focus-visible]/picker:opacity-0" />{{ formatDeadlineLabel(newTaskDeadline) }}
                </button>
              </template>
            </DateTimePicker>
            <button type="button"
              class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-accent-50 hover:text-accent-800 disabled:opacity-30 dark:hover:bg-accent-500/10 dark:hover:text-accent-200"
              :disabled="!newTaskTitle.trim()" title="添加任务" aria-label="添加任务" @click="addTodo">
              <AppIcon name="chevronRight" :size="15" />
            </button>
          </template>
          <button v-else-if="searchQuery" type="button"
            class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-accent-50 hover:text-accent-800 dark:text-neutral-500 dark:hover:bg-accent-500/10 dark:hover:text-accent-200"
            title="清空搜索" aria-label="清空搜索" @click="clearSearch">
            <AppIcon name="close" :size="14" />
          </button>
        </div>
      </div>
    </Teleport>

    <!-- 错误提示 -->
    <section v-if="errorText" class="mt-3 flex items-center gap-2 text-sm text-rose-600 dark:text-rose-400">
      <AppIcon name="alert" :size="14" />
      <span>{{ errorText }}</span>
    </section>

    <!-- 加载中 -->
    <section v-if="loading && !isFetched" class="mt-6 flex items-center gap-2 text-sm text-neutral-500">
      <AppIcon name="loader" :size="14" class="animate-spin" />
      加载中…
    </section>

    <!-- 空状态 -->
    <section v-if="!loading && allCount === 0 && !completedCount" class="mt-12 mb-8 text-center">
      <div
        class="mx-auto grid h-10 w-10 place-items-center rounded-full bg-accent-50 text-accent-700 dark:bg-accent-500/10 dark:text-accent-300">
        <AppIcon name="check" :size="18" />
      </div>
      <p class="mt-3 text-sm font-medium text-neutral-700 dark:text-neutral-300">还没有任务</p>
      <p class="mt-1 text-xs text-neutral-400 dark:text-neutral-500">在下方写下第一件事，回车即可添加</p>
    </section>

    <!-- 任务列表：待办与已完成放在同一个滚动列表里，分组标题像回收站日期标题一样点击折叠 -->
    <div v-else-if="!loading" class="flex min-h-0 flex-1 flex-col">
      <div ref="listScrollRef" class="min-h-0 flex-1 overflow-auto" @scroll.passive="saveListScroll">
        <div class="space-y-5 pt-5">
          <!-- 「待办折叠栏」：标题行贴在本组上方，收起只留标题与右侧操作 -->
          <section v-if="allCount">
            <div class="flex items-center gap-1 pb-1">
              <button type="button"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md pr-0.5 text-left transition-colors hover:text-neutral-700 dark:hover:text-neutral-200"
                :title="showActivePanel ? '收起待办任务' : '展开待办任务'"
                :aria-expanded="showActivePanel" @click="showActivePanel = !showActivePanel">
                <AppIcon :name="showActivePanel ? 'chevronDown' : 'chevronRight'" :size="11"
                  class="shrink-0 text-neutral-400 dark:text-neutral-500" />
                <span class="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">待办</span>
                <span class="font-mono text-[10px] text-neutral-300 dark:text-neutral-600">{{ visibleCount }}</span>
                <span aria-hidden="true" class="h-px flex-1 bg-neutral-200/80 dark:bg-neutral-800"></span>
              </button>
              <!-- 「待办/已完成标题栏的多选操作」：有选中时换成该区的选中操作，否则显示排序方式 + 全部展开/折叠 -->
              <div class="flex shrink-0 items-center gap-1.5">
                <template v-if="activeSelectionCount">
                  <span class="text-[11px] text-neutral-500 dark:text-neutral-400"
                    title="Ctrl/⌘ 继续选择，Shift 连选">已选
                    <span class="font-mono font-medium text-accent-700 dark:text-accent-300">{{ activeSelectionCount }}</span> 项</span>
                  <button type="button"
                    class="grid h-7 w-7 place-items-center rounded-md text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    title="删除选中任务" aria-label="删除选中任务" @click="deleteSelectedTodos(activeSelectionKeys)">
                    <AppIcon name="trash" :size="13" />
                  </button>
                  <button type="button"
                    class="grid h-7 w-7 place-items-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    title="取消选择" aria-label="取消选择" @click="removeSelection(activeSelectionKeys)">
                    <AppIcon name="close" :size="13" />
                  </button>
                </template>
                <template v-else>
                  <!-- 「筛选」：日期与叶子筛选收在同一个菜单里，可同时开启；旁边的箭头切换按截止时间的升/降序 -->
                  <div ref="filterMenuRef" class="relative">
                    <button type="button"
                      class="grid h-7 w-7 shrink-0 place-items-center rounded-md border transition-colors"
                      :class="isFlatFilter
                        ? 'border-accent-500 bg-accent-50 text-accent-700 dark:border-accent-400/60 dark:bg-accent-500/10 dark:text-accent-200'
                        : 'border-hairline text-neutral-600 hover:border-accent-500/60 dark:border-hairline-dark dark:text-neutral-300'"
                      :aria-pressed="isFlatFilter" aria-haspopup="menu" :aria-expanded="showFilterMenu"
                      title="筛选任务" aria-label="筛选任务" @click="toggleFilterMenu">
                      <AppIcon name="sliders" :size="13" />
                    </button>
                    <div v-if="showFilterMenu" role="menu"
                      class="absolute right-0 top-full z-30 mt-1 w-44 panel py-1 overflow-hidden shadow-lg">
                      <!-- 「只看有日期的任务」：拍平成按截止时间排序的列表，箭头控制方向 -->
                      <button type="button" role="menuitemcheckbox" :aria-checked="dateOnly"
                        class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm text-neutral-700 transition-colors hover:bg-accent-50 dark:text-neutral-300 dark:hover:bg-accent-500/10"
                        @click="toggleDateOnly">
                        <AppIcon name="calendar" :size="13" />
                        <span class="flex-1">只看有日期的任务</span>
                        <AppIcon v-if="dateOnly" name="check" :size="12" class="text-accent-600 dark:text-accent-300" />
                      </button>
                      <!-- 「只看叶子节点」：没有未完成子任务的任务，子任务全完成的父任务也算叶子 -->
                      <button type="button" role="menuitemcheckbox" :aria-checked="leafOnly"
                        class="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-sm text-neutral-700 transition-colors hover:bg-accent-50 dark:text-neutral-300 dark:hover:bg-accent-500/10"
                        @click="toggleLeafOnly">
                        <AppIcon name="leaf" :size="13" />
                        <span class="flex-1">只看叶子节点</span>
                        <AppIcon v-if="leafOnly" name="check" :size="12" class="text-accent-600 dark:text-accent-300" />
                      </button>
                    </div>
                  </div>
                  <button type="button"
                    class="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-hairline text-neutral-600 transition-colors hover:border-accent-500/60 disabled:opacity-40 disabled:hover:border-hairline dark:border-hairline-dark dark:text-neutral-300 dark:disabled:hover:border-hairline-dark"
                    :disabled="!dateOnly"
                    :title="dateOrder === 'asc' ? '截止时间升序，点击改为降序' : '截止时间降序，点击改为升序'"
                    :aria-label="dateOrder === 'asc' ? '切换为截止时间降序' : '切换为截止时间升序'"
                    @click="toggleDateOrder">
                    <AppIcon :name="dateOrder === 'asc' ? 'chevronUp' : 'chevronDown'" :size="13" />
                  </button>
                  <button v-if="foldableTasks.length && !isSearching" type="button"
                    class="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-hairline text-neutral-600 transition-colors hover:border-accent-500/60 hover:text-accent-700 dark:border-hairline-dark dark:text-neutral-300 dark:hover:border-accent-400 dark:hover:text-accent-200"
                    :title="allCollapsed ? '展开全部子任务' : '折叠全部子任务'"
                    :aria-label="allCollapsed ? '展开全部子任务' : '折叠全部子任务'"
                    :aria-expanded="!allCollapsed" @click="toggleAllCollapsed">
                    <AppIcon :name="allCollapsed ? 'plus' : 'minus'" :size="12" />
                  </button>
                </template>
                <!-- 「任务添加按钮」：跳到下方添加栏；搜索态顺便切回新建。绿底白色加粗加号，比同排图标按钮更醒目 -->
                <button type="button"
                  class="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-accent-600 text-white transition-colors hover:bg-accent-700 dark:bg-accent-400 dark:text-accent-950 dark:hover:bg-accent-300 [&_svg]:stroke-[2.75]"
                  title="添加任务" aria-label="添加任务" @click="focusAddInput">
                  <AppIcon name="plus" :size="14" />
                </button>
              </div>
            </div>

            <!-- 待办任务列表：跟随整个列表一起滚动 -->
            <div v-if="showActivePanel" class="mt-1.5 space-y-1.5" data-task-section="active">
              <TodoListItem
                v-for="node in displayTree"
                :key="node.client_key || node.id"
                :node="node"
                :parent-id="todoStore.rootTaskId"
                :selected-task-id="props.selectedTaskId"
                :edit-request="pendingEdit"
                :selected-keys="selectionKeys"
                :ignore-collapse="isSearching"
                :highlight-query="isSearching ? searchQuery.trim() : ''"
                :disable-add-subtask="isFlatFilter"
                :disable-drag="isFlatFilter"
                @toggle-done="toggleDone"
                @complete-tree="completeTaskTree"
                @delete-todo="deleteTodo"
                @add-subtask="addSubtask"
                @edit-subtask="editSubtask"
                @task-selected="handleTaskSelected"
                @jump-to-graph="handleJumpToGraph"
                @set-deadline="setDeadline"
                @move-todo="moveTodo"
                @unlink-task="unlinkTask"
              />
              <p v-if="isSearching && searchMatchCount === 0" class="py-10 text-center text-xs text-neutral-400 dark:text-neutral-500">
                没有匹配的任务
              </p>
              <p v-else-if="isFlatFilter && visibleCount === 0" class="py-10 text-center text-xs text-neutral-400 dark:text-neutral-500">
                {{ emptyFilterText }}
              </p>
              <p v-else-if="visibleCount === 0" class="py-10 text-center text-xs text-neutral-400 dark:text-neutral-500">
                没有进行中的任务，已完成的收在下方
              </p>
            </div>
          </section>

          <!-- 「已完成折叠栏」：有已完成任务才出现这一栏（「已完成：无内容时不占位」）；与待办共用同一个滚动列表 -->
          <section v-if="completedCount">
            <div class="flex items-center gap-1 pb-1">
              <button type="button"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md pr-0.5 text-left transition-colors hover:text-neutral-700 dark:hover:text-neutral-200"
                :title="showCompletedPanel ? '收起已完成任务' : '展开已完成任务'"
                :aria-expanded="showCompletedPanel" @click="showCompletedPanel = !showCompletedPanel">
                <AppIcon :name="showCompletedPanel ? 'chevronDown' : 'chevronRight'" :size="11"
                  class="shrink-0 text-neutral-400 dark:text-neutral-500" />
                <span class="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">已完成</span>
                <span class="font-mono text-[10px] text-neutral-300 dark:text-neutral-600">{{ completedCount }}</span>
                <span aria-hidden="true" class="h-px flex-1 bg-neutral-200/80 dark:bg-neutral-800"></span>
              </button>
              <!-- 已完成的多选操作就放在本区标题栏：有选择时显示删除/取消，否则保留整区清除 -->
              <div class="flex shrink-0 items-center gap-1.5">
                <template v-if="completedSelectionCount">
                  <span class="text-[11px] text-neutral-500 dark:text-neutral-400"
                    title="Ctrl/⌘ 继续选择，Shift 连选">已选
                    <span class="font-mono font-medium text-accent-700 dark:text-accent-300">{{ completedSelectionCount }}</span> 项</span>
                  <button type="button"
                    class="grid h-7 w-7 place-items-center rounded-md text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                    title="删除选中任务" aria-label="删除选中任务" @click="deleteSelectedTodos(completedSelectionKeys)">
                    <AppIcon name="trash" :size="13" />
                  </button>
                  <button type="button"
                    class="grid h-7 w-7 place-items-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                    title="取消选择" aria-label="取消选择" @click="removeSelection(completedSelectionKeys)">
                    <AppIcon name="close" :size="13" />
                  </button>
                </template>
                <button v-else type="button"
                  class="grid h-7 w-7 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  title="清除已完成任务" @click="clearCompletedTodos">
                  <AppIcon name="trash" :size="13" />
                </button>
              </div>
            </div>

            <!-- 已完成任务列表：跟随整个列表一起滚动；行内距与待办行左缘对齐 -->
            <div v-if="showCompletedPanel" class="mt-1 pb-2 pl-[22px]" data-task-section="completed">
            <!-- [已完成按天分隔]：「日期 + 该天数量 + 分隔线」，最新完成的一天在最上面 -->
            <section v-for="(group, index) in completedGroups" :key="group.key" :class="index ? 'mt-3' : ''">
              <!-- 「日期分隔可点」：整行日期与分隔线都是折叠开关，只收起当天任务，标题与数量保留 -->
              <button type="button"
                class="mb-1.5 flex w-full cursor-pointer items-center gap-1.5 rounded-md pr-0.5 text-left transition-colors hover:text-neutral-700 dark:hover:text-neutral-200"
                :title="isCompletedDayCollapsed(group.key) ? `展开「${group.label}」的已完成任务` : `收起「${group.label}」的已完成任务`"
                :aria-expanded="!isCompletedDayCollapsed(group.key)" @click="toggleCompletedDay(group.key)">
                <AppIcon :name="isCompletedDayCollapsed(group.key) ? 'chevronRight' : 'chevronDown'" :size="11"
                  class="shrink-0 text-neutral-400 dark:text-neutral-500" />
                <span class="text-[11px] font-medium text-neutral-400 dark:text-neutral-500">{{ group.label }}</span>
                <span class="font-mono text-[10px] text-neutral-300 dark:text-neutral-600">{{ group.count }}</span>
                <span aria-hidden="true" class="h-px flex-1 bg-neutral-200/80 dark:bg-neutral-800"></span>
              </button>
              <ul v-if="!isCompletedDayCollapsed(group.key)" class="space-y-1.5">
                <li v-for="t in group.todos" :key="t.id" data-task-item :data-task-id="t.id" @click="handleTaskSelected(t.id)" :class="[
                  'group flex cursor-pointer items-center gap-2.5 rounded-lg text-sm transition-[border-color,box-shadow]',
                  isCompletedRowSelected(t.id)
                    ? 'border border-accent-500 bg-surface px-2.5 py-2 shadow-[0_3px_10px_rgb(6_80_48/0.09)] dark:border-accent-500/60 dark:bg-surface-dark dark:shadow-none'
                    : 'border border-hairline bg-surface px-2.5 py-2 shadow-[0_1px_2px_rgb(6_80_48/0.05)] hover:border-accent-500/40 hover:shadow-[0_3px_10px_rgb(6_80_48/0.09)] dark:border-hairline-dark dark:bg-surface-dark dark:shadow-none dark:hover:border-accent-500/40'
                ]">
                  <button type="button"
                    class="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full border-[1.5px] border-accent-600 bg-accent-600 text-white transition-colors hover:bg-accent-700 hover:border-accent-700 dark:border-accent-400 dark:bg-accent-400 dark:text-accent-950"
                    title="标记为未完成" aria-label="标记为未完成" @click.stop="toggleCompletedTodo(t)">
                    <AppIcon name="check" :size="11" />
                  </button>
                  <MiddleEllipsis :text="t.title || '未命名任务'"
                    class="min-w-0 flex-1 text-neutral-400 line-through dark:text-neutral-500" />
                  <!-- 「完成时间」：日期由所在分组标题给出，行内只显示时分 -->
                  <span class="shrink-0 font-mono text-[11px] text-neutral-400 dark:text-neutral-600">
                    {{ formatCompletionTime(t.completed_at) }}
                  </span>
                  <!-- 「已完成行删除」：单条删除走软删除，提示里可撤销，与整区「清除已完成」互不影响 -->
                  <button type="button"
                    class="grid h-7 w-7 shrink-0 place-items-center rounded-md text-neutral-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                    title="删除任务" aria-label="删除任务" @click.stop="deleteTodo(t.id)">
                    <AppIcon name="trash" :size="13" />
                  </button>
                </li>
              </ul>
            </section>
            </div>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, computed, watch, nextTick } from 'vue'
import { useTodoStore } from '@/stores/todos'
import { useAuthStore } from '@/stores/auth'
import { toDateTimeLocalValue, deadlineChipClass, formatDeadlineLabel } from '@/utils/deadline'
import { flattenLeafTasks, flattenTasksByDeadline } from '@/utils/todoSort'
import { expandRefOccurrences, filterTasksByTitle } from '@/utils/taskGraph'
import { formatCompletionTime, groupCompletedByDay } from '@/utils/completedGroups'
import { pruneSelection, selectRange, toggleSelection } from '@/utils/taskSelection'
import { listTreeOf } from '@/utils/rootTask'
import { persistedRef, useScrollMemory } from '@/utils/uiState'
import { pruneTaskCollapseTree, isTaskCollapsed, setTaskCollapsed, setTasksCollapsed } from '@/utils/taskCollapse'
import { childTitlesOf, nextTaskTitle } from '@/utils/taskTitle'
import TodoListItem from '@/components/TodoListItem.vue'
import DateTimePicker from '@/components/DateTimePicker.vue'
import MiddleEllipsis from '@/components/MiddleEllipsis.vue'
import AppIcon from '@/components/AppIcon.vue'

const props = defineProps({
  selectedTaskId: {
    type: Number,
    default: null
  }
})

const todoStore = useTodoStore()
const authStore = useAuthStore()
const emit = defineEmits(['task-selected', 'jump-to-graph', 'notify'])

const newTaskTitle = ref('')
// 添加栏可以先选截止时间，创建任务时一并写入
const newTaskDeadline = ref('')
// 添加栏兼任搜索栏：模式只在当前会话里切换，不持久化
const addMode = ref('add')
const searchQuery = ref('')
const addInputRef = ref(null)
const isSearching = computed(() => addMode.value === 'search' && searchQuery.value.trim() !== '')
// 新建与搜索共用同一个输入框，切换模式后把焦点留在原处
const addInputModel = computed({
  get: () => (addMode.value === 'search' ? searchQuery.value : newTaskTitle.value),
  set: (value) => {
    if (addMode.value === 'search') searchQuery.value = value
    else newTaskTitle.value = value
  }
})
const toggleAddMode = () => {
  addMode.value = addMode.value === 'add' ? 'search' : 'add'
  if (addMode.value === 'add') searchQuery.value = ''
  nextTick(() => addInputRef.value?.focus())
}
// 新建任务后请求行内编辑：带着任务 ID 传给每一行，由包含该行的实例打开输入框
const pendingEdit = ref(null)
const loading = computed(() => todoStore.loading)
const isFetched = computed(() => todoStore.isFetched)
const errorText = computed(() => todoStore.error)

onMounted(async () => {
  if (authStore.isAuthenticated && !todoStore.isFetched) {
    await todoStore.fetchTodos()
  }
  // 列表的滚动位置等数据渲染完再落位，内容高度不足时由 useScrollMemory 自行重试
  nextTick(() => restoreListScroll())
})

// 筛选只影响显示，偏好存在本地，不写数据库
const DATE_FILTER_STORAGE_KEY = 'todoheap:list-date-only'
const DATE_ORDER_STORAGE_KEY = 'todoheap:list-date-order'
const LEAF_FILTER_STORAGE_KEY = 'todoheap:list-leaf-only'
const dateOnly = ref(localStorage.getItem(DATE_FILTER_STORAGE_KEY) === '1')
const leafOnly = ref(localStorage.getItem(LEAF_FILTER_STORAGE_KEY) === '1')
const dateOrder = ref(localStorage.getItem(DATE_ORDER_STORAGE_KEY) === 'desc' ? 'desc' : 'asc')
watch(dateOnly, (value) => localStorage.setItem(DATE_FILTER_STORAGE_KEY, value ? '1' : '0'))
watch(leafOnly, (value) => localStorage.setItem(LEAF_FILTER_STORAGE_KEY, value ? '1' : '0'))
watch(dateOrder, (value) => localStorage.setItem(DATE_ORDER_STORAGE_KEY, value))
const toggleDateOnly = () => { dateOnly.value = !dateOnly.value }
const toggleLeafOnly = () => { leafOnly.value = !leafOnly.value }
const toggleDateOrder = () => { dateOrder.value = dateOrder.value === 'asc' ? 'desc' : 'asc' }

// 任一筛选开启都会拍平列表：看不到层级时不再允许改父子关系与手动顺序
const isFlatFilter = computed(() => dateOnly.value || leafOnly.value)

// 筛选菜单：两个开关都留在菜单里，方便连续切换；点外部或 Esc 关闭
const showFilterMenu = ref(false)
const filterMenuRef = ref(null)
const toggleFilterMenu = () => { showFilterMenu.value = !showFilterMenu.value }
const closeFilterMenu = () => { showFilterMenu.value = false }
const handleFilterClickOutside = (event) => {
  if (!showFilterMenu.value) return
  if (filterMenuRef.value?.contains(event.target)) return
  closeFilterMenu()
}

// 根任务是挂载点，不渲染成列表行：列表展示它的子级
const baseTree = computed(() => listTreeOf(todoStore.treeNodes))
// 叶子筛选先收成平铺列表，日期筛选再按截止时间整体升/降序；两者叠加时取交集
const sortedTree = computed(() => {
  const filtered = leafOnly.value ? flattenLeafTasks(baseTree.value) : baseTree.value
  if (!dateOnly.value) return filtered
  return flattenTasksByDeadline(filtered, { descending: dateOrder.value === 'desc' })
})

// 平铺筛选的空态提示：两个条件都开时说「同时满足」，否则说明是哪个条件没命中
const emptyFilterText = computed(() => {
  if (dateOnly.value && leafOnly.value) return '没有同时满足日期与叶子条件的任务'
  if (dateOnly.value) return '没有带日期的任务'
  return '没有叶子任务'
})

// 搜索：命中任务连同祖先链一起显示，父级只作上下文；不改变源顺序
const matchesSearch = (node) => (node.title || '').toLowerCase().includes(searchQuery.value.trim().toLowerCase())
// 回边行在列表里复制成独立子树：同一任务在不同父级下都能单独展开/折叠，写操作仍落到真实任务 ID
const displayTree = computed(() => {
  const nodes = isSearching.value ? filterTasksByTitle(sortedTree.value, searchQuery.value) : sortedTree.value
  return expandRefOccurrences(nodes, todoStore.treeNodes)
})
const searchMatchCount = computed(() => {
  const count = (nodes) => nodes.reduce((acc, node) => acc
    + (node._isRef || !matchesSearch(node) ? 0 : 1)
    + count(node.children || []), 0)
  return isSearching.value ? count(displayTree.value) : 0
})
// 回车选中第一条命中：跳过回边行，落到真实任务
const firstMatchId = computed(() => {
  const walk = (nodes) => {
    for (const node of nodes) {
      if (!node._isRef && matchesSearch(node)) return node.id
      const hit = walk(node.children || [])
      if (hit != null) return hit
    }
    return null
  }
  return isSearching.value ? walk(displayTree.value) : null
})

// 任务删除或移入回收站后，清掉共享折叠状态里已经不存在的任务 ID
watch(() => todoStore.treeNodes, (nodes) => {
  pruneTaskCollapseTree(nodes)
}, { immediate: true })

const countNodes = (list, matches = () => true) => list.reduce((acc, n) => acc
  + (n._isRef || n.completed_at || !matches(n) ? 0 : 1)
  + countNodes(n.children || [], matches), 0)
// 全部待办用于空状态与标题栏存在性，可见数只统计通过筛选的任务
const allCount = computed(() => countNodes(baseTree.value))
const visibleCount = computed(() => countNodes(sortedTree.value))

// 带子任务的可展开行：快速添加栏的折叠开关按整张列表生效；
// 回边行复制出的引用行也计入，按各自的行 id（引用路径）独立折叠
const foldableTasks = computed(() => {
  const list = []
  const walk = (nodes, level) => nodes.forEach((node) => {
    // 子任务全部完成时按叶子处理，不计入「展开/折叠全部」
    if (node.children?.some((child) => !child.completed_at)) list.push({ id: node.id, level })
    walk(node.children || [], level + 1)
  })
  walk(displayTree.value, 0)
  return list
})

// 全部收起时按钮显示 +，点它展开全部；否则显示 −，点它折叠全部
const allCollapsed = computed(() => foldableTasks.value.length > 0
  && foldableTasks.value.every(({ id, level }) => isTaskCollapsed(id, level > 1)))

const toggleAllCollapsed = () => {
  setTasksCollapsed(foldableTasks.value.map(({ id }) => id), !allCollapsed.value)
}
const completedTodos = computed(() => todoStore.tasks.filter(todo => todo.completed_at))
const completedCount = computed(() => completedTodos.value.length)
// 已完成按完成日分组：分组与组内顺序见 utils/completedGroups.js
const completedGroups = computed(() => groupCompletedByDay(completedTodos.value))
// 日期分隔可点：按天收起当天已完成任务，收起集合只存在于当前会话
const collapsedCompletedDays = ref(new Set())
const isCompletedDayCollapsed = (key) => collapsedCompletedDays.value.has(key)
const toggleCompletedDay = (key) => {
  const next = new Set(collapsedCompletedDays.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsedCompletedDays.value = next
}

// 多选：保存字符串任务 ID，锚点只用于 Shift 连选，普通点击即清空
const selection = ref(new Set())
const selectionAnchor = ref(null)
const selectionKeys = computed(() => [...selection.value])
// 操作条按分区显示：已完成键来自已完成列表，其余算待办
const completedKeySet = computed(() => new Set(completedTodos.value.map(todo => String(todo.id))))
const completedSelectionKeys = computed(() => selectionKeys.value.filter(key => completedKeySet.value.has(key)))
const activeSelectionKeys = computed(() => selectionKeys.value.filter(key => !completedKeySet.value.has(key)))
const completedSelectionCount = computed(() => completedSelectionKeys.value.length)
const activeSelectionCount = computed(() => activeSelectionKeys.value.length)
const isCompletedRowSelected = (id) => props.selectedTaskId === id || selection.value.has(String(id))
const clearSelection = () => {
  selection.value = new Set()
  selectionAnchor.value = null
}
// 只移除指定键：另一分区的选择保持不变
const removeSelection = (keys) => {
  if (!keys.length) return
  const next = new Set(selection.value)
  keys.forEach(key => next.delete(key))
  selection.value = next
  if (selectionAnchor.value && keys.includes(selectionAnchor.value)) selectionAnchor.value = null
}

// Ctrl/⌘ 切换、Shift 按当前可见行连选；普通点击清空选择后照常打开详情
const handleRowClickCapture = (event) => {
  const row = event.target.closest?.('[data-task-item]')
  if (!row || row.dataset.taskSelectable === 'false') return
  const key = row.dataset.taskId ? String(row.dataset.taskId) : ''
  if (!key) return
  // 行内的按钮、输入等交互优先，不让多选拦截
  if (event.target.closest('button, input, select, textarea, a, label')) return

  if (event.metaKey || event.ctrlKey) {
    event.preventDefault()
    event.stopPropagation()
    selection.value = toggleSelection(selection.value, key)
    selectionAnchor.value = key
    return
  }

  if (event.shiftKey && selectionAnchor.value) {
    const section = row.closest('[data-task-section]')
    // 回边行不可选，连选只在本分区可选行之间取范围
    const keys = section
      ? [...section.querySelectorAll('[data-task-item]')]
        .filter(el => el.dataset.taskSelectable !== 'false')
        .map(el => String(el.dataset.taskId))
      : []
    // 锚点已收起或不在同一分区时，按普通点击处理
    if (keys.includes(selectionAnchor.value)) {
      event.preventDefault()
      event.stopPropagation()
      selection.value = selectRange(selection.value, keys, selectionAnchor.value, key)
      return
    }
  }

  // 普通点击清空选择，但记住这一行作为锚点，下一次 Shift 可直接从它连选
  selection.value = new Set()
  selectionAnchor.value = key
}

// 多选组合键下阻止浏览器从行内开始选文字；click 阶段再 preventDefault 已经太晚
const handleRowMouseDownCapture = (event) => {
  if (!(event.shiftKey || event.metaKey || event.ctrlKey)) return
  const row = event.target.closest?.('[data-task-item]')
  if (!row || row.dataset.taskSelectable === 'false') return
  if (event.target.closest('button, input, select, textarea, a, label')) return
  event.preventDefault()
}

// 任务被删除或移入回收站后，清掉选择里已经不存在或不可选的任务
watch(() => todoStore.tasks, (tasks) => {
  const available = new Set(tasks.map(todo => String(todo.id)))
  selection.value = pruneSelection(selection.value, available)
  if (selectionAnchor.value && !available.has(selectionAnchor.value)) selectionAnchor.value = null
})

// 批量删除：只处理传入分区的键；祖先被删后其后代已不在列表里，直接跳过；撤销按回收站 ID 整批恢复
const deleteSelectedTodos = async (keys) => {
  const targets = [...keys]
  removeSelection(targets)

  const trashedIds = []
  for (const key of targets) {
    const todo = todoStore.tasks.find(item => String(item.id) === key)
    if (!todo) continue
    const result = await todoStore.deleteTodo(todo.id)
    if (result.success && result.data?.id != null) trashedIds.push(result.data.id)
  }

  if (!targets.length) return
  emit('notify', {
    message: `已删除 ${targets.length} 项任务`,
    undo: trashedIds.length
      ? () => Promise.all(trashedIds.map(id => todoStore.restoreTodo(id)))
      : null
  })
}

// 已完成区域默认展开，与列表同属一页；展开状态本地保留
const showCompletedPanel = persistedRef('list-show-completed', true)
// 待办区域的收起状态同样本地保留
const showActivePanel = persistedRef('list-show-active', true)

// 待办与已完成共用同一个滚动列表：只记一个滚动位置，切回列表时还原
const listScrollRef = ref(null)
const { save: saveListScroll, restore: restoreListScroll } = useScrollMemory(listScrollRef, () => 'list')

// 分区收起后操作条不可见，清掉该区选择，避免看不见的选中被误删
watch(showActivePanel, (open) => {
  if (!open) removeSelection(activeSelectionKeys.value)
})
watch(showCompletedPanel, (open) => {
  if (!open) removeSelection(completedSelectionKeys.value)
})

const toggleCompletedTodo = async (todo) => {
  if (!todo?.id) return
  const previousCompletedAt = todo.completed_at ?? null
  const result = await todoStore.toggleDone(todo.id)
  if (!result.success) return

  emit('notify', {
    message: `已恢复「${todo.title || '任务'}」`,
    undo: () => todoStore.updateTodo(todo.id, { completed_at: previousCompletedAt })
  })
}

// 清除已完成：整棵已完成子树移入回收站，提示里可整体撤销
const clearCompletedTodos = async () => {
  if (!completedCount.value) return
  if (!window.confirm(`将 ${completedCount.value} 个已完成任务及其子任务移入回收站？`)) return

  const selectedWasCompleted = completedTodos.value.some(todo => todo.id === props.selectedTaskId)
  const result = await todoStore.deleteCompletedTodos()
  if (!result.success) return

  // 选中的任务随清除消失时收起详情面板
  if (selectedWasCompleted) {
    emit('task-selected', null)
  }

  const restoredIds = result.data?.ids || []
  emit('notify', {
    message: `已清除 ${result.count} 个已完成任务`,
    undo: restoredIds.length
      ? () => Promise.all(restoredIds.map(id => todoStore.restoreTodo(id)))
      : null
  })
}

const addTodo = async () => {
  const title = newTaskTitle.value.trim()
  if (!title) return

  const deadline = newTaskDeadline.value || null
  const result = await todoStore.addTodo(title, { deadline })

  newTaskTitle.value = ''
  newTaskDeadline.value = ''
  // 与新建子任务一致：选中新任务并打开行内编辑，光标直接落在标题上
  if (result.success && result.data?.id != null) {
    // 只看日期时，没有截止时间的新任务会被筛掉，先回到全部让新行可见
    if (dateOnly.value && !deadline) dateOnly.value = false
    emit('task-selected', result.data.id)
    pendingEdit.value = { id: result.data.id }
  }
}

// 回车：新建模式保存任务，搜索模式选中第一条命中
const handleAddEnter = () => {
  if (addMode.value === 'add') return addTodo()
  if (firstMatchId.value != null) emit('task-selected', firstMatchId.value)
}

// Esc：先清空搜索词，再按一次回到新建
const handleAddEsc = () => {
  if (addMode.value !== 'search') return
  if (searchQuery.value) clearSearch()
  else addMode.value = 'add'
}

// 清空搜索词后把焦点放回输入框，方便继续输入
const clearSearch = () => {
  searchQuery.value = ''
  nextTick(() => addInputRef.value?.focus())
}

// 「待办」标题栏的添加按钮：专注底部添加栏；搜索态先切回新建再聚焦
const focusAddInput = () => {
  if (addMode.value !== 'add') {
    addMode.value = 'add'
    searchQuery.value = ''
  }
  nextTick(() => addInputRef.value?.focus())
}

// 选择器确认后写入本地时间，随任务一起创建；清空时回到未设置
const applyAddDeadline = (value) => {
  newTaskDeadline.value = value ? new Date(value).toISOString() : ''
}

// addTodo 默认把新任务头插到父级；这里按落点重排到指定兄弟之后，或同级末尾
const moveNewTaskTo = async (newId, parentId, afterId = null) => {
  if (parentId == null) return
  const parent = todoStore.findTodoById(parentId)
  if (!parent) return
  const siblings = (parent.child_ids || []).filter((id) => todoStore.findTodoById(id))
  const targetId = afterId != null
    ? afterId
    : [...siblings].reverse().find((id) => id !== newId)
  if (targetId == null) return
  await todoStore.moveTodo(newId, {
    targetId,
    position: 'after',
    sourceParentId: parentId,
    targetParentId: parentId
  })
}

const addSubtask = async (parentId, { append = false, select = false } = {}) => {
  // 父级折叠时新行会被藏住，先从菜单与键盘进来都先把父级展开
  setTaskCollapsed(parentId, false)
  // 连续新建子任务同样自动编号，默认标题与顶栏、任务图一致
  const title = nextTaskTitle(null, childTitlesOf(todoStore.todos, parentId))
  const result = await todoStore.addTodo(title, { parent_id: parentId })
  if (!result.success || !result.data) {
    if (result.error) emit('notify', { message: result.error })
    return
  }
  // 菜单入口沿用列表的头插；键盘 Tab 追加到同级末尾，与任务图一致
  if (append) await moveNewTaskTo(result.data.id, parentId)
  if (select) emit('task-selected', result.data.id)
  pendingEdit.value = { id: result.data.id }
}

// 在列表展示树里找任务的真实节点：键盘新建要用它所在的那条展示父链
const findListNode = (nodes, id) => {
  for (const node of nodes) {
    if (!node._isRef && node.id === id) return node
    const hit = findListNode(node.children || [], id)
    if (hit) return hit
  }
  return null
}

// 键盘 Enter：在选中任务之后建同级，插入位置与任务图 Enter 一致
const createSibling = async (node) => {
  const parentId = node.parent_id ?? todoStore.rootTaskId
  const reference = todoStore.findTodoById(node.id)
  const title = nextTaskTitle(reference?.title, childTitlesOf(todoStore.todos, parentId))
  const result = await todoStore.addTodo(title, { parent_id: parentId })
  if (!result.success || !result.data) {
    if (result.error) emit('notify', { message: result.error })
    return
  }
  await moveNewTaskTo(result.data.id, parentId, node.id)
  emit('task-selected', result.data.id)
  pendingEdit.value = { id: result.data.id }
}

// 任务表键盘新建：单选任务且焦点不在输入/按钮上时，Tab 建子级、Enter 建兄弟
const handleListKeydown = (event) => {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  // Esc 先关筛选菜单，避免菜单挡住列表
  if (event.key === 'Escape' && showFilterMenu.value) { closeFilterMenu(); return }
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  if (event.key !== 'Tab' && event.key !== 'Enter') return
  // 行内编辑、快速添加、详情面板与各种菜单里的键盘操作优先
  if (event.target?.closest?.('input, textarea, select, button, a, label, [contenteditable="true"]')) return
  // 筛选结果是平铺列表：没有层级上下文，Tab/Enter 新建会立刻被筛掉，不在这里创建
  if (isFlatFilter.value) return
  if (!showActivePanel.value || props.selectedTaskId == null || selection.value.size > 0) return
  const node = findListNode(sortedTree.value, props.selectedTaskId)
  // 已完成区里的行也能选中，但它不在待办树里，不用它派生新任务
  if (!node || node.completed_at) return
  event.preventDefault()
  if (event.key === 'Tab') addSubtask(node.id, { append: true, select: true })
  else createSibling(node)
}

// 键盘新建只在任务表挂载期间监听：其它视图有各自的键盘规则；顺手挂筛选菜单的点外关闭
onMounted(() => {
  document.addEventListener('keydown', handleListKeydown)
  document.addEventListener('mousedown', handleFilterClickOutside)
})
onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleListKeydown)
  document.removeEventListener('mousedown', handleFilterClickOutside)
})

const editSubtask = async (id, newTitle) => {
  await todoStore.updateTodo(id, { title: newTitle })
}

const deleteTodo = async (id) => {
  const title = todoStore.findTodoById(id)?.title || '任务'
  const result = await todoStore.deleteTodo(id)
  if (!result.success) return

  // 回收站记录的是真实 ID，撤销时按它恢复
  const trashId = result.data?.id ?? id
  emit('notify', {
    message: `已删除「${title}」`,
    undo: () => todoStore.restoreTodo(trashId)
  })
}

const toggleDone = async (todo) => {
  const previousCompletedAt = todo.completed_at ?? null
  const result = await todoStore.toggleDone(todo.id)
  if (!result.success) return

  const title = todo.title || '任务'
  emit('notify', {
    message: previousCompletedAt ? `已恢复「${title}」` : `已完成「${title}」`,
    undo: () => todoStore.updateTodo(todo.id, { completed_at: previousCompletedAt })
  })
}

// 完成任务树：整棵子树一起完成，提示里可整批撤销
const completeTaskTree = async (id) => {
  const title = todoStore.findTodoById(id)?.title || '任务'
  const result = await todoStore.completeTodoTree(id)
  if (!result.success) {
    if (result.error) emit('notify', { message: result.error })
    return
  }

  const ids = result.data?.ids || []
  if (!ids.length) return

  emit('notify', {
    message: ids.length === 1 && ids[0] === id ? `已完成「${title}」` : `已完成「${title}」及其子任务`,
    undo: () => Promise.all(ids.map(taskId => todoStore.updateTodo(taskId, { completed_at: null })))
  })
}

const setDeadline = async ({ id, deadline }) => {
  const previousDeadline = todoStore.findTodoById(id)?.deadline ?? null
  const result = await todoStore.updateTodo(id, { deadline })
  if (!result.success) return

  emit('notify', {
    message: deadline ? '已设置截止时间' : '已清除截止时间',
    undo: () => todoStore.updateTodo(id, { deadline: previousDeadline })
  })
}

const moveTodo = async ({ id, targetId, position, sourceParentId, targetParentId }) => {
  const result = await todoStore.moveTodo(id, { targetId, position, sourceParentId, targetParentId })
  if (!result.success && result.error) {
    emit('notify', { message: result.error })
  }
}

// 脱离当前父任务：只摘掉这条父链接；最后一个父级被摘掉时任务回到顶层
const unlinkTask = async ({ parentId, childId }) => {
  if (childId == null) return
  const result = await todoStore.unlinkTodo(parentId, childId)
  if (!result.success || result.data?.unchanged) return

  // 本行消失后把选中项切到该任务，另一个父级下出现它的那一行随之高亮
  emit('task-selected', childId)

  emit('notify', {
    message: '已脱离当前父任务',
    undo: () => {
      const actions = [todoStore.updateTodo(parentId, { child_ids: result.data.previousChildIds })]
      if (result.data.rootChildIds != null) {
        actions.push(todoStore.updateTodo(todoStore.rootTaskId, { child_ids: result.data.rootChildIds }))
      }
      return Promise.all(actions)
    }
  })
}

const handleTaskSelected = (taskId) => {
  emit('task-selected', taskId)
}

// 任务行菜单「在任务图中查看」：列表只转发目标，切视图与定位由外层工作区负责
const handleJumpToGraph = (taskId) => {
  emit('jump-to-graph', taskId)
}
</script>

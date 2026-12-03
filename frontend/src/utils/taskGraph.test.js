import { describe, expect, it } from 'vitest'
import { buildTaskForest, collectCascadeIds, collectDescendantIds, collectIncompleteTreeIds, expandRefOccurrences, filterTasksByTitle, findDeleteFocusId, findNearestIncompleteDeadline, withoutStaleTempChildIds, wouldCreateCycle } from './taskGraph'

const sortFn = (a, b) => a.id - b.id
const mapItem = (item) => ({ id: item.id, title: item.title })

describe('buildTaskForest', () => {
  it('按父节点的 child_ids 展开成树', () => {
    const forest = buildTaskForest([
      { id: 1, title: '父', child_ids: [2, 3] },
      { id: 2, title: '子一', child_ids: [] },
      { id: 3, title: '子二', child_ids: [] }
    ], { mapItem, sortFn })

    expect(forest).toHaveLength(1)
    expect(forest[0].id).toBe(1)
    expect(forest[0].children.map(node => node.id)).toEqual([2, 3])
    expect(forest[0].children[0].parent_id).toBe(1)
  })

  it('不传 sortFn 时兄弟顺序完全按 child_ids', () => {
    const forest = buildTaskForest([
      { id: 1, title: '父', child_ids: [3, 2] },
      { id: 2, title: 'A', child_ids: [] },
      { id: 3, title: 'Z', child_ids: [] }
    ], { mapItem })

    expect(forest[0].children.map(node => node.id)).toEqual([3, 2])
  })

  it('根任务作为唯一的森林根，顶层顺序就是它自己的 child_ids', () => {
    const forest = buildTaskForest([
      { id: 99, title: '全部任务', is_root: true, child_ids: [3, 1, 2] },
      { id: 1, title: '一', child_ids: [] },
      { id: 2, title: '二', child_ids: [] },
      { id: 3, title: '三', child_ids: [] }
    ], { mapItem })

    expect(forest).toHaveLength(1)
    expect(forest[0].id).toBe(99)
    expect(forest[0].children.map(node => node.id)).toEqual([3, 1, 2])
  })

  it('多父任务在每个父级下按各自的 child_ids 定位，引用行位置稳定', () => {
    const forest = buildTaskForest([
      { id: 1, title: 'A', child_ids: [9, 2] },
      { id: 3, title: 'B', child_ids: [4, 9] },
      { id: 2, title: 'A 独有', child_ids: [] },
      { id: 4, title: 'B 独有', child_ids: [] },
      { id: 9, title: '共享', child_ids: [] }
    ], { mapItem })

    expect(forest.map(node => node.id)).toEqual([1, 3])
    expect(forest[0].children.map(node => node.id)).toEqual([9, 2])
    // B 下的共享任务落到 child_ids 指定的位置（4 之后），而不是被排到末尾
    expect(forest[1].children.map(node => node.id)).toEqual([4, 'ref:3:9'])
  })

  it('多父引用在第二次出现时收缩为回边节点', () => {
    const forest = buildTaskForest([
      { id: 1, title: '父一', child_ids: [3] },
      { id: 2, title: '父二', child_ids: [3] },
      { id: 3, title: '共享', child_ids: [] }
    ], { mapItem, sortFn })

    const allNodes = []
    const walk = (nodes) => nodes.forEach((node) => {
      allNodes.push(node)
      walk(node.children)
    })
    walk(forest)

    const realNodes = allNodes.filter(node => !node._isRef)
    const refNodes = allNodes.filter(node => node._isRef)

    expect(realNodes.map(node => node.id)).toEqual([1, 3, 2])
    expect(refNodes).toHaveLength(1)
    expect(refNodes[0]._refTargetId).toBe(3)
  })

  it('纯环没有自然根时提升环根并标记回边', () => {
    const forest = buildTaskForest([
      { id: 1, title: 'A', child_ids: [2] },
      { id: 2, title: 'B', child_ids: [1] }
    ], { mapItem, sortFn })

    expect(forest).toHaveLength(1)
    expect(forest[0].id).toBe(1)
    expect(forest[0]._cycleRoot).toBe(true)
    expect(forest[0].children[0].id).toBe(2)
    expect(forest[0].children[0].children[0]._isRef).toBe(true)
    expect(forest[0].children[0].children[0]._refTargetId).toBe(1)
  })

  it('自引用收缩为回边节点', () => {
    const forest = buildTaskForest([
      { id: 1, title: '自环', child_ids: [1] }
    ], { mapItem, sortFn })

    expect(forest).toHaveLength(1)
    expect(forest[0]._cycleRoot).toBe(true)
    expect(forest[0].children[0]._isRef).toBe(true)
  })
})

describe('collectCascadeIds', () => {
  it('单父链完整级联', () => {
    const ids = collectCascadeIds([
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [3] },
      { id: 3, child_ids: [] }
    ], [1])

    expect(ids.sort()).toEqual([1, 2, 3])
  })

  it('共享子任务保留，且它下面的子树不级联', () => {
    const ids = collectCascadeIds([
      { id: 1, child_ids: [3] },
      { id: 2, child_ids: [3] },
      { id: 3, child_ids: [4] },
      { id: 4, child_ids: [] }
    ], [1])

    expect(ids).toEqual([1])
  })

  it('两个父级同时删除时共享子任务一起删除', () => {
    const ids = collectCascadeIds([
      { id: 1, child_ids: [3] },
      { id: 2, child_ids: [3] },
      { id: 3, child_ids: [4] },
      { id: 4, child_ids: [] }
    ], [1, 2])

    expect(ids.sort()).toEqual([1, 2, 3, 4])
  })

  it('环内节点不会重复扩张', () => {
    const ids = collectCascadeIds([
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [1] }
    ], [1])

    expect(ids.sort()).toEqual([1, 2])
  })

  it('永久删除时可把活动父级算作其它链接', () => {
    const active = [{ id: 2, child_ids: [3] }]
    const trash = [
      { id: 1, child_ids: [3] },
      { id: 3, child_ids: [] }
    ]

    const ids = collectCascadeIds(trash, [1], { parentItems: [...active, ...trash] })

    expect(ids).toEqual([1])
  })
})

describe('collectDescendantIds', () => {
  it('在环中终止并返回可达后代', () => {
    const ids = collectDescendantIds([
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [1, 3] },
      { id: 3, child_ids: [] }
    ], 1)

    expect(ids.sort()).toEqual([2, 3])
  })
})

describe('wouldCreateCycle', () => {
  const items = [
    { id: 1, child_ids: [2] },
    { id: 2, child_ids: [3] },
    { id: 3, child_ids: [] },
    { id: 9, child_ids: [] }
  ]

  it('父任务挂到自己的后代下会成环', () => {
    expect(wouldCreateCycle(items, 3, 1)).toBe(true)
  })

  it('任务不能成为自己的子任务', () => {
    expect(wouldCreateCycle(items, 2, 2)).toBe(true)
  })

  it('无关任务与反向挂载不算成环', () => {
    expect(wouldCreateCycle(items, 3, 9)).toBe(false)
    expect(wouldCreateCycle(items, 1, 3)).toBe(false)
  })

  it('历史环数据只遍历一次, 不会死循环', () => {
    expect(wouldCreateCycle([
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [1] }
    ], 1, 2)).toBe(true)
  })

  it('缺少 id 时不做判断', () => {
    expect(wouldCreateCycle(items, null, 2)).toBe(false)
    expect(wouldCreateCycle(items, 1, null)).toBe(false)
  })
})

describe('collectIncompleteTreeIds', () => {
  it('返回任务本身与未完成的后代，已完成的保留原时间', () => {
    const ids = collectIncompleteTreeIds([
      { id: 1, child_ids: [2, 3] },
      { id: 2, child_ids: [4], completed_at: '2026-11-01T00:00:00.000Z' },
      { id: 3, child_ids: [] },
      { id: 4, child_ids: [] }
    ], 1)

    expect(ids).toEqual([1, 4, 3])
  })

  it('静默跳过 child_ids 里已删除的残留 ID', () => {
    const ids = collectIncompleteTreeIds([
      { id: 1, child_ids: [2, 99, 3] },
      { id: 2, child_ids: [98] },
      { id: 3, child_ids: [] }
    ], 1)

    expect(ids).toEqual([1, 2, 3])
  })

  it('多父任务只出现一次，环内终止', () => {
    const ids = collectIncompleteTreeIds([
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [3] },
      { id: 3, child_ids: [1] }
    ], 1)

    expect(ids).toEqual([1, 2, 3])
  })

  it('任务不存在时返回空数组', () => {
    expect(collectIncompleteTreeIds([{ id: 1, child_ids: [] }], 9)).toEqual([])
  })
})

describe('findDeleteFocusId', () => {
  const siblings = [
    { id: 1, child_ids: [2, 3, 4] },
    { id: 2, child_ids: [] },
    { id: 3, child_ids: [] },
    { id: 4, child_ids: [] }
  ]

  it('优先下一个兄弟', () => {
    expect(findDeleteFocusId(siblings, 3)).toBe(4)
  })

  it('没有下一个时回到上一个兄弟', () => {
    expect(findDeleteFocusId(siblings, 4)).toBe(3)
  })

  it('没有兄弟时落到父任务', () => {
    const items = [
      { id: 1, child_ids: [2] },
      { id: 2, child_ids: [] }
    ]

    expect(findDeleteFocusId(items, 2)).toBe(1)
  })

  it('父级是根任务时返回 null', () => {
    const items = [
      { id: 99, is_root: true, child_ids: [1] },
      { id: 1, child_ids: [] }
    ]

    expect(findDeleteFocusId(items, 1)).toBeNull()
  })

  it('多父任务按指定展示父链取兄弟', () => {
    const items = [
      { id: 1, child_ids: [9, 2] },
      { id: 3, child_ids: [4, 9] },
      { id: 2, child_ids: [] },
      { id: 4, child_ids: [] },
      { id: 9, child_ids: [] }
    ]

    // 父级 3 下 9 没有下一个兄弟，回到上一个 4；没有 parentId 时按发现顺序取父级 1，下一个是 2
    expect(findDeleteFocusId(items, 9, { parentId: 3 })).toBe(4)
    expect(findDeleteFocusId(items, 9)).toBe(2)
  })

  it('跳过已不存在的兄弟 ID', () => {
    const items = [
      { id: 1, child_ids: [2, 999, 3] },
      { id: 2, child_ids: [] },
      { id: 3, child_ids: [] }
    ]

    expect(findDeleteFocusId(items, 2)).toBe(3)
  })
})

describe('filterTasksByTitle', () => {
  const forest = () => [
    {
      id: 1, title: '工作', children: [
        {
          id: 2, title: '写文档', children: [
            { id: 3, title: '知乎文章', children: [] }
          ]
        },
        { id: 4, title: '其它', children: [] }
      ]
    },
    { id: 5, title: '生活', children: [] }
  ]

  it('命中深层任务时保留祖先链，未命中的分支被裁掉', () => {
    const result = filterTasksByTitle(forest(), '知乎')

    expect(result).toHaveLength(1)
    expect(result[0].id).toBe(1)
    expect(result[0].children.map(node => node.id)).toEqual([2])
    expect(result[0].children[0].children.map(node => node.id)).toEqual([3])
  })

  it('父级自身命中时只保留命中任务本身', () => {
    const result = filterTasksByTitle(forest(), '工作')

    expect(result.map(node => node.id)).toEqual([1])
    expect(result[0].children).toEqual([])
  })

  it('忽略大小写与首尾空白，空查询返回原树', () => {
    const tree = [{ id: 1, title: 'Review PR', children: [] }]

    expect(filterTasksByTitle(tree, '  review ')[0].id).toBe(1)
    expect(filterTasksByTitle(tree, '   ')).toBe(tree)
  })

  it('回边行不重复计入搜索结果', () => {
    const tree = [{
      id: 1, title: '父', children: [
        { id: 2, title: '目标', children: [] },
        { id: 'ref:1:2', title: '目标', _isRef: true, children: [] }
      ]
    }]

    const result = filterTasksByTitle(tree, '目标')

    expect(result[0].children.map(node => node.id)).toEqual([2])
  })
})

describe('expandRefOccurrences', () => {
  const forestWithSharedTask = () => buildTaskForest([
    { id: 1, title: '父一', child_ids: [3] },
    { id: 2, title: '父二', child_ids: [3] },
    { id: 3, title: '共享', child_ids: [4] },
    { id: 4, title: '孙', child_ids: [] }
  ], { mapItem, sortFn })

  it('回边行复制出被引用任务的子级，行 id 带上引用路径', () => {
    const forest = forestWithSharedTask()
    const expanded = expandRefOccurrences(forest, forest)
    const ref = expanded[1].children[0]

    expect(ref.id).toBe('ref:2:3')
    expect(ref._isRef).toBe(true)
    expect(ref.children.map(node => node.id)).toEqual(['ref:2:3>4'])
    // 复制出的行仍指向真实任务，脱离当前父任务用被引用任务那一侧的真实父级
    const clone = ref.children[0]
    expect(clone._isRef).toBe(true)
    expect(clone._refTargetId).toBe(4)
    expect(clone._realParentId).toBe(3)
    expect(clone.title).toBe('孙')
  })

  it('不修改原森林：回边节点仍然没有子级', () => {
    const forest = forestWithSharedTask()
    expandRefOccurrences(forest, forest)

    expect(forest[1].children[0].children).toEqual([])
  })

  it('不同父级下的引用路径不同，折叠互不影响', () => {
    const forest = buildTaskForest([
      { id: 1, title: '父一', child_ids: [3] },
      { id: 2, title: '父二', child_ids: [3] },
      { id: 5, title: '父三', child_ids: [3] },
      { id: 3, title: '共享', child_ids: [] }
    ], { mapItem, sortFn })

    const expanded = expandRefOccurrences(forest, forest)
    expect(expanded[1].children[0].id).toBe('ref:2:3')
    expect(expanded[2].children[0].id).toBe('ref:5:3')
  })

  it('引用回到祖先时停止展开，历史环数据也能正常渲染', () => {
    const forest = buildTaskForest([
      { id: 1, title: 'A', child_ids: [2] },
      { id: 2, title: 'B', child_ids: [1] }
    ], { mapItem, sortFn })

    const expanded = expandRefOccurrences(forest, forest)
    const ref = expanded[0].children[0].children[0]

    expect(ref._isRef).toBe(true)
    expect(ref._refTargetId).toBe(1)
    expect(ref.children).toEqual([])
  })
})

describe('withoutStaleTempChildIds', () => {
  it('剔除父级 child_ids 里残留的负数临时 ID, 保留有效顺序', () => {
    const cleaned = withoutStaleTempChildIds([
      { id: 1, child_ids: [-11, 4, -9, 7] },
      { id: 4, child_ids: [7] }
    ])

    expect(cleaned[0].child_ids).toEqual([4, 7])
    expect(cleaned[1]).toEqual({ id: 4, child_ids: [7] })
  })

  it('没有残留时保持原对象引用', () => {
    const items = [{ id: 1, child_ids: [4] }, { id: 4 }]

    expect(withoutStaleTempChildIds(items)[0]).toBe(items[0])
    expect(withoutStaleTempChildIds(items)[1]).toBe(items[1])
  })
})

describe('findNearestIncompleteDeadline', () => {
  const tree = (children) => ({ id: 1, children })

  it('取未完成后代里截止时间最早的一条，忽略已完成与无截止时间', () => {
    const nearest = findNearestIncompleteDeadline(tree([
      { id: 2, deadline: '2026-12-10T23:59:00Z', completed_at: '2026-12-01T00:00:00Z' },
      { id: 3, title: '晚', deadline: '2026-12-20T23:59:00Z', children: [] },
      {
        id: 4, title: '早', deadline: '2026-12-05T23:59:00Z',
        children: [{ id: 5, deadline: '2026-12-01T23:59:00Z', completed_at: '2026-12-02T00:00:00Z' }]
      },
      { id: 6, title: '无日期', children: [] }
    ]))

    expect(nearest).toEqual({ id: 4, title: '早', deadline: '2026-12-05T23:59:00Z' })
  })

  it('没有符合条件的后代时返回 null', () => {
    expect(findNearestIncompleteDeadline(null)).toBeNull()
    expect(findNearestIncompleteDeadline(tree([]))).toBeNull()
    expect(findNearestIncompleteDeadline(tree([{ id: 2, completed_at: '2026-12-01T00:00:00Z' }]))).toBeNull()
  })
})

import { ArknightsStageCategory } from './zones'

/**
 * MAA 能不能去一关：listed 在「库存保持」的关卡下拉列表里；manual 要先勾选「手动输入关卡名」再填；
 * event 是进行中的活动关，MAA 只列出当期 SideStory 的一部分关卡；none 是 MAA 去不了、要自己刷的关卡
 */
export type MaaStageReach = 'listed' | 'manual' | 'event' | 'none'

export interface MaaStageFacts {
  /** 游戏里的关卡代号，不带难度前缀 */
  code: string
  diffGroup: string
  /** ArknightsStageCategory */
  category: string
  /** 常驻化的活动关 */
  permanent: boolean
}

// MAA 的 StageManager.AddPermanentStages 写死的常驻关卡；芯片本另外按代号认
const listedStages = new Set(['1-7', 'R8-11', '12-17-HARD', 'CE-6', 'AP-5', 'CA-5', 'LS-6', 'SK-5'])
const chipStage = /^PR-[A-D]-[12]$/
// 别传里 MAA 只能去这两关，下拉列表里藏着，手动输入可以
const hiddenStages = new Set(['OF-1', 'OF-F3'])
// 和 MAA 的 StageNavigationTask 一样拆主线关卡名：字母前缀后面的数字是章节
const mainStage = /^[A-Za-z]{0,3}(\d{1,2})-\d{1,2}$/

/** 在 MAA 里填的关卡名，和 MAA 能不能去 */
export function maaStage(stage: MaaStageFacts): { name: string; reach: MaaStageReach } {
  const { code } = stage
  switch (stage.category) {
    case ArknightsStageCategory.Main: {
      const m = mainStage.exec(code)
      if (!m) return { name: code, reach: 'none' }
      // 不写难度时 MAA 停在游戏里上次选的难度；第 10 章以前写了难度 MAA 会报错
      const name = Number(m[1]) >= 10 ? `${code}-${stage.diffGroup === 'TOUGH' ? 'HARD' : 'NORMAL'}` : code
      return { name, reach: listedStages.has(name) ? 'listed' : 'manual' }
    }
    case ArknightsStageCategory.Resource:
      return { name: code, reach: listedStages.has(code) || chipStage.test(code) ? 'listed' : 'none' }
    case ArknightsStageCategory.Activity:
    case ArknightsStageCategory.Sidestory:
    case ArknightsStageCategory.Branchline:
      if (hiddenStages.has(code)) return { name: code, reach: 'manual' }
      return { name: code, reach: stage.permanent ? 'none' : 'event' }
    default:
      return { name: code, reach: hiddenStages.has(code) ? 'manual' : 'none' }
  }
}

export interface MaaDepotRun {
  stageId: string
  stage: MaaStageFacts
  /** 规划里刷几次 */
  runs: number
  /** 每次的期望掉落，按刷图区列出的顺序 */
  drops: readonly (readonly [itemId: string, quantity: number])[]
}

/** 「库存保持」的一条计划：在 stage 刷到 itemId 的库存有 target 个 */
export interface MaaDepotPlan {
  stageId: string
  stage: string
  reach: MaaStageReach
  runs: number
  itemId: string
  target: number
}

/**
 * 规划里的每一关对应一条计划，按 steadiestDrop 挑掉落物。目标库存是现有数量加上按顺序刷完这一关时的期望掉落，
 * 所以 MAA 在每一关刷的次数和规划差不多，运气差时多刷补上。
 * MAA 去不了的关卡排在最前面，当作先自己刷完：MAA 看到库存够了就停，目标库存不算这些关卡的话，
 * 先自己刷了它们，MAA 就会少刷。
 */
export function buildMaaDepotPlans(
  runs: readonly MaaDepotRun[],
  quantities: Readonly<Record<string, number>>,
  isNeeded: (itemId: string) => boolean,
): MaaDepotPlan[] {
  const held: Record<string, number> = { ...quantities }
  const dropped: Record<string, number> = {}
  const staged = runs.map((run) => ({ run, ...maaStage(run.stage) }))
  const ordered = [...staged.filter((x) => x.reach === 'none'), ...staged.filter((x) => x.reach !== 'none')]
  return ordered.map(({ run, name, reach }) => {
    for (const [itemId, quantity] of run.drops) {
      dropped[itemId] = (dropped[itemId] ?? 0) + quantity * run.runs
      held[itemId] = (held[itemId] ?? 0) + quantity * run.runs
    }
    const itemId = steadiestDrop(run, dropped, isNeeded)
    // MAA 在这一行把库存刷到了目标，之前的运气好坏到这里就抹平了；自己刷的关卡按次数刷，抹不平
    if (itemId !== undefined && reach !== 'none') dropped[itemId] = 0
    // 期望值加起来有浮点误差，整数的目标不该因此多出一个
    const target = itemId === undefined ? 0 : Math.ceil((held[itemId] ?? 0) - 1e-6)
    return { stageId: run.stageId, stage: name, reach, runs: run.runs, itemId: itemId ?? '', target }
  })
}

/**
 * MAA 刷到库存够了才停，所以挑的是让这一关刷的次数最稳的所需物品：这一关掉得越多越稳，
 * 前面各关顺带掉的越多越不稳，那几关的运气好坏都会算到这一关头上。掉落按泊松分布算，
 * 这一关的期望个数的平方，除以 dropped 里从上次刷到目标以来的期望掉落，就是刷的次数相对波动的倒数平方。
 */
function steadiestDrop(
  run: MaaDepotRun,
  dropped: Readonly<Record<string, number>>,
  isNeeded: (itemId: string) => boolean,
): string | undefined {
  const needed = run.drops.filter(([itemId]) => isNeeded(itemId))
  let best: string | undefined
  let bestScore = 0
  for (const [itemId, quantity] of needed.length > 0 ? needed : run.drops) {
    const own = quantity * run.runs
    if (!(own > 0)) continue
    const score = (own * own) / dropped[itemId]
    if (score > bestScore) {
      best = itemId
      bestScore = score
    }
  }
  return best
}

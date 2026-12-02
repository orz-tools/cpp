import { describe, expect, it } from 'vitest'
import { MaaDepotRun, MaaStageFacts, buildMaaDepotPlans, maaStage } from './maaDepotMaintain'
import { ArknightsStageCategory } from './zones'

function facts(code: string, category: string, extra: Partial<MaaStageFacts> = {}): MaaStageFacts {
  return { code, category, diffGroup: 'NONE', permanent: false, ...extra }
}

const main = (code: string, diffGroup = 'NONE') => facts(code, ArknightsStageCategory.Main, { diffGroup })

describe('maaStage', () => {
  it('names a main story stage as MAA navigates to it', () => {
    expect(maaStage(main('1-7'))).toEqual({ name: '1-7', reach: 'listed' })
    expect(maaStage(main('R8-11'))).toEqual({ name: 'R8-11', reach: 'listed' })
    expect(maaStage(main('4-4'))).toEqual({ name: '4-4', reach: 'manual' })
    expect(maaStage(main('S4-1'))).toEqual({ name: 'S4-1', reach: 'manual' })
    // Chapter 9 has difficulties too, but MAA takes a suffix only from chapter 10 on
    expect(maaStage(main('9-10', 'NORMAL'))).toEqual({ name: '9-10', reach: 'manual' })
  })

  it('writes the difficulty from chapter 10 on', () => {
    expect(maaStage(main('12-17', 'TOUGH'))).toEqual({ name: '12-17-HARD', reach: 'listed' })
    expect(maaStage(main('12-17', 'NORMAL'))).toEqual({ name: '12-17-NORMAL', reach: 'manual' })
    expect(maaStage(main('10-6', 'TOUGH'))).toEqual({ name: '10-6-HARD', reach: 'manual' })
    expect(maaStage(main('15-6'))).toEqual({ name: '15-6-NORMAL', reach: 'manual' })
  })

  it('knows the resource stages MAA has', () => {
    const resource = (code: string) => maaStage(facts(code, ArknightsStageCategory.Resource))
    expect(resource('CE-6')).toEqual({ name: 'CE-6', reach: 'listed' })
    expect(resource('LS-6')).toEqual({ name: 'LS-6', reach: 'listed' })
    expect(resource('AP-5')).toEqual({ name: 'AP-5', reach: 'listed' })
    expect(resource('PR-C-2')).toEqual({ name: 'PR-C-2', reach: 'listed' })
    expect(resource('CE-5')).toEqual({ name: 'CE-5', reach: 'none' })
    expect(resource('LS-4')).toEqual({ name: 'LS-4', reach: 'none' })
  })

  it('tells an open event from a permanent one', () => {
    expect(maaStage(facts('TL-9', ArknightsStageCategory.Activity))).toEqual({ name: 'TL-9', reach: 'event' })
    expect(maaStage(facts('GT-5', ArknightsStageCategory.Activity, { permanent: true }))).toEqual({
      name: 'GT-5',
      reach: 'none',
    })
    expect(maaStage(facts('OF-F3', ArknightsStageCategory.Activity, { permanent: true }))).toEqual({
      name: 'OF-F3',
      reach: 'manual',
    })
  })
})

describe('buildMaaDepotPlans', () => {
  function run(stageId: string, stage: MaaStageFacts, runs: number, drops: [string, number][]): MaaDepotRun {
    return { stageId, stage, runs, drops }
  }

  it('farms each stage up to what the plan expects to hold by then', () => {
    const plans = buildMaaDepotPlans(
      [
        run('main_01-07', main('1-7'), 30, [
          ['stone', 1.2],
          ['sugar', 0.1],
        ]),
        run('main_04-04', main('4-4'), 10, [
          ['sugar', 0.5],
          ['stone', 0.2],
        ]),
      ],
      { stone: 5 },
      () => true,
    )
    expect(plans).toEqual([
      // 5 + 30 × 1.2
      { stageId: 'main_01-07', stage: '1-7', reach: 'listed', runs: 30, itemId: 'stone', target: 41 },
      // 30 × 0.1 from 1-7 + 10 × 0.5
      { stageId: 'main_04-04', stage: '4-4', reach: 'manual', runs: 10, itemId: 'sugar', target: 8 },
    ])
  })

  it('skips a drop the plan does not need', () => {
    const [plan] = buildMaaDepotPlans(
      [
        run('a', main('2-10'), 10, [
          ['sugar', 1],
          ['stone', 0.5],
        ]),
      ],
      {},
      (itemId) => itemId === 'stone',
    )
    expect(plan).toMatchObject({ itemId: 'stone', target: 5 })
  })

  it('falls back on what the stage drops when it drops nothing needed', () => {
    const [plan] = buildMaaDepotPlans(
      [run('wk_melee_6', facts('CE-6', ArknightsStageCategory.Resource), 3, [['gold', 10000]])],
      { gold: 500 },
      () => false,
    )
    expect(plan).toMatchObject({ stage: 'CE-6', itemId: 'gold', target: 30500 })
  })

  it('stops on a drop that comes often rather than one that comes seldom', () => {
    const [plan] = buildMaaDepotPlans(
      [
        run('a', main('7-17'), 40, [
          ['sugar', 0.045],
          ['stone', 0.32],
        ]),
      ],
      {},
      () => true,
    )
    expect(plan).toMatchObject({ itemId: 'stone', target: 13 })
  })

  it('stops on a drop the earlier stages hardly bring', () => {
    const plans = buildMaaDepotPlans(
      [
        run('a', main('3-3'), 100, [
          ['ore', 1],
          ['stone', 0.5],
        ]),
        run('c', main('13-15'), 10, [
          ['stone', 0.5],
          ['poly', 0.45],
        ]),
      ],
      {},
      () => true,
    )
    // c brings 5 stone to the 50 a dropped on the side, as against all of the 4.5 poly
    expect(plans[1]).toMatchObject({ itemId: 'poly', target: 5 })
  })

  it('counts from where MAA last stopped on the same drop', () => {
    const plans = buildMaaDepotPlans(
      [
        run('a', main('1-7'), 100, [
          ['stone', 1],
          ['sugar', 0.1],
        ]),
        run('b', main('4-4'), 10, [
          ['sugar', 0.4],
          ['stone', 0.5],
        ]),
      ],
      {},
      () => true,
    )
    // b's 5 stone come after a stopped on stone, so they are steadier than its 4 sugar on a's 10
    expect(plans[1]).toMatchObject({ itemId: 'stone', target: 105 })
  })

  it('counts the stages MAA cannot reach first, as farmed by hand beforehand', () => {
    const plans = buildMaaDepotPlans(
      [
        run('main_01-07', main('1-7'), 10, [['stone', 1]]),
        run('perm', facts('GT-5', ArknightsStageCategory.Activity, { permanent: true }), 4, [['stone', 2]]),
      ],
      { stone: 1 },
      () => true,
    )
    expect(plans.map((x) => [x.stage, x.reach, x.target])).toEqual([
      ['GT-5', 'none', 9],
      ['1-7', 'listed', 19],
    ])
  })

  it('does not round a whole expected count up', () => {
    const plans = buildMaaDepotPlans(
      [run('a', main('1-7'), 3, [['stone', 0.1]]), run('b', main('2-10'), 7, [['stone', 1.1]])],
      {},
      () => true,
    )
    // 0.1 × 3 + 1.1 × 7 adds up to 8.000000000000002
    expect(plans[1].target).toBe(8)
  })
})

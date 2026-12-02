import { Button, Callout, Classes, Dialog, DialogBody, Icon } from '@blueprintjs/core'
import { memo, useMemo, useState } from 'react'
import { useGameAdapter } from '../../Cpp'
import { AK_ITEM_GOLD, Arknights, ArknightsAdapter, ArknightsStageInfo } from '../../pkg/cpp-arknights'
import { MaaDepotPlan, MaaDepotRun, buildMaaDepotPlans } from '../../pkg/cpp-arknights/maaDepotMaintain'
import { gt } from '../../pkg/gt'
import type { FarmPlan } from '../FarmList'
import { ItemIcon } from '../Icons'
import { AppToaster } from '../Toaster'

function useMaaDepotPlans(plan: FarmPlan): MaaDepotPlan[] {
  const ga = useGameAdapter<Arknights>() as ArknightsAdapter
  return useMemo(() => {
    const zones = ga.getZoneInfos()
    const runs = plan.stageRuns.map((run): MaaDepotRun => {
      const stage = run.stage as ArknightsStageInfo
      return {
        stageId: run.stageId,
        stage: {
          code: stage.rawCode,
          diffGroup: stage.diffGroup,
          category: zones[stage.zoneId]?.categoryId ?? '',
          permanent: stage.permanent,
        },
        runs: run.count,
        drops: stage.sortedDropInfo.map(([itemId, drops, samples]) => [
          itemId,
          Number.isFinite(samples) ? drops / samples : drops,
        ]),
      }
    })
    const needs = plan.battleNeeds
    const isNeeded = (itemId: string) => {
      // 每关都掉龙门币，个数以千计，按掉落个数挑总会挑中它；CE-6 只掉龙门币，没有别的可选时仍会选它
      if (itemId === AK_ITEM_GOLD) return false
      if (needs[itemId] !== undefined) return true
      // 规划把作战记录折成经验来算，掉落里的作战记录要按经验看缺不缺
      const exp = ga.getExpItemValue(itemId)
      return !!exp && needs[exp[1]] !== undefined
    }
    return buildMaaDepotPlans(runs, plan.quantities, isNeeded)
  }, [ga, plan])
}

/** 点了复制自己的字：MAA 的手动输入关卡名、掉落物的搜索框和目标库存都能粘贴 */
function CopyField({ text, className, children }: { text: string; className: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={`cpp-maa-depot-field ${className}`}
      title={gt.gettext('点击复制')}
      // Safari 只在处理点击的时候允许写剪贴板，所以不能等别的
      onClick={() =>
        void navigator.clipboard.writeText(text).then(
          () =>
            AppToaster.then((t) =>
              t.show({
                icon: 'tick',
                intent: 'success',
                message: gt.gettext('已复制「%s」').replaceAll('%s', text),
              }),
            ),
          () =>
            AppToaster.then((t) => t.show({ icon: 'error', intent: 'danger', message: gt.gettext('无法写入剪贴板') })),
        )
      }
    >
      {children}
    </button>
  )
}

const PlanCard = memo(({ plan, index }: { plan: MaaDepotPlan; index: number }) => {
  const ga = useGameAdapter<Arknights>()
  const [open, setOpen] = useState(true)
  const item = ga.getItem(plan.itemId)
  const target = String(plan.target)
  return (
    <li className="cpp-maa-depot-plan">
      <button
        type="button"
        className="cpp-maa-depot-plan-header"
        aria-expanded={open}
        onClick={() => setOpen((x) => !x)}
      >
        {/* MAA 的 DepotPlanItemViewModel.Title 就是这样写的 */}
        <span className="cpp-maa-depot-plan-title">{`${index + 1}: ${plan.stage} - ${item.name} x${target}`}</span>
        <span className={Classes.TEXT_MUTED}>
          {gt
            .ngettext('约 %d 次', '约 %d 次', plan.runs) /* I10N: %d: number of runs the plan has for the stage */
            .replaceAll('%d', String(plan.runs))}
        </span>
        <Icon icon={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      {open ? (
        <div className="cpp-maa-depot-plan-body">
          <CopyField text={plan.stage} className="cpp-maa-depot-stage">
            <span>{plan.stage}</span>
            <Icon icon="chevron-down" />
          </CopyField>
          <div className="cpp-maa-depot-drop">
            <CopyField text={item.name} className="cpp-maa-depot-item">
              <ItemIcon item={item} size={22} />
              <span>{item.name}</span>
              <Icon icon="chevron-down" />
            </CopyField>
            <CopyField text={target} className="cpp-maa-depot-target">
              <span>{target}</span>
              <span className="cpp-maa-depot-spin" aria-hidden="true">
                <Icon icon="chevron-up" size={10} />
                <Icon icon="chevron-down" size={10} />
              </span>
            </CopyField>
          </div>
          {plan.reach === 'event' ? (
            <div className={`cpp-maa-depot-note ${Classes.TEXT_MUTED}`}>
              {gt.gettext('活动关卡：MAA 的关卡列表里有这一关才能刷，没有的话请自己刷。')}
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  )
})

const MaaDepotDialog = memo(({ plan, onClose }: { plan: FarmPlan; onClose: () => void }) => {
  const plans = useMaaDepotPlans(plan)
  const byHand = plans.filter((x) => x.reach === 'none')
  const maa = plans.filter((x) => x.reach !== 'none')
  return (
    <Dialog
      isOpen={true}
      onClose={onClose}
      title={gt.gettext('MAA「库存保持」计划')}
      icon="log-out"
      className="cpp-maa-depot-dialog"
    >
      <DialogBody>
        <p className={Classes.TEXT_MUTED}>
          {gt.gettext(
            '在 MAA「库存保持」里按顺序添加下面的计划，MAA 会在每一关刷到指定掉落物达到目标库存为止。点击关卡、掉落物或目标库存可以复制。',
          )}
        </p>
        <p className={Classes.TEXT_MUTED}>
          {gt.gettext(
            '目标库存是 Closure++ 里的现有数量加上按顺序刷完这一关时预计的掉落。请先让 Closure++ 里的库存和游戏一致，不要勾选「按库存达成率排序执行」；养成或合成用掉材料以后，请回来对照修改。',
          )}
        </p>
        {plans.some((x) => x.reach === 'manual') ? (
          <Callout intent="primary" icon={null} className="cpp-maa-depot-callout">
            {gt.gettext('有的关卡不在 MAA 的关卡列表里，请先在「库存保持」的高级设置中勾选「手动输入关卡名」。')}
          </Callout>
        ) : null}
        {byHand.length > 0 ? (
          <section className="cpp-maa-depot-by-hand">
            <h6 className={Classes.HEADING}>{gt.gettext('MAA 无法前往的关卡')}</h6>
            <p className={Classes.TEXT_MUTED}>
              {gt.gettext('请先自己刷完这些关卡再运行 MAA，下面的目标库存已经算上了它们的掉落。')}
            </p>
            <ul>
              {byHand.map((x) => (
                <li key={x.stageId}>
                  <code>{x.stage}</code>
                  {`×${x.runs}`}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {maa.length > 0 ? (
          <ol className="cpp-maa-depot-plans">
            {maa.map((x, i) => (
              <PlanCard key={x.stageId} plan={x} index={i} />
            ))}
          </ol>
        ) : null}
      </DialogBody>
    </Dialog>
  )
})

export const FarmPlanActions = memo(({ plan }: { plan: FarmPlan }) => {
  const [open, setOpen] = useState(false)
  if (plan.stageRuns.length === 0) return null
  return (
    <>
      <Button
        variant="minimal"
        icon="log-out"
        text="MAA"
        title={gt.gettext('按 MAA「库存保持」计划的样子列出刷图规划')}
        onClick={() => setOpen(true)}
      />
      {open ? <MaaDepotDialog plan={plan} onClose={() => setOpen(false)} /> : null}
    </>
  )
})

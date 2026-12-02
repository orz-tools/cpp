import { Icon, InputGroup } from '@blueprintjs/core'
import { memo, useId, useRef } from 'react'
import {
  GAIN_DATE_MIN,
  gainDateText,
  gainTimeFromDate,
  parseTrustText,
  setGainTime,
  setTrust,
} from '../../../pkg/cpp-arknights/statusEdit'
import { gt } from '../../../pkg/gt'
import { COMMIT_DELAY_MS } from '../../quantityStepper'
import { useDebouncedCommit } from '../../queryEditor/useDebouncedCommit'
import { Section } from './Section'
import { useEditor } from './context'

/** Only in the current status, as potential: neither costs materials, so there is nothing to plan. */
export const TrustSection = memo(() => {
  const title = gt.pgettext('arknights status group', '信赖与获得时间')
  return (
    <Section title={title}>
      <TrustRow />
      <GainDateRow />
    </Section>
  )
})

const TrustRow = memo(() => {
  const { status, setStatus } = useEditor()
  const labelId = useId()
  const stored = status.favorPercent
  const input = useDebouncedCommit(
    stored === undefined ? '' : String(stored),
    (text) => {
      const v = parseTrustText(text)
      if (v === undefined || v === (stored ?? null)) return
      setStatus((x) => setTrust(x, v))
    },
    COMMIT_DELAY_MS,
    { flushOnUnmount: true },
  )

  return (
    <div className="cpp-charstat-row">
      <div className="cpp-charstat-lbl">
        <span className="cpp-charstat-glyph">
          <Icon icon="heart" size={14} />
        </span>
        <span id={labelId}>{gt.pgettext('arknights status editor', '信赖')}</span>
      </div>
      <InputGroup
        className="cpp-charstat-trust"
        value={input.value}
        inputMode="numeric"
        aria-labelledby={labelId}
        rightElement={<span className="cpp-charstat-unit">%</span>}
        onValueChange={input.onChange}
        onFocus={input.onFocus}
        onBlur={input.onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') input.flush()
        }}
      />
    </div>
  )
})

const GainDateRow = memo(() => {
  const { status, setStatus } = useEditor()
  const labelId = useId()
  const ref = useRef<HTMLInputElement>(null)
  const stored = status.gainTime
  const today = new Date()
  const input = useDebouncedCommit(
    gainDateText(stored),
    (text) => {
      // A date typed only in part reads as '' too; that one is left alone, and blurring shows the stored date again
      if (text === '' && ref.current?.validity.badInput) return
      if (text === gainDateText(stored)) return
      const v = gainTimeFromDate(text, stored, today)
      if (v === undefined) return
      setStatus((x) => setGainTime(x, v))
    },
    COMMIT_DELAY_MS,
    { flushOnUnmount: true },
  )

  return (
    <div className="cpp-charstat-row">
      <div className="cpp-charstat-lbl">
        <span className="cpp-charstat-glyph">
          <Icon icon="calendar" size={14} />
        </span>
        <span id={labelId}>{gt.pgettext('arknights status editor', '获得时间')}</span>
      </div>
      <InputGroup
        inputRef={ref}
        className="cpp-charstat-gain"
        type="date"
        min={GAIN_DATE_MIN}
        max={gainDateText(today.getTime() / 1000)}
        value={input.value}
        aria-labelledby={labelId}
        onValueChange={input.onChange}
        onFocus={input.onFocus}
        onBlur={input.onBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') input.flush()
        }}
      />
    </div>
  )
})

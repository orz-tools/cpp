import { format, isValid, parse } from 'date-fns'
import type { Character, CharacterLevel } from './DataManager'
import type { ArknightsCharacterStatus } from './types'

type Status = ArknightsCharacterStatus

/** What the editor reads of a character; tests pass plain objects. */
export type EditedCharacter = Pick<Character, 'maxLevels' | 'modUnlockLevel' | 'rarity'> & {
  skills: readonly { skillId: string }[]
  uniEquips: readonly { equipId: string; equip: { raw: { unlockEvolvePhase: string } } }[]
  specialOperator?: { skillLevels: readonly { level: number }[] }
}

export function maxEliteOf(character: EditedCharacter) {
  return character.maxLevels.length - 1
}

/** Skills reach 7 from E1; an operator that stays at E0 stops at 4, which rewriteCharacter enforces. */
export function maxSkillLevel(character: EditedCharacter) {
  return maxEliteOf(character) >= 1 ? 7 : 4
}

/** The skill levels the editor offers. A special operator's skill only takes the levels its missions unlock. */
export function skillLevelSteps(character: EditedCharacter): number[] {
  const max = maxSkillLevel(character)
  const so = character.specialOperator
  const steps = so ? [1, ...so.skillLevels.map((n) => n.level)] : Array.from({ length: max }, (_, i) => i + 1)
  return steps.filter((level) => level <= max)
}

export function hasMasteries(character: EditedCharacter) {
  return character.rarity >= 3 && character.skills.length > 0
}

/** Modules that are not there from the start: the initial one unlocks at E0 and has no levels. */
export function editableUniEquips<T extends EditedCharacter['uniEquips'][number]>(character: {
  uniEquips: readonly T[]
}) {
  return character.uniEquips.filter((x) => x.equip.raw.unlockEvolvePhase > 'PHASE_0')
}

export function compareLevel(a: CharacterLevel, b: CharacterLevel) {
  return a.elite - b.elite || a.level - b.level
}

export function setOwned(draft: Status, owned: boolean) {
  draft.elite = 0
  draft.level = owned ? 1 : 0
}

export function setEliteLevel(draft: Status, { elite, level }: CharacterLevel) {
  draft.elite = elite
  draft.level = level
}

export function setSkillLevel(draft: Status, level: number) {
  if (level >= 5 && draft.elite < 1) {
    draft.elite = 1
    draft.level = 1
  }
  draft.skillLevel = level
}

export function setMastery(draft: Status, skillId: string, mastery: number) {
  if (mastery > 0) {
    if (draft.elite < 2) {
      draft.elite = 2
      draft.level = 1
    }
    if (draft.skillLevel < 7) draft.skillLevel = 7
  }
  draft.skillMaster[skillId] = mastery
}

export function setMod(draft: Status, character: Pick<Character, 'modUnlockLevel'>, modId: string, level: number) {
  if (level > 0) {
    if (draft.elite < 2) {
      draft.elite = 2
      draft.level = 1
    }
    if (draft.level < character.modUnlockLevel) draft.level = character.modUnlockLevel
  }
  draft.modLevel[modId] = level
}

export function setPotential(draft: Status, potentialRank: number) {
  draft.potentialRank = potentialRank
}

/** null forgets it, which is how a status says it is unknown */
export function setTrust(draft: Status, favorPercent: number | null) {
  if (favorPercent === null) delete draft.favorPercent
  else draft.favorPercent = favorPercent
}

/** seconds: Unix seconds; null forgets it, as setTrust */
export function setGainTime(draft: Status, seconds: number | null) {
  if (seconds === null) delete draft.gainTime
  else draft.gainTime = seconds
}

export function trustText(favorPercent: number | undefined) {
  return favorPercent === undefined || !Number.isFinite(favorPercent) ? '—' : `${favorPercent}%`
}

/** What the trust box holds: a number to write, null to forget it, undefined to write nothing and show the stored one again */
export function parseTrustText(text: string): number | null | undefined {
  const t = text.trim()
  if (t === '') return null
  if (!/^\d+$/.test(t)) return undefined
  return Math.min(parseInt(t, 10), 200)
}

const GAIN_DATE_FORMAT = 'yyyy-MM-dd'

/**
 * The first day the date box takes. Arknights opened in 2019; the bound also keeps the years a box passes through
 * while one is typed digit by digit (0002, 0020, 0202) from being written.
 */
export const GAIN_DATE_MIN = '2019-01-01'

/** The local date, as the list's column, the query field and the date box all show it; '' when unknown */
export function gainDateText(seconds: number | undefined) {
  return seconds === undefined || !Number.isFinite(seconds) ? '' : format(seconds * 1000, GAIN_DATE_FORMAT)
}

/**
 * The date box's value as the time to store: that day at the time of day previous had, or at 00:00 without one. null
 * for an empty box; undefined for a date that is malformed, before GAIN_DATE_MIN or after today.
 */
export function gainTimeFromDate(text: string, previous: number | undefined, today: Date): number | null | undefined {
  if (text === '') return null
  const day = parse(text, GAIN_DATE_FORMAT, today)
  if (!isValid(day) || format(day, GAIN_DATE_FORMAT) !== text) return undefined
  if (text < GAIN_DATE_MIN || text > format(today, GAIN_DATE_FORMAT)) return undefined
  if (previous !== undefined && Number.isFinite(previous)) {
    const at = new Date(previous * 1000)
    day.setHours(at.getHours(), at.getMinutes(), at.getSeconds())
  }
  return Math.floor(day.getTime() / 1000)
}

export type Cell =
  | { kind: 'skillLevel'; level: number }
  | { kind: 'mastery'; skillId: string; mastery: number }
  | { kind: 'mod'; modId: string; level: number }

export function applyCell(draft: Status, character: Pick<Character, 'modUnlockLevel'>, cell: Cell) {
  switch (cell.kind) {
    case 'skillLevel':
      return setSkillLevel(draft, cell.level)
    case 'mastery':
      return setMastery(draft, cell.skillId, cell.mastery)
    case 'mod':
      return setMod(draft, character, cell.modId, cell.level)
  }
}

/** What clicking a cell raises besides itself; null when it raises nothing. */
export interface Prerequisite {
  eliteLevel: CharacterLevel | null
  skillLevel: number | null
}

export function raisesPrerequisite(
  status: Status,
  character: Pick<Character, 'modUnlockLevel'>,
  cell: Cell,
): Prerequisite | null {
  const after: Status = { ...status, skillMaster: { ...status.skillMaster }, modLevel: { ...status.modLevel } }
  applyCell(after, character, cell)
  const eliteLevel = compareLevel(after, status) !== 0 ? { elite: after.elite, level: after.level } : null
  const skillLevel = cell.kind !== 'skillLevel' && after.skillLevel !== status.skillLevel ? after.skillLevel : null
  return eliteLevel || skillLevel ? { eliteLevel, skillLevel } : null
}

/**
 * have: at or below the current value in a goal, gray. on: reached (current status) or planned (goal), blue.
 * off: not chosen, white. A goal cannot go below the current value, so cells under it are disabled.
 */
export type CellState = 'have' | 'on' | 'off'

export function cellState(value: number, status: number, current?: number): { state: CellState; disabled: boolean } {
  if (current === undefined) return { state: value <= status ? 'on' : 'off', disabled: false }
  if (value <= current) return { state: 'have', disabled: value < current }
  return { state: value <= status ? 'on' : 'off', disabled: false }
}

/** A goal leaves out 精英化与等级 once the current status is at the top level: nothing there is left to raise. */
export function levelMaxed(character: EditedCharacter, current: CharacterLevel) {
  const maxElite = maxEliteOf(character)
  return current.elite === maxElite && current.level >= character.maxLevels[maxElite]
}

const maxOf = (character: EditedCharacter, elite: number) => character.maxLevels[elite]

/** Never below floor nor above the top level. */
function clampLevel(character: EditedCharacter, at: CharacterLevel, floor: CharacterLevel): CharacterLevel {
  const maxElite = maxEliteOf(character)
  const top = { elite: maxElite, level: maxOf(character, maxElite) }
  if (compareLevel(at, floor) < 0) return { ...floor }
  if (compareLevel(at, top) > 0) return top
  return at
}

/**
 * ±1 steps one level, crossing into the next elite phase past a phase's top level (精一满级 + 1 = 精二 1) and back.
 * ±10 snaps to the next multiple of 10 inside the phase, and crosses only from the phase's first or top level.
 */
export function stepLevel(
  character: EditedCharacter,
  { elite, level }: CharacterLevel,
  delta: 1 | -1 | 10 | -10,
  floor: CharacterLevel,
): CharacterLevel {
  const max = maxOf(character, elite)
  let next: CharacterLevel
  if (delta > 0 && level >= max) {
    next = elite < maxEliteOf(character) ? { elite: elite + 1, level: 1 } : { elite, level: max }
  } else if (delta < 0 && level <= 1) {
    next = elite > 0 ? { elite: elite - 1, level: maxOf(character, elite - 1) } : { elite, level: 1 }
  } else if (delta === 1 || delta === -1) {
    next = { elite, level: level + delta }
  } else if (delta > 0) {
    next = { elite, level: Math.min(max, Math.floor((level + 10) / 10) * 10) }
  } else {
    next = { elite, level: Math.max(1, Math.ceil((level - 10) / 10) * 10) }
  }
  return clampLevel(character, next, floor)
}

/** Gap between two phases of the level rail, px */
export const RAIL_GAP = 3

/** Each phase gets a length in proportion to its top level, so a level sits at level / top of its phase. */
export function railLayout(character: EditedCharacter, width: number) {
  const maxLevels = character.maxLevels
  const total = maxLevels.reduce((a, b) => a + b, 0)
  const usable = width - RAIL_GAP * (maxLevels.length - 1)
  let start = 0
  return maxLevels.map((max, elite) => {
    const w = (usable * max) / total
    const seg = { elite, max, start, width: w }
    start += w + RAIL_GAP
    return seg
  })
}

export function levelToRail(character: EditedCharacter, { elite, level }: CharacterLevel, width: number) {
  const seg = railLayout(character, width)[elite]
  return seg.start + (seg.width * Math.min(Math.max(level, 0), seg.max)) / seg.max
}

/** The snap points of a phase: its first level, every multiple of 10, and its top level. */
export function snapLevels(max: number) {
  const levels = [1]
  for (let l = 10; l < max; l += 10) levels.push(l)
  if (max > 1) levels.push(max)
  return levels
}

/** The level a point on the rail picks, snapped to the nearest snap point of the phase under it. */
export function railToLevel(character: EditedCharacter, x: number, width: number): CharacterLevel {
  const segs = railLayout(character, width)
  let seg = segs[0]
  for (const s of segs) {
    // In a gap, the nearer phase wins.
    if (x >= s.start - RAIL_GAP / 2) seg = s
  }
  const raw = ((x - seg.start) / seg.width) * seg.max
  let best = 1
  for (const l of snapLevels(seg.max)) {
    if (Math.abs(l - raw) < Math.abs(best - raw)) best = l
  }
  return { elite: seg.elite, level: best }
}

export interface Elite2LevelBucket {
  from: number
  to: number
  share: number
  /** The bucket holds exactly the top level, so its share is the share at max level. */
  isMax: boolean
}

/**
 * Heybox reports E2 levels as 1–69, 70–89 and 90. Cut to the operator's top level: a 4★ (70) keeps 1–69 and 70, a 5★
 * (80) keeps 1–69 and 70–80, where its top level cannot be told from 70–79.
 */
export function elite2LevelBuckets(
  character: Pick<Character, 'maxLevels'>,
  shares: readonly (number | null | undefined)[] | null | undefined,
): Elite2LevelBucket[] {
  const max = character.maxLevels[2]
  if (max == null || !shares) return []
  const ranges = [
    [1, 69],
    [70, 89],
    [90, 90],
  ]
  const buckets: Elite2LevelBucket[] = []
  ranges.forEach(([from, to], i) => {
    const share = shares[i]
    if (from > max || share == null || !Number.isFinite(share)) return
    const end = Math.min(to, max)
    buckets.push({ from, to: end, share, isMax: from === max && end === max })
  })
  return buckets
}

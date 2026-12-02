import type { PopoverNextProps } from '@blueprintjs/core'

/**
 * Left to itself PopoverNext hands focus back to the target once the closing transition ends: it takes focus
 * from a dialog a menu item opened meanwhile, and scrolls a list back to the row. Spread first.
 */
export const popoverBase = { shouldReturnFocusOnClose: false } as const satisfies PopoverNextProps

/** A menu dropped from a button: no arrow, and so no gap, and a fade rather than a grow */
export const minimalPopover = {
  ...popoverBase,
  arrow: false,
  animation: 'minimal',
} as const satisfies PopoverNextProps

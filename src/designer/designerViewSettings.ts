// The two switches of how the Designer lays out its blocks (07.12.2026): "Wrap blocks" (the blocks stand in rows that fit the window instead of one row that scrolls sideways) and "Overview" (the bar of
// all blocks above them). They are settings of the VIEW, not of a design: remembered like the other settings of the app in local storage, the same for every Designer window. Wrapping is off and the
// overview bar on until one is chosen (his wish of 07.12.2026: the overview bar is the default), and a stored value that is none of the two switches back to that default.
import { readJSON, writeJSON } from '../util/localStore'

export const WRAP_BLOCKS_KEY = 'seqeditor.designer.wrapBlocks.v1'
export const OVERVIEW_BAR_KEY = 'seqeditor.designer.overviewBar.v1'

/** Whether the blocks are wrapped into rows: off unless the stored value is true. */
export const readWrapBlocks = (): boolean => readJSON<unknown>(WRAP_BLOCKS_KEY, false) === true
/** Whether the overview bar is shown: on unless the stored value is false. */
export const readOverviewBar = (): boolean => readJSON<unknown>(OVERVIEW_BAR_KEY, true) !== false

export const writeWrapBlocks = (on: boolean): void => writeJSON(WRAP_BLOCKS_KEY, on)
export const writeOverviewBar = (on: boolean): void => writeJSON(OVERVIEW_BAR_KEY, on)

/** The words on the switches: the state is said, never only shown by a colour. */
export const wrapBlocksWords = (on: boolean): string => `Wrap blocks: ${on ? 'on' : 'off'}`
export const overviewBarWords = (on: boolean): string => `Overview: ${on ? 'on' : 'off'}`
export const WRAP_BLOCKS_TOOLTIP = 'Lays the blocks out in rows that fit the window width. Off: one row that scrolls sideways.'
export const OVERVIEW_BAR_TOOLTIP = 'Shows all blocks to scale above them. The frame marks the blocks in view; a click goes to a block.'

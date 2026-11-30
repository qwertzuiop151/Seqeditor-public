// The settings of the buttons "Annotate blocks" (Designer), "Annotate parts" (Custom cloning, Golden Gate) are remembered in local storage like the other settings of the app (29.11.2026: the state
// of the switch goes to local storage). ONE definition of how such a setting is read, written and followed (#57): a setting is on unless the stored value is false (a damaged value never turns the names of
// parts off), and a window writes it on every change of ITS setting after it opened (the button, undo, redo), never the value it opened with (a design or an assembly opened from a file has the setting of
// its file, and opening it is not a choice).
import { useEffect, useRef } from 'react'
import { readJSON, writeJSON } from '../util/localStore'

/** The remembered setting stored under `key`: on where nothing is stored, or the stored value is none of the two. */
export const readRememberedAnnotateSetting = (key: string): boolean => readJSON<unknown>(key, true) !== false

/** Remember the setting under `key` for the windows that open next. */
export const writeRememberedAnnotateSetting = (key: string, on: boolean): void => writeJSON(key, on)

/** A window follows its own setting `on`: every change of it after the window opened is remembered under `key`; the value the window opened with is not. */
export function useRememberAnnotateSetting(key: string, on: boolean): void {
  const seen = useRef(on)
  useEffect(() => {
    if (seen.current === on) return
    seen.current = on
    writeRememberedAnnotateSetting(key, on)
  }, [key, on])
}

// The way of the line from the field of a seam on the ring of the parts to the field in front of the same junction in the plan (junctionConnectorRoute.ts), by hand-derived cases: where it leaves the field, which
// lane it takes round the ring, where it runs up or down in the gap between the columns, where it enters the field in the plan. Coordinates in one frame, y down; the ring's middle is at (200, 250).
import { describe, expect, it } from 'vitest'
import { connectorPoints, type ConnectorInput } from './junctionConnectorRoute'

const base: ConnectorInput = {
  field: { left: 300, top: 40, right: 370, bottom: 70 },
  ringCentre: { x: 200, y: 250 },
  target: { left: 600, top: 300, right: 670, bottom: 324 },
  gutterX: 560,
  laneTop: 20,
  laneBottom: 480,
}

describe('the line from the field on the ring to the field in the plan', () => {
  it('leaves a field on the right half of the ring to the right, runs up or down in the gap and enters the field in the plan from the left', () => {
    // the field's middle is at y = 55, the field in the plan's at y = 312: right to x = 560, down to 312, right to one pixel before the field
    expect(connectorPoints(base)).toEqual([[370, 55], [560, 55], [560, 312], [599, 312]])
  })

  it('takes the lane above the ring from a field on the upper left, so that it does not cross the ring', () => {
    const input = { ...base, field: { left: 40, top: 100, right: 110, bottom: 130 } } // its middle is at x = 75, left of the ring's middle, and above it
    expect(connectorPoints(input)).toEqual([[75, 100], [75, 20], [560, 20], [560, 312], [599, 312]])
  })

  it('takes the lane below the ring from a field on the lower left', () => {
    const input = { ...base, field: { left: 40, top: 380, right: 110, bottom: 410 } }
    expect(connectorPoints(input)).toEqual([[75, 410], [75, 480], [560, 480], [560, 312], [599, 312]])
  })

  it('counts a field whose middle stands exactly 6 px left of the ring\'s middle as the right half (the fields at the top and the bottom of the ring leave to the right)', () => {
    const input = { ...base, field: { left: 164, top: 40, right: 224, bottom: 70 } } // the middle is at x = 194 = 200 - 6
    expect(connectorPoints(input)[0]).toEqual([224, 55])
    const left = { ...base, field: { left: 163, top: 40, right: 223, bottom: 70 } } // one pixel further left: the middle is at 193
    expect(connectorPoints(left)[0]).toEqual([193, 40])
  })

  it('drops a corner that repeats the one before it (the field in the plan at the height of the field on the ring)', () => {
    const input = { ...base, target: { left: 600, top: 43, right: 670, bottom: 67 } } // its middle is at y = 55, the field's too
    expect(connectorPoints(input)).toEqual([[370, 55], [560, 55], [599, 55]])
  })
})

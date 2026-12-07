// NAVIEW: a modified radial drawing of an RNA secondary structure, the layout RNAplot and the RNAfold web server draw by default.
// Port to TypeScript of naview.c as shipped in the ViennaRNA Package 2.7.2 (src/ViennaRNA/plotting/naview/naview.c), function by function.
//
//   NAVIEW -- A program to make a modified radial drawing of an RNA secondary structure.
//   Copyright (c) 1988 Robert E. Bruccoleri
//   Copying of this software, in whole or in part, is permitted provided that the copies are not made for commercial purposes, appropriate
//   credit for the use of the software is given, this copyright notice appears, and notice is given that the copying is by permission of
//   Robert E. Bruccoleri. Any other copying requires specific permission.
//   See R. Bruccoleri and G. Heinrich, Computer Applications in the Biosciences, 4, 167-173 (1988) for a full description.
//   In November 1997, Michael Zuker made a number of changes to bring naview up to modern standards.
//   Adapted for use as a subroutine in the Vienna RNA Package by Ivo Hofacker, May 1998.
//
// LICENCE OF THIS FILE (a licence notice: it stays in this form, with these names): this copy of NAVIEW is made by permission of Robert E. Bruccoleri
// under the terms quoted above. The file is NOT covered by the MIT licence of the rest of SeqEditor: it may be copied for non-commercial purposes only,
// with this notice, and any other copying requires the specific permission of the copyright holder. The ViennaRNA Package, which this port follows,
// also asks for credit to its authors and to the Institute for Theoretical Chemistry of the University of Vienna (THIRD-PARTY-NOTICES.md).
//
// The drawing: base pairing regions are straight ladders, every loop is a circle on which the regions that meet there sit at the angles
// of a circle diagram; the radius of a loop minimises the squared deviation of the distances between consecutive bases from 1, and
// segments that would be shorter than half a unit are extruded from the circle. Coordinates come out in ViennaRNA's units: one base
// distance is 15, the drawing starts around (100, 100). Y points down in screen terms (as in the SVG of RNAplot).
//
// Input is the pair table (partner index or -1, 0-based, no crossing pairs). The result equals ViennaRNA's `naview_xy_coordinates`.

interface Base {
  mate: number
  x: number
  y: number
  extracted: boolean
  region: Region | null
}
interface Region {
  start1: number
  end1: number
  start2: number
  end2: number
}
interface Connection {
  loop: Loop
  region: Region
  start: number
  end: number
  xrad: number
  yrad: number
  angle: number
  /** True if the segment between this connection and the next must be extruded out of the circle. */
  extruded: boolean
  broken: boolean
}
interface Loop {
  connections: Connection[]
  number: number
  depth: number
  mark: boolean
  x: number
  y: number
  radius: number
}

const PI = 3.141592653589793
const ANUM = 9999.0
const LENCUT = 0.5

export interface NaviewCoordinates {
  /** x of every base in ViennaRNA's units (0-based). */
  x: Float64Array
  /** y of every base (0-based). */
  y: Float64Array
}

export function naviewCoordinates(partner: ArrayLike<number>): NaviewCoordinates {
  const nbase = partner.length
  if (nbase === 0) return { x: new Float64Array(0), y: new Float64Array(0) }
  // ---- read_in_bases ----
  const bases: Base[] = new Array(nbase + 1)
  bases[0] = { mate: 0, x: ANUM, y: ANUM, extracted: false, region: null }
  let npairs = 0
  for (let i = 1; i <= nbase; i++) {
    const mate = partner[i - 1] >= 0 ? partner[i - 1] + 1 : 0
    bases[i] = { mate, x: ANUM, y: ANUM, extracted: false, region: null }
    if (mate > i) npairs++
  }
  if (npairs === 0) {
    // ViennaRNA needs at least one pair: an unstructured sequence is drawn closed by an imaginary pair of the two ends
    bases[1].mate = nbase
    bases[nbase].mate = 1
  }

  // ---- find_regions ----
  const regions: Region[] = []
  {
    const mark = new Array<boolean>(nbase + 1).fill(false)
    for (let i = 0; i <= nbase; i++) {
      let mate = bases[i].mate
      if (mate && !mark[i]) {
        const rg: Region = { start1: i, end1: 0, start2: 0, end2: mate }
        regions.push(rg)
        mark[i] = true
        mark[mate] = true
        bases[i].region = bases[mate].region = rg
        for (i++, mate--; i < mate && bases[i].mate === mate; i++, mate--) {
          mark[i] = mark[mate] = true
          bases[i].region = bases[mate].region = rg
        }
        rg.end1 = --i
        rg.start2 = mate + 1
      }
    }
  }

  // ---- construct_loop ----
  const loops: Loop[] = []
  function constructLoop(ibase: number): Loop {
    const retloop: Loop = { connections: [], number: 0, depth: 0, mark: false, x: 0, y: 0, radius: 0 }
    loops.push(retloop)
    retloop.number = loops.length
    let i = ibase
    do {
      let mate = bases[i].mate
      if (mate !== 0) {
        const rp = bases[i].region as Region
        if (!bases[rp.start1].extracted) {
          let lp: Loop
          if (i === rp.start1) {
            bases[rp.start1].extracted = true
            bases[rp.end1].extracted = true
            bases[rp.start2].extracted = true
            bases[rp.end2].extracted = true
            lp = constructLoop(rp.end1 < nbase ? rp.end1 + 1 : 0)
          } else if (i === rp.start2) {
            bases[rp.start2].extracted = true
            bases[rp.end2].extracted = true
            bases[rp.start1].extracted = true
            bases[rp.end1].extracted = true
            lp = constructLoop(rp.end2 < nbase ? rp.end2 + 1 : 0)
          } else throw new Error(`Error detected in construct_loop: i = ${i} not found in the region table.`)
          const cp1: Connection = { loop: lp, region: rp, start: 0, end: 0, xrad: 0, yrad: 0, angle: 0, extruded: false, broken: false }
          if (i === rp.start1) {
            cp1.start = rp.start1
            cp1.end = rp.end2
          } else {
            cp1.start = rp.start2
            cp1.end = rp.end1
          }
          retloop.connections.push(cp1)
          const cp2: Connection = { loop: retloop, region: rp, start: 0, end: 0, xrad: 0, yrad: 0, angle: 0, extruded: false, broken: false }
          if (i === rp.start1) {
            cp2.start = rp.start2
            cp2.end = rp.end1
          } else {
            cp2.start = rp.start1
            cp2.end = rp.end2
          }
          lp.connections.push(cp2)
        }
        i = mate
      }
      if (++i > nbase) i = 0
    } while (i !== ibase)
    return retloop
  }
  constructLoop(0)

  // ---- find_central_loop (determine_depths, depth) ----
  function depth(lp: Loop): number {
    if (lp.connections.length <= 1) return 0
    if (lp.mark) return -1
    lp.mark = true
    let count = 0
    let ret = 0
    for (const cp of lp.connections) {
      const d = depth(cp.loop)
      if (d >= 0) {
        if (++count === 1) ret = d
        else if (ret > d) ret = d
      }
    }
    lp.mark = false
    return ret + 1
  }
  let root: Loop = loops[0]
  {
    for (const lp of loops) {
      for (const other of loops) other.mark = false
      lp.depth = depth(lp)
    }
    let maxconn = 0
    let maxdepth = -1
    for (const lp of loops) {
      if (lp.connections.length > maxconn) {
        maxdepth = lp.depth
        maxconn = lp.connections.length
        root = lp
      } else if (lp.depth > maxdepth && lp.connections.length === maxconn) {
        maxdepth = lp.depth
        root = lp
      }
    }
  }

  const connected = (cp: Connection, cpnext: Connection) => cp.extruded || cp.end + 1 === cpnext.start

  // ---- determine_radius ----
  function determineRadius(lp: Loop, lencut: number): void {
    const rt2_2 = 0.7071068
    let mindit: number
    let radius: number
    let imindit = 0
    do {
      mindit = 1.0e10
      let sumd = 0
      let sumn = 0
      for (let i = 0; i < lp.connections.length; i++) {
        const cp = lp.connections[i]
        let j = i + 1
        if (j >= lp.connections.length) j = 0
        const cpnext = lp.connections[j]
        const end = cp.end
        let start = cpnext.start
        if (start < end) start += nbase + 1
        let dt = cpnext.angle - cp.angle
        if (dt <= 0.0) dt += 2 * PI
        let ci: number
        if (!cp.extruded) ci = start - end
        else if (dt <= PI / 2) ci = 2.0
        else ci = 1.5
        sumn += dt * (1.0 / ci + 1.0)
        sumd += (dt * dt) / ci
        const dit = dt / ci
        if (dit < mindit && !cp.extruded && ci > 1.0) {
          mindit = dit
          imindit = i
        }
      }
      radius = sumn / sumd
      if (radius < rt2_2) radius = rt2_2
      if (mindit * radius < lencut) lp.connections[imindit].extruded = true
    } while (mindit * radius < lencut)
    if (lp.radius > 0.0) radius = lp.radius
    else lp.radius = radius
  }

  // ---- find_ic_middle ----
  function findIcMiddle(icstart: number, icend: number, anchor: Connection | null, acp: Connection | null, lp: Loop): number {
    let count = 0
    let ret = -1
    let ic = icstart
    let done = false
    while (!done) {
      if (count++ > lp.connections.length * 2) throw new Error('Infinite loop detected in find_ic_middle')
      if (anchor !== null && lp.connections[ic] === acp) ret = ic
      done = ic === icend
      if (++ic >= lp.connections.length) ic = 0
    }
    if (ret === -1) {
      ic = icstart
      // (count + 1) / 2 is an INTEGER division in the C original
      for (let i = 1; i < Math.floor((count + 1) / 2); i++) if (++ic >= lp.connections.length) ic = 0
      ret = ic
    }
    return ret
  }

  // ---- find_center_for_arc ----
  function findCenterForArc(n: number, b: number): { h: number; theta: number } {
    let hhi = (n + 1) / PI
    let hlow = -hhi - b / (n + 1.000001 - b)
    if (b < 1) hlow = 0
    let iter = 0
    let h = 0
    let theta = 0
    let e: number
    do {
      h = (hhi + hlow) / 2.0
      const r = Math.sqrt(h * h + (b * b) / 4.0)
      const disc = 1.0 - 0.5 / (r * r)
      if (Math.abs(disc) > 1.0) return { h, theta }
      theta = Math.acos(disc)
      const phi = Math.acos(h / r)
      e = theta * (n + 1) + 2 * phi - 2 * PI
      if (e > 0.0) hlow = h
      else hhi = h
    } while (Math.abs(e) > 0.0001 && ++iter < 500)
    if (iter >= 500) return { h: 0, theta: 0 }
    return { h, theta }
  }

  // ---- construct_circle_segment ----
  function constructCircleSegment(start: number, end: number): void {
    let dx = bases[end].x - bases[start].x
    let dy = bases[end].y - bases[start].y
    let rr = Math.sqrt(dx * dx + dy * dy)
    let l = end - start
    if (l < 0) l += nbase + 1
    // note: for extruded segments `rr` equals `l` up to rounding by construction, so which side this lands on can depend on the last bit of
    // the floating-point arithmetic of the runtime (see naviewLayout.test.ts: one base of a few percent of the structures differs by up to 0.5)
    if (rr >= l) {
      dx /= rr
      dy /= rr
      for (let j = 1; j < l; j++) {
        let i = start + j
        if (i > nbase) i -= nbase + 1
        bases[i].x = bases[start].x + (dx * j) / l
        bases[i].y = bases[start].y + (dy * j) / l
      }
    } else {
      const { h, theta: angleinc } = findCenterForArc(l - 1, rr)
      dx /= rr
      dy /= rr
      const midx = bases[start].x + (dx * rr) / 2.0
      const midy = bases[start].y + (dy * rr) / 2.0
      const xn = dy
      const yn = -dx
      const nrx = midx + h * xn
      const nry = midy + h * yn
      const mx = bases[start].x - nrx
      const my = bases[start].y - nry
      rr = Math.sqrt(mx * mx + my * my)
      const a = Math.atan2(my, mx)
      for (let j = 1; j < l; j++) {
        let i = start + j
        if (i > nbase) i -= nbase + 1
        bases[i].x = nrx + rr * Math.cos(a + j * angleinc)
        bases[i].y = nry + rr * Math.sin(a + j * angleinc)
      }
    }
  }

  // ---- construct_extruded_segment ----
  function constructExtrudedSegment(cp: Connection, cpnext: Connection): void {
    const astart = cp.angle
    const aend1 = cpnext.angle
    let aend2 = aend1
    if (aend2 < astart) aend2 += 2 * PI
    const aave = (astart + aend2) / 2.0
    let start = cp.end
    let end = cpnext.start
    let n = end - start
    if (n < 0) n += nbase + 1
    let da = cpnext.angle - cp.angle
    if (da < 0.0) da += 2 * PI
    if (n === 2) constructCircleSegment(start, end)
    else {
      let dx = bases[end].x - bases[start].x
      let dy = bases[end].y - bases[start].y
      const rr = Math.sqrt(dx * dx + dy * dy)
      dx /= rr
      dy /= rr
      if (rr >= 1.5 && da <= PI / 2) {
        let nstart = start + 1
        if (nstart > nbase) nstart -= nbase + 1
        let nend = end - 1
        if (nend < 0) nend += nbase + 1
        bases[nstart].x = bases[start].x + 0.5 * dx
        bases[nstart].y = bases[start].y + 0.5 * dy
        bases[nend].x = bases[end].x - 0.5 * dx
        bases[nend].y = bases[end].y - 0.5 * dy
        start = nstart
        end = nend
      }
      let collision: boolean
      do {
        collision = false
        constructCircleSegment(start, end)
        let nstart = start + 1
        if (nstart > nbase) nstart -= nbase + 1
        dx = bases[nstart].x - bases[start].x
        dy = bases[nstart].y - bases[start].y
        let a1 = Math.atan2(dy, dx)
        if (a1 < 0.0) a1 += 2 * PI
        let dac = a1 - astart
        if (dac < 0.0) dac += 2 * PI
        if (dac > PI) collision = true
        let nend = end - 1
        if (nend < 0) nend += nbase + 1
        dx = bases[nend].x - bases[end].x
        dy = bases[nend].y - bases[end].y
        let a2 = Math.atan2(dy, dx)
        if (a2 < 0.0) a2 += 2 * PI
        dac = aend1 - a2
        if (dac < 0.0) dac += 2 * PI
        if (dac > PI) collision = true
        if (collision) {
          let ac = Math.min(aave, astart + 0.5)
          bases[nstart].x = bases[start].x + Math.cos(ac)
          bases[nstart].y = bases[start].y + Math.sin(ac)
          start = nstart
          ac = Math.max(aave, aend2 - 0.5)
          bases[nend].x = bases[end].x + Math.cos(ac)
          bases[nend].y = bases[end].y + Math.sin(ac)
          end = nend
          n -= 2
        }
      } while (collision && n > 1)
    }
  }

  // ---- generate_region ----
  function generateRegion(cp: Connection): void {
    const rp = cp.region
    let l = 0
    let start: number
    let end: number
    if (cp.start === rp.start1) {
      start = rp.start1
      end = rp.end1
    } else {
      start = rp.start2
      end = rp.end2
    }
    if (bases[cp.start].x > ANUM - 100.0 || bases[cp.end].x > ANUM - 100.0) throw new Error('Bad region passed to generate_region: coordinates not defined.')
    for (let i = start + 1; i <= end; i++) {
      l++
      bases[i].x = bases[cp.start].x + l * cp.xrad
      bases[i].y = bases[cp.start].y + l * cp.yrad
      const mate = bases[i].mate
      bases[mate].x = bases[cp.end].x + l * cp.xrad
      bases[mate].y = bases[cp.end].y + l * cp.yrad
    }
  }

  // ---- traverse_loop ----
  function traverseLoop(lp: Loop, anchor: Connection | null): void {
    const nconn = lp.connections.length
    let angleinc = (2 * PI) / (nbase + 1)
    let acp: Connection | null = null
    let icroot = -1
    for (let ic = 0; ic < nconn; ic++) {
      const cp = lp.connections[ic]
      const xs = -Math.sin(angleinc * cp.start)
      const ys = Math.cos(angleinc * cp.start)
      const xe = -Math.sin(angleinc * cp.end)
      const ye = Math.cos(angleinc * cp.end)
      const xn = ye - ys
      const yn = xs - xe
      const r = Math.sqrt(xn * xn + yn * yn)
      cp.xrad = xn / r
      cp.yrad = yn / r
      cp.angle = Math.atan2(yn, xn)
      if (cp.angle < 0.0) cp.angle += 2 * PI
      if (anchor !== null && anchor.region === cp.region) {
        acp = cp
        icroot = ic
      }
    }

    setRadius: for (;;) {
      determineRadius(lp, LENCUT)
      const radius = lp.radius
      let xc: number
      let yc: number
      if (anchor === null) xc = yc = 0.0
      else {
        const a = acp as Connection
        const xo = (bases[a.start].x + bases[a.end].x) / 2.0
        const yo = (bases[a.start].y + bases[a.end].y) / 2.0
        xc = xo - radius * a.xrad
        yc = yo - radius * a.yrad
      }

      // the start of a block of connected connectors
      let icstart = icroot === -1 ? 0 : icroot
      let cp = lp.connections[icstart]
      let count = 0
      let done = false
      let icend = 0
      do {
        let j = icstart - 1
        if (j < 0) j = nconn - 1
        const cpprev = lp.connections[j]
        if (!connected(cpprev, cp)) done = true
        else {
          icstart = j
          cp = cpprev
        }
        if (++count > nconn) {
          // everything is connected: break at the maximum angular separation between connections
          let maxang = -1.0
          let imaxloop = 0
          for (let ic = 0; ic < nconn; ic++) {
            let jj = ic + 1
            if (jj >= nconn) jj = 0
            const c1 = lp.connections[ic]
            const c2 = lp.connections[jj]
            let ac = c2.angle - c1.angle
            if (ac < 0.0) ac += 2 * PI
            if (ac > maxang) {
              maxang = ac
              imaxloop = ic
            }
          }
          icend = imaxloop
          icstart = imaxloop + 1
          if (icstart >= nconn) icstart = 0
          cp = lp.connections[icend]
          cp.broken = true
          done = true
        }
      } while (!done)
      let doneAllConnections = false
      const icstart1 = icstart
      while (!doneAllConnections) {
        count = 0
        done = false
        icend = icstart
        let rooted = false
        while (!done) {
          cp = lp.connections[icend]
          if (icend === icroot) rooted = true
          let j = icend + 1
          if (j >= nconn) j = 0
          const cpnext = lp.connections[j]
          if (connected(cp, cpnext)) {
            if (++count >= nconn) break
            icend = j
          } else done = true
        }
        const icmiddle = findIcMiddle(icstart, icend, anchor, acp, lp)
        let ic = icmiddle
        let icup = icmiddle
        let icdown = icmiddle
        done = false
        let direction = 0
        while (!done) {
          if (direction < 0) ic = icup
          else if (direction === 0) ic = icmiddle
          else ic = icdown
          if (ic >= 0) {
            cp = lp.connections[ic]
            if (anchor === null || acp !== cp) {
              if (direction === 0) {
                const astart = cp.angle - Math.asin(1.0 / 2.0 / radius)
                const aend = cp.angle + Math.asin(1.0 / 2.0 / radius)
                bases[cp.start].x = xc + radius * Math.cos(astart)
                bases[cp.start].y = yc + radius * Math.sin(astart)
                bases[cp.end].x = xc + radius * Math.cos(aend)
                bases[cp.end].y = yc + radius * Math.sin(aend)
              } else if (direction < 0) {
                let j = ic + 1
                if (j >= nconn) j = 0
                cp = lp.connections[ic]
                const cpnext = lp.connections[j]
                const cpx = cp.xrad
                const cpy = cp.yrad
                let ac = (cp.angle + cpnext.angle) / 2.0
                if (cp.angle > cpnext.angle) ac -= PI
                const cnx = Math.cos(ac)
                const cny = Math.sin(ac)
                const lnx = cny
                const lny = -cnx
                let da = cpnext.angle - cp.angle
                if (da < 0.0) da += 2 * PI
                let rl: number
                if (cp.extruded) rl = da <= PI / 2 ? 2.0 : 1.5
                else rl = 1.0
                bases[cp.end].x = bases[cpnext.start].x + rl * lnx
                bases[cp.end].y = bases[cpnext.start].y + rl * lny
                bases[cp.start].x = bases[cp.end].x + cpy
                bases[cp.start].y = bases[cp.end].y - cpx
              } else {
                const j = ic - 1 < 0 ? nconn - 1 : ic - 1
                cp = lp.connections[j]
                const cpnext = lp.connections[ic]
                const cpnextx = cpnext.xrad
                const cpnexty = cpnext.yrad
                let ac = (cp.angle + cpnext.angle) / 2.0
                if (cp.angle > cpnext.angle) ac -= PI
                const cnx = Math.cos(ac)
                const cny = Math.sin(ac)
                const lnx = -cny
                const lny = cnx
                let da = cpnext.angle - cp.angle
                if (da < 0.0) da += 2 * PI
                let rl: number
                if (cp.extruded) rl = da <= PI / 2 ? 2.0 : 1.5
                else rl = 1.0
                bases[cpnext.start].x = bases[cp.end].x + rl * lnx
                bases[cpnext.start].y = bases[cp.end].y + rl * lny
                bases[cpnext.end].x = bases[cpnext.start].x - cpnexty
                bases[cpnext.end].y = bases[cpnext.start].y + cpnextx
              }
            }
          }
          if (direction < 0) {
            if (icdown === icend) icdown = -1
            else if (icdown >= 0) {
              if (++icdown >= nconn) icdown = 0
            }
            direction = 1
          } else {
            if (icup === icstart) icup = -1
            else if (icup >= 0) {
              if (--icup < 0) icup = nconn - 1
            }
            direction = -1
          }
          done = icup === -1 && icdown === -1
        }
        let icnext = icend + 1
        if (icnext >= nconn) icnext = 0
        if (icend !== icstart && !(icstart === icstart1 && icnext === icstart1)) {
          // move the bases just constructed (or the radius) so that the bisector of the end points is radius distance away from the loop center
          const cps = lp.connections[icstart]
          const cpe = lp.connections[icend]
          let dx = bases[cpe.end].x - bases[cps.start].x
          let dy = bases[cpe.end].y - bases[cps.start].y
          const midx = bases[cps.start].x + dx / 2.0
          const midy = bases[cps.start].y + dy / 2.0
          let rr = Math.sqrt(dx * dx + dy * dy)
          const mx = dx / rr
          const my = dy / rr
          let vx = xc - midx
          let vy = yc - midy
          rr = Math.sqrt(dx * dx + dy * dy)
          vx /= rr
          vy /= rr
          const dotmv = vx * mx + vy * my
          let nrx = dotmv * mx - vx
          let nry = dotmv * my - vy
          rr = Math.sqrt(nrx * nrx + nry * nry)
          nrx /= rr
          nry /= rr
          // which side of the bisector the center should be
          dx = bases[cps.start].x - xc
          dy = bases[cps.start].y - yc
          let ac = Math.atan2(dy, dx)
          if (ac < 0.0) ac += 2 * PI
          dx = bases[cpe.end].x - xc
          dy = bases[cpe.end].y - yc
          let acn = Math.atan2(dy, dx)
          if (acn < 0.0) acn += 2 * PI
          if (acn < ac) acn += 2 * PI
          const sign = acn - ac > PI ? -1 : 1
          const nmidx = xc + sign * radius * nrx
          const nmidy = yc + sign * radius * nry
          if (rooted) {
            xc -= nmidx - midx
            yc -= nmidy - midy
          } else {
            for (let k = icstart; ; k + 1 >= nconn ? (k = 0) : k++) {
              const c = lp.connections[k]
              let i = c.start
              bases[i].x += nmidx - midx
              bases[i].y += nmidy - midy
              i = c.end
              bases[i].x += nmidx - midx
              bases[i].y += nmidy - midy
              if (k === icend) break
            }
          }
        }
        icstart = icnext
        doneAllConnections = icstart === icstart1
      }
      for (let ic = 0; ic < nconn; ic++) {
        const c = lp.connections[ic]
        let j = ic + 1
        if (j >= nconn) j = 0
        const cpnext = lp.connections[j]
        let dx = bases[c.end].x - xc
        let dy = bases[c.end].y - yc
        const rc = Math.sqrt(dx * dx + dy * dy)
        let ac = Math.atan2(dy, dx)
        if (ac < 0.0) ac += 2 * PI
        dx = bases[cpnext.start].x - xc
        dy = bases[cpnext.start].y - yc
        const rcn = Math.sqrt(dx * dx + dy * dy)
        let acn = Math.atan2(dy, dx)
        if (acn < 0.0) acn += 2 * PI
        if (acn < ac) acn += 2 * PI
        const dan = acn - ac
        let dcp = cpnext.angle - c.angle
        if (dcp <= 0.0) dcp += 2 * PI
        if (Math.abs(dan - dcp) > PI) {
          if (c.extruded) {
            // ViennaRNA only warns here ("Loop has crossed regions") and goes on
          } else if (cpnext.start - c.end !== 1) {
            c.extruded = true
            continue setRadius
          }
        }
        if (c.extruded) constructExtrudedSegment(c, cpnext)
        else {
          let n = cpnext.start - c.end
          if (n < 0) n += nbase + 1
          angleinc = dan / n
          for (j = 1; j < n; j++) {
            let i = c.end + j
            if (i > nbase) i -= nbase + 1
            const a = ac + j * angleinc
            const rr = rc + ((rcn - rc) * (a - ac)) / dan
            bases[i].x = xc + rr * Math.cos(a)
            bases[i].y = yc + rr * Math.sin(a)
          }
        }
      }
      break
    }
    for (let ic = 0; ic < nconn; ic++) {
      if (icroot !== ic) {
        const cp = lp.connections[ic]
        generateRegion(cp)
        traverseLoop(cp.loop, cp)
      }
    }
    // loop center (not needed for the drawing, kept as in the original)
    let n = 0
    let sx = 0
    let sy = 0
    for (let ic = 0; ic < nconn; ic++) {
      let j = ic + 1
      if (j >= nconn) j = 0
      const cp = lp.connections[ic]
      const cpnext = lp.connections[j]
      n += 2
      sx += bases[cp.start].x + bases[cp.end].x
      sy += bases[cp.start].y + bases[cp.end].y
      if (!cp.extruded) {
        for (j = cp.end + 1; j !== cpnext.start; j++) {
          if (j > nbase) j -= nbase + 1
          n++
          sx += bases[j].x
          sy += bases[j].y
        }
      }
    }
    lp.x = sx / n
    lp.y = sy / n
  }
  traverseLoop(root, null)

  const x = new Float64Array(nbase)
  const y = new Float64Array(nbase)
  for (let i = 0; i < nbase; i++) {
    x[i] = 100 + 15 * bases[i + 1].x
    y[i] = 100 + 15 * bases[i + 1].y
  }
  return { x, y }
}

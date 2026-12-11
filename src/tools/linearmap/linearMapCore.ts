/* linear-map-from-genbank: the whole generator, with no dependency and no page.
 *
 * Reads a GenBank (.gb) file as text and writes a one-slide PowerPoint (.pptx) file as bytes: a black line for the sequence,
 * every drawn feature one box centred on it, each box exactly as wide as its bases (to scale), a length line underneath.
 * In SeqEditor this is the engine of the "Linear map" module; linearMap.ts is its typed surface.
 *
 * Rules (2026-11-19 unless a date says otherwise):
 *  - the whole sequence is drawn, unless a region is given
 *  - default features: CDS, promoter, 5'UTR, 3'UTR, terminator, tRNA, rRNA, ncRNA, misc_structure, misc_RNA, rep_origin,
 *    and a misc_feature whose label says "flank". Everything else is left out and named in the slide notes with its reason.
 *    A later window passes an explicit selection instead.
 *  - every chosen feature is drawn whole; where two overlap, the smaller lies ON TOP of the bigger and is drawn shorter, so the
 *    bigger stays visible as a frame (rule and choice "C" of 2026-11-19, replacing "bigger wins"). By default nothing inside a flank is chosen (rule of 2026-10-26).
 *  - all boxes have one height, label inside the box when it fits (the box's own text, never a text field laid over it, rule
 *    of 2026-10-26), otherwise above or below on a thin line.
 *  - CHANGEABLE SHAPES (2026-11-23, answer "Both"): every box is a native PowerPoint shape, by default the one chosen for its type
 *    (DEFAULT_TYPE_SHAPES), changeable per annotation; pointed ones follow the annotation's direction; "Change Shape" works; a box whose
 *    name sits outside is three parts (box, line, name) in one group, each editable on its own. Until then such a box was ONE
 *    freeform holding box, line and text.
 *  - no feature is ever widened to be visible: width is bases times a constant.
 */
// @ts-nocheck -- ported as it is from the standalone tool (linear-map-from-genbank), where it is tested against
// biopython and real PowerPoint; the typed surface is linearMap.ts.
import { ARIAL_WIDTHS } from './linearMapArialWidths'
import { PPTX_TEMPLATE } from './linearMapPptxTemplate'

export const LinearMapCore = (function (root) {
  "use strict";

  const VERSION = "1.4.0";
  const EMU_PER_IN = 914400;
  const SLIDE_W_EMU = 12192000;                  // 13.333 in, widescreen 16:9
  const SLIDE_W = SLIDE_W_EMU / EMU_PER_IN;
  const MARGIN = 0.45, STUB = 0.40;              // slide margin, and how far the black line sticks out past the sequence
  const BOX_H = 0.55;                            // the height of a box on the black line
  const NEST = 0.6;                              // a box lying on another is this much as tall as the one below it (variant C)
  const FONT_PT = 11, TITLE_PT = 24, SCALE_PT = 18, BACKBONE_PT = 3;
  const INK = "1A1A1A";

  // fill and text colour per class. Colour-blind safe (Okabe-Ito); every box also carries its name in text.
  const CLASSES = {
    flank: ["C9D3DD", INK], utr: ["E69F00", INK], rna_element: ["CC79A7", INK], promoter: ["F0E442", INK],
    terminator: ["D55E00", "FFFFFF"], origin: ["999999", INK], cds: ["0072B2", "FFFFFF"], other: ["D9D9D9", INK],
  };
  // the shapes a box can take, by PowerPoint's own preset name (the key IS the preset). Pointed ones point in the annotation's direction
  // (a reverse one is the same preset flipped), with PowerPoint's default handles, so the yellow handle in PowerPoint still works.
  const SHAPES = { rect: "rect", roundRect: "roundRect", flowChartAlternateProcess: "flowChartAlternateProcess", homePlate: "homePlate",
                   rightArrow: "rightArrow", chevron: "chevron", ellipse: "ellipse", octagon: "octagon" };
  const POINTED = { homePlate: true, rightArrow: true, chevron: true };
  const ONE_HEAD = { homePlate: true, rightArrow: true };   // an arrow: only the piece at the 3' end of a joined annotation gets the head
  // THE SHAPE PER TYPE (2026-11-23, chosen by drag and drop on linear-map-shape-per-category-picker.html, saved as
  // linear-map-shape-assignment.json): every type not named here, a flank included, is a rectangle
  const DEFAULT_TYPE_SHAPES = { misc_feature: "flowChartAlternateProcess", CDS: "rightArrow", rep_origin: "ellipse", promoter: "homePlate", terminator: "octagon" };
  const isFlank = (f) => f.type === "misc_feature" && /flank/i.test(f.label);
  const defaultShapeOf = (f) => (isFlank(f) ? "rect" : DEFAULT_TYPE_SHAPES[f.type] || "rect");

  const DEFAULT_TYPE_CLASSES = {
    "CDS": "cds", "promoter": "promoter", "5'UTR": "utr", "3'UTR": "utr", "terminator": "terminator",
    "misc_structure": "rna_element", "misc_RNA": "rna_element", "tRNA": "rna_element", "rRNA": "rna_element",
    "ncRNA": "rna_element", "rep_origin": "origin",
  };

  // ---------------------------------------------------------------- small helpers
  const clean = (t) => String(t).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
  const esc = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const E = (inches) => Math.round(inches * EMU_PER_IN);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // ---------------------------------------------------------------- text width (Arial, no font needed on the PC)
  function textWidthIn(s, pt) {
    const W = root.LM_ARIAL_WIDTHS || {};
    let u = 0;
    for (const ch of String(s)) { const w = W[ch.codePointAt(0)]; u += (w === undefined ? 556 : w); }
    return u / 1000 * pt / 72;
  }
  function wrapLines(text, maxW, pt) {
    const lines = []; let cur = "";
    for (const word of clean(text).split(" ").filter(Boolean)) {
      const trial = cur ? cur + " " + word : word;
      if (cur && textWidthIn(trial, pt) > maxW) { lines.push(cur); cur = word; } else { cur = trial; }
    }
    lines.push(cur);
    return lines;
  }

  // ---------------------------------------------------------------- GenBank reader
  function scanQuoted(s) {                       // s is the text after the opening quote, or a continuation line
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '"') { if (s[i + 1] === '"') { out += '"'; i++; continue; } return { text: out, closed: true }; }
      out += c;
    }
    return { text: out, closed: false };
  }

  function parseLocation(loc, seqLen) {
    let i = 0; const s = loc;
    const peek = (w) => s.startsWith(w, i);
    function parseList(strand) {
      const parts = [];
      while (i < s.length) {
        parts.push(...parseOne(strand));
        if (s[i] === ",") { i++; continue; }
        break;
      }
      return parts;
    }
    function parseOne(strand) {
      if (peek("complement(")) { i += 11; const p = parseList(-strand); if (s[i] === ")") i++; return p; }
      if (peek("gap(")) { const j = s.indexOf(")", i); i = j < 0 ? s.length : j + 1; return []; }
      for (const w of ["join(", "order(", "bond("]) {
        if (peek(w)) { i += w.length; const p = parseList(strand); if (s[i] === ")") i++; return p; }
      }
      const rest = s.slice(i);
      const m = rest.match(/^([A-Za-z_][\w.]*:)?([<>]?)(\d+)(?:(\.\.|\^|\.)([<>]?)(\d+))?/);
      if (!m) throw new Error("cannot read the location " + loc);
      i += m[0].length;
      if (m[1]) return [];                        // a part that lives in another record is not on this sequence
      const a = +m[3];
      const b = (m[4] === ".." || m[4] === ".") && m[6] !== undefined ? +m[6] : a;   // "a^b" is a site between two bases: drawn as base a
      return [{ start: a, end: b, strand }];
    }
    const raw = parseList(1);
    const parts = [];
    for (const p of raw) {
      if (p.start <= p.end) { parts.push(p); continue; }
      if (seqLen) { parts.push({ start: p.start, end: seqLen, strand: p.strand }, { start: 1, end: p.end, strand: p.strand }); }
      else { parts.push({ start: p.end, end: p.start, strand: p.strand }); }
    }
    return parts;
  }

  function featureLabel(f) {
    const q = f.qualifiers;
    const last = (k) => (q[k] && q[k].length ? clean(q[k][q[k].length - 1]) : "");
    return last("label") || last("gene") || last("product") || last("standard_name") || last("locus_tag") ||
      (last("note") ? last("note").slice(0, 40) : "") || f.type;
  }

  function parseGenBank(text) {
    const lines = String(text).replace(/\r\n?/g, "\n").split("\n");
    const warnings = [];
    let featStart = -1, originStart = -1, end = lines.length, locusLen = 0;
    for (let k = 0; k < lines.length; k++) {
      const ln = lines[k];
      if (/^LOCUS\b/.test(ln) && !locusLen) { const m = ln.match(/\s(\d+)\s+(?:bp|aa)\b/i); if (m) locusLen = +m[1]; }
      if (featStart < 0 && /^FEATURES\b/.test(ln)) featStart = k;
      else if (originStart < 0 && /^ORIGIN\b/.test(ln)) originStart = k;
      else if (/^\/\//.test(ln)) { end = k; break; }
    }
    if (end < lines.length && lines.slice(end + 1).some((l) => /^LOCUS\b/.test(l))) {
      warnings.push("The file holds more than one record. Only the first is drawn.");
    }
    if (featStart < 0) throw new Error("This does not look like a GenBank file: there is no FEATURES line.");

    // sequence length is counted from the sequence itself (the LOCUS line is only a fallback)
    let seqLen = 0, sequence = "";
    if (originStart >= 0) for (let k = originStart + 1; k < end; k++) sequence += (lines[k].match(/[A-Za-z]/g) || []).join("");
    seqLen = sequence.length;
    if (!seqLen) seqLen = locusLen;

    // feature block: from FEATURES to the first following line that starts in column 1
    const block = [];
    for (let k = featStart + 1; k < end; k++) {
      const ln = lines[k];
      if (ln.length && !/^\s/.test(ln)) break;
      block.push(ln);
    }
    const raw = [];
    let keyIndent = null, cur = null, q = null;
    for (const ln of block) {
      if (!ln.trim()) continue;
      const indent = ln.length - ln.replace(/^\s+/, "").length;
      const text = ln.trim();
      if (keyIndent === null) keyIndent = indent;
      if (indent <= keyIndent && !(q && q.open)) {
        const m = text.match(/^(\S+)\s*(.*)$/);
        cur = { type: m[1], locText: m[2].replace(/\s+/g, ""), qlist: [] };
        raw.push(cur); q = null; continue;
      }
      if (!cur) continue;
      if (q && q.open) {
        const r = scanQuoted(text);
        q.value += (q.value ? " " : "") + r.text;
        if (r.closed) q.open = false;
        continue;
      }
      if (text[0] === "/") {
        const m = text.match(/^\/([^\s=]+)(?:=(.*))?$/);
        if (!m) continue;
        if (m[2] === undefined) { q = { name: m[1], value: "", open: false }; }
        else if (m[2][0] === '"') { const r = scanQuoted(m[2].slice(1)); q = { name: m[1], value: r.text, open: !r.closed }; }
        else { q = { name: m[1], value: m[2], open: false }; }
        cur.qlist.push(q);
      } else if (!cur.qlist.length) {
        cur.locText += text.replace(/\s+/g, "");  // the location continues on the next line
      }
    }

    const features = [];
    raw.forEach((r, idx) => {
      let parts;
      try { parts = parseLocation(r.locText, seqLen); }
      catch (e) { warnings.push(`Feature ${r.type} at "${r.locText}" could not be read and is skipped.`); return; }
      if (!parts.length) return;
      const qualifiers = {};
      for (const qq of r.qlist) (qualifiers[qq.name] = qualifiers[qq.name] || []).push(qq.value);
      const f = { index: features.length, type: r.type, locText: r.locText, parts, qualifiers };
      f.label = featureLabel(f);
      f.start = Math.min(...parts.map((p) => p.start));
      f.end = Math.max(...parts.map((p) => p.end));
      f.length = parts.reduce((s, p) => s + p.end - p.start + 1, 0);
      const strands = new Set(parts.map((p) => p.strand));
      f.strand = strands.size === 1 ? parts[0].strand : 0;
      features.push(f);
    });
    if (!seqLen) seqLen = features.reduce((m, f) => Math.max(m, f.end), 0);
    return { length: seqLen, sequence, features, warnings };
  }

  // ---------------------------------------------------------------- what is drawn
  function defaultClassOf(f) {
    if (DEFAULT_TYPE_CLASSES[f.type]) return DEFAULT_TYPE_CLASSES[f.type];
    if (f.type === "misc_feature" && /flank/i.test(f.label)) return "flank";
    return null;
  }

  function listFeatures(parsed) {
    return parsed.features.map((f) => {
      const c = defaultClassOf(f);
      return { index: f.index, type: f.type, label: f.label, start: f.start, end: f.end, length: f.length,
               strand: f.strand, partCount: f.parts.length, defaultClass: c, defaultOn: !!c };
    });
  }

  function subtractInterval(pieces, a, b) {
    const out = [];
    for (const p of pieces) {
      if (b < p[0] || a > p[1]) { out.push(p); continue; }
      if (a > p[0]) out.push([p[0], a - 1]);
      if (b < p[1]) out.push([b + 1, p[1]]);
    }
    return out;
  }

  // BOTH ARE SHOWN (2026-11-19, replacing "bigger wins" once every feature is chosen by hand): every chosen feature is drawn
  // whole, the smaller one ON TOP of the bigger one (draw order: a flank first, then longest first) and SHORTER than it, so the bigger
  // one stays visible as a frame above and below (choice "C" from eight drawn variants, 2026-11-19).
  function stackOverlaps(selected, rs, re) {
    const items = [], hidden = [];
    for (const f of selected) {
      const parts = f.parts.map((p) => [Math.max(p.start, rs), Math.min(p.end, re)]).filter((p) => p[0] <= p[1])
        .sort((a, b) => a[0] - b[0]);
      if (!parts.length) { hidden.push({ f, reason: "outside the shown region" }); continue; }
      items.push({ f, pieces: parts, len: parts.reduce((s, p) => s + p[1] - p[0] + 1, 0) });
    }
    items.sort((a, b) => ((a.f.klass === "flank" ? 0 : 1) - (b.f.klass === "flank" ? 0 : 1)) || (b.len - a.len) || (a.f.index - b.f.index));
    items.forEach((it, z) => { it.z = z; });
    for (const it of items) {
      let best = null, bestOv = 0;                  // the bigger feature it lies on (for the notes)
      for (const o of items) {
        if (o.z >= it.z) continue;
        let ov = 0;
        for (const p of it.pieces) for (const q of o.pieces) ov += Math.max(0, Math.min(p[1], q[1]) - Math.max(p[0], q[0]) + 1);
        if (ov > 0 && ov >= bestOv) { bestOv = ov; best = o; }   // ties: the one nearest below it
      }
      it.onTopOf = best ? best.f : null;
      // how deep it lies: 0 on the black line, 1 on one feature, 2 on a feature that lies on another ... (it is drawn shorter per level)
      it.depth = 0;
      for (const o of items) {
        if (o.z >= it.z) continue;
        if (it.pieces.some((p) => o.pieces.some((q) => Math.min(p[1], q[1]) >= Math.max(p[0], q[0])))) it.depth = Math.max(it.depth, o.depth + 1);
      }
      it.coveredBy = null;                          // nothing is hidden any more: a shorter box leaves the one below visible as a frame
    }
    return { drawn: items, hidden };
  }

  // what is chosen when nobody chose: the default types, but nothing that lies inside a flank (a flank carries no other annotation
  // unless asked, rule of 2026-10-26)
  function defaultSelection(parsed) {
    const flanks = parsed.features.filter((f) => defaultClassOf(f) === "flank");
    return parsed.features.filter((f) => {
      const c = defaultClassOf(f);
      if (!c) return false;
      if (c === "flank") return true;
      return !flanks.some((g) => g !== f && f.parts.every((p) => g.parts.some((q) => q.start <= p.start && q.end >= p.end)));
    }).map((f) => f.index);
  }

  // ---------------------------------------------------------------- shape geometry (PowerPoint's preset formulas, default handles)
  // the text area of a preset shape, [left, right, top, bottom] in EMU from the shape's top left corner as it is DRAWN (flipped shapes
  // mirrored), by PowerPoint's own preset formulas with default handles (presetShapeDefinitions.xml)
  function presetTextRectE(shape, w, h, flip) {
    const ss = Math.min(w, h);
    let rect = [0, w, 0, h];
    if (shape === "homePlate") { const dx = Math.min(ss * 0.5, w); rect = [0, w - dx / 2, 0, h]; }             // text ends half-way into the head
    else if (shape === "rightArrow") { const dx = Math.min(ss * 0.5, w); rect = [0, w - dx / 2, h / 4, h * 3 / 4]; } // the shaft only
    else if (shape === "chevron") { const x1 = Math.min(ss * 0.5, w); rect = w - 2 * x1 > 0 ? [x1, w - x1, 0, h] : [0, w, 0, h]; }
    else if (shape === "roundRect" || shape === "flowChartAlternateProcess") { const il = ss * 0.16667 * 0.29289; rect = [il, w - il, il, h - il]; }
    else if (shape === "ellipse") { const ix = w / 2 * Math.SQRT1_2, iy = h / 2 * Math.SQRT1_2; rect = [w / 2 - ix, w / 2 + ix, h / 2 - iy, h / 2 + iy]; }
    else if (shape === "octagon") { const x1 = ss * 0.29289; rect = [x1 / 2, w - x1 / 2, x1 / 2, h - x1 / 2]; }
    return flip ? [w - rect[1], w - rect[0], rect[2], rect[3]] : rect;
  }
  // how far the outline's top (and bottom) edge lies inside the box at the place the thin line to an outside name leaves it (inches)
  const edgeDyOf = (shape, h) => (shape === "rightArrow" ? h / 4 : 0);
  // the outline as the window's preview draws it (inches): a polygon, an ellipse, or a rectangle with a corner radius
  function outlineOf(b) {
    const l = b.l, r = Math.max(b.r, b.l + 1e-4), t = b.top, bo = b.bottom, m = (t + bo) / 2, w = r - l, h = bo - t, ss = Math.min(w, h);
    const mirror = (pts) => (b.flip ? pts.map(([x, y]) => [l + r - x, y]) : pts);
    if (b.shape === "homePlate") { const dx = Math.min(ss * 0.5, w); return { points: mirror([[l, t], [r - dx, t], [r, m], [r - dx, bo], [l, bo]]) }; }
    if (b.shape === "rightArrow") { const dx = Math.min(ss * 0.5, w), y1 = t + h / 4, y2 = bo - h / 4;
      return { points: mirror([[l, y1], [r - dx, y1], [r - dx, t], [r, m], [r - dx, bo], [r - dx, y2], [l, y2]]) }; }
    if (b.shape === "chevron") { const x1 = Math.min(ss * 0.5, w); return { points: mirror([[l, t], [r - x1, t], [r, m], [r - x1, bo], [l, bo], [l + x1, m]]) }; }
    if (b.shape === "octagon") { const x1 = ss * 0.29289;
      return { points: [[l, t + x1], [l + x1, t], [r - x1, t], [r, t + x1], [r, bo - x1], [r - x1, bo], [l + x1, bo], [l, bo - x1]] }; }
    if (b.shape === "ellipse") return { ellipse: true };
    return { rx: b.shape === "roundRect" || b.shape === "flowChartAlternateProcess" ? ss * 0.16667 : 0 };
  }

  // ---------------------------------------------------------------- layout (inches in, shapes out)
  function computeLayout(drawn, ctx) {
    const pt = ctx.fontPt, lineH = pt * 1.2 / 72;
    const x0E = E(MARGIN + STUB), fullMapE = SLIDE_W_EMU - 2 * x0E, L = ctx.L;
    const scaled = typeof ctx.scaleCmPerKb === "number" && Number.isFinite(ctx.scaleCmPerKb) && ctx.scaleCmPerKb > 0;
    const boxH = scaled ? 0.40 : BOX_H;
    const mapE = scaled ? Math.max(E(0.5), Math.round((L / 1000) * ctx.scaleCmPerKb * 360000)) : fullMapE;
    const pageW = scaled ? Math.max(SLIDE_W, (x0E + mapE) / EMU_PER_IN + MARGIN + STUB) : SLIDE_W;
    const edgeE = (edge) => Math.round(x0E + edge / L * mapE);          // exact: every box edge comes from its base number
    const inch = (emu) => emu / EMU_PER_IN;

    const boxes = [];
    for (const d of drawn.slice().sort((a, b) => a.pieces[0][0] - b.pieces[0][0])) {
      let main = 0, best = -1;
      d.pieces.forEach((p, i) => { const n = p[1] - p[0] + 1; if (n > best) { best = n; main = i; } });
      // an arrow has ONE head, on the piece at the annotation's 3' end; its other pieces are plain boxes
      const tip = d.f.strand === -1 ? 0 : d.pieces.length - 1;
      d.pieces.forEach((p, i) => {
        const eL = edgeE(p[0] - ctx.rs), eR = edgeE(p[1] - ctx.rs + 1);
        let shape = SHAPES[d.f.shape] ? d.f.shape : "rect";
        if (ONE_HEAD[shape] && i !== tip) shape = "rect";
        boxes.push({ d, f: d.f, z: d.z, h: boxH * Math.pow(NEST, d.depth || 0), piece: p, pieceNo: i + 1, pieceCount: d.pieces.length, isMain: i === main, eL, eR,
                     l: inch(eL), r: inch(eR), fill: CLASSES[d.f.klass][0], textColor: CLASSES[d.f.klass][1],
                     shape, flip: !!POINTED[shape] && d.f.strand === -1 });
      });
    }
    // the part of a box that no box drawn on top of it covers: its label goes into the widest such stretch
    for (const b of boxes) {
      let free = [[b.l, b.r]];
      for (const o of boxes) {
        if (o.z <= b.z || o.r <= b.l || o.l >= b.r) continue;
        const next = [];
        for (const [a, c] of free) { if (o.l > a) next.push([a, Math.min(c, o.l)]); if (o.r < c) next.push([Math.max(a, o.r), c]); }
        free = next.filter(([a, c]) => c - a > 1e-6);
      }
      const widest = free.reduce((m, x) => (x[1] - x[0] > m[1] - m[0] ? x : m), [0, 0]);
      b.noFree = !free.length;
      b.fl = free.length ? widest[0] : b.l; b.fr = free.length ? widest[1] : b.r;
      // where text can stand: the free stretch inside the shape's own text area (an arrow's head and a chevron's notch hold none)
      const [pL, pR, pT, pB] = presetTextRectE(b.shape, b.eR - b.eL, E(b.h), b.flip);
      b.tl = Math.max(b.fl, inch(b.eL + pL)); b.tr = Math.min(b.fr, inch(b.eL + pR));
      b.th = inch(pB - pT);                         // the height text has (the shaft of a block arrow, the inside of an oval)
      b.edgeDy = edgeDyOf(b.shape, b.h);
      if (b.tr <= b.tl) { b.noFree = true; b.tl = b.fl; b.tr = b.fr; }
      b.cx = (b.tl + b.tr) / 2;                    // also where the thin line to an outside label leaves the box: always on its flat edge
    }
    // label inside the box when it fits (at most two lines), otherwise outside
    for (const b of boxes) {
      if (!b.isMain || b.d.coveredBy) { b.mode = "none"; continue; }
      const avail = (b.tr - b.tl) - 0.08;
      const lines = avail >= 0.2 ? wrapLines(b.f.label, avail, pt) : [];
      const fits = !b.noFree && avail >= 0.2 && lines.every((t) => textWidthIn(t, pt) <= avail) && lines.length * lineH <= b.th - 0.04;
      b.mode = fits ? "in" : "out";
    }
    // OUTSIDE LABELS: one row above and one row below the boxes, in the same order as their boxes. A label that cannot sit right
    // over its own box slides sideways and its thin line leans to reach it. Both ends of the lines keep their order, so the
    // lines never cross each other, and no label ever covers another.
    const outs = boxes.filter((b) => b.mode === "out").sort((a, b) => (a.l + a.r) - (b.l + b.r));
    const unplaced = [];
    const GAP = 0.08, LO = 0.15, HI = pageW - 0.15;
    let gap0 = 0.30;                                         // distance between the boxes and the label rows (grows when lines must lean a lot)
    const prepare = (list, maxW) => {
      for (const b of list) {
        const w0 = Math.min(textWidthIn(b.f.label, pt) + 0.16, maxW);
        b.outLines = wrapLines(b.f.label, w0 - 0.12, pt);
        b.lw = Math.max(...b.outLines.map((t) => textWidthIn(t, pt))) + 0.16;
        b.lh = b.outLines.length * lineH + 0.06;
      }
    };
    const assignSides = (list) => {                         // above while it is free over the box, otherwise below
      const rows = { above: [], below: [] }, prevRight = { above: -Infinity, below: -Infinity };
      for (const b of list) {
        const left = b.cx - b.lw / 2;
        const s = prevRight.above + GAP <= left ? "above" : prevRight.below + GAP <= left ? "below"
          : (prevRight.above <= prevRight.below ? "above" : "below");
        rows[s].push(b);
        prevRight[s] = Math.max(left, prevRight[s] + GAP) + b.lw;
      }
      return rows;
    };
    // positions of one row: as close to the wanted centres as the no-overlap rule allows (pool adjacent violators), kept on the slide
    const spread = (items) => {
      const n = items.length;
      if (!n) return true;
      const s = [0];
      for (let i = 1; i < n; i++) s[i] = s[i - 1] + (items[i - 1].lw + items[i].lw) / 2 + GAP;
      const blocks = [];
      items.forEach((b, i) => {
        blocks.push({ sum: b.cx - s[i], n: 1 });
        while (blocks.length > 1) {
          const b2 = blocks[blocks.length - 1], b1 = blocks[blocks.length - 2];
          if (b1.sum / b1.n <= b2.sum / b2.n) break;
          b1.sum += b2.sum; b1.n += b2.n; blocks.pop();
        }
      });
      const d = [];
      for (const bl of blocks) for (let k = 0; k < bl.n; k++) d.push(bl.sum / bl.n);
      const lo = LO + items[0].lw / 2 - s[0], hi = HI - items[n - 1].lw / 2 - s[n - 1];
      if (lo > hi + 1e-9) return false;
      items.forEach((b, i) => { const c = clamp(d[i], lo, hi) + s[i]; b.ll = c - b.lw / 2; b.lr = c + b.lw / 2; });
      return true;
    };
    const tryRows = (list) => { const rows = assignSides(list); return spread(rows.above) && spread(rows.below) ? rows : null; };

    let rows = null;
    for (const maxW of [1.9, 1.4, 1.1, 0.9]) { prepare(outs, maxW); rows = tryRows(outs); if (rows) break; }
    let labelled = outs.slice();
    while (!rows && labelled.length) {                      // more labels than the slide can hold: leave out the widest and try again
      const widest = labelled.reduce((m, b) => (b.lw > m.lw ? b : m), labelled[0]);
      labelled = labelled.filter((b) => b !== widest);
      widest.mode = "none"; unplaced.push(widest);
      prepare(labelled, 0.9); rows = tryRows(labelled);
    }
    if (!rows) rows = { above: [], below: [] };
    for (const b of rows.above) b.side = -1;
    for (const b of rows.below) b.side = 1;
    for (const b of labelled) b.ax = clamp(b.cx, b.ll + 0.08, b.lr - 0.08);   // where the thin line meets the label
    gap0 = 0.30 + Math.min(0.7, 0.15 * Math.max(0, ...labelled.map((b) => Math.abs((b.ll + b.lr) / 2 - b.cx))));

    let aboveExt = boxH / 2, belowExt = boxH / 2;
    for (const b of labelled) {
      const ext = boxH / 2 + gap0 + b.lh;
      if (b.side < 0) aboveExt = Math.max(aboveExt, ext); else belowExt = Math.max(belowExt, ext);
    }
    const hasTitle = !!ctx.title;
    const compact = !!ctx.compact || scaled;
    const showLengthLine = ctx.showLengthLine !== false;
    const alignTitleLeft = !!ctx.alignTitleLeft;
    const TITLE_TOP = compact ? 0.15 : 0.35, TITLE_H = compact ? 0.42 : 0.55;
    const topNeeded = (hasTitle ? TITLE_TOP + TITLE_H + (compact ? 0.12 : 0.25) : (compact ? 0.18 : 0.45)) + aboveExt;
    const cy = compact ? topNeeded : Math.max(3.4, topNeeded);
    const scaleY = showLengthLine ? Math.max(cy + (compact ? 0.65 : 1.02), cy + belowExt + (compact ? 0.22 : 0.35)) : cy + belowExt + 0.20;
    const scaleTextTop = scaleY + 0.08, scaleTextH = compact ? 0.35 : 0.45;
    const slideH = compact
      ? (showLengthLine ? scaleTextTop + scaleTextH + 0.18 : cy + belowExt + 0.22)
      : Math.max(7.5, showLengthLine ? scaleTextTop + scaleTextH + 0.4 : cy + belowExt + 0.6);
    for (const b of boxes) { b.top = cy - b.h / 2; b.bottom = cy + b.h / 2; }
    for (const b of labelled) {
      if (b.side < 0) { b.lb = cy - boxH / 2 - gap0; b.lt = b.lb - b.lh; }
      else { b.lt = cy + boxH / 2 + gap0; b.lb = b.lt + b.lh; }
    }
    for (const v of [cy, slideH, scaleY, ...labelled.flatMap((b) => [b.lt, b.lb, b.ll, b.lr, b.ax])]) {
      if (!Number.isFinite(v)) throw new Error("internal error: a label position could not be computed");
    }
    boxes.sort((a, b) => a.z - b.z);               // drawing order: the smaller box lies on top
    return { boxes, outs: labelled, unplaced, cy, slideH, pageW, x0E, mapE, edgeE, hasTitle, alignTitleLeft, showLengthLine, TITLE_TOP, TITLE_H, scaleY, scaleTextTop, scaleTextH, lineH, pt };
  }

  // ---------------------------------------------------------------- PowerPoint parts (XML as strings)
  function rPr(pt, rgb, bold) {
    return `<a:rPr lang="en-US" sz="${Math.round(pt * 100)}"${bold ? ' b="1"' : ""} noProof="1" dirty="0">` +
      `<a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill><a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr>`;
  }
  function textBody(text, pt, rgb, anchor, opts) {
    const o = opts || {};
    const algn = o.algn || "ctr";
    return `<p:txBody><a:bodyPr wrap="square" lIns="${o.lIns ?? 27432}" tIns="9144" rIns="${o.rIns ?? 27432}" bIns="9144" rtlCol="0" anchor="${anchor}">` +
      `${o.autofit ? "<a:spAutoFit/>" : ""}</a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${algn}"/><a:r>${rPr(pt, rgb, o.bold)}` +
      `<a:t>${esc(text)}</a:t></a:r></a:p></p:txBody>`;
  }
  const lineXml = (w, rgb, ends) =>
    `<a:ln w="${w}"${ends ? ' cap="sq"' : ""}><a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill>` +
    `${ends ? '<a:headEnd type="oval"/><a:tailEnd type="oval"/>' : ""}</a:ln>`;

  function connector(id, name, x, y, w, ends) {
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>` +
      `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="0"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom>` +
      `${lineXml(E(BACKBONE_PT / 72), "000000", ends)}<a:effectLst/></p:spPr></p:cxnSp>`;
  }

  function textBox(id, name, x, y, w, h, text, pt, bold, algn) {
    return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${esc(name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>` +
      `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `${textBody(text, pt, INK, "ctr", { autofit: true, bold, algn })}</p:sp>`;
  }

  // WHERE A FEATURE LIES, AS TEXT (SeqEditor, whole-app review 22.11.2026). For a map of a SELECTION the features arrive in the selected
  // stretch's own coordinates and carry `source`: their range in the construct, and whether the selection cut them (linearMap.ts
  // sliceMapInput). The layout works with the stretch's coordinates; every text that states a position states the construct's, the same
  // numbers the window's list shows. The notes used to give "CDS 201..992" under "coordinates in the .gb" for a CDS at 2501..3292.
  const whereOf = (f) => (f.source ? `${f.source.start}..${f.source.end}` : `${f.start}..${f.end}`);
  // the length drawn; for a feature the selection cut, that is the part in the selection, and it says so (as the window's list does)
  const lengthOf = (f) => `${f.length} bp` + (f.source && f.source.partial ? " in the selection" : "");

  // ONE BOX: a native PowerPoint shape (Insert > Shapes), so "Change Shape", the yellow handle and resizing work on it in PowerPoint
  // (requested 2026-11-23). A name that fits stands in the box as the box's own text; a name outside is its own text box with its own
  // line, and box, line and name are one group, so the three move together and each stays editable on its own.
  function boxShape(nextId, b, fileName, lay, yOffE) {
    const dy = yOffE || 0;
    const f = b.f, name = `${f.type} ${whereOf(f)} ${f.label}` + (b.pieceCount > 1 ? ` part ${b.pieceNo} of ${b.pieceCount}` : "");
    const descr = `${f.label} | ${fileName} | ${f.type} ${whereOf(f)} (${lengthOf(f)})`;
    // the outline is 1 pt, but on a box only a few bases wide it would be wider than the box itself, so it thins down to 0.25 pt there
    const lnW = clamp(Math.round((b.eR - b.eL) / 2), 3175, 12700);
    const fillLn = `<a:solidFill><a:srgbClr val="${b.fill}"/></a:solidFill><a:ln w="${lnW}"><a:solidFill><a:srgbClr val="${INK}"/></a:solidFill></a:ln><a:effectLst/>`;
    const yTop = E(b.top) + dy, hE = E(b.bottom) - E(b.top), wE = b.eR - b.eL;
    let tx = "";
    if (b.mode === "in") {
      // the text area of the preset, narrowed to the free stretch by insets (a smaller box may lie on part of this one)
      const [pL, pR] = presetTextRectE(b.shape, wE, hE, b.flip);
      // whole numbers: PowerPoint refuses the whole file as damaged at a fraction in any EMU attribute
      const lIns = 27432 + Math.max(0, Math.round(E(b.tl) - (b.eL + pL))), rIns = 27432 + Math.max(0, Math.round((b.eL + pR) - E(b.tr)));
      // NO swap for a flipped shape: PowerPoint mirrors the preset's text area but applies lIns on the left as drawn (measured in real
      // PowerPoint 2026-11-23: with the insets swapped, the name of a reverse arrow stood on the smaller box lying on it)
      tx = textBody(b.f.label, lay.pt, b.textColor, "ctr", { lIns, rIns });
    }
    const box = `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${esc(name)}" descr="${esc(descr)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm${b.flip ? ' flipH="1"' : ""}><a:off x="${b.eL}" y="${yTop}"/><a:ext cx="${wE}" cy="${hE}"/></a:xfrm>` +
      `<a:prstGeom prst="${SHAPES[b.shape]}"><a:avLst/></a:prstGeom>${fillLn}</p:spPr>${tx}</p:sp>`;
    if (b.mode !== "out") return { xml: box, x0: b.eL, y0: yTop, x1: b.eR, y1: yTop + hE };

    // the thin line from the box's edge to the name: a straight line from (x0, y0) to (x1, y1), written as PowerPoint writes one
    const x0 = E(b.cx), y0 = b.side < 0 ? yTop + E(b.edgeDy) : yTop + hE - E(b.edgeDy), x1 = E(b.ax), y1 = (b.side < 0 ? E(b.lb) : E(b.lt)) + dy;
    const flipH = (x1 < x0) !== (y1 < y0), lx = Math.min(x0, x1), ly = Math.min(y0, y1);
    const line = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${nextId()}" name="${esc(`Line to the name of ${f.label}`)}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr>` +
      `<p:spPr><a:xfrm${flipH ? ' flipH="1"' : ""}><a:off x="${lx}" y="${ly}"/><a:ext cx="${Math.abs(x1 - x0)}" cy="${Math.abs(y1 - y0)}"/></a:xfrm>` +
      `<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${lineXml(lnW, INK, false)}<a:effectLst/></p:spPr></p:cxnSp>`;
    const nx = E(b.ll), ny = E(b.lt) + dy, nw = E(b.lr) - nx, nh = E(b.lb) - E(b.lt);
    const label = `<p:sp><p:nvSpPr><p:cNvPr id="${nextId()}" name="${esc(`Name of ${f.label}`)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
      `<p:spPr><a:xfrm><a:off x="${nx}" y="${ny}"/><a:ext cx="${nw}" cy="${nh}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
      `<p:txBody><a:bodyPr wrap="square" lIns="27432" tIns="9144" rIns="27432" bIns="9144" rtlCol="0" anchor="${b.side < 0 ? "b" : "t"}"><a:noAutofit/></a:bodyPr>` +
      `<a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r>${rPr(lay.pt, INK)}<a:t>${esc(f.label)}</a:t></a:r></a:p></p:txBody></p:sp>`;
    const gx = Math.min(b.eL, nx, lx), gy = Math.min(yTop, ny, ly);
    const gr = Math.max(b.eR, nx + nw, lx + Math.abs(x1 - x0)), gb = Math.max(yTop + hE, ny + nh, ly + Math.abs(y1 - y0));
    const ext = `<a:off x="${gx}" y="${gy}"/><a:ext cx="${gr - gx}" cy="${gb - gy}"/><a:chOff x="${gx}" y="${gy}"/><a:chExt cx="${gr - gx}" cy="${gb - gy}"/>`;
    const xml = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${nextId()}" name="${esc(`${f.label} (box, line, name)`)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm>${ext}</a:xfrm></p:grpSpPr>${box}${line}${label}</p:grpSp>`;
    return { xml, x0: gx, y0: gy, x1: gr, y1: gb };
  }

  function mapGroupXml(lay, ctx, nextId, yOffIn) {
    const dy = E(yOffIn || 0);
    const shapes = [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const track = (x0, y0, x1, y1) => {
      if (x0 < minX) minX = x0;
      if (y0 < minY) minY = y0;
      if (x1 > maxX) maxX = x1;
      if (y1 > maxY) maxY = y1;
    };
    const gid = nextId();
    const lineX = lay.x0E - E(STUB), lineW = lay.mapE + 2 * E(STUB), lineY = E(lay.cy) + dy;
    shapes.push(connector(nextId(), "Black line (the sequence)", lineX, lineY, lineW, false));
    track(lineX, lineY, lineX + lineW, lineY + 1);
    for (const b of lay.boxes) {
      const part = boxShape(nextId, b, ctx.fileName, lay, dy);
      shapes.push(part.xml);
      track(part.x0, part.y0, part.x1, part.y1);
    }
    if (lay.hasTitle) {
      const titlePt = lay.alignTitleLeft || lay.TITLE_H <= 0.45 ? 18 : TITLE_PT;
      const th = E(lay.TITLE_H), ty = E(lay.TITLE_TOP) + dy;
      if (lay.alignTitleLeft) {
        const tw = E(Math.min(10, Math.max(4, (lay.pageW || SLIDE_W) - MARGIN * 2)));
        const tx = lay.x0E;
        shapes.push(textBox(nextId(), "Title", tx, ty, tw, th, ctx.title, titlePt, true, "l"));
        track(tx, ty, tx + tw, ty + th);
      } else {
        const tw = E(Math.min(10, Math.max(4.5, lay.mapE / EMU_PER_IN + 1.5)));
        const mapCenter = lay.x0E + Math.round(lay.mapE / 2);
        const tx = Math.max(E(MARGIN), Math.min(E((lay.pageW || SLIDE_W) - MARGIN) - tw, Math.round(mapCenter - tw / 2)));
        shapes.push(textBox(nextId(), "Title", tx, ty, tw, th, ctx.title, titlePt, true, "ctr"));
        track(tx, ty, tx + tw, ty + th);
      }
    }
    if (lay.showLengthLine !== false) {
      const sy = E(lay.scaleY) + dy;
      shapes.push(connector(nextId(), "Length line (the whole map, to scale)", lay.x0E, sy, lay.mapE, true));
      track(lay.x0E, sy, lay.x0E + lay.mapE, sy + 1);
      const scalePt = lay.scaleTextH <= 0.4 ? 14 : SCALE_PT;
      const sw = E(3), stx = Math.round(lay.x0E + lay.mapE / 2 - sw / 2), sty = E(lay.scaleTextTop) + dy, sth = E(lay.scaleTextH);
      shapes.push(textBox(nextId(), "Length", stx, sty, sw, sth, `${ctx.L} bp`, scalePt, false, "ctr"));
      track(stx, sty, stx + sw, sty + sth);
    }
    const gx = Math.round(minX), gy = Math.round(minY);
    const gw = Math.max(1, Math.round(maxX - minX)), gh = Math.max(1, Math.round(maxY - minY));
    const groupName = ctx.title ? `Linear map: ${ctx.title}` : `Linear map: ${ctx.fileName}`;
    return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${gid}" name="${esc(groupName)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
      `<p:grpSpPr><a:xfrm><a:off x="${gx}" y="${gy}"/><a:ext cx="${gw}" cy="${gh}"/><a:chOff x="${gx}" y="${gy}"/><a:chExt cx="${gw}" cy="${gh}"/></a:xfrm></p:grpSpPr>` +
      shapes.join("") + `</p:grpSp>`;
  }

  function wrapSlide(bodyXml) {
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
      `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
      bodyXml + `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }

  function slideXml(lay, ctx) {
    let id = 2;
    return wrapSlide(mapGroupXml(lay, ctx, () => id++, 0));
  }

  function buildMultiPptx(entries, sharedBar, ctx, noteLines) {
    let id = 2;
    const nextId = () => id++;
    const groups = [];
    let yOffIn = 0.25;
    const GAP_IN = 0.22;
    for (const en of entries) {
      groups.push(mapGroupXml(en.layout, { fileName: en.fileName, title: en.title, L: en.L }, nextId, yOffIn));
      yOffIn += en.layout.slideH + GAP_IN;
    }
    if (sharedBar && sharedBar.barEmu > 0) {
      const gid = nextId();
      const x0 = E(MARGIN + STUB);
      const barY = E(yOffIn + 0.15);
      const sw = Math.max(E(2.2), sharedBar.barEmu);
      const tx = Math.round(x0 + sharedBar.barEmu / 2 - sw / 2);
      const ty = barY + E(0.10), th = E(0.42);
      const shapes = [
        connector(nextId(), `Scale bar (${sharedBar.label})`, x0, barY, sharedBar.barEmu, true),
        textBox(nextId(), "Scale bar label", tx, ty, sw, th, sharedBar.label, SCALE_PT, false, "ctr"),
      ];
      const gx = Math.min(x0, tx), gy = barY;
      const gw = Math.max(1, Math.max(x0 + sharedBar.barEmu, tx + sw) - gx);
      const gh = Math.max(1, ty + th - gy);
      groups.push(
        `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${gid}" name="${esc(`Scale bar (${sharedBar.label})`)}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
        `<p:grpSpPr><a:xfrm><a:off x="${gx}" y="${gy}"/><a:ext cx="${gw}" cy="${gh}"/><a:chOff x="${gx}" y="${gy}"/><a:chExt cx="${gw}" cy="${gh}"/></a:xfrm></p:grpSpPr>` +
        shapes.join("") + `</p:grpSp>`,
      );
      yOffIn += 0.75;
    }
    const totalH = Math.max(7.5, yOffIn + 0.25);
    return packPptx(wrapSlide(groups.join("")), E(totalH), ctx, noteLines);
  }

  function notesXml(lines) {
    const paras = lines.map((t) => t === "" ? `<a:p><a:endParaRPr lang="en-US" dirty="0"/></a:p>`
      : `<a:p><a:r><a:rPr lang="en-US" noProof="1" dirty="0"/><a:t>${esc(t)}</a:t></a:r></a:p>`).join("");
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` +
      `<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image Placeholder 1"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg" idx="2"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes Placeholder 2"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" sz="quarter" idx="3"/></p:nvPr></p:nvSpPr><p:spPr/>` +
      `<p:txBody><a:bodyPr/><a:lstStyle/>${paras}</p:txBody></p:sp>` +
      `<p:sp><p:nvSpPr><p:cNvPr id="4" name="Slide Number Placeholder 3"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldNum" sz="quarter" idx="5"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>` +
      `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`;
  }

  const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const relsXml = (items) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`).join("") + `</Relationships>`;

  // ---------------------------------------------------------------- zip (stored, no compression)
  const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  function zipStore(entries) {
    const enc = new TextEncoder(), chunks = [], central = [];
    let offset = 0;
    const dosDate = (0 << 9) | (1 << 5) | 1;      // 1980-01-01, the zip format's earliest date
    for (const e of entries) {
      const nameB = enc.encode(e.name), data = e.data, crc = crc32(data), size = data.length;
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true);
      lh.setUint32(22, size, true); lh.setUint16(26, nameB.length, true); lh.setUint16(28, 0, true);
      chunks.push(new Uint8Array(lh.buffer), nameB, data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, nameB.length, true);
      ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + size;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, entries.length, true); eocd.setUint16(10, entries.length, true);
    eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true);
    const all = [...chunks, ...central, new Uint8Array(eocd.buffer)];
    const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
    let p = 0; for (const c of all) { out.set(c, p); p += c.length; }
    return out;
  }

  function buildPptx(lay, ctx, noteLines) {
    return packPptx(slideXml(lay, ctx), E(lay.slideH), ctx, noteLines);
  }

  // A finished slide (its XML) and its height in EMU into the template: the one place a .pptx is put together. The OGDRAW drawing of the
  // same window comes through here too (ogdrawSlide.ts), so the app keeps ONE PowerPoint writer.
  function packPptx(slideXmlText, heightE, ctx, noteLines) {
    const T = root.LM_TEMPLATE;
    if (!T) throw new Error("template parts are missing");
    const enc = new TextEncoder();
    const iso = (ctx.now || new Date()).toISOString().replace(/\.\d+Z$/, "Z");
    const parts = Object.assign({}, T);
    parts["ppt/presentation.xml"] = parts["ppt/presentation.xml"].replace("@@SLIDE_H_EMU@@", String(heightE));
    parts["docProps/core.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(ctx.title || ctx.fileName)}</dc:title><dc:creator>linear-map-from-genbank</dc:creator><cp:lastModifiedBy>linear-map-from-genbank</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified></cp:coreProperties>`;
    parts["docProps/app.xml"] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><TotalTime>0</TotalTime><Application>linear-map-from-genbank</Application><PresentationFormat>Widescreen</PresentationFormat><Slides>1</Slides><Notes>1</Notes><HiddenSlides>0</HiddenSlides></Properties>`;
    parts["ppt/slides/slide1.xml"] = slideXmlText;
    parts["ppt/slides/_rels/slide1.xml.rels"] = relsXml([["rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"], ["rId2", "notesSlide", "../notesSlides/notesSlide1.xml"]]);
    parts["ppt/notesSlides/notesSlide1.xml"] = notesXml(noteLines);
    parts["ppt/notesSlides/_rels/notesSlide1.xml.rels"] = relsXml([["rId1", "notesMaster", "../notesMasters/notesMaster1.xml"], ["rId2", "slide", "../slides/slide1.xml"]]);
    const order = ["[Content_Types].xml", "_rels/.rels"];
    const names = order.concat(Object.keys(parts).filter((n) => !order.includes(n)).sort());
    return zipStore(names.map((name) => ({ name, data: enc.encode(parts[name]) })));
  }

  // ---------------------------------------------------------------- the one call the page and the tests use
  function defaultTitle(fileName) {
    const stem = String(fileName || "map").replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]+$/, "");
    const isDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t) || /^\d{6,8}$/.test(t);   // a date in front of the name is not the name
    const first = stem.split("_").find((t) => t && !isDate(t)) || stem;
    return first + " linear map";
  }

  function makeFromText(text, opts) {
    return makeFromParsed(parseGenBank(text), opts);
  }

  // the same from features that are already read (SeqEditor hands over the open window's annotations). The caller's objects are not changed.
  function makeFromParsed(parsedIn, opts) {
    const o = opts || {};
    const fileName = o.fileName || "map.gb";
    const parsed = { ...parsedIn, features: parsedIn.features.map((f) => ({ ...f })) };
    if (!parsed.length) throw new Error("No sequence and no feature found, so there is nothing to draw.");
    const rs = o.region ? clamp(Math.min(o.region[0], o.region[1]), 1, parsed.length) : 1;
    const re = o.region ? clamp(Math.max(o.region[0], o.region[1]), 1, parsed.length) : parsed.length;
    const L = re - rs + 1;
    const title = o.title === undefined ? defaultTitle(fileName) : o.title;

    if (o.labelOverrides) for (const f of parsed.features) {   // a name typed in the window replaces the one read from the file (the file is never changed)
      const t = o.labelOverrides[f.index];
      if (typeof t === "string" && t.trim()) f.label = clean(t);
    }
    const explicit = new Set(Array.isArray(o.selected) ? o.selected : defaultSelection(parsed));
    const selected = [], notDrawn = [];
    for (const f of parsed.features) {
      const dc = defaultClassOf(f);
      const take = explicit.has(f.index);
      if (take) {
        f.klass = (o.classOverrides && o.classOverrides[f.index]) || dc || "other";
        f.shape = (o.shapeOverrides && SHAPES[o.shapeOverrides[f.index]]) ? o.shapeOverrides[f.index] : defaultShapeOf(f);
        selected.push(f);
      }
      else notDrawn.push({ f, reason: Array.isArray(o.selected) ? "not selected" : !dc ? `type ${f.type} is not in the default set` : "inside a flank (not chosen by default)" });
    }
    const { drawn, hidden } = stackOverlaps(selected, rs, re);
    for (const d of drawn) if (d.coveredBy) hidden.push({ f: d.f, reason: `lies exactly under ${d.coveredBy.label} (${d.coveredBy.type} ${whereOf(d.coveredBy)}), which is drawn on top` });
    const allHidden = notDrawn.concat(hidden).sort((a, b) => a.f.start - b.f.start || a.f.end - b.f.end);
    const lay = computeLayout(drawn, {
      fontPt: o.fontPt || FONT_PT,
      L,
      rs,
      title,
      scaleCmPerKb: o.scaleCmPerKb,
      compact: o.compact,
      showLengthLine: o.showLengthLine,
      alignTitleLeft: o.alignTitleLeft,
    });

    const scaleCm = ((1000 / L) * (lay.mapE / 360000)).toFixed(2);
    const log = [];
    // a map of a selection: the stretch by its place in the construct (o.constructRange, 1-based inclusive; start after end = across the origin)
    const stretch = o.constructRange ? `${o.constructRange.start}..${o.constructRange.end}` : `${rs}..${re}`;
    log.push(`Linear map of ${fileName}, bases ${stretch} (${L} bp). The black line is the sequence and every box is centred on it.`);
    log.push(`Scale: ${scaleCm} cm per kb. Every box is exactly as wide as its bases, nothing is widened.`);
    log.push(`Made by linear-map-from-genbank ${VERSION}.`);
    for (const w of parsed.warnings) log.push(`Note: ${w}`);
    log.push("", `Boxes (${drawn.filter((x) => !x.coveredBy).length}): type, coordinates in the .gb, length`);
    for (const d of drawn.filter((x) => !x.coveredBy).sort((a, b) => a.pieces[0][0] - b.pieces[0][0])) {
      const extra = (d.f.parts.length > 1 ? `, ${d.f.parts.length} parts` : "") + (d.onTopOf ? `, drawn on top of ${d.onTopOf.label}` : "");
      log.push(`- ${d.f.label}: ${d.f.type} ${whereOf(d.f)}, ${lengthOf(d.f)}${extra}`);
    }
    for (const b of lay.unplaced) {
      log.push(`Note: the label of ${b.f.label} (${b.f.type} ${whereOf(b.f)}) could not be placed without covering another label, so its box has no text. Type the name into the box in PowerPoint.`);
    }
    log.push("", `Not drawn (${allHidden.length}):`);
    for (const h of allHidden) log.push(`- ${h.f.label}: ${h.f.type} ${whereOf(h.f)}, ${h.reason}`);

    const bytes = buildPptx(lay, { fileName, title, L, now: o.now }, log);
    const stem = String(fileName).replace(/^.*[\\/]/, "").replace(/\.[A-Za-z0-9]+$/, "");
    return { bytes, outName: `${stem}_linear-map.pptx`, log, layout: lay, drawn, notDrawn: allHidden, parsed, region: [rs, re], L };
  }

  return { VERSION, parseGenBank, parseLocation, listFeatures, defaultClassOf, stackOverlaps, defaultSelection, computeLayout, makeFromText,
           makeFromParsed, buildMultiPptx, defaultTitle, textWidthIn, wrapLines, CLASSES, DEFAULT_TYPE_CLASSES, SLIDE_W_EMU, BOX_H, zipStore, packPptx,
           SHAPES, DEFAULT_TYPE_SHAPES, defaultShapeOf, presetTextRectE, outlineOf };
})({ LM_ARIAL_WIDTHS: ARIAL_WIDTHS, LM_TEMPLATE: PPTX_TEMPLATE });

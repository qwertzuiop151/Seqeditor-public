// Dev-only Vite plugin: live "watchdog" that records REAL in-browser wheel and
// circular-view slider (zoom/rotate) events to a file the agent can read, so
// OVE behavior bugs get diagnosed from live evidence instead of source-reading.
//
// - Server side: a POST /__watchdog middleware appends JSON-lines to
//   `.watchdog/events.log`; GET /__watchdog/clear truncates it.
// - Client side: an inline script (injected only in dev) captures wheel events
//   in the capture phase and polls every Blueprint slider inside the circular
//   view, beaconing changes to the middleware.
//
// Not shipped: the client script is injected via transformIndexHtml with
// `{ order: 'pre' }` guarded on `serve` only, and the whole plugin is gated
// behind `apply: 'serve'`. Nothing lands in the production bundle.
import type { Plugin } from 'vite'
import fs from 'node:fs'
import path from 'node:path'

const LOG_DIR = '.watchdog'
const LOG_FILE = 'events.log'

export function wheelWatchdog(): Plugin {
  const logDirAbs = path.resolve(process.cwd(), LOG_DIR)
  const logFileAbs = path.join(logDirAbs, LOG_FILE)

  function ensureLog() {
    fs.mkdirSync(logDirAbs, { recursive: true })
    if (!fs.existsSync(logFileAbs)) fs.writeFileSync(logFileAbs, '')
  }

  return {
    name: 'seqeditor:wheel-watchdog',
    apply: 'serve',
    configureServer(server) {
      ensureLog()
      server.middlewares.use('/__watchdog', (req, res) => {
        if (req.method === 'GET' && req.url?.startsWith('/clear')) {
          fs.writeFileSync(
            logFileAbs,
            `# cleared ${new Date().toISOString()}\n`,
          )
          res.statusCode = 204
          res.end()
          return
        }
        if (req.method === 'POST') {
          let body = ''
          req.on('data', (c) => (body += c))
          req.on('end', () => {
            // body is a batch of newline-separated JSON event objects
            try {
              fs.appendFileSync(logFileAbs, body.endsWith('\n') ? body : body + '\n')
            } catch {
              /* ignore write races */
            }
            res.statusCode = 204
            res.end()
          })
          return
        }
        res.statusCode = 404
        res.end()
      })
      // Surface the log path in the Vite console so the agent knows where to read.
      server.config.logger.info(
        `\n  🐕 wheel-watchdog logging to ${logFileAbs}\n`,
      )
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // Only inject when actually serving (ctx.server present), never on build.
        if (!ctx.server) return html
        return {
          html,
          tags: [
            {
              tag: 'script',
              attrs: { type: 'module' },
              children: CLIENT_SCRIPT,
              injectTo: 'head',
            },
          ],
        }
      },
    },
  }
}

// ─── Injected client instrumentation (runs in the browser, dev only) ──────────
const CLIENT_SCRIPT = /* js */ `
(() => {
  const ENDPOINT = '/__watchdog';
  const queue = [];
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);

  function push(ev) { queue.push(JSON.stringify(ev)); }
  // Bridge so instrumented library code (node_modules) can beacon into our log.
  window.__wdlog = (o) => { try { push(Object.assign({ t: now() }, o)); } catch {} };
  function flush() {
    if (!queue.length) return;
    const body = queue.splice(0, queue.length).join('\\n') + '\\n';
    try {
      if (navigator.sendBeacon) navigator.sendBeacon(ENDPOINT, body);
      else fetch(ENDPOINT, { method: 'POST', body, keepalive: true });
    } catch {}
  }
  setInterval(flush, 200);
  window.addEventListener('beforeunload', flush);

  // Identify which OVE view a DOM node sits in.
  function viewOf(el) {
    if (!el || !el.closest) return 'unknown';
    if (el.closest('.veCircularView')) return 'circular';
    if (el.closest('.veRowView, .veLinearView, .veSequenceView')) return 'linear';
    if (el.closest('.ove-slider, .bp3-slider')) return 'slider';
    return 'other';
  }

  // 1) Wheel events (capture phase so we see them before OVE/use-gesture).
  window.addEventListener('wheel', (e) => {
    push({
      t: now(), kind: 'wheel',
      dx: Math.round(e.deltaX * 100) / 100,
      dy: Math.round(e.deltaY * 100) / 100,
      dmode: e.deltaMode,
      ctrl: e.ctrlKey, meta: e.metaKey, shift: e.shiftKey, alt: e.altKey,
      view: viewOf(e.target),
    });
  }, { capture: true, passive: true });

  // 2) Census the circular view every frame; log ANY change to a value-bearing
  //    signal. We do not assume which element reflects zoom — we watch them all:
  //    (a) every [aria-valuenow] (Blueprint sliders: zoom + rotate),
  //    (b) the main circular <svg>'s first <g transform> (visual zoom/rotate),
  //    (c) a one-time structural census so we KNOW what exists in the DOM.
  const lastVal = new Map();
  let censusDone = false;
  function shortCls(el) {
    return (el.className || '').toString().split(/\\s+/)
      .filter(c => /^ve|Zoom|Rotate|slider/i.test(c)).join('.') || el.tagName.toLowerCase();
  }
  function poll() {
    const circ = document.querySelector('.veCircularView');
    if (circ) {
      // One-time structural census: what value-bearing elements even exist?
      if (!censusDone) {
        censusDone = true;
        const avn = [...circ.querySelectorAll('[aria-valuenow]')].map((e, i) =>
          ({ i, cls: shortCls(e.closest('.bp3-slider') || e), v: e.getAttribute('aria-valuenow') }));
        const svg = circ.querySelector('svg');
        push({ t: now(), kind: 'census', ariaCount: avn.length, aria: avn,
          hasSvg: !!svg, svgChildren: svg ? svg.children.length : 0 });
      }
      // (a) every aria-valuenow, labelled by its slider class
      circ.querySelectorAll('[aria-valuenow]').forEach((e, i) => {
        const key = 'aria:' + shortCls(e.closest('.bp3-slider') || e) + '#' + i;
        const v = e.getAttribute('aria-valuenow');
        if (lastVal.get(key) !== v) {
          push({ t: now(), kind: 'value', src: key, value: v });
          lastVal.set(key, v);
        }
      });
      // (b) SVG group transforms (captures visual zoom/rotate even w/o a slider)
      const gs = circ.querySelectorAll('svg > g[transform], svg g[transform]');
      gs.forEach((g, i) => {
        if (i > 2) return; // outermost few only
        const key = 'gtf#' + i;
        const v = g.getAttribute('transform');
        if (lastVal.get(key) !== v) {
          push({ t: now(), kind: 'value', src: key, value: v });
          lastVal.set(key, v);
        }
      });
    }
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);

  // 4) MAP-TAB-BAR diagnostic (#39): capture exactly what happens to the Sequence/Circular/Linear
  //    tab strip (.ve-draggable-tabs) around a clipboard op — is it REMOVED, COLLAPSED (height 0),
  //    or does panelsShown change? Snapshot before + at intervals after Ctrl+C/X/V, plus a
  //    MutationObserver on add/remove of the strip / veTab nodes.
  function tabSnap(tag) {
    var strips = document.querySelectorAll('.ve-draggable-tabs');
    var info = [];
    [].slice.call(strips).forEach(function(s, i) {
      var cs = getComputedStyle(s);
      var r = s.getBoundingClientRect();
      // Is the strip the TOPMOST element at its own centre, or occluded (covered by the
      // sequence content / window chrome)? This is the decisive "why is it visually gone" probe.
      var cx = Math.round(r.left + r.width / 2), cy = Math.round(r.top + r.height / 2);
      var topEl = document.elementFromPoint(cx, cy);
      var occludedBy = (topEl && topEl !== s && !s.contains(topEl) && !topEl.contains(s))
        ? (topEl.className || topEl.tagName || '').toString().slice(0, 50) : null;
      // Ancestor chain rects — shows WHICH container collapses/shifts above the strip.
      var chain = []; var p = s.parentElement; var d = 0;
      while (p && d < 5) { var pr = p.getBoundingClientRect();
        chain.push((p.className || p.tagName || '').toString().slice(0, 24) + '@' + Math.round(pr.top) + 'h' + Math.round(pr.height)); p = p.parentElement; d++; }
      info.push({
        i: i, kids: s.childElementCount, offH: s.offsetHeight,
        rectH: Math.round(r.height), rectTop: Math.round(r.top), occludedBy: occludedBy, chain: chain,
        detached: s.offsetParent === null, disp: cs.display, vis: cs.visibility, opac: cs.opacity,
        tabs: [].slice.call(s.querySelectorAll('[class^="veTab"], [class*=" veTab"]')).map(function(t){return (t.textContent||'').trim();}).filter(Boolean).join('|')
      });
    });
    var tb = document.querySelector('.veToolbar');
    if (tb) { var tr = tb.getBoundingClientRect(); push({ t: now(), kind: 'toolbar', tag: tag, top: Math.round(tr.top), h: Math.round(tr.height), disp: getComputedStyle(tb).display }); }
    var ps = null;
    try {
      var st = window.__store && window.__store.getState && window.__store.getState();
      var ve = st && st.VectorEditor;
      if (ve) {
        ps = {};
        Object.keys(ve).forEach(function(k){
          var p = ve[k] && ve[k].panelsShown;
          ps[k] = p ? p.map(function(g){return Array.isArray(g)?g.map(function(x){return String(x.id)+(x.active?'*':'');}).join(','):String(g);}).join(' || ') : null;
        });
      }
    } catch(e) { ps = 'err:' + e.message; }
    push({ t: now(), kind: 'tabsnap', tag: tag, strips: info,
      tabEls: document.querySelectorAll('[class*="veTab-"]').length,
      wrap: document.querySelectorAll('.veVectorInteractionWrapper').length, panelsShown: ps });
  }
  window.addEventListener('keydown', function(e){
    var k = (e.key||'').toLowerCase();
    if ((k==='c'||k==='x'||k==='v') && (e.ctrlKey||e.metaKey) && !e.altKey) {
      push({ t: now(), kind: 'clip-key', key: k });
      tabSnap('before');
      [30,120,250,500,900,1500].forEach(function(ms){ setTimeout(function(){ tabSnap('+' + ms); }, ms); });
    }
  }, true);
  try {
    var mo = new MutationObserver(function(muts){
      muts.forEach(function(m){
        function scan(nodes, act){
          [].slice.call(nodes).forEach(function(n){
            if (n.nodeType !== 1) return;
            var isStrip = (n.classList && n.classList.contains('ve-draggable-tabs')) || (n.querySelector && !!n.querySelector('.ve-draggable-tabs'));
            var isTab = (n.className||'').toString().indexOf('veTab') > -1 || (n.querySelector && !!n.querySelector('[class*="veTab-"]'));
            if (isStrip || isTab) push({ t: now(), kind: 'mut', act: act, strip: !!isStrip, tab: !!isTab, cls: (n.className||'').toString().slice(0,60) });
          });
        }
        if (m.addedNodes && m.addedNodes.length) scan(m.addedNodes, 'add');
        if (m.removedNodes && m.removedNodes.length) scan(m.removedNodes, 'remove');
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
  } catch(e) {}

  // 3) Marker so the log shows the watchdog is live and which build is loaded.
  push({ t: now(), kind: 'boot', href: location.href, ua: navigator.userAgent });
  console.log('[wheel-watchdog] live — recording wheel + circular sliders to .watchdog/events.log');
})();
`

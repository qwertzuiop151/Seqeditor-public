// Minimal DOM for running react-dom 18 headless in node (whole-app review, workspace stage). No jsdom is installed
// in this repo, and no window may be opened, so this provides just enough of the DOM for createRoot, inline styles,
// attributes, text, and capture/bubble event dispatch. Import it BEFORE react-dom (react-dom tests canUseDOM at load).
//
// Inline style is a plain object: react-dom writes `style[name] = value`, and a harness writing `el.style.left`
// directly (as DocWindow's drag does) lands in the same object, which is exactly what a real element would show.

class Node {
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument
    this.parentNode = null
    this.childNodes = []
    this._listeners = []
  }
  get firstChild() { return this.childNodes[0] ?? null }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null }
  get nextSibling() {
    if (!this.parentNode) return null
    const s = this.parentNode.childNodes
    return s[s.indexOf(this) + 1] ?? null
  }
  appendChild(c) {
    if (c.parentNode) c.parentNode.removeChild(c)
    this.childNodes.push(c)
    c.parentNode = this
    return c
  }
  insertBefore(c, ref) {
    if (!ref) return this.appendChild(c)
    if (c.parentNode) c.parentNode.removeChild(c)
    const i = this.childNodes.indexOf(ref)
    this.childNodes.splice(i, 0, c)
    c.parentNode = this
    return c
  }
  removeChild(c) {
    const i = this.childNodes.indexOf(c)
    if (i >= 0) this.childNodes.splice(i, 1)
    c.parentNode = null
    return c
  }
  contains(n) {
    for (let x = n; x; x = x.parentNode) if (x === this) return true
    return false
  }
  get textContent() { return this.childNodes.map((c) => c.textContent).join('') }
  set textContent(t) {
    for (const c of this.childNodes) c.parentNode = null
    this.childNodes = []
    if (t !== '' && t != null) this.appendChild(this.ownerDocument.createTextNode(String(t)))
  }
  addEventListener(type, fn, opt) {
    const capture = typeof opt === 'boolean' ? opt : !!(opt && opt.capture)
    this._listeners.push({ type, fn, capture })
  }
  removeEventListener(type, fn, opt) {
    const capture = typeof opt === 'boolean' ? opt : !!(opt && opt.capture)
    this._listeners = this._listeners.filter((l) => !(l.type === type && l.fn === fn && l.capture === capture))
  }
  dispatchEvent(ev) { return dispatch(this, ev) }
}

class Text extends Node {
  constructor(doc, data) { super(doc); this.nodeType = 3; this.nodeName = '#text'; this.nodeValue = data }
  get data() { return this.nodeValue }
  set data(v) { this.nodeValue = v }
  get textContent() { return this.nodeValue }
  set textContent(v) { this.nodeValue = v }
}

class Comment extends Node {
  constructor(doc, data) { super(doc); this.nodeType = 8; this.nodeName = '#comment'; this.nodeValue = data }
  get textContent() { return '' }
}

class Element extends Node {
  constructor(doc, tag, ns) {
    super(doc)
    this.nodeType = 1
    this.tagName = tag.toUpperCase()
    this.nodeName = this.tagName
    this.namespaceURI = ns || 'http://www.w3.org/1999/xhtml'
    this.attributes = {}
    const style = {}
    Object.defineProperty(style, 'setProperty', { value: (k, v) => { style[k] = v }, enumerable: false })
    Object.defineProperty(style, 'removeProperty', { value: (k) => { delete style[k] }, enumerable: false })
    this.style = style
    this.clientWidth = 0
    this.clientHeight = 0
  }
  // a <select> lists its <option>s (react-dom reads `node.options` when it mounts one: the Designer's edit row has two)
  get options() { return this.tagName === 'SELECT' ? this.childNodes.filter((c) => c.tagName === 'OPTION') : undefined }
  setAttribute(k, v) { this.attributes[k] = String(v) }
  getAttribute(k) { return k in this.attributes ? this.attributes[k] : null }
  removeAttribute(k) { delete this.attributes[k] }
  hasAttribute(k) { return k in this.attributes }
  setAttributeNS(_ns, k, v) { this.setAttribute(k, v) }
  removeAttributeNS(_ns, k) { this.removeAttribute(k) }
  focus() { this.ownerDocument.activeElement = this }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body }
  getBoundingClientRect() { return { left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight, x: 0, y: 0 } }
}

class Document extends Node {
  constructor() {
    super(null)
    this.ownerDocument = null
    this.nodeType = 9
    this.nodeName = '#document'
    this.documentElement = new Element(this, 'html')
    this.body = new Element(this, 'body')
    this.documentElement.appendChild(this.body)
    this.childNodes = [this.documentElement]
    this.documentElement.parentNode = this
    this.activeElement = this.body
    this.defaultView = null
  }
  createElement(tag) { return new Element(this, tag) }
  createElementNS(ns, tag) { return new Element(this, tag, ns) }
  createTextNode(t) { return new Text(this, t) }
  createComment(t) { return new Comment(this, t) }
}

/** Capture then bubble along the parent chain, then document and window; honours stopPropagation. */
function dispatch(target, ev) {
  const path = []
  for (let n = target; n; n = n.parentNode) path.push(n)
  if (globalThis.window && !path.includes(globalThis.window)) path.push(globalThis.window)
  let stopped = false
  let defaultPrevented = false
  Object.defineProperty(ev, 'target', { value: target, configurable: true, writable: true })
  if (!ev.stopPropagation) ev.stopPropagation = () => { stopped = true }
  else { const orig = ev.stopPropagation.bind(ev); ev.stopPropagation = () => { stopped = true; try { orig() } catch { /* native Event may refuse */ } } }
  ev.preventDefault = () => { defaultPrevented = true }
  if (ev.timeStamp === undefined) ev.timeStamp = Date.now()
  const call = (node, capture) => {
    Object.defineProperty(ev, 'currentTarget', { value: node, configurable: true, writable: true })
    for (const l of [...(node._listeners || [])]) if (l.type === ev.type && l.capture === capture) l.fn.call(node, ev)
  }
  for (let i = path.length - 1; i >= 0 && !stopped; i--) call(path[i], true)
  for (let i = 0; i < path.length && !stopped; i++) call(path[i], false)
  return !defaultPrevented
}

class HTMLIFrameElement {}

const document = new Document()
const win = {
  document,
  HTMLIFrameElement,
  _listeners: [],
  addEventListener: Node.prototype.addEventListener,
  removeEventListener: Node.prototype.removeEventListener,
  dispatchEvent(ev) { const p = []; this._listeners.filter((l) => l.type === ev.type).forEach((l) => l.fn(ev)); return true },
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: (f) => setTimeout(() => f(Date.now()), 0),
  cancelAnimationFrame: (h) => clearTimeout(h),
  event: undefined,
  location: { href: 'file:///review' },
}
document.defaultView = win
globalThis.window = win
globalThis.document = document
globalThis.HTMLIFrameElement = HTMLIFrameElement
globalThis.IS_REACT_ACT_ENVIRONMENT = true

/** Fire a mouse/keyboard event like a user would; returns the event. */
export function fire(target, type, props = {}) {
  const ev = { type, bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 0, clientY: 0, ...props }
  dispatch(target, ev)
  return ev
}

export { document, win as window, Element }

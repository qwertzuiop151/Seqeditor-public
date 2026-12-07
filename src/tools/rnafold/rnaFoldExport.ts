// What carries a figure of the RNA folding window out of it: the picture as PNG bytes, onto the clipboard, or into a file (PNG or SVG, the type chosen in the save dialog). The figure is the SVG text of rnaFoldSvg.ts,
// so the file shows what the window showed. These functions need the browser (an image, a canvas, the clipboard); the window calls them from its buttons and says the outcome in a toast or its message line.
import { fileErrorText } from '../../io/fileErrorText'

/** The longer side of the PNG in pixels, at least: the drawing is laid out in about 500 units, which would be small on a slide. */
const PNG_LONG_SIDE = 1800

/** A figure as a PNG image, drawn on white at a size fit for a slide. */
export async function svgToPngBlob(svg: string, width: number, height: number): Promise<Blob> {
  const scale = Math.max(2, Math.ceil(PNG_LONG_SIDE / Math.max(width, height)))
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('The picture could not be drawn.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The picture could not be encoded.')
  return blob
}

/** Puts the figure on the clipboard as an image (for pasting into a slide). Rejects with the reason when the clipboard refuses. */
export async function copyFigureImage(svg: string, width: number, height: number): Promise<void> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('The clipboard is not available.')
  // the blob is handed over as a promise so that the click that started the copy still counts while the picture is drawn
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': svgToPngBlob(svg, width, height) })])
}

/** A name for a file from the title of a figure: characters a file name cannot hold become underscores. */
export const fileNameOf = (title: string): string => title.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim() || 'RNA structure'

/**
 * Asks where to save the figure and writes it: PNG or SVG, as the type of the dialog says (a name without a known ending is a PNG). `say` receives the outcome for the window's message line: emptied once a place
 * is chosen, then "Saved: <path>" or "Not saved: <path>" with the reason; a cancelled dialog says nothing. Without the native dialog (a browser) the PNG is downloaded. Never rejects.
 */
export async function saveFigure(svg: string, width: number, height: number, title: string, say: (message: string) => void): Promise<void> {
  let path: string | null = null
  try {
    const { nativeSave } = await import('../../io/saveTextAs')
    const bridge = nativeSave()
    const base = fileNameOf(title)
    if (bridge?.writeFileBytes) {
      path = await bridge.saveDialog(`${base}.png`, ['png', 'svg'])
      if (!path) return
      say('')
      const bytes = /\.svg$/i.test(path) ? new TextEncoder().encode(svg) : new Uint8Array(await (await svgToPngBlob(svg, width, height)).arrayBuffer())
      const r = await bridge.writeFileBytes(path, bytes)
      say(r?.written ? `Saved: ${path}` : `Not saved: ${path}`)
      return
    }
    const { downloadBytes } = await import('../../io/download')
    downloadBytes(new Uint8Array(await (await svgToPngBlob(svg, width, height)).arrayBuffer()), `${base}.png`, 'image/png')
  } catch (err) {
    say(`Not saved: ${fileErrorText(err, 'write', path)}`)
  }
}

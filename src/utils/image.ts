/**
 * Compresses a browser image File via Canvas (WebP with JPEG fallback) so uploaded recipe photos,
 * fridge snapshots, and Kassenbon scans stay fast & compact on mobile connections.
 */
export function compressImageFile(file: File, maxWidth = 480, quality = 0.68): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Bild konnte nicht gelesen werden.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('Ungültiges Bildformat.'))
      img.onload = () => {
        const scale = Math.min(1, maxWidth / Math.max(1, img.width))
        const w = Math.round(img.width * scale)
        const h = Math.round(img.height * scale)
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(String(reader.result))
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        const webp = canvas.toDataURL('image/webp', quality)
        if (webp.startsWith('data:image/webp')) {
          resolve(webp)
        } else {
          resolve(canvas.toDataURL('image/jpeg', quality))
        }
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  })
}

export interface CropParams {
  naturalWidth: number
  naturalHeight: number
  viewWidth: number
  viewHeight: number
  zoom: number
  panX: number
  panY: number
  outWidth: number
  outHeight: number
}

/**
 * Pure pixel-exact draw rectangle matching the pan & zoom crop frame 1:1.
 */
export function computeCropDrawRect(p: CropParams): {
  dx: number
  dy: number
  dw: number
  dh: number
} {
  const natW = Math.max(1, p.naturalWidth)
  const natH = Math.max(1, p.naturalHeight)
  const viewW = Math.max(1, p.viewWidth)
  const viewH = Math.max(1, p.viewHeight)
  const zoom = Math.max(1, p.zoom)

  const baseScale = Math.min(viewW / natW, viewH / natH)
  const dispW = natW * baseScale * zoom
  const dispH = natH * baseScale * zoom

  const imgLeft = (viewW - dispW) / 2 + p.panX
  const imgTop = (viewH - dispH) / 2 + p.panY

  const outScaleX = p.outWidth / viewW
  const outScaleY = p.outHeight / viewH

  return {
    dx: Math.round(imgLeft * outScaleX),
    dy: Math.round(imgTop * outScaleY),
    dw: Math.round(dispW * outScaleX),
    dh: Math.round(dispH * outScaleY),
  }
}

export interface DetectedCodeBox {
  x: number
  y: number
  width: number
  height: number
  kind: 'qr' | 'barcode'
  rawValue?: string
}

/**
 * Pure RGBA pixel analyzer that locates a high-contrast neutral black-on-white QR code or 1D barcode
 * inside a phone screenshot (e.g. Kaufland, Lidl Plus, REWE, PAYBACK) — works offline on iOS Safari,
 * Firefox, and Android without external dependencies.
 */
export function findHighContrastCodeBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): DetectedCodeBox | null {
  if (width < 48 || height < 48) return null

  const cellSize = Math.max(4, Math.min(10, Math.round(Math.min(width, height) / 40)))
  const cols = Math.floor(width / cellSize)
  const rows = Math.floor(height / cellSize)
  if (cols < 6 || rows < 6) return null

  // Classify each pixel: 1 = neutral dark, 2 = neutral light, 0 = colored / mid-tone
  const mask = new Uint8Array(width * height)
  for (let i = 0, p = 0; p < width * height; i += 4, p++) {
    const r = rgba[i]
    const g = rgba[i + 1]
    const b = rgba[i + 2]
    const maxC = r > g ? (r > b ? r : b) : g > b ? g : b
    const minC = r < g ? (r < b ? r : b) : g < b ? g : b
    if (maxC - minC > 55) continue // ignore red/blue/yellow app banners & photos
    const luma = (r * 77 + g * 150 + b * 29) >> 8
    if (luma < 130) mask[p] = 1
    else if (luma > 170) mask[p] = 2
  }

  const totalCells = cols * rows
  const isCodeCell = new Uint8Array(totalCells)
  const cellHTrans = new Uint16Array(totalCells)
  const cellVTrans = new Uint16Array(totalCells)

  for (let cy = 0; cy < rows; cy++) {
    const y0 = cy * cellSize
    const y1 = Math.min(height, y0 + cellSize)
    for (let cx = 0; cx < cols; cx++) {
      const x0 = cx * cellSize
      const x1 = Math.min(width, x0 + cellSize)
      let dark = 0
      let light = 0
      let hTrans = 0
      let vTrans = 0
      const area = (x1 - x0) * (y1 - y0)

      for (let y = y0; y < y1; y++) {
        const rowOff = y * width
        for (let x = x0; x < x1; x++) {
          const cur = mask[rowOff + x]
          if (cur === 1) dark++
          else if (cur === 2) light++
          if (x + 1 < x1) {
            const right = mask[rowOff + x + 1]
            if ((cur === 1 && right === 2) || (cur === 2 && right === 1)) hTrans++
          }
          if (y + 1 < y1) {
            const down = mask[rowOff + width + x]
            if ((cur === 1 && down === 2) || (cur === 2 && down === 1)) vTrans++
          }
        }
      }

      const idx = cy * cols + cx
      cellHTrans[idx] = hTrans
      cellVTrans[idx] = vTrans
      const darkRatio = dark / Math.max(1, area)
      const neutralRatio = (dark + light) / Math.max(1, area)
      const totalTrans = hTrans + vTrans
      const minTrans = Math.max(4, Math.floor(cellSize * 0.85))

      if (darkRatio >= 0.08 && darkRatio <= 0.92 && neutralRatio >= 0.58 && totalTrans >= minTrans) {
        isCodeCell[idx] = 1
      }
    }
  }

  // Group nearby code cells via BFS (allows horizontal 2-cell bridge so wide white bars inside a 1D barcode never split it!)
  const visited = new Uint8Array(totalCells)
  let bestBox: DetectedCodeBox | null = null
  let bestScore = 0

  for (let start = 0; start < totalCells; start++) {
    if (!isCodeCell[start] || visited[start]) continue
    const queue: number[] = [start]
    visited[start] = 1

    let minCx = cols
    let maxCx = 0
    let minCy = rows
    let maxCy = 0
    let cellCount = 0
    let sumH = 0
    let sumV = 0

    while (queue.length > 0) {
      const cur = queue.pop()!
      const cx = cur % cols
      const cy = Math.floor(cur / cols)
      if (cx < minCx) minCx = cx
      if (cx > maxCx) maxCx = cx
      if (cy < minCy) minCy = cy
      if (cy > maxCy) maxCy = cy
      cellCount++
      sumH += cellHTrans[cur]
      sumV += cellVTrans[cur]

      const isBarcodeLikeCell = cellHTrans[cur] >= cellVTrans[cur] * 2
      const rx = isBarcodeLikeCell ? 2 : 1
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          if (dx === 0 && dy === 0) continue
          const nx = cx + dx
          const ny = cy + dy
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue
          const nIdx = ny * cols + nx
          if (isCodeCell[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1
            queue.push(nIdx)
          }
        }
      }
    }

    const boxCols = maxCx - minCx + 1
    const boxRows = maxCy - minCy + 1
    const boxW = boxCols * cellSize
    const boxH = boxRows * cellSize
    const fillRatio = cellCount / Math.max(1, boxCols * boxRows)
    const aspect = boxW / Math.max(1, boxH)

    const isQrCandidate =
      aspect >= 0.72 &&
      aspect <= 1.38 &&
      boxW >= width * 0.18 &&
      boxH >= width * 0.18 &&
      fillRatio >= 0.5 &&
      sumV >= sumH * 0.35

    const isBarcodeCandidate =
      aspect >= 1.45 &&
      aspect <= 8.5 &&
      boxW >= width * 0.25 &&
      boxH >= height * 0.035 &&
      fillRatio >= 0.45 &&
      sumH >= sumV * 2.0

    if (!isQrCandidate && !isBarcodeCandidate) continue

    const score = (sumH + sumV) * fillRatio * (isQrCandidate ? 1.25 : 1.15)
    if (score > bestScore) {
      bestScore = score
      const pad = Math.round(cellSize * 0.7)
      const x = Math.max(0, minCx * cellSize - pad)
      const y = Math.max(0, minCy * cellSize - pad)
      const x2 = Math.min(width, (maxCx + 1) * cellSize + pad)
      const y2 = Math.min(height, (maxCy + 1) * cellSize + pad)
      bestBox = {
        x,
        y,
        width: x2 - x,
        height: y2 - y,
        kind: isQrCandidate ? 'qr' : 'barcode',
      }
    }
  }

  return bestBox
}

/**
 * Converts a detected code bounding box in natural image pixels into exact pan/zoom parameters
 * that center the code cleanly inside the interactive crop viewport.
 */
export function computeAutoCropFraming(params: {
  naturalWidth: number
  naturalHeight: number
  box: DetectedCodeBox
  viewWidth: number
  viewHeight: number
  maxZoom?: number
  targetFill?: number
}): { aspect: 'qr' | 'barcode'; zoom: number; panX: number; panY: number } {
  const { naturalWidth, naturalHeight, box, viewWidth, viewHeight } = params
  const maxZoom = params.maxZoom ?? 8
  const targetFill = params.targetFill ?? 0.84

  const natW = Math.max(1, naturalWidth)
  const natH = Math.max(1, naturalHeight)
  const baseScale = Math.min(viewWidth / natW, viewHeight / natH)
  const neededScale = Math.min(
    (viewWidth * targetFill) / Math.max(1, box.width),
    (viewHeight * targetFill) / Math.max(1, box.height)
  )
  const zoom = Math.max(1, Math.min(maxZoom, Math.round((neededScale / Math.max(0.0001, baseScale)) * 20) / 20))
  const scale = baseScale * zoom

  const boxCenterX = box.x + box.width / 2
  const boxCenterY = box.y + box.height / 2
  const panX = Math.round(-(boxCenterX - natW / 2) * scale)
  const panY = Math.round(-(boxCenterY - natH / 2) * scale)

  return {
    aspect: box.kind,
    zoom,
    panX,
    panY,
  }
}

interface NativeBarcodeDetectorCtor {
  getSupportedFormats?: () => Promise<string[]>
  new (opts?: { formats?: string[] }): {
    detect: (
      source: HTMLImageElement
    ) => Promise<
      Array<{
        format?: string
        rawValue?: string
        boundingBox?: { x: number; y: number; width: number; height: number }
      }>
    >
  }
}

/**
 * Detects a QR code or barcode in a screenshot data URL.
 * Uses Android Chrome's native `BarcodeDetector` when available, with a pure-Canvas
 * offline fallback for iOS Safari and Firefox.
 */
export function detectCodeInImageDataUrl(sourceDataUrl: string): Promise<DetectedCodeBox | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onerror = () => resolve(null)
    img.onload = async () => {
      const natW = img.naturalWidth || img.width
      const natH = img.naturalHeight || img.height
      if (!natW || !natH) {
        resolve(null)
        return
      }

      // 1. Native Android Chrome / Chromium BarcodeDetector (fast & exact for QR + EAN-13/8 + Code-128)
      const Ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
        .BarcodeDetector
      if (Ctor) {
        try {
          const desiredFormats = [
            'qr_code',
            'aztec',
            'data_matrix',
            'code_128',
            'ean_13',
            'ean_8',
            'upc_a',
            'upc_e',
            'code_39',
            'itf',
            'codabar',
          ]
          let formats = desiredFormats
          if (typeof Ctor.getSupportedFormats === 'function') {
            const supported = await Ctor.getSupportedFormats()
            const filtered = desiredFormats.filter((f) => supported.includes(f))
            if (filtered.length > 0) formats = filtered
          }
          const detector = new Ctor({ formats })
          const detected = await detector.detect(img)
          const first = detected.find(
            (d) => d.boundingBox && d.boundingBox.width > 16 && d.boundingBox.height > 16
          )
          if (first?.boundingBox) {
            const b = first.boundingBox
            const is2d =
              !first.format ||
              /qr|aztec|data_matrix/i.test(first.format) ||
              b.width / Math.max(1, b.height) < 1.4
            resolve({
              x: Math.max(0, Math.round(b.x)),
              y: Math.max(0, Math.round(b.y)),
              width: Math.round(b.width),
              height: Math.round(b.height),
              kind: is2d ? 'qr' : 'barcode',
              rawValue: first.rawValue?.trim() || undefined,
            })
            return
          }
        } catch {
          // Fall through to pure Canvas analyzer
        }
      }

      // 2. Universal Canvas high-contrast code box finder (iOS Safari, Firefox & fallback)
      try {
        const analysisScale = Math.min(1, 480 / Math.max(1, natW))
        const aw = Math.max(1, Math.round(natW * analysisScale))
        const ah = Math.max(1, Math.round(natH * analysisScale))
        const canvas = document.createElement('canvas')
        canvas.width = aw
        canvas.height = ah
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(img, 0, 0, aw, ah)
        const imgData = ctx.getImageData(0, 0, aw, ah)
        const box = findHighContrastCodeBox(imgData.data, aw, ah)
        if (!box) {
          resolve(null)
          return
        }
        const inv = 1 / analysisScale
        resolve({
          x: Math.round(box.x * inv),
          y: Math.round(box.y * inv),
          width: Math.round(box.width * inv),
          height: Math.round(box.height * inv),
          kind: box.kind,
        })
      } catch {
        resolve(null)
      }
    }
    img.src = sourceDataUrl
  })
}

/**
 * Renders the exact user-framed QR / barcode region from a full phone screenshot onto a crisp
 * white-padded canvas (with optional scanner quiet-zone margin) so supermarket checkout scanners
 * read it reliably on both Android and iOS.
 */
export function cropImageDataUrl(
  sourceDataUrl: string,
  opts: {
    viewWidth: number
    viewHeight: number
    zoom: number
    panX: number
    panY: number
    outWidth?: number
    outHeight?: number
    quality?: number
    quietZoneRatio?: number
  }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('Bild konnte nicht zugeschnitten werden.'))
    img.onload = () => {
      const outWidth = opts.outWidth ?? 720
      const outHeight =
        opts.outHeight ?? Math.round((outWidth * opts.viewHeight) / Math.max(1, opts.viewWidth))
      const quietRatio = Math.max(0, Math.min(0.15, opts.quietZoneRatio ?? 0.05))
      const padX = Math.round(outWidth * quietRatio)
      const padY = Math.round(outHeight * quietRatio)
      const innerW = Math.max(1, outWidth - padX * 2)
      const innerH = Math.max(1, outHeight - padY * 2)

      const canvas = document.createElement('canvas')
      canvas.width = outWidth
      canvas.height = outHeight
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        resolve(sourceDataUrl)
        return
      }
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, outWidth, outHeight)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'

      const rect = computeCropDrawRect({
        naturalWidth: img.naturalWidth || img.width,
        naturalHeight: img.naturalHeight || img.height,
        viewWidth: opts.viewWidth,
        viewHeight: opts.viewHeight,
        zoom: opts.zoom,
        panX: opts.panX,
        panY: opts.panY,
        outWidth: innerW,
        outHeight: innerH,
      })

      ctx.save()
      ctx.beginPath()
      ctx.rect(padX, padY, innerW, innerH)
      ctx.clip()
      ctx.drawImage(img, padX + rect.dx, padY + rect.dy, rect.dw, rect.dh)
      ctx.restore()

      const quality = opts.quality ?? 0.94
      const webp = canvas.toDataURL('image/webp', quality)
      if (webp.startsWith('data:image/webp')) {
        resolve(webp)
      } else {
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
    }
    img.src = sourceDataUrl
  })
}


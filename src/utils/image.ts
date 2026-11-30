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

/**
 * Renders the exact user-framed QR / barcode region from a full phone screenshot onto a crisp
 * white-padded canvas so supermarket scanners read it reliably.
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
  }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onerror = () => reject(new Error('Bild konnte nicht zugeschnitten werden.'))
    img.onload = () => {
      const outWidth = opts.outWidth ?? 720
      const outHeight =
        opts.outHeight ?? Math.round((outWidth * opts.viewHeight) / Math.max(1, opts.viewWidth))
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
        outWidth,
        outHeight,
      })

      ctx.drawImage(img, rect.dx, rect.dy, rect.dw, rect.dh)
      const quality = opts.quality ?? 0.9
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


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

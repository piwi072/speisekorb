export const MAX_INLINE_VIDEO_BYTES = 12 * 1024 * 1024 // 12 MB keeps base64 safely under Gemini's 20 MB inline limit

/**
 * Reads a File / Blob as a base64 data URL.
 */
export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Datei konnte nicht gelesen werden.'))
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('Ungültiges Dateiformat.'))
      }
    }
    reader.readAsDataURL(file)
  })
}

function waitForEvent(target: EventTarget, eventName: string, timeoutMs = 6000): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error('Video-Verarbeitung hat zu lange gedauert.'))
    }, timeoutMs)

    const onOk = () => {
      cleanup()
      resolve()
    }
    const onErr = () => {
      cleanup()
      reject(new Error('Video konnte im Browser nicht dekodiert werden.'))
    }
    const cleanup = () => {
      window.clearTimeout(timer)
      target.removeEventListener(eventName, onOk)
      target.removeEventListener('error', onErr)
    }

    target.addEventListener(eventName, onOk, { once: true })
    target.addEventListener('error', onErr, { once: true })
  })
}

/**
 * Extracts evenly spaced crisp JPEG keyframes from an uploaded Reel / screen recording
 * completely on-device so even large 4K iPhone videos convert cleanly into recipes via Gemini.
 */
export async function extractVideoKeyframes(
  file: File,
  frameCount = 8,
  maxDim = 768
): Promise<string[]> {
  const objectUrl = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = objectUrl

  try {
    await waitForEvent(video, 'loadedmetadata', 8000)

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
    const vw = video.videoWidth || 720
    const vh = video.videoHeight || 1280
    const scale = Math.min(1, maxDim / Math.max(vw, vh))
    const width = Math.max(1, Math.round(vw * scale))
    const height = Math.max(1, Math.round(vh * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas nicht verfügbar.')

    const count = Math.max(1, Math.min(10, frameCount))
    const timestamps: number[] = []
    if (duration <= 0.4) {
      timestamps.push(0)
    } else {
      for (let i = 0; i < count; i++) {
        const fraction = count === 1 ? 0.5 : 0.05 + (0.9 * i) / (count - 1)
        timestamps.push(Math.min(Math.max(0.05, duration * fraction), Math.max(0.05, duration - 0.08)))
      }
    }

    const frames: string[] = []
    for (const t of timestamps) {
      video.currentTime = t
      await waitForEvent(video, 'seeked', 5000)
      ctx.drawImage(video, 0, 0, width, height)
      frames.push(canvas.toDataURL('image/jpeg', 0.78))
    }

    return frames
  } finally {
    video.pause()
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(objectUrl)
  }
}

export interface StepTimerSpec {
  label: string
  seconds: number
}

/**
 * Extracts actionable cooking timer durations from a German recipe step string
 * (e.g. "12–14 Min. knusprig backen" -> 12 Min., "20 Minuten köcheln" -> 20 Min., "1,5 Std." -> 90 Min.).
 * Uses the lower bound of a range so food never overcooks before checking.
 */
export function extractStepTimers(stepText: string): StepTimerSpec[] {
  const results: StepTimerSpec[] = []
  const seenSeconds = new Set<number>()

  const regex =
    /\b(\d+(?:[.,]\d+)?)(?:\s*(?:[-–bis]+)\s*(\d+(?:[.,]\d+)?))?\s*(stunden?|std\.?|minuten?|min\.?|sekunden?|sek\.?)(?![a-zäöüß])/gi

  let match: RegExpExecArray | null
  while ((match = regex.exec(stepText)) !== null) {
    const firstNum = Number(match[1].replace(',', '.'))
    if (!Number.isFinite(firstNum) || firstNum <= 0) continue

    const unitRaw = match[3].toLowerCase()
    let seconds = 0
    let label = ''

    if (unitRaw.startsWith('st')) {
      seconds = Math.round(firstNum * 3600)
      label =
        firstNum === 1
          ? '1 Std.'
          : Number.isInteger(firstNum)
            ? `${firstNum} Std.`
            : `${Math.round(firstNum * 60)} Min.`
    } else if (unitRaw.startsWith('min')) {
      seconds = Math.round(firstNum * 60)
      label = `${Math.round(firstNum)} Min.`
    } else {
      seconds = Math.round(firstNum)
      label = `${seconds} Sek.`
    }

    if (seconds >= 10 && seconds <= 8 * 3600 && !seenSeconds.has(seconds)) {
      seenSeconds.add(seconds)
      results.push({ label, seconds })
    }
  }

  return results.slice(0, 2)
}

export function formatTimerCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

/**
 * Plays a gentle 3-note kitchen chime via Web Audio API (0 KB, works offline) + subtle vibration.
 */
export function playTimerChime(): void {
  try {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.([220, 100, 220, 100, 320])
    }
  } catch {
    // ignore
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const notes = [523.25, 659.25, 783.99, 1046.5] // C5 - E5 - G5 - C6
    const start = ctx.currentTime

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, start + i * 0.16)

      gain.gain.setValueAtTime(0.001, start + i * 0.16)
      gain.gain.exponentialRampToValueAtTime(0.22, start + i * 0.16 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0008, start + i * 0.16 + 0.42)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(start + i * 0.16)
      osc.stop(start + i * 0.16 + 0.45)
    })

    window.setTimeout(() => {
      void ctx.close().catch(() => {})
    }, 1500)
  } catch {
    // ignore if audio blocked
  }
}

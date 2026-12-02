import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Camera,
  Check,
  CreditCard,
  Crop,
  Image as ImageIcon,
  Minus,
  Pencil,
  Plus,
  Search,
  Send,
  Share2,
  Sparkles,
  Sun,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react'
import { CATEGORIES, GROCERY_CATALOG } from '../data/catalog'
import { useEscapeClose, useOverlayBackGuard } from '../hooks/useEscapeClose'
import type {
  CategoryId,
  CustomShoppingList,
  LoyaltyCard,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import {
  encodeLoyaltyBarcode,
  formatCardNumberGroups,
  isValidEan13,
  isValidEan8,
  scoreLoyaltyCardForSupermarket,
  sortLoyaltyCardsForSupermarket,
  type BarcodeFormatPreference,
} from '../utils/barcode'
import { createId } from '../utils/id'
import {
  compressImageFile,
  computeAutoCropFraming,
  cropImageDataUrl,
  detectCodeInImageDataUrl,
  type DetectedCodeBox,
} from '../utils/image'
import { normalizeKey } from '../utils/ingredients'
import { getPushDiagnostics, shareTextOrCopy } from '../utils/notifications'
import { uploadHouseholdPhotoIfPossible } from '../utils/photoStorage'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

/* -------------------------------------------------------------------------- */
/* 1. Visual Bring!-Style Category Catalog Browser                            */
/* -------------------------------------------------------------------------- */

const CATALOG_TABS: Array<{ id: 'all' | CategoryId; label: string; emoji: string }> = [
  { id: 'all', label: 'Alle', emoji: '✨' },
  { id: 'produce', label: 'Obst & Gemüse', emoji: '🥬' },
  { id: 'dairy', label: 'Milch & Käse', emoji: '🧀' },
  { id: 'bakery', label: 'Backwaren', emoji: '🥖' },
  { id: 'meat', label: 'Fleisch & Fisch', emoji: '🥩' },
  { id: 'pantry', label: 'Vorrat', emoji: '🍝' },
  { id: 'canned', label: 'Gläser & Dosen', emoji: '🥫' },
  { id: 'frozen', label: 'Tiefkühl', emoji: '🧊' },
  { id: 'drinks', label: 'Getränke', emoji: '🥤' },
  { id: 'household', label: 'dm & Haus', emoji: '🧴' },
]

export function CatalogBrowserModal({
  openKeys,
  activeListLabel,
  onAddItem,
  onClose,
}: {
  openKeys: Set<string>
  activeListLabel: string
  onAddItem: (payload: {
    name: string
    amount?: number
    unit?: Unit
    category?: CategoryId
    store?: StoreType
    icon?: string
    sourceType?: 'staple' | 'manual'
  }) => void
  onClose: () => void
}) {
  const [activeCat, setActiveCat] = useState<'all' | CategoryId>('produce')
  const [query, setQuery] = useState('')

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    return GROCERY_CATALOG.filter((item) => {
      if (q) {
        return (
          item.name.toLowerCase().includes(q) ||
          Boolean(item.keywords?.some((kw) => kw.toLowerCase().includes(q)))
        )
      }
      if (activeCat === 'all') return true
      return item.category === activeCat
    }).slice(0, 72)
  }, [activeCat, query])

  return (
    <ModalSheet onClose={onClose} sheetClassName="modal-sheet-tall">
      <div className="modal-header">
        <div>
          <h2 className="modal-title">Katalog durchstöbern</h2>
          <p className="muted-note" style={{ margin: '2px 0 0', fontSize: '0.78rem' }}>
            Antippen setzt direkt auf „{activeListLabel}“
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
          <X size={18} />
        </button>
      </div>

      <div className="modal-body" style={{ gap: 12 }}>
        <div className="catalog-search-wrap">
          <Search size={15} color="var(--ink-muted)" />
          <input
            type="text"
            className="catalog-search-input"
            placeholder="Im Katalog filtern (z. B. Käse, Shampoo, Obst)…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 26, height: 26 }}
              onClick={() => setQuery('')}
              aria-label="Filter leeren"
            >
              <X size={14} />
            </button>
          )}
        </div>

        {!query && (
          <div className="aisle-jump-strip" role="tablist" aria-label="Katalog-Kategorien">
            {CATALOG_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeCat === tab.id}
                className={`aisle-jump-pill ${activeCat === tab.id ? 'active' : ''}`}
                onClick={() => setActiveCat(tab.id)}
              >
                <span>{tab.emoji}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        )}

        <div className="catalog-tile-grid">
          {visibleItems.map((item) => {
            const key = normalizeKey(item.name)
            const onList = openKeys.has(key)
            return (
              <button
                key={item.name}
                type="button"
                className={`bring-tile basic-board catalog-tile ${onList ? 'on-list' : ''}`}
                onClick={() =>
                  onAddItem({
                    name: item.name,
                    amount: item.defaultAmount ?? 1,
                    unit: item.defaultUnit ?? 'Stk',
                    category: item.category,
                    store: item.store ?? CATEGORIES[item.category].defaultStore,
                    icon: item.icon,
                    sourceType: 'staple',
                  })
                }
              >
                <span className="tile-emoji">
                  <ItemIcon name={item.name} fallback={item.icon} size={32} />
                </span>
                <span className="tile-name">{item.name}</span>
                <span className="tile-qty">{onList ? '✓ Auf Liste' : '+'}</span>
              </button>
            )
          })}
        </div>
      </div>
    </ModalSheet>
  )
}

/* -------------------------------------------------------------------------- */
/* 2. Digital Loyalty Cards Wallet + Interactive QR / Barcode Cropper         */
/* -------------------------------------------------------------------------- */

const CARD_PRESETS: Array<{ name: string; color: string; emoji: string }> = [
  { name: 'Kaufland Card', color: '#E10915', emoji: '🛒' },
  { name: 'REWE Bonus', color: '#CC071E', emoji: '🔴' },
  { name: 'PAYBACK', color: '#0046AA', emoji: '🔵' },
  { name: 'Lidl Plus', color: '#0050AA', emoji: '🟡' },
  { name: 'dm / PAYBACK', color: '#1F3A7D', emoji: '🧴' },
  { name: 'EDEKA App', color: '#005AA9', emoji: '💛' },
  { name: 'DeutschlandCard', color: '#E2001A', emoji: '💳' },
  { name: 'ROSSMANN', color: '#C50E29', emoji: '🧼' },
  { name: 'IKEA Family', color: '#0058A3', emoji: '🏠' },
  { name: 'Eigene Karte', color: '#2B7A54', emoji: '🏷️' },
]

function BarcodeSvg({
  value,
  compact = false,
  allowFormatToggle = false,
}: {
  value: string
  compact?: boolean
  allowFormatToggle?: boolean
}) {
  const [formatPref, setFormatPref] = useState<BarcodeFormatPreference>('auto')
  const supportsEan = useMemo(() => isValidEan13(value) || isValidEan8(value), [value])
  const encoded = useMemo(
    () => encodeLoyaltyBarcode(value, supportsEan ? formatPref : 'auto'),
    [value, formatPref, supportsEan]
  )
  if (!encoded) return null

  return (
    <div className="loyalty-barcode-wrap">
      <svg
        viewBox={`0 0 ${encoded.totalWidth} 72`}
        preserveAspectRatio="none"
        className={`loyalty-barcode-svg ${compact ? 'compact' : ''}`}
        role="img"
        aria-label={`${encoded.format} Barcode ${encoded.cleanValue}`}
      >
        <rect x={0} y={0} width={encoded.totalWidth} height={72} fill="#FFFFFF" />
        {encoded.bars.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={4}
            width={bar.width}
            height={bar.tall ? 64 : 58}
            fill="#111111"
          />
        ))}
      </svg>
      <div className="loyalty-barcode-format-row">
        <span className="loyalty-format-tag">{encoded.format}</span>
        {allowFormatToggle && supportsEan && (
          <button
            type="button"
            className="loyalty-format-switch"
            onClick={() =>
              setFormatPref((prev) => (prev === 'code128' ? 'auto' : 'code128'))
            }
          >
            {encoded.format === 'Code 128'
              ? `Wechseln zu ${isValidEan13(value) ? 'EAN-13' : 'EAN-8'}`
              : 'Wechseln zu Code 128'}
          </button>
        )}
      </div>
    </div>
  )
}

function LoyaltyPhotoCropper({
  sourceDataUrl,
  cancelLabel = 'Ohne Zuschnitt',
  onCancel,
  onApply,
}: {
  sourceDataUrl: string
  cancelLabel?: string
  onCancel: () => void
  onApply: (croppedDataUrl: string, detectedBarcodeDigits?: string) => void
}) {
  const [aspect, setAspect] = useState<'qr' | 'barcode'>('qr')
  const [zoom, setZoom] = useState(2.2)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [natSize, setNatSize] = useState({ w: 1, h: 1 })
  const [detectedBox, setDetectedBox] = useState<DetectedCodeBox | null>(null)
  const [saving, setSaving] = useState(false)
  const [boxInnerWidth, setBoxInnerWidth] = useState(() =>
    typeof window !== 'undefined' ? Math.max(200, Math.min(284, window.innerWidth - 76)) : 260
  )

  const boxRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{
    startX: number
    startY: number
    origPanX: number
    origPanY: number
    pinchDist?: number
    origZoom?: number
  } | null>(null)

  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    const updateWidth = () => {
      const avail = Math.floor(box.clientWidth - 28)
      if (avail >= 160) {
        setBoxInnerWidth(Math.min(284, avail))
      }
    }
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(updateWidth)
    ro.observe(box)
    return () => ro.disconnect()
  }, [])

  const qrSize = Math.min(240, boxInnerWidth)
  const barcodeW = Math.min(280, boxInnerWidth)
  const barcodeH = Math.max(108, Math.round(barcodeW * 0.45))

  const viewW = aspect === 'qr' ? qrSize : barcodeW
  const viewH = aspect === 'qr' ? qrSize : barcodeH

  const baseScale = Math.min(viewW / Math.max(1, natSize.w), viewH / Math.max(1, natSize.h))
  const dispW = natSize.w * baseScale * zoom
  const dispH = natSize.h * baseScale * zoom
  const imgLeft = (viewW - dispW) / 2 + pan.x
  const imgTop = (viewH - dispH) / 2 + pan.y

  // Prevent iOS Safari & Android Chrome from scrolling the modal while panning/pinching the crop box
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const blockScroll = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault()
    }
    el.addEventListener('touchmove', blockScroll, { passive: false })
    return () => {
      el.removeEventListener('touchmove', blockScroll)
    }
  }, [])

  const applyDetectedFraming = (box: DetectedCodeBox, nw: number, nh: number) => {
    const targetW = box.kind === 'qr' ? qrSize : barcodeW
    const targetH = box.kind === 'qr' ? qrSize : barcodeH
    const framing = computeAutoCropFraming({
      naturalWidth: nw,
      naturalHeight: nh,
      box,
      viewWidth: targetW,
      viewHeight: targetH,
      maxZoom: 8,
    })
    setAspect(framing.aspect)
    setZoom(framing.zoom)
    setPan({ x: framing.panX, y: framing.panY })
  }

  const clampPan = (nx: number, ny: number, z: number) => {
    const w = natSize.w * baseScale * z
    const h = natSize.h * baseScale * z
    const maxX = Math.max(40, w * 0.65)
    const maxY = Math.max(40, h * 0.65)
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny)),
    }
  }

  const updateZoom = (nextZoom: number) => {
    const clamped = Math.max(1, Math.min(8, Math.round(nextZoom * 20) / 20))
    const ratio = clamped / Math.max(1, zoom)
    setZoom(clamped)
    setPan((p) => clampPan(p.x * ratio, p.y * ratio, clamped))
  }

  const handleTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation()
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      )
      dragRef.current = {
        startX: (e.touches[0].clientX + e.touches[1].clientX) / 2,
        startY: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        origPanX: pan.x,
        origPanY: pan.y,
        pinchDist: dist,
        origZoom: zoom,
      }
      return
    }
    if (e.touches.length === 1) {
      dragRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      }
    }
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation()
    const drag = dragRef.current
    if (!drag) return
    if (e.touches.length === 2 && drag.pinchDist && drag.origZoom) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      )
      const nextZoom = Math.max(1, Math.min(8, drag.origZoom * (dist / drag.pinchDist)))
      const rounded = Math.round(nextZoom * 20) / 20
      const ratio = rounded / Math.max(1, drag.origZoom)
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2
      setZoom(rounded)
      setPan(
        clampPan(
          drag.origPanX * ratio + (midX - drag.startX),
          drag.origPanY * ratio + (midY - drag.startY),
          rounded
        )
      )
      return
    }
    if (e.touches.length === 1 && !drag.pinchDist) {
      const dx = e.touches[0].clientX - drag.startX
      const dy = e.touches[0].clientY - drag.startY
      setPan(clampPan(drag.origPanX + dx, drag.origPanY + dy, zoom))
    }
  }

  const handleTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation()
    // Re-anchor cleanly if one finger stays on screen after pinch-zoom (prevents sudden pan jump!)
    if (e.touches.length === 1) {
      dragRef.current = {
        startX: e.touches[0].clientX,
        startY: e.touches[0].clientY,
        origPanX: pan.x,
        origPanY: pan.y,
      }
    } else {
      dragRef.current = null
    }
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    const drag = dragRef.current
    if (!drag || e.buttons !== 1) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    setPan(clampPan(drag.origPanX + dx, drag.origPanY + dy, zoom))
  }

  const handleEnd = () => {
    dragRef.current = null
  }

  const handleSaveCrop = async () => {
    setSaving(true)
    try {
      const outWidth = aspect === 'qr' ? 720 : 880
      const outHeight = aspect === 'qr' ? 720 : 396
      const cropped = await cropImageDataUrl(sourceDataUrl, {
        viewWidth: viewW,
        viewHeight: viewH,
        zoom,
        panX: pan.x,
        panY: pan.y,
        outWidth,
        outHeight,
        quality: 0.94,
        quietZoneRatio: 0.06,
      })
      const barcodeDigits =
        detectedBox?.kind === 'barcode' &&
        detectedBox.rawValue &&
        /^[A-Za-z0-9\s-]{5,32}$/.test(detectedBox.rawValue)
          ? detectedBox.rawValue
          : undefined
      onApply(cropped, barcodeDigits)
    } catch {
      onApply(sourceDataUrl)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="modal-body" style={{ gap: 12 }}>
        <div ref={boxRef} className="loyalty-cropper-box" data-no-sheet-drag="true">
          <div className="loyalty-cropper-head">
            <span style={{ fontWeight: 700, fontSize: '0.84rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Crop size={15} color="var(--terracotta)" />
              Format
            </span>
            <div className="segment-group" style={{ width: 'auto' }}>
              <button
                type="button"
                className={`segment-btn ${aspect === 'qr' ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={() => {
                  setAspect('qr')
                  setPan({ x: 0, y: 0 })
                }}
              >
                QR (1:1)
              </button>
              <button
                type="button"
                className={`segment-btn ${aspect === 'barcode' ? 'active' : ''}`}
                style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                onClick={() => {
                  setAspect('barcode')
                  setPan({ x: 0, y: 0 })
                }}
              >
                Barcode
              </button>
            </div>
          </div>

          {detectedBox ? (
            <div className="loyalty-autodetect-pill">
              <Sparkles size={13} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>
                {detectedBox.kind === 'qr' ? 'QR-Code' : 'Barcode'} erkannt
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                onClick={() => applyDetectedFraming(detectedBox, natSize.w, natSize.h)}
              >
                Zentrieren
              </button>
            </div>
          ) : (
            <p className="muted-note" style={{ margin: 0, fontSize: '0.76rem' }}>
              Code mit dem Finger in die Mitte ziehen und passend heranzoomen.
            </p>
          )}

          <div
            ref={viewportRef}
            className="loyalty-crop-viewport"
            data-no-sheet-drag="true"
            style={{ width: viewW, height: viewH }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleEnd}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleEnd}
            onMouseLeave={handleEnd}
          >
            <img
              src={sourceDataUrl}
              alt="Ausschnitt wählen"
              draggable={false}
              onLoad={(e) => {
                const img = e.currentTarget
                const nw = img.naturalWidth || 1
                const nh = img.naturalHeight || 1
                setNatSize({ w: nw, h: nh })
                // Smart initial zoom fallback before auto-detection finishes
                const ratio = nh / nw
                setZoom(ratio > 1.5 ? 2.8 : 1.4)
                setPan({ x: 0, y: 0 })
                void detectCodeInImageDataUrl(sourceDataUrl).then((box) => {
                  if (!box) return
                  setDetectedBox(box)
                  applyDetectedFraming(box, nw, nh)
                })
              }}
              style={{
                position: 'absolute',
                left: imgLeft,
                top: imgTop,
                width: dispW,
                height: dispH,
                maxWidth: 'none',
                userSelect: 'none',
                pointerEvents: 'none',
              }}
            />
            <div className="loyalty-crop-guide" aria-hidden="true" />
          </div>

          <div className="loyalty-crop-zoom-row" data-no-sheet-drag="true">
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ width: 32, height: 32, flexShrink: 0 }}
              aria-label="Herauszoomen"
              onClick={() => updateZoom(zoom - 0.4)}
            >
              <Minus size={14} />
            </button>
            <ZoomIn size={15} color="var(--ink-muted)" style={{ flexShrink: 0 }} />
            <input
              type="range"
              min={1}
              max={8}
              step={0.05}
              value={zoom}
              aria-label="Zoom-Faktor"
              className="loyalty-crop-slider"
              onChange={(e) => updateZoom(Number(e.target.value))}
            />
            <span className="loyalty-crop-zoom-val">{zoom.toFixed(1)}×</span>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ width: 32, height: 32, flexShrink: 0 }}
              aria-label="Hineinzoomen"
              onClick={() => updateZoom(zoom + 0.4)}
            >
              <Plus size={14} />
            </button>
          </div>
        </div>
      </div>

      <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button
          type="button"
          className="btn btn-sage btn-sm"
          disabled={saving}
          onClick={handleSaveCrop}
        >
          <Check size={14} />
          {saving ? 'Speichere…' : 'Ausschnitt übernehmen'}
        </button>
      </div>
    </>
  )
}

export function LoyaltyWalletModal({
  cards,
  activeSupermarket,
  householdCode,
  onSaveCard,
  onDeleteCard,
  onClose,
}: {
  cards: LoyaltyCard[]
  activeSupermarket?: SupermarketId
  householdCode?: string
  onSaveCard: (card: LoyaltyCard) => void
  onDeleteCard: (id: string) => void
  onClose: () => void
}) {
  const [activeCard, setActiveCard] = useState<LoyaltyCard | null>(null)
  const [editingCardId, setEditingCardId] = useState<string | null>(null)
  const [quickCropMode, setQuickCropMode] = useState(false)
  const [formOpen, setFormOpen] = useState(cards.length === 0)
  const [savingCard, setSavingCard] = useState(false)
  const [name, setName] = useState(CARD_PRESETS[0].name)
  const [cardNumber, setCardNumber] = useState('')
  const [color, setColor] = useState(CARD_PRESETS[0].color)
  const [emoji, setEmoji] = useState(CARD_PRESETS[0].emoji)
  const [photo, setPhoto] = useState<string | undefined>(undefined)
  const [cropSource, setCropSource] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const photoCameraRef = useRef<HTMLInputElement | null>(null)
  const photoGalleryRef = useRef<HTMLInputElement | null>(null)

  const sortedCards = useMemo(
    () => sortLoyaltyCardsForSupermarket(cards, activeSupermarket),
    [cards, activeSupermarket]
  )

  const openNewForm = () => {
    setActiveCard(null)
    setEditingCardId(null)
    setQuickCropMode(false)
    setName(CARD_PRESETS[0].name)
    setCardNumber('')
    setColor(CARD_PRESETS[0].color)
    setEmoji(CARD_PRESETS[0].emoji)
    setPhoto(undefined)
    setCropSource(null)
    setNote('')
    setFormOpen(true)
  }

  const openEditForm = (card: LoyaltyCard, startCrop = false) => {
    setActiveCard(null)
    setEditingCardId(card.id)
    setQuickCropMode(Boolean(startCrop && card.photo))
    setName(card.name)
    setCardNumber(card.cardNumber ?? '')
    setColor(card.color)
    setEmoji(card.emoji)
    setPhoto(card.photo)
    setCropSource(startCrop && card.photo ? card.photo : null)
    setNote(card.note ?? '')
    setFormOpen(true)
  }

  // Keep phone screen awake while showing a barcode/QR at the checkout register,
  // re-acquiring automatically if the screen is unlocked again.
  useEffect(() => {
    if (!activeCard || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const acquire = () => {
      if (cancelled || document.visibilityState === 'hidden') return
      navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) void lock.release()
          else sentinel = lock
        })
        .catch(() => {
          // ignore
        })
    }

    acquire()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      if (sentinel) void sentinel.release()
    }
  }, [activeCard])

  const handleCardPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      // Load at high resolution first so zooming into a small QR code on a phone screenshot stays crisp
      const hiRes = await compressImageFile(file, 1600, 0.92)
      setCropSource(hiRes)
    } catch {
      // ignore
    }
  }

  const buildCurrentCard = (override?: { photo?: string; cardNumber?: string }): LoyaltyCard | null => {
    const cleanName = name.trim()
    const nextPhoto = override && 'photo' in override ? override.photo : photo
    const nextNumber = (override && 'cardNumber' in override ? override.cardNumber : cardNumber)?.trim() || undefined
    if (!cleanName || (!nextNumber && !nextPhoto)) return null
    return {
      id: editingCardId ?? createId('card'),
      name: cleanName,
      cardNumber: nextNumber,
      color,
      emoji,
      photo: nextPhoto,
      note: note.trim() || undefined,
      updatedAt: new Date().toISOString(),
    }
  }

  const maybeUploadCardPhoto = async (rawPhoto?: string): Promise<string | undefined> => {
    if (!rawPhoto) return undefined
    if (!rawPhoto.startsWith('data:')) return rawPhoto
    return uploadHouseholdPhotoIfPossible(rawPhoto, householdCode, 'card')
  }

  const handleSubmitCard = async (e: React.FormEvent) => {
    e.preventDefault()
    if (savingCard) return
    const draft = buildCurrentCard()
    if (!draft) return
    setSavingCard(true)
    try {
      const uploadedPhoto = await maybeUploadCardPhoto(draft.photo)
      const saved: LoyaltyCard = { ...draft, photo: uploadedPhoto }
      onSaveCard(saved)
      setEditingCardId(null)
      setQuickCropMode(false)
      setCropSource(null)
      setFormOpen(false)
      setActiveCard(saved)
    } finally {
      setSavingCard(false)
    }
  }

  const handleApplyCrop = async (cropped: string, detectedBarcodeDigits?: string) => {
    const nextNumber = detectedBarcodeDigits && !cardNumber.trim() ? detectedBarcodeDigits : cardNumber
    setPhoto(cropped)
    if (detectedBarcodeDigits && !cardNumber.trim()) {
      setCardNumber(detectedBarcodeDigits)
    }
    setCropSource(null)

    // When editing or quick-cropping an existing card, persist the cropped image immediately!
    if (editingCardId) {
      const uploadedPhoto = await maybeUploadCardPhoto(cropped)
      setPhoto(uploadedPhoto)
      const updated = buildCurrentCard({ photo: uploadedPhoto, cardNumber: nextNumber })
      if (updated) {
        onSaveCard(updated)
        if (quickCropMode) {
          setQuickCropMode(false)
          setEditingCardId(null)
          setFormOpen(false)
          setActiveCard(updated)
        }
      }
    }
  }

  const handleCancelCrop = () => {
    if (quickCropMode && editingCardId) {
      const existing = cards.find((c) => c.id === editingCardId) ?? null
      setQuickCropMode(false)
      setEditingCardId(null)
      setCropSource(null)
      setFormOpen(false)
      setActiveCard(existing)
      return
    }
    // Keep uploaded uncropped photo if cropping a newly picked screenshot; leave existing photo untouched otherwise
    if (cropSource && cropSource !== photo) {
      setPhoto(cropSource)
    }
    setCropSource(null)
  }

  const isCropping = Boolean(formOpen && cropSource)
  const hasSubView = Boolean(isCropping || activeCard || (formOpen && cards.length > 0))

  const handleStepBack = () => {
    if (isCropping) {
      handleCancelCrop()
    } else if (activeCard) {
      setActiveCard(null)
    } else if (formOpen && cards.length > 0) {
      setEditingCardId(null)
      setQuickCropMode(false)
      setFormOpen(false)
    } else {
      onClose()
    }
  }

  useEscapeClose(handleStepBack, hasSubView)
  useOverlayBackGuard(hasSubView, handleStepBack)

  return (
    <ModalSheet onClose={hasSubView ? handleStepBack : onClose}>
      <div className="modal-header">
        <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CreditCard size={19} color="var(--terracotta)" style={{ flexShrink: 0 }} />
          <span>
            {isCropping
              ? 'Ausschnitt wählen'
              : formOpen
                ? editingCardId
                  ? 'Karte bearbeiten'
                  : 'Neue Kundenkarte'
                : `Kundenkarten (${cards.length})`}
          </span>
        </h2>
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          {!formOpen && !activeCard && (
            <button type="button" className="btn btn-primary btn-sm" onClick={openNewForm}>
              <Plus size={14} /> Neu
            </button>
          )}
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>
      </div>

      {activeCard ? (
        <>
          <div className="modal-body" style={{ gap: 14 }}>
            <div className="loyalty-register-view">
              <div className="loyalty-register-banner" style={{ background: activeCard.color }}>
                <span style={{ fontSize: '1.3rem' }}>{activeCard.emoji}</span>
                <strong>{activeCard.name}</strong>
                <span className="loyalty-wake-hint">
                  <Sun size={12} /> Kasse bereit
                </span>
              </div>

              <div className="loyalty-barcode-surface">
                {activeCard.photo && (
                  <img
                    src={activeCard.photo}
                    alt={`${activeCard.name} Code`}
                    className="loyalty-photo-code"
                  />
                )}
                {activeCard.cardNumber && (
                  <>
                    <BarcodeSvg value={activeCard.cardNumber} allowFormatToggle />
                    <div className="loyalty-card-digits">
                      {formatCardNumberGroups(activeCard.cardNumber)}
                    </div>
                  </>
                )}
                {activeCard.note && (
                  <p className="muted-note" style={{ margin: '4px 0 0', textAlign: 'center' }}>
                    {activeCard.note}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setActiveCard(null)}
            >
              Alle Karten
            </button>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => openEditForm(activeCard)}
              >
                <Pencil size={13} /> Bearbeiten
              </button>
              {activeCard.photo && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => openEditForm(activeCard, true)}
                >
                  <Crop size={13} /> Zuschnitt
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ color: 'var(--terracotta)', width: 34, height: 34 }}
                aria-label="Karte löschen"
                title="Karte löschen"
                onClick={() => {
                  onDeleteCard(activeCard.id)
                  setActiveCard(null)
                }}
              >
                <Trash2 size={15} />
              </button>
            </div>
          </div>
        </>
      ) : isCropping && cropSource ? (
        <LoyaltyPhotoCropper
          sourceDataUrl={cropSource}
          cancelLabel={quickCropMode || cropSource === photo ? 'Abbrechen' : 'Ohne Zuschnitt'}
          onCancel={handleCancelCrop}
          onApply={(cropped, detectedDigits) => {
            void handleApplyCrop(cropped, detectedDigits)
          }}
        />
      ) : formOpen ? (
        <>
          <div className="modal-body" style={{ gap: 14 }}>
            <form
              id="loyalty-card-form"
              onSubmit={(e) => {
                void handleSubmitCard(e)
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="form-field">
                <span className="form-label">Anbieter wählen</span>
                <div className="chip-row" style={{ marginBottom: 0 }}>
                  {CARD_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      className={`chip ${name === preset.name ? 'active' : ''}`}
                      onClick={() => {
                        setName(preset.name)
                        setColor(preset.color)
                        setEmoji(preset.emoji)
                      }}
                    >
                      <span>{preset.emoji}</span>
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <label className="form-field">
                <span className="form-label">Kartenname *</span>
                <input
                  type="text"
                  className="text-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="z. B. Kaufland Card, REWE Bonus, PAYBACK…"
                />
              </label>

              <label className="form-field">
                <span className="form-label">Kartennummer (Barcode wird automatisch erzeugt)</span>
                <input
                  type="text"
                  className="text-input"
                  autoComplete="off"
                  spellCheck={false}
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="z. B. 2401 2345 6789 0123 oder EAN-13"
                />
              </label>
              {cardNumber.replace(/\s+/g, '').length >= 4 && (
                <div className="loyalty-preview-wrap loyalty-barcode-preview">
                  <BarcodeSvg value={cardNumber} compact />
                </div>
              )}

              <div className="form-field">
                <span className="form-label">QR-Code oder Barcode-Screenshot</span>
                <input
                  ref={photoCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  style={{ display: 'none' }}
                  onChange={handleCardPhoto}
                />
                <input
                  ref={photoGalleryRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={handleCardPhoto}
                />
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => photoGalleryRef.current?.click()}
                  >
                    <ImageIcon size={14} /> {photo ? 'Neuer Screenshot' : 'Screenshot wählen'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => photoCameraRef.current?.click()}
                  >
                    <Camera size={14} /> Abfotografieren
                  </button>
                  {photo && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setCropSource(photo)}
                      >
                        <Crop size={14} /> Zuschneiden
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        style={{ color: 'var(--terracotta)', width: 32, height: 32 }}
                        aria-label="Bild entfernen"
                        title="Bild entfernen"
                        onClick={() => setPhoto(undefined)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
                {photo && (
                  <div className="loyalty-preview-wrap">
                    <img
                      src={photo}
                      alt="Kartenvorschau"
                      className="loyalty-preview-img"
                    />
                  </div>
                )}
              </div>

              <label className="form-field">
                <span className="form-label">Notiz (optional)</span>
                <input
                  type="text"
                  className="text-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="z. B. Familienkonto"
                />
              </label>
            </form>
          </div>

          <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
            <div>
              {editingCardId && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  style={{ color: 'var(--terracotta)' }}
                  aria-label="Karte löschen"
                  title="Karte löschen"
                  onClick={() => {
                    onDeleteCard(editingCardId)
                    setEditingCardId(null)
                    setQuickCropMode(false)
                    setFormOpen(false)
                  }}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {cards.length > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setEditingCardId(null)
                    setQuickCropMode(false)
                    setFormOpen(false)
                  }}
                >
                  Abbrechen
                </button>
              )}
              <button
                type="submit"
                form="loyalty-card-form"
                className="btn btn-primary btn-sm"
                disabled={savingCard || !name.trim() || (!cardNumber.trim() && !photo)}
              >
                <Check size={14} /> {savingCard ? 'Speichere…' : 'Speichern'}
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="modal-body" style={{ gap: 14 }}>
          <div className="loyalty-cards-grid">
            {sortedCards.map((card) => {
              const isMatch = scoreLoyaltyCardForSupermarket(card.name, activeSupermarket) > 0
              return (
                <div
                  key={card.id}
                  role="button"
                  tabIndex={0}
                  className="loyalty-card-tile"
                  style={{ background: card.color }}
                  onClick={() => setActiveCard(card)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      setActiveCard(card)
                    }
                  }}
                >
                  {isMatch && (
                    <span
                      style={{
                        position: 'absolute',
                        top: 7,
                        left: 7,
                        padding: '2px 6px',
                        borderRadius: 999,
                        background: 'rgba(255, 255, 255, 0.92)',
                        color: '#1f2321',
                        fontSize: '0.64rem',
                        fontWeight: 800,
                        letterSpacing: '0.02em',
                      }}
                    >
                      Passend
                    </span>
                  )}
                  <button
                    type="button"
                    className="loyalty-card-edit-btn"
                    aria-label={`${card.name} bearbeiten`}
                    title="Karte bearbeiten oder QR-Code zuschneiden"
                    onClick={(e) => {
                      e.stopPropagation()
                      openEditForm(card)
                    }}
                  >
                    <Pencil size={12} />
                  </button>
                  <span className="loyalty-card-emoji">{card.emoji}</span>
                  <span className="loyalty-card-name">{card.name}</span>
                  <span className="loyalty-card-sub">
                    {card.cardNumber
                      ? `••• ${card.cardNumber.replace(/\s+/g, '').slice(-4)}`
                      : 'QR / Bild'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </ModalSheet>
  )
}

/* -------------------------------------------------------------------------- */
/* 3. Bring!-Style 1-Tap Family Quick Messages (Familien-Ping)                */
/* -------------------------------------------------------------------------- */

const QUICK_PING_PRESETS = [
  { emoji: '🛒', text: 'Ich gehe gleich einkaufen — letzte Chance noch was draufzusetzen!' },
  { emoji: '🏬', text: 'Bin gerade im Laden — brauchst du noch spontan etwas?' },
  { emoji: '🔥', text: 'Kann jemand heute noch die dringenden Sachen mitbringen?' },
  { emoji: '✅', text: 'Einkauf erledigt — bin auf dem Rückweg!' },
]

export function HouseholdPingModal({
  currentMemberName,
  openCount,
  isShoppingActive = false,
  onStartShopping,
  onSendPing,
  onClose,
}: {
  currentMemberName: string
  openCount: number
  isShoppingActive?: boolean
  onStartShopping?: () => void
  onSendPing: (message: string) => void
  onClose: () => void
}) {
  const [customText, setCustomText] = useState('')

  const handleSend = (msg: string) => {
    const clean = msg.trim()
    if (!clean) return
    onSendPing(clean)
    onClose()
  }

  const handleExternalShare = async () => {
    const msg =
      customText.trim() ||
      `🛒 ${currentMemberName} geht einkaufen (${openCount} Artikel offen). Braucht noch jemand etwas?`
    await shareTextOrCopy('Speisekorb Nachricht', msg)
    onClose()
  }

  return (
    <ModalSheet onClose={onClose}>
      <div className="modal-header">
        <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Bell size={18} color="var(--terracotta)" />
          <span>Familie benachrichtigen</span>
        </h2>
        <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
          <X size={18} />
        </button>
      </div>

      <div className="modal-body" style={{ gap: 10 }}>
        <p className="muted-note" style={{ margin: 0 }}>
          {getPushDiagnostics().vapidConfigured
            ? 'Sendet direkt eine Push-Nachricht an alle verbundenen Handys im Haushalt.'
            : 'Erscheint sofort live in der App auf allen verbundenen Handys.'}
        </p>

        {!isShoppingActive && onStartShopping && (
          <button
            type="button"
            id="btn-going-shopping"
            className="ping-preset-btn ping-preset-primary"
            onClick={() => {
              onStartShopping()
              onClose()
            }}
          >
            <span style={{ fontSize: '1.2rem' }}>🛒</span>
            <span style={{ flex: 1, textAlign: 'left' }}>
              <span style={{ display: 'block', fontWeight: 800 }}>Ich gehe jetzt einkaufen</span>
              <span style={{ display: 'block', fontSize: '0.75rem', opacity: 0.85, fontWeight: 500 }}>
                Familie anpingen &amp; Laden-Modus starten
              </span>
            </span>
            <Send size={15} />
          </button>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {QUICK_PING_PRESETS.map((preset) => (
            <button
              key={preset.text}
              type="button"
              className="ping-preset-btn"
              onClick={() => handleSend(`${preset.emoji} ${preset.text}`)}
            >
              <span style={{ fontSize: '1.15rem' }}>{preset.emoji}</span>
              <span style={{ flex: 1, textAlign: 'left' }}>{preset.text}</span>
              <Send size={14} color="var(--terracotta)" />
            </button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            handleSend(customText)
          }}
          style={{ display: 'flex', gap: 6, marginTop: 4 }}
        >
          <input
            type="text"
            className="text-input"
            placeholder="Eigene kurze Nachricht…"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!customText.trim()}>
            <Send size={14} /> Senden
          </button>
        </form>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={handleExternalShare}
        >
          <Share2 size={14} /> Per WhatsApp / Teilen senden
        </button>
      </div>
    </ModalSheet>
  )
}

/* -------------------------------------------------------------------------- */
/* 4. Custom Extra Shopping Lists Modal (Baumarkt, Urlaub, Party, IKEA…)      */
/* -------------------------------------------------------------------------- */

const LIST_EMOJIS = ['🔧', '🎉', '🏖️', '🧴', '🏠', '🎁', '🐾', '💊', '🏕️', '🎒']

export function CustomListModal({
  editingList,
  onSave,
  onDelete,
  onClose,
}: {
  editingList: CustomShoppingList | null
  onSave: (list: CustomShoppingList) => void
  onDelete?: (id: string) => void
  onClose: () => void
}) {
  const [name, setName] = useState(editingList?.name ?? '')
  const [emoji, setEmoji] = useState(editingList?.emoji ?? '🔧')

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (!clean) return
    onSave({
      id: editingList?.id ?? createId('list'),
      name: clean,
      emoji,
      updatedAt: new Date().toISOString(),
    })
    onClose()
  }

  return (
    <ModalSheet onClose={onClose}>
      <div className="modal-header">
        <h2 className="modal-title">
          {editingList ? 'Liste bearbeiten' : 'Neue eigene Liste'}
        </h2>
        <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
          <X size={18} />
        </button>
      </div>
      <form className="modal-body" onSubmit={handleSubmit}>
        <div className="form-field">
          <span className="form-label">Icon</span>
          <div className="chip-row">
            {LIST_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                className={`chip ${emoji === em ? 'active' : ''}`}
                onClick={() => setEmoji(em)}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
        <label className="form-field">
          <span className="form-label">Listenname *</span>
          <input
            type="text"
            className="text-input"
            placeholder="z. B. Baumarkt, dm, Grillparty, Urlaub…"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>
        <div className="modal-footer" style={{ padding: 0, border: 'none', justifyContent: 'space-between' }}>
          {editingList && onDelete ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ color: 'var(--terracotta)' }}
              onClick={() => {
                onDelete(editingList.id)
                onClose()
              }}
            >
              <Trash2 size={14} /> Liste löschen
            </button>
          ) : (
            <span />
          )}
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
            <Check size={15} /> Speichern
          </button>
        </div>
      </form>
    </ModalSheet>
  )
}

/* -------------------------------------------------------------------------- */
/* 5. Fullscreen Product Photo Preview Modal (against wrong purchases!)       */
/* -------------------------------------------------------------------------- */

export function ItemPhotoPreviewModal({
  item,
  onClose,
}: {
  item: ShoppingItem
  onClose: () => void
}) {
  if (!item.photo) return null
  return (
    <ModalSheet onClose={onClose}>
      <div className="modal-header">
        <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ItemIcon name={item.name} fallback={item.icon} size={24} />
          <span>{item.name}</span>
        </h2>
        <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
          <X size={18} />
        </button>
      </div>
      <div className="modal-body" style={{ alignItems: 'center' }}>
        <img src={item.photo} alt={item.name} className="item-photo-lightbox" />
        {item.specification && (
          <p className="muted-note" style={{ margin: 0, fontWeight: 600 }}>
            {item.specification}
          </p>
        )}
      </div>
    </ModalSheet>
  )
}

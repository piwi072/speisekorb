import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Camera,
  Check,
  CreditCard,
  Image as ImageIcon,
  Plus,
  Search,
  Send,
  Share2,
  Sun,
  Trash2,
  X,
} from 'lucide-react'
import { CATEGORIES, GROCERY_CATALOG } from '../data/catalog'
import type {
  CategoryId,
  CustomShoppingList,
  LoyaltyCard,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'
import { encodeCode128Bars, formatCardNumberGroups } from '../utils/barcode'
import { createId } from '../utils/id'
import { compressImageFile } from '../utils/image'
import { normalizeKey } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { ItemIcon } from './ItemIcon'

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
  { id: 'household', label: 'Drogerie & Haus', emoji: '🧴' },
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet modal-sheet-tall" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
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
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* 2. Digital Loyalty Cards Wallet (Kundenkarten mit Code-128 & Foto-Scan)    */
/* -------------------------------------------------------------------------- */

const CARD_PRESETS: Array<{ name: string; color: string; emoji: string }> = [
  { name: 'REWE Bonus', color: '#CC071E', emoji: '🔴' },
  { name: 'PAYBACK', color: '#0046AA', emoji: '🔵' },
  { name: 'Lidl Plus', color: '#0050AA', emoji: '🟡' },
  { name: 'dm / PAYBACK', color: '#1F3A7D', emoji: '🧴' },
  { name: 'DeutschlandCard', color: '#E2001A', emoji: '💳' },
  { name: 'EDEKA App', color: '#005AA9', emoji: '💛' },
  { name: 'ROSSMANN', color: '#C50E29', emoji: '🧼' },
  { name: 'IKEA Family', color: '#0058A3', emoji: '🏠' },
  { name: 'Eigene Karte', color: '#2B7A54', emoji: '🏷️' },
]

function BarcodeSvg({ value }: { value: string }) {
  const encoded = useMemo(() => encodeCode128Bars(value), [value])
  if (!encoded) return null

  return (
    <svg
      viewBox={`0 0 ${encoded.totalWidth} 64`}
      preserveAspectRatio="none"
      className="loyalty-barcode-svg"
      role="img"
      aria-label={`Barcode ${encoded.cleanValue}`}
    >
      <rect x={0} y={0} width={encoded.totalWidth} height={64} fill="#FFFFFF" />
      {encoded.bars.map((bar, idx) => (
        <rect key={idx} x={bar.x} y={4} width={bar.width} height={56} fill="#111111" />
      ))}
    </svg>
  )
}

export function LoyaltyWalletModal({
  cards,
  onSaveCard,
  onDeleteCard,
  onClose,
}: {
  cards: LoyaltyCard[]
  onSaveCard: (card: LoyaltyCard) => void
  onDeleteCard: (id: string) => void
  onClose: () => void
}) {
  const [activeCard, setActiveCard] = useState<LoyaltyCard | null>(null)
  const [adding, setAdding] = useState(cards.length === 0)
  const [name, setName] = useState(CARD_PRESETS[0].name)
  const [cardNumber, setCardNumber] = useState('')
  const [color, setColor] = useState(CARD_PRESETS[0].color)
  const [emoji, setEmoji] = useState(CARD_PRESETS[0].emoji)
  const [photo, setPhoto] = useState<string | undefined>(undefined)
  const [note, setNote] = useState('')

  const photoCameraRef = useRef<HTMLInputElement | null>(null)
  const photoGalleryRef = useRef<HTMLInputElement | null>(null)

  // Keep phone screen awake while showing a barcode at the checkout register
  useEffect(() => {
    if (!activeCard || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false
    navigator.wakeLock
      .request('screen')
      .then((lock) => {
        if (cancelled) void lock.release()
        else sentinel = lock
      })
      .catch(() => {
        // ignore
      })
    return () => {
      cancelled = true
      if (sentinel) void sentinel.release()
    }
  }, [activeCard])

  const handleCardPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const compressed = await compressImageFile(file, 720, 0.8)
      setPhoto(compressed)
    } catch {
      // ignore
    }
  }

  const handleSubmitCard = (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName || (!cardNumber.trim() && !photo)) return
    const saved: LoyaltyCard = {
      id: createId('card'),
      name: cleanName,
      cardNumber: cardNumber.trim() || undefined,
      color,
      emoji,
      photo,
      note: note.trim() || undefined,
      updatedAt: new Date().toISOString(),
    }
    onSaveCard(saved)
    setCardNumber('')
    setPhoto(undefined)
    setNote('')
    setAdding(false)
    setActiveCard(saved)
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CreditCard size={19} color="var(--terracotta)" />
            <span>Kundenkarten ({cards.length})</span>
          </h2>
          <div style={{ display: 'flex', gap: 6 }}>
            {!adding && !activeCard && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setAdding(true)}
              >
                <Plus size={14} /> Neue Karte
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ gap: 14 }}>
          {activeCard ? (
            <div className="loyalty-register-view">
              <div
                className="loyalty-register-banner"
                style={{ background: activeCard.color }}
              >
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
                    <BarcodeSvg value={activeCard.cardNumber} />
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

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveCard(null)}
                >
                  Alle Karten
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--terracotta)' }}
                  onClick={() => {
                    onDeleteCard(activeCard.id)
                    setActiveCard(null)
                  }}
                >
                  <Trash2 size={14} /> Entfernen
                </button>
              </div>
            </div>
          ) : adding ? (
            <form onSubmit={handleSubmitCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-field">
                <span className="form-label">Anbieter wählen</span>
                <div className="chip-row">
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
                  placeholder="z. B. REWE Bonus, PAYBACK…"
                />
              </label>

              <label className="form-field">
                <span className="form-label">Kartennummer (wird automatisch als Barcode angezeigt)</span>
                <input
                  type="text"
                  className="text-input"
                  inputMode="numeric"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  placeholder="z. B. 2401 2345 6789 0123"
                />
              </label>

              <div className="form-field">
                <span className="form-label">Oder QR-/Barcode-Screenshot speichern (optional)</span>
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
                    onClick={() => photoCameraRef.current?.click()}
                  >
                    <Camera size={14} /> Abfotografieren
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => photoGalleryRef.current?.click()}
                  >
                    <ImageIcon size={14} /> Screenshot wählen
                  </button>
                  {photo && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setPhoto(undefined)}
                    >
                      Bild entfernen
                    </button>
                  )}
                </div>
                {photo && (
                  <img
                    src={photo}
                    alt="Kartenvorschau"
                    style={{ maxHeight: 110, borderRadius: 10, objectFit: 'contain', marginTop: 6 }}
                  />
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

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                {cards.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setAdding(false)}
                  >
                    Abbrechen
                  </button>
                )}
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!name.trim() || (!cardNumber.trim() && !photo)}
                >
                  <Check size={14} /> Karte speichern
                </button>
              </div>
            </form>
          ) : (
            <div className="loyalty-cards-grid">
              {cards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  className="loyalty-card-tile"
                  style={{ background: card.color }}
                  onClick={() => setActiveCard(card)}
                >
                  <span className="loyalty-card-emoji">{card.emoji}</span>
                  <span className="loyalty-card-name">{card.name}</span>
                  <span className="loyalty-card-sub">
                    {card.cardNumber
                      ? `••• ${card.cardNumber.replace(/\s+/g, '').slice(-4)}`
                      : 'QR / Bild'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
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
  onSendPing,
  onClose,
}: {
  currentMemberName: string
  openCount: number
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bell size={18} color="var(--terracotta)" />
            <span>Familie kurz anpingen</span>
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 10 }}>
          <p className="muted-note" style={{ margin: 0 }}>
            Sendet direkt eine Live-Nachricht + Push-Mitteilung an alle verbundenen Handys im
            Haushalt.
          </p>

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
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={!customText.trim()}
            >
              <Send size={14} /> Senden
            </button>
          </form>

          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ alignSelf: 'flex-start' }}
            onClick={handleExternalShare}
          >
            <Share2 size={14} /> Zusätzlich per WhatsApp / Teilen senden
          </button>
        </div>
      </div>
    </div>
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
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
      </div>
    </div>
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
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
      </div>
    </div>
  )
}

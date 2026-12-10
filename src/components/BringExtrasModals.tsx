import { useMemo, useState } from 'react'
import {
  Bell,
  Check,
  Search,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react'
import { CATEGORIES, GROCERY_CATALOG } from '../data/catalog'
import type {
  CategoryId,
  CustomShoppingList,
  ShoppingItem,
  StoreType,
  Unit,
} from '../types'
import { createId } from '../utils/id'
import { normalizeKey } from '../utils/ingredients'
import { getPushDiagnostics, shareTextOrCopy } from '../utils/notifications'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

export { LoyaltyWalletModal } from './LoyaltyWalletModal'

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

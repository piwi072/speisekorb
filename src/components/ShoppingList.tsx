import { useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import {
  CATEGORIES,
  GROCERY_CATALOG,
  STORE_LABELS,
  SUPERMARKETS,
  WEEKLY_BASICS_BOARD,
} from '../data/catalog'
import type {
  ActiveShopper,
  BasicCollection,
  CategoryId,
  PantryInventory,
  PurchaseRecord,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { formatAmount, inferItemMeta, normalizeKey } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { formatPerWeek, getSmartRestockSuggestions } from '../utils/tracker'

interface ShoppingListProps {
  items: ShoppingItem[]
  supermarket: SupermarketId
  basicCollections: BasicCollection[]
  purchaseHistory: PurchaseRecord[]
  pantry: PantryInventory
  activeShopper: ActiveShopper | null
  currentMemberName: string
  onChangeSupermarket: (store: SupermarketId) => void
  onToggleItem: (itemId: string) => void
  onAddManualItem: (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
    store?: StoreType
    sourceType?: 'staple' | 'manual'
  }) => void
  onUpdateItem: (itemId: string, patch: Partial<ShoppingItem>) => void
  onDeleteItem: (itemId: string) => void
  onAddEntireCollection: (collectionId: string) => void
  onSaveCustomCollection: (col: BasicCollection) => void
  onCompleteShopping: (actualSpend?: number) => void
  onToggleShoppingNow: () => void
  onNotifyToast: (msg: string) => void
}

const UNITS: Unit[] = ['Stk', 'Pack.', 'Becher', 'Dose', 'g', 'kg', 'ml', 'l', 'Bund']

export function ShoppingList({
  items,
  supermarket,
  basicCollections,
  purchaseHistory,
  pantry,
  activeShopper,
  currentMemberName,
  onChangeSupermarket,
  onToggleItem,
  onAddManualItem,
  onUpdateItem,
  onDeleteItem,
  onAddEntireCollection,
  onSaveCustomCollection,
  onCompleteShopping,
  onToggleShoppingNow,
  onNotifyToast,
}: ShoppingListProps) {
  const [quickInput, setQuickInput] = useState('')
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>('tiles')
  const [storeFilter, setStoreFilter] = useState<'all' | StoreType>('all')
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [spendInput, setSpendInput] = useState('')
  const [showCollections, setShowCollections] = useState(false)
  const [newColOpen, setNewColOpen] = useState(false)
  const [colTitle, setColTitle] = useState('')
  const [colItemsText, setColItemsText] = useState('')

  const aisleOrder = SUPERMARKETS[supermarket]?.aisleOrder ?? SUPERMARKETS.standard.aisleOrder

  const autocompleteMatches = useMemo(() => {
    const q = quickInput.trim().toLowerCase()
    if (!q) return []
    return GROCERY_CATALOG.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.keywords?.some((kw) => kw.includes(q))
    ).slice(0, 6)
  }, [quickInput])

  const filteredItems = useMemo(() => {
    if (storeFilter === 'all') return items
    return items.filter((item) => item.store === storeFilter)
  }, [items, storeFilter])

  const openItems = useMemo(() => filteredItems.filter((i) => !i.checked), [filteredItems])
  const checkedItems = useMemo(() => filteredItems.filter((i) => i.checked), [filteredItems])

  const groupedOpen = useMemo(() => {
    const groups = new Map<CategoryId, ShoppingItem[]>()
    for (const item of openItems) {
      const list = groups.get(item.category) ?? []
      list.push(item)
      groups.set(item.category, list)
    }
    return aisleOrder
      .filter((cat) => (groups.get(cat)?.length ?? 0) > 0)
      .map((cat) => ({
        category: CATEGORIES[cat],
        items: groups.get(cat) ?? [],
      }))
  }, [openItems, aisleOrder])

  const smartSuggestions = useMemo(
    () => getSmartRestockSuggestions(purchaseHistory, items, pantry),
    [purchaseHistory, items, pantry]
  )

  const openKeys = useMemo(
    () => new Set(items.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [items]
  )

  const storeCounts = useMemo(() => {
    const openAll = items.filter((i) => !i.checked)
    return {
      all: openAll.length,
      supermarket: openAll.filter((i) => i.store === 'supermarket').length,
      drogerie: openAll.filter((i) => i.store === 'drogerie').length,
      bakery: openAll.filter((i) => i.store === 'bakery').length,
    }
  }, [items])

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = quickInput.trim()
    if (!clean) return
    const match = autocompleteMatches[0]
    if (match && match.name.toLowerCase() === clean.toLowerCase()) {
      onAddManualItem({
        name: match.name,
        amount: match.defaultAmount,
        unit: match.defaultUnit,
        category: match.category,
        store: match.store,
        sourceType: 'staple',
      })
    } else {
      onAddManualItem({ name: clean, sourceType: 'staple' })
    }
    setQuickInput('')
  }

  const handlePingHousehold = async () => {
    const storeName = SUPERMARKETS[supermarket].label
    const msg = `🛒 ${currentMemberName} geht jetzt einkaufen (${storeName}, ${storeCounts.all} Artikel auf der Liste). Braucht noch jemand etwas? Einfach schnell in Speisekorb ergänzen!`
    const res = await shareTextOrCopy('Ich gehe jetzt einkaufen', msg)
    onNotifyToast(
      res === 'shared' ? 'Nachricht geteilt!' : 'Nachricht kopiert — einfach im Chat einfügen!'
    )
  }

  const handleCreateCustomCol = () => {
    const cleanName = colTitle.trim()
    const rawItems = colItemsText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!cleanName || rawItems.length === 0) return

    const col: BasicCollection = {
      id: `col-custom-${Date.now()}`,
      name: cleanName,
      description: `${rawItems.length} eigene Basics`,
      emoji: '🧺',
      items: rawItems.map((name) => {
        const meta = inferItemMeta(name)
        return {
          name,
          amount: meta.catalog?.defaultAmount ?? 1,
          unit: meta.catalog?.defaultUnit ?? 'Stk',
          category: meta.category,
          store: meta.store,
          icon: meta.icon,
        }
      }),
    }
    onSaveCustomCollection(col)
    setColTitle('')
    setColItemsText('')
    setNewColOpen(false)
  }

  return (
    <section aria-labelledby="shopping-heading">
      <div className="page-head">
        <div>
          <h1 id="shopping-heading" className="page-title">
            Einkaufsliste
          </h1>
          <p className="page-subtitle">
            {openItems.length} offen · {checkedItems.length} im Wagen · Packungsgrößen automatisch kombiniert
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            aria-label="Supermarkt-Reihenfolge"
            className="select-input"
            style={{ width: 'auto', padding: '7px 10px', fontSize: '0.82rem' }}
            value={supermarket}
            onChange={(e) => onChangeSupermarket(e.target.value as SupermarketId)}
          >
            {Object.values(SUPERMARKETS).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <div className="segment-group" style={{ width: 'auto' }}>
            <button
              type="button"
              className={`segment-btn ${viewMode === 'tiles' ? 'active' : ''}`}
              aria-label="Kacheln"
              onClick={() => setViewMode('tiles')}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              className={`segment-btn ${viewMode === 'list' ? 'active' : ''}`}
              aria-label="Liste"
              onClick={() => setViewMode('list')}
            >
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Live "Ich gehe jetzt einkaufen" Banner */}
      {activeShopper ? (
        <div className="banner banner-shopper">
          <div className="banner-text">
            <ShoppingCart size={18} color="var(--sage)" />
            <span>
              <strong>{activeShopper.memberName}</strong> ist gerade einkaufen (
              {SUPERMARKETS[activeShopper.store]?.label ?? 'Supermarkt'}) — neue Artikel landen live auf dem Handy!
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePingHousehold}>
              <Send size={14} /> Teilen
            </button>
            <button type="button" className="btn btn-sage btn-sm" onClick={onToggleShoppingNow}>
              Fertig
            </button>
          </div>
        </div>
      ) : (
        <div
          className="surface-card"
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            Gerade unterwegs zum Einkaufen?
          </span>
          <button
            type="button"
            id="btn-going-shopping"
            className="btn btn-secondary btn-sm"
            onClick={onToggleShoppingNow}
          >
            <ShoppingCart size={14} />
            Ich gehe jetzt einkaufen
          </button>
        </div>
      )}

      {/* Quick Add Bar */}
      <form className="quick-add-box" onSubmit={handleQuickSubmit}>
        <div className="quick-add-row">
          <input
            id="shopping-quick-add"
            type="text"
            className="text-input"
            placeholder="Artikel hinzufügen (z. B. Frischkäse, Brot, Spüli, Backpapier)…"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary" aria-label="Hinzufügen">
            <Plus size={18} />
          </button>
        </div>

        {autocompleteMatches.length > 0 && (
          <div className="autocomplete-panel" role="listbox">
            {autocompleteMatches.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className="autocomplete-item"
                onClick={() => {
                  onAddManualItem({
                    name: entry.name,
                    amount: entry.defaultAmount,
                    unit: entry.defaultUnit,
                    category: entry.category,
                    store: entry.store,
                    sourceType: 'staple',
                  })
                  setQuickInput('')
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
                  <span style={{ fontSize: '1.25rem' }}>{entry.icon}</span>
                  <span>{entry.name}</span>
                </span>
                <span className="muted-note">
                  {STORE_LABELS[entry.store ?? CATEGORIES[entry.category].defaultStore].label}
                </span>
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Store Filter Tabs (Supermarkt / Drogerie / Bäcker) */}
      <div className="chip-row" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`chip ${storeFilter === 'all' ? 'active' : ''}`}
          onClick={() => setStoreFilter('all')}
        >
          Alle ({storeCounts.all})
        </button>
        <button
          type="button"
          className={`chip ${storeFilter === 'supermarket' ? 'active' : ''}`}
          onClick={() => setStoreFilter('supermarket')}
        >
          🛒 Supermarkt ({storeCounts.supermarket})
        </button>
        <button
          type="button"
          className={`chip ${storeFilter === 'drogerie' ? 'active' : ''}`}
          onClick={() => setStoreFilter('drogerie')}
        >
          🧴 Drogerie / dm ({storeCounts.drogerie})
        </button>
        <button
          type="button"
          className={`chip ${storeFilter === 'bakery' ? 'active' : ''}`}
          onClick={() => setStoreFilter('bakery')}
        >
          🥐 Bäcker ({storeCounts.bakery})
        </button>
      </div>

      {/* Isolated Everyday Consumption Suggestions (Frühstück / Abendbrot / Haushalt) */}
      {smartSuggestions.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 4 }}>
            <h2>
              <Sparkles size={16} color="var(--ochre)" />
              Wöchentliche Vorschläge (Alltag)
            </h2>
            <span className="section-count">Ohne Rezepte analysiert</span>
          </div>
          <div className="tile-grid">
            {smartSuggestions.slice(0, 6).map((s) => (
              <button
                key={s.normalizedKey}
                type="button"
                className="bring-tile suggestion"
                onClick={() =>
                  onAddManualItem({
                    name: s.itemName,
                    amount: 1,
                    category: s.category,
                    sourceType: 'staple',
                  })
                }
              >
                <span className="tile-emoji">{s.icon}</span>
                <span className="tile-name">{s.itemName}</span>
                <span className="tile-qty">Ø {formatPerWeek(s.perWeek)}</span>
                <span className="tile-source" style={{ color: 'var(--ochre)', fontWeight: 700 }}>
                  {s.surplusNote ?? `vor ${Math.round(s.daysSinceLast)} Tagen`}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Buy Tiles Grouped by Supermarket Aisle */}
      {openItems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 20 }}>
          <p style={{ margin: '0 0 6px', fontSize: '1.02rem', fontWeight: 700 }}>
            Aktuell nichts offen!
          </p>
          <p className="muted-note">
            Tippe unten einfach auf deine Wochen-Basics oder plane neue Gerichte ein.
          </p>
        </div>
      ) : (
        groupedOpen.map(({ category, items: catItems }) => (
          <div key={category.id} style={{ marginBottom: 18 }}>
            <div className="section-heading" style={{ marginTop: 8, marginBottom: 8 }}>
              <h2>
                <span>{category.emoji}</span>
                <span>{category.label}</span>
              </h2>
              <span className="section-count">{catItems.length}</span>
            </div>

            {viewMode === 'tiles' ? (
              <div className="tile-grid">
                {catItems.map((item) => {
                  const qtyText = item.displayAmount || formatAmount(item.amount, item.unit)
                  const subtitle =
                    item.packHint ||
                    item.specification ||
                    (item.sourceRecipes.length > 0 ? item.sourceRecipes.join(', ') : '')

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      className="bring-tile"
                      onClick={() => onToggleItem(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          onToggleItem(item.id)
                        }
                      }}
                    >
                      {item.addedBy && item.isManual && (
                        <span className="tile-member-badge" title={`Von ${item.addedBy}`}>
                          {item.addedBy.slice(0, 2).toUpperCase()}
                        </span>
                      )}

                      <button
                        type="button"
                        className="tile-edit-btn"
                        aria-label={`${item.name} bearbeiten`}
                        onClick={(e) => {
                          e.stopPropagation()
                          setEditingItem(item)
                        }}
                      >
                        <Pencil size={12} />
                      </button>

                      <span className="tile-emoji">{item.icon}</span>
                      <span className="tile-name">{item.name}</span>
                      {qtyText ? <span className="tile-qty">{qtyText}</span> : <span />}
                      {subtitle && <span className="tile-pack-hint">{subtitle}</span>}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="compact-list">
                {catItems.map((item) => (
                  <div key={item.id} className="compact-row" onClick={() => onToggleItem(item.id)}>
                    <button type="button" className="compact-check" aria-label="Abhaken" />
                    <span style={{ fontSize: '1.2rem' }}>{item.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{item.name}</div>
                      {(item.packHint || item.specification || item.sourceRecipes.length > 0) && (
                        <div className="muted-note">
                          {[item.packHint, item.specification, item.sourceRecipes.join(', ')]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                    <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                      {item.displayAmount || formatAmount(item.amount, item.unit)}
                    </span>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label="Bearbeiten"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEditingItem(item)
                      }}
                    >
                      <Pencil size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))
      )}

      {/* Checked / In Cart Section */}
      {checkedItems.length > 0 && (
        <div style={{ marginTop: 22, marginBottom: 24 }}>
          <div className="section-heading">
            <h2>
              <CheckCircle2 size={17} color="var(--sage)" />
              Im Wagen ({checkedItems.length})
            </h2>
            <button
              type="button"
              id="btn-finish-shopping"
              className="btn btn-sage btn-sm"
              onClick={() => {
                setSpendInput('')
                setCheckoutOpen(true)
              }}
            >
              Einkauf abschließen
            </button>
          </div>

          <div className="tile-grid">
            {checkedItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="bring-tile checked"
                onClick={() => onToggleItem(item.id)}
              >
                <span className="tile-emoji">{item.icon}</span>
                <span className="tile-name" style={{ textDecoration: 'line-through' }}>
                  {item.name}
                </span>
                <span className="tile-qty">
                  {item.displayAmount || formatAmount(item.amount, item.unit) || '✓'}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bring!-style Quick-Add Board: "Wochen-Basics & Häufiges" (replaces clunky "Standard Paket"!) */}
      <div className="section-heading" style={{ marginTop: 28 }}>
        <h2>🧈 Wochen-Basics &amp; Alltag</h2>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => setShowCollections((v) => !v)}
        >
          {showCollections ? 'Sammlungen ausblenden' : 'Sammlungen (1-Tap)'}
        </button>
      </div>
      <p className="muted-note" style={{ marginTop: -6, marginBottom: 12 }}>
        Frühstück, Abendbrot &amp; Haushalt (isoliert von Rezepten) — 1 Tipp setzt den Artikel direkt auf deine Liste.
      </p>

      <div className="tile-grid" style={{ marginBottom: 18 }}>
        {WEEKLY_BASICS_BOARD.map((entry) => {
          const onList = openKeys.has(normalizeKey(entry.name))
          return (
            <button
              key={entry.name}
              type="button"
              className={`bring-tile basic-board ${onList ? 'on-list' : ''}`}
              onClick={() =>
                onAddManualItem({
                  name: entry.name,
                  amount: entry.amount,
                  unit: entry.unit,
                  category: entry.category,
                  store: entry.store,
                  sourceType: 'staple',
                })
              }
            >
              <span className="tile-emoji">{entry.icon}</span>
              <span className="tile-name">{entry.name}</span>
              <span className="tile-qty">
                {onList ? '✓ Auf Liste (+1)' : formatAmount(entry.amount, entry.unit)}
              </span>
            </button>
          )
        })}
      </div>

      {/* Collapsible Themed Quick-Add Collections */}
      {showCollections && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span className="form-label">Schnell-Sammlungen</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNewColOpen(true)}>
              <Plus size={14} /> Eigene Sammlung
            </button>
          </div>
          <div className="packs-grid">
            {basicCollections.map((col) => {
              const missingCount = col.items.filter(
                (pItem) => !openKeys.has(normalizeKey(pItem.name))
              ).length
              return (
                <div key={col.id} className="pack-card">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                      {col.emoji} {col.name}
                    </div>
                    <div className="muted-note">{col.description}</div>
                  </div>
                  <div className="pack-chips">
                    {col.items.map((pItem) => {
                      const onList = openKeys.has(normalizeKey(pItem.name))
                      return (
                        <button
                          key={pItem.name}
                          type="button"
                          className={`pack-mini-chip ${onList ? 'active' : ''}`}
                          onClick={() =>
                            onAddManualItem({
                              name: pItem.name,
                              amount: pItem.amount,
                              unit: pItem.unit,
                              category: pItem.category,
                              store: pItem.store,
                              sourceType: 'staple',
                            })
                          }
                        >
                          <span>{pItem.icon}</span>
                          <span>{pItem.name}</span>
                          {onList ? <Check size={12} /> : <Plus size={12} />}
                        </button>
                      )
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={missingCount === 0}
                    onClick={() => onAddEntireCollection(col.id)}
                  >
                    {missingCount === 0
                      ? '✓ Alle auf der Liste'
                      : `Fehlende ergänzen (${missingCount})`}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Edit Shopping Item Modal */}
      {editingItem && (
        <div className="modal-backdrop" onClick={() => setEditingItem(null)} role="dialog" aria-modal="true">
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {editingItem.icon} {editingItem.name}
              </h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setEditingItem(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid-2">
                <label className="form-field">
                  <span className="form-label">Menge</span>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    className="text-input"
                    value={editingItem.amount ?? ''}
                    onChange={(e) =>
                      setEditingItem({
                        ...editingItem,
                        amount: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">Einheit</span>
                  <select
                    className="select-input"
                    value={editingItem.unit ?? 'Stk'}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, unit: e.target.value as Unit })
                    }
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="form-field">
                <span className="form-label">Details / Notiz</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. laktosefrei, Bio, gelbe Packung…"
                  value={editingItem.specification ?? ''}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, specification: e.target.value })
                  }
                />
              </label>

              <div className="form-grid-2">
                <label className="form-field">
                  <span className="form-label">Laden</span>
                  <select
                    className="select-input"
                    value={editingItem.store}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, store: e.target.value as StoreType })
                    }
                  >
                    {Object.entries(STORE_LABELS).map(([id, meta]) => (
                      <option key={id} value={id}>
                        {meta.emoji} {meta.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span className="form-label">Abteilung</span>
                  <select
                    className="select-input"
                    value={editingItem.category}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, category: e.target.value as CategoryId })
                    }
                  >
                    {Object.values(CATEGORIES).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.emoji} {c.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {editingItem.packHint && <p className="muted-note">Berechnung: {editingItem.packHint}</p>}
              {editingItem.sourceRecipes.length > 0 && (
                <p className="muted-note">
                  Geplant für: <strong>{editingItem.sourceRecipes.join(', ')}</strong>
                </p>
              )}
            </div>
            <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--terracotta)' }}
                onClick={() => {
                  onDeleteItem(editingItem.id)
                  setEditingItem(null)
                }}
              >
                <Trash2 size={15} /> Entfernen
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onUpdateItem(editingItem.id, {
                    amount: editingItem.amount,
                    unit: editingItem.unit,
                    specification: editingItem.specification?.trim() || undefined,
                    category: editingItem.category,
                    store: editingItem.store,
                  })
                  setEditingItem(null)
                }}
              >
                Speichern
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      {checkoutOpen && (
        <div className="modal-backdrop" onClick={() => setCheckoutOpen(false)} role="dialog" aria-modal="true">
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Einkauf abschließen</h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setCheckoutOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: '0.9rem' }}>
                <strong>{checkedItems.length} gekaufte Artikel</strong> werden in deinen{' '}
                <strong>Kühlschrank</strong> übernommen und im <strong>Alltags-Verbrauch</strong>{' '}
                (isoliert von Rezepten) erfasst.
              </p>
              <label className="form-field">
                <span className="form-label">Kassenbon-Summe in € (optional)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  className="text-input"
                  placeholder="z. B. 48.90"
                  value={spendInput}
                  onChange={(e) => setSpendInput(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setCheckoutOpen(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-sage"
                onClick={() => {
                  const val = spendInput ? Number(spendInput) : undefined
                  onCompleteShopping(val && val > 0 ? val : undefined)
                  setCheckoutOpen(false)
                }}
              >
                <Check size={16} /> Abschließen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Collection Modal */}
      {newColOpen && (
        <div className="modal-backdrop" onClick={() => setNewColOpen(false)} role="dialog" aria-modal="true">
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Eigene Basics-Sammlung</h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setNewColOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <label className="form-field">
                <span className="form-label">Name</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. Wochenende oder Grillabend"
                  value={colTitle}
                  onChange={(e) => setColTitle(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="form-label">Artikel (mit Komma oder Zeilenumbruch trennen)</span>
                <textarea
                  rows={4}
                  className="textarea-input"
                  placeholder="Butter, Frischkäse, Brot, Eier, Milch"
                  value={colItemsText}
                  onChange={(e) => setColItemsText(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setNewColOpen(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!colTitle.trim() || !colItemsText.trim()}
                onClick={handleCreateCustomCol}
              >
                Speichern
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

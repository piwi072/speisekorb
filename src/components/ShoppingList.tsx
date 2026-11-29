import { useMemo, useState } from 'react'
import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  History,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Send,
  Share2,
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
} from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  ActiveShopper,
  BasicBoardItem,
  BasicCollection,
  CategoryId,
  PantryInventory,
  PurchaseRecord,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { resolveAisleOrder } from '../utils/exportShare'
import { createId } from '../utils/id'
import { formatAmount, inferItemMeta, normalizeKey } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import {
  formatPerWeek,
  getRecentUniquePurchases,
  getSmartRestockSuggestions,
  getWeeklyBasicsRecommendations,
} from '../utils/tracker'
import { ItemIcon } from './ItemIcon'
import {
  AisleOrderModal,
  BasicBoardModal,
  CheckoutModal,
  CollectionEditorModal,
  EditShoppingItemModal,
  ShareListModal,
  type BasicModalState,
  type CollectionModalState,
} from './ShoppingModals'

interface ShoppingListProps {
  items: ShoppingItem[]
  supermarket: SupermarketId
  customAisleOrder?: CategoryId[]
  weeklyBasics: BasicBoardItem[]
  basicCollections: BasicCollection[]
  purchaseHistory: PurchaseRecord[]
  pantry: PantryInventory
  activeShopper: ActiveShopper | null
  currentMemberName: string
  onChangeSupermarket: (store: SupermarketId) => void
  onUpdateCustomAisleOrder: (order: CategoryId[]) => void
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
  onSaveBasicItem: (item: BasicBoardItem) => void
  onDeleteBasicItem: (id: string) => void
  onAddEntireCollection: (collectionId: string) => void
  onSaveCustomCollection: (col: BasicCollection) => void
  onDeleteCollection: (id: string) => void
  onCompleteShopping: (actualSpend?: number) => void
  onToggleShoppingNow: () => void
  onNotifyToast: (msg: string) => void
}

export function ShoppingList({
  items,
  supermarket,
  customAisleOrder,
  weeklyBasics,
  basicCollections,
  purchaseHistory,
  pantry,
  activeShopper,
  currentMemberName,
  onChangeSupermarket,
  onUpdateCustomAisleOrder,
  onToggleItem,
  onAddManualItem,
  onUpdateItem,
  onDeleteItem,
  onSaveBasicItem,
  onDeleteBasicItem,
  onAddEntireCollection,
  onSaveCustomCollection,
  onDeleteCollection,
  onCompleteShopping,
  onToggleShoppingNow,
  onNotifyToast,
}: ShoppingListProps) {
  const [quickInput, setQuickInput] = useState('')
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>('tiles')
  const [storeFilter, setStoreFilter] = useState<'all' | StoreType>('all')
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [aisleModalOpen, setAisleModalOpen] = useState(false)

  const [editBasicsMode, setEditBasicsMode] = useState(false)
  const [basicModal, setBasicModal] = useState<BasicModalState | null>(null)

  const [showCollections, setShowCollections] = useState(false)
  const [colModal, setColModal] = useState<CollectionModalState | null>(null)

  const hasAnyModal = Boolean(
    editingItem || basicModal || colModal || checkoutOpen || shareOpen || aisleModalOpen
  )
  const closeTopModal = () => {
    if (editingItem) setEditingItem(null)
    else if (basicModal) setBasicModal(null)
    else if (colModal) setColModal(null)
    else if (shareOpen) setShareOpen(false)
    else if (aisleModalOpen) setAisleModalOpen(false)
    else if (checkoutOpen) setCheckoutOpen(false)
  }
  useEscapeClose(closeTopModal, hasAnyModal)

  const aisleOrder = useMemo(
    () => resolveAisleOrder(supermarket, customAisleOrder),
    [supermarket, customAisleOrder]
  )

  const autocompleteMatches = useMemo(() => {
    const q = quickInput.trim().toLowerCase()
    if (!q) return []
    return GROCERY_CATALOG.filter(
      (c) => c.name.toLowerCase().includes(q) || c.keywords?.some((kw) => kw.includes(q))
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

  const recentQuickItems = useMemo(
    () => getRecentUniquePurchases(purchaseHistory, items, 10),
    [purchaseHistory, items]
  )

  const [dismissedCurationKeys, setDismissedCurationKeys] = useState<string[]>([])

  const basicsCuration = useMemo(() => {
    const raw = getWeeklyBasicsRecommendations(purchaseHistory, weeklyBasics)
    const dismissed = new Set(dismissedCurationKeys)
    return {
      ...raw,
      toAdd: raw.toAdd.filter((s) => !dismissed.has(`add:${s.normalizedKey}`)),
      toRemove: raw.toRemove.filter((s) => !dismissed.has(`rem:${s.basicId}`)),
    }
  }, [purchaseHistory, weeklyBasics, dismissedCurationKeys])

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

  const handleSaveBasicModal = () => {
    if (!basicModal || !basicModal.name.trim()) return
    const cleanName = basicModal.name.trim()
    const meta = inferItemMeta(cleanName, basicModal.category)
    onSaveBasicItem({
      id: basicModal.editingId ?? createId(`basic-${normalizeKey(cleanName)}`),
      name: cleanName.charAt(0).toUpperCase() + cleanName.slice(1),
      amount: Math.max(0.5, Number(basicModal.amount) || 1),
      unit: basicModal.unit,
      category: basicModal.category,
      store: basicModal.store,
      icon: meta.icon,
      specification: basicModal.specification.trim() || undefined,
    })
    setBasicModal(null)
  }

  const handleSaveCollectionModal = () => {
    if (!colModal) return
    const cleanName = colModal.title.trim()
    const rawItems = colModal.itemsText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!cleanName || rawItems.length === 0) return

    const existing = colModal.editingId
      ? basicCollections.find((c) => c.id === colModal.editingId)
      : undefined

    const col: BasicCollection = {
      id: colModal.editingId ?? createId('col-custom'),
      name: cleanName,
      description: `${rawItems.length} Basics`,
      emoji: existing?.emoji ?? '🧺',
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
    setColModal(null)
  }

  return (
    <section aria-labelledby="shopping-heading">
      <div className="page-head">
        <div>
          <h1 id="shopping-heading" className="page-title">
            Einkaufsliste
          </h1>
          <p className="page-subtitle">
            {openItems.length} offen · {checkedItems.length} im Wagen
          </p>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          {!activeShopper && (
            <button
              type="button"
              id="btn-going-shopping"
              className="btn btn-secondary btn-sm"
              onClick={onToggleShoppingNow}
              title="Familie informieren, dass du einkaufen gehst"
            >
              <ShoppingCart size={14} />
              <span className="hide-xs">Losgehen</span>
            </button>
          )}

          {openItems.length > 0 && (
            <button
              type="button"
              id="btn-share-list"
              className="btn btn-secondary btn-sm"
              onClick={() => setShareOpen(true)}
              title="Liste teilen oder für Bring! / WhatsApp kopieren"
            >
              <Share2 size={14} />
              <span className="hide-xs">Teilen</span>
            </button>
          )}

          <select
            aria-label="Supermarkt-Reihenfolge"
            className="select-input"
            style={{ width: 'auto', padding: '7px 10px', fontSize: '0.82rem' }}
            value={supermarket}
            onChange={(e) => {
              const val = e.target.value as SupermarketId
              onChangeSupermarket(val)
              if (val === 'custom') setAisleModalOpen(true)
            }}
          >
            {Object.values(SUPERMARKETS).map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          {supermarket === 'custom' && (
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              style={{ width: 34, height: 34 }}
              title="Eigene Abteilungs-Reihenfolge bearbeiten"
              aria-label="Abteilungs-Reihenfolge bearbeiten"
              onClick={() => setAisleModalOpen(true)}
            >
              <ArrowUpDown size={15} />
            </button>
          )}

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

      {activeShopper && (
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
      )}

      {/* Quick Add Bar */}
      <form className="quick-add-box" onSubmit={handleQuickSubmit}>
        <div className="quick-add-row">
          <input
            id="shopping-quick-add"
            type="text"
            className="text-input"
            placeholder="Artikel hinzufügen (z. B. Frischkäse, Brot, Spüli)…"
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
                  <ItemIcon name={entry.name} fallback={entry.icon} size={24} />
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

      {/* Store Filter Tabs */}
      <div className="chip-row" style={{ marginBottom: 12 }}>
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
          Supermarkt ({storeCounts.supermarket})
        </button>
        <button
          type="button"
          className={`chip ${storeFilter === 'drogerie' ? 'active' : ''}`}
          onClick={() => setStoreFilter('drogerie')}
        >
          Drogerie / dm ({storeCounts.drogerie})
        </button>
        <button
          type="button"
          className={`chip ${storeFilter === 'bakery' ? 'active' : ''}`}
          onClick={() => setStoreFilter('bakery')}
        >
          Bäcker ({storeCounts.bakery})
        </button>
      </div>

      {/* Bring!-style 1-Tap "Zuletzt gekauft" Strip */}
      {recentQuickItems.length > 0 && (
        <div className="recent-strip-wrap">
          <span className="recent-strip-label">
            <History size={13} />
            Zuletzt:
          </span>
          <div className="recent-strip">
            {recentQuickItems.map((rec) => (
              <button
                key={rec.normalizedKey}
                type="button"
                className="recent-quick-pill"
                onClick={() =>
                  onAddManualItem({
                    name: rec.itemName,
                    unit: rec.unit,
                    category: rec.category,
                    sourceType: 'staple',
                  })
                }
              >
                <ItemIcon name={rec.itemName} fallback={rec.icon} size={16} />
                <span>{rec.itemName}</span>
                <Plus size={12} />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Isolated Everyday Consumption Suggestions */}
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
                <span className="tile-emoji">
                  <ItemIcon name={s.itemName} fallback={s.icon} size={34} />
                </span>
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

      {/* Active Buy Tiles Grouped by Aisle */}
      {openItems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 20 }}>
          <p style={{ margin: '0 0 6px', fontSize: '1.02rem', fontWeight: 700 }}>
            Aktuell nichts offen!
          </p>
          <p className="muted-note">
            Tippe unten einfach auf deine Wochen-Basics oder plane Gerichte ein.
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

                      <span className="tile-emoji">
                        <ItemIcon name={item.name} fallback={item.icon} size={36} />
                      </span>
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
                    <ItemIcon name={item.name} fallback={item.icon} size={26} />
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
              onClick={() => setCheckoutOpen(true)}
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
                <span className="tile-emoji">
                  <ItemIcon name={item.name} fallback={item.icon} size={34} />
                </span>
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

      {/* Fully Editable Wochen-Basics Board */}
      <div className="section-heading" style={{ marginTop: 28, flexWrap: 'wrap' }}>
        <h2>Wochen-Basics &amp; Alltag</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-add-basic"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              setBasicModal({
                open: true,
                name: '',
                amount: 1,
                unit: 'Pack.',
                category: 'dairy',
                store: 'supermarket',
                specification: '',
              })
            }
          >
            <Plus size={14} /> Basic
          </button>
          <button
            type="button"
            id="btn-edit-basics"
            className={`btn btn-sm ${editBasicsMode ? 'btn-primary' : 'btn-ghost'}`}
            onClick={() => setEditBasicsMode((v) => !v)}
          >
            <Pencil size={13} />
            {editBasicsMode ? 'Fertig' : 'Bearbeiten'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowCollections((v) => !v)}
          >
            {showCollections ? 'Sammlungen ▴' : 'Sammlungen ▾'}
          </button>
        </div>
      </div>

      <p className="muted-note" style={{ marginTop: -4, marginBottom: 12 }}>
        {editBasicsMode
          ? 'Tippe eine Kachel an, um Name, Menge, Laden oder Details zu bearbeiten oder zu löschen.'
          : 'Alles, was ihr alle 1–2 Wochen unabhängig von Gerichten kauft — 1 Tipp setzt es auf die Liste.'}
      </p>

      {/* Smart Wochen-Basics Curation (Add frequent 1-2 week staples / Remove rarely bought ones) */}
      {(basicsCuration.toAdd.length > 0 || basicsCuration.toRemove.length > 0) && (
        <div className="basics-curation-card">
          {basicsCuration.toAdd.length > 0 && (
            <div className="basics-curation-group">
              <div className="basics-curation-title">
                <Sparkles size={14} color="var(--sage)" />
                <span>Häufig gekauft (alle 1–2 Wo.) — zu Wochen-Basics hinzufügen?</span>
              </div>
              <div className="basics-curation-list">
                {basicsCuration.toAdd.map((s) => (
                  <div key={s.normalizedKey} className="curation-pill add-pill">
                    <ItemIcon name={s.itemName} fallback={s.icon} size={18} />
                    <span className="curation-pill-name">{s.itemName}</span>
                    <span className="curation-pill-meta">Ø {formatPerWeek(s.perWeek)}</span>
                    <button
                      type="button"
                      className="btn btn-sage btn-sm curation-action-btn"
                      onClick={() => {
                        const meta = inferItemMeta(s.itemName, s.category)
                        onSaveBasicItem({
                          id: createId(`basic-${s.normalizedKey}`),
                          name: s.itemName,
                          amount: meta.catalog?.defaultAmount ?? 1,
                          unit: s.unit ?? meta.catalog?.defaultUnit ?? 'Stk',
                          category: s.category,
                          store: meta.store,
                          icon: meta.icon,
                        })
                      }}
                    >
                      <Plus size={12} /> Aufnehmen
                    </button>
                    <button
                      type="button"
                      className="curation-dismiss-btn"
                      aria-label={`${s.itemName} Vorschlag ausblenden`}
                      onClick={() =>
                        setDismissedCurationKeys((prev) => [...prev, `add:${s.normalizedKey}`])
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {basicsCuration.toRemove.length > 0 && (
            <div className="basics-curation-group">
              <div className="basics-curation-title">
                <Trash2 size={14} color="var(--ochre)" />
                <span>Selten gekauft (&gt; 2 Wo.) — aus Wochen-Basics aufräumen?</span>
              </div>
              <div className="basics-curation-list">
                {basicsCuration.toRemove.map((s) => (
                  <div key={s.basicId} className="curation-pill remove-pill">
                    <ItemIcon name={s.name} fallback={s.icon} size={18} />
                    <span className="curation-pill-name">{s.name}</span>
                    <span className="curation-pill-meta">{s.reason}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm curation-action-btn"
                      onClick={() => onDeleteBasicItem(s.basicId)}
                    >
                      Entfernen
                    </button>
                    <button
                      type="button"
                      className="curation-dismiss-btn"
                      title="Behalten"
                      aria-label={`${s.name} behalten`}
                      onClick={() =>
                        setDismissedCurationKeys((prev) => [...prev, `rem:${s.basicId}`])
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="tile-grid" style={{ marginBottom: 18 }}>
        {weeklyBasics.map((entry) => {
          const onList = openKeys.has(normalizeKey(entry.name))
          return (
            <button
              key={entry.id}
              type="button"
              className={`bring-tile basic-board ${
                editBasicsMode ? 'editing' : onList ? 'on-list' : ''
              }`}
              onClick={() => {
                if (editBasicsMode) {
                  setBasicModal({
                    open: true,
                    editingId: entry.id,
                    name: entry.name,
                    amount: entry.amount,
                    unit: entry.unit,
                    category: entry.category,
                    store: entry.store,
                    specification: entry.specification ?? '',
                  })
                } else {
                  onAddManualItem({
                    name: entry.name,
                    amount: entry.amount,
                    unit: entry.unit,
                    specification: entry.specification,
                    category: entry.category,
                    store: entry.store,
                    sourceType: 'staple',
                  })
                }
              }}
            >
              {editBasicsMode && (
                <span
                  className="tile-edit-btn"
                  style={{ background: 'var(--terracotta)', color: '#fff', opacity: 1 }}
                  aria-hidden="true"
                >
                  <Pencil size={11} />
                </span>
              )}
              <span className="tile-emoji">
                <ItemIcon name={entry.name} fallback={entry.icon} size={34} />
              </span>
              <span className="tile-name">{entry.name}</span>
              <span className="tile-qty">
                {editBasicsMode
                  ? formatAmount(entry.amount, entry.unit)
                  : onList
                    ? '✓ Auf Liste (+1)'
                    : formatAmount(entry.amount, entry.unit)}
              </span>
              {entry.specification && <span className="tile-pack-hint">{entry.specification}</span>}
            </button>
          )
        })}
      </div>

      {/* Collapsible & Editable Quick-Add Collections */}
      {showCollections && (
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span className="form-label">Schnell-Sammlungen</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setColModal({ title: '', itemsText: '' })}
            >
              <Plus size={14} /> Neue Sammlung
            </button>
          </div>
          <div className="packs-grid">
            {basicCollections.map((col) => {
              const missingCount = col.items.filter(
                (pItem) => !openKeys.has(normalizeKey(pItem.name))
              ).length
              return (
                <div key={col.id} className="pack-card">
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                        {col.emoji} {col.name}
                      </div>
                      <div className="muted-note">{col.description}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 2 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        style={{ width: 28, height: 28 }}
                        aria-label="Sammlung bearbeiten"
                        onClick={() =>
                          setColModal({
                            editingId: col.id,
                            title: col.name,
                            itemsText: col.items.map((i) => i.name).join(', '),
                          })
                        }
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        style={{ width: 28, height: 28 }}
                        aria-label="Sammlung löschen"
                        onClick={() => onDeleteCollection(col.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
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
                          <ItemIcon name={pItem.name} fallback={pItem.icon} size={16} />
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

      {/* Extracted Modals */}
      {editingItem && (
        <EditShoppingItemModal
          item={editingItem}
          onChange={setEditingItem}
          onClose={() => setEditingItem(null)}
          onDelete={() => {
            onDeleteItem(editingItem.id)
            setEditingItem(null)
          }}
          onSave={() => {
            onUpdateItem(editingItem.id, {
              amount: editingItem.amount,
              unit: editingItem.unit,
              specification: editingItem.specification?.trim() || undefined,
              category: editingItem.category,
              store: editingItem.store,
            })
            setEditingItem(null)
          }}
        />
      )}

      {basicModal && (
        <BasicBoardModal
          modal={basicModal}
          onChange={setBasicModal}
          onClose={() => setBasicModal(null)}
          onSave={handleSaveBasicModal}
          onDelete={(id) => {
            onDeleteBasicItem(id)
            setBasicModal(null)
          }}
        />
      )}

      {checkoutOpen && (
        <CheckoutModal
          checkedCount={checkedItems.length}
          onClose={() => setCheckoutOpen(false)}
          onConfirm={(spend) => {
            onCompleteShopping(spend)
            setCheckoutOpen(false)
          }}
        />
      )}

      {colModal && (
        <CollectionEditorModal
          modal={colModal}
          onChange={setColModal}
          onClose={() => setColModal(null)}
          onSave={handleSaveCollectionModal}
        />
      )}

      {shareOpen && (
        <ShareListModal
          openItems={openItems}
          supermarket={supermarket}
          customAisleOrder={customAisleOrder}
          onClose={() => setShareOpen(false)}
          onNotifyToast={onNotifyToast}
        />
      )}

      {aisleModalOpen && (
        <AisleOrderModal
          currentOrder={customAisleOrder}
          onSaveOrder={(order) => {
            onUpdateCustomAisleOrder(order)
            onNotifyToast('Eigene Supermarkt-Sortierung gespeichert!')
          }}
          onClose={() => setAisleModalOpen(false)}
        />
      )}
    </section>
  )
}

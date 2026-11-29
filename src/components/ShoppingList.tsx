import { useMemo, useState } from 'react'
import {
  Check,
  CheckCircle2,
  LayoutGrid,
  List,
  PackagePlus,
  Pencil,
  Plus,
  Send,
  ShoppingCart,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { CATEGORIES, GROCERY_CATALOG, SUPERMARKETS } from '../data/catalog'
import type {
  ActiveShopper,
  CategoryId,
  PurchaseRecord,
  ShoppingItem,
  StarterPack,
  SupermarketId,
  Unit,
} from '../types'
import {
  formatAmount,
  formatEuro,
  inferCategoryAndIcon,
  normalizeKey,
} from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { formatPerWeek, getSmartRestockSuggestions } from '../utils/tracker'

interface ShoppingListProps {
  items: ShoppingItem[]
  supermarket: SupermarketId
  starterPacks: StarterPack[]
  purchaseHistory: PurchaseRecord[]
  pantryKeys: string[]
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
  }) => void
  onUpdateItem: (itemId: string, patch: Partial<ShoppingItem>) => void
  onDeleteItem: (itemId: string) => void
  onAddPackItem: (packId: string, itemName: string) => void
  onAddEntirePack: (packId: string) => void
  onSaveCustomPack: (pack: StarterPack) => void
  onCompleteShopping: (actualSpend?: number) => void
  onToggleShoppingNow: (note?: string) => void
  onNotifyToast: (msg: string) => void
}

const UNITS: Unit[] = ['Stk', 'Pack.', 'g', 'kg', 'ml', 'l', 'Becher', 'Dose', 'Bund']

export function ShoppingList({
  items,
  supermarket,
  starterPacks,
  purchaseHistory,
  pantryKeys,
  activeShopper,
  currentMemberName,
  onChangeSupermarket,
  onToggleItem,
  onAddManualItem,
  onUpdateItem,
  onDeleteItem,
  onAddPackItem,
  onAddEntirePack,
  onSaveCustomPack,
  onCompleteShopping,
  onToggleShoppingNow,
  onNotifyToast,
}: ShoppingListProps) {
  const [quickInput, setQuickInput] = useState('')
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>('tiles')
  const [scopeFilter, setScopeFilter] = useState<'all' | 'food' | 'household'>('all')
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [spendInput, setSpendInput] = useState('')
  const [newPackOpen, setNewPackOpen] = useState(false)
  const [packTitle, setPackTitle] = useState('')
  const [packItemsText, setPackItemsText] = useState('')

  const aisleOrder = SUPERMARKETS[supermarket]?.aisleOrder ?? SUPERMARKETS.standard.aisleOrder

  const autocompleteMatches = useMemo(() => {
    const q = quickInput.trim().toLowerCase()
    if (!q) return []
    return GROCERY_CATALOG.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.keywords?.some((kw) => kw.includes(q))
    ).slice(0, 6)
  }, [quickInput])

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (scopeFilter === 'household') return item.category === 'household'
      if (scopeFilter === 'food') return item.category !== 'household'
      return true
    })
  }, [items, scopeFilter])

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
    () => getSmartRestockSuggestions(purchaseHistory, items, pantryKeys),
    [purchaseHistory, items, pantryKeys]
  )

  const openKeys = useMemo(
    () => new Set(items.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [items]
  )

  const estimatedOpenTotal = useMemo(
    () => openItems.reduce((acc, i) => acc + (i.estimatedPrice ?? 1.8), 0),
    [openItems]
  )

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
      })
    } else {
      onAddManualItem({ name: clean })
    }
    setQuickInput('')
  }

  const handlePingHousehold = async () => {
    const storeName = SUPERMARKETS[supermarket].label
    const openCount = items.filter((i) => !i.checked).length
    const msg = `🛒 ${currentMemberName} geht jetzt einkaufen (${storeName}, aktuell ${openCount} Artikel auf der Liste). Braucht noch jemand etwas? Einfach schnell in Speisekorb ergänzen!`
    const res = await shareTextOrCopy('Ich gehe jetzt einkaufen', msg)
    onNotifyToast(
      res === 'shared'
        ? 'Einkaufs-Nachricht geteilt!'
        : 'Nachricht kopiert — einfach im Chat einfügen!'
    )
  }

  const handleCreateCustomPack = () => {
    const cleanName = packTitle.trim()
    const rawItems = packItemsText
      .split(/[,\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!cleanName || rawItems.length === 0) return

    const pack: StarterPack = {
      id: `pack-custom-${Date.now()}`,
      name: cleanName,
      description: `${rawItems.length} eigene Artikel`,
      emoji: '🧺',
      items: rawItems.map((name) => {
        const meta = inferCategoryAndIcon(name)
        return {
          name,
          amount: 1,
          unit: 'Stk',
          category: meta.category,
          icon: meta.icon,
          estimatedPrice: meta.estimatedPrice,
        }
      }),
    }
    onSaveCustomPack(pack)
    setPackTitle('')
    setPackItemsText('')
    setNewPackOpen(false)
  }

  return (
    <section aria-labelledby="shopping-heading">
      <div className="page-head">
        <div>
          <h1 id="shopping-heading" className="page-title">
            Einkaufsliste
          </h1>
          <p className="page-subtitle">
            {openItems.length} offen · {checkedItems.length} im Wagen · ca.{' '}
            {formatEuro(estimatedOpenTotal)}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            aria-label="Supermarkt-Sortierung"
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
              aria-label="Kachelansicht"
              onClick={() => setViewMode('tiles')}
            >
              <LayoutGrid size={15} />
            </button>
            <button
              type="button"
              className={`segment-btn ${viewMode === 'list' ? 'active' : ''}`}
              aria-label="Listenansicht"
              onClick={() => setViewMode('list')}
            >
              <List size={15} />
            </button>
          </div>
        </div>
      </div>

      {/* Live "Ich gehe jetzt einkaufen" Family Banner */}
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
              <Send size={14} />
              Teilen
            </button>
            <button
              type="button"
              className="btn btn-sage btn-sm"
              onClick={() => onToggleShoppingNow()}
            >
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
            Gerade auf dem Weg in den Supermarkt?
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              id="btn-going-shopping"
              className="btn btn-secondary btn-sm"
              onClick={() => onToggleShoppingNow()}
            >
              <ShoppingCart size={14} />
              Ich gehe jetzt einkaufen
            </button>
          </div>
        </div>
      )}

      {/* Quick Add with 130+ Item Autocomplete */}
      <form className="quick-add-box" onSubmit={handleQuickSubmit}>
        <div className="quick-add-row">
          <input
            id="shopping-quick-add"
            type="text"
            className="text-input"
            placeholder="Artikel hinzufügen (z. B. Frischkäse, Äpfel, Spüli, Backpapier)…"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            autoComplete="off"
          />
          <button type="submit" className="btn btn-primary" aria-label="Hinzufügen">
            <Plus size={18} />
            <span className="hide-xs">Dazu</span>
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
                  })
                  setQuickInput('')
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600 }}>
                  <span style={{ fontSize: '1.25rem' }}>{entry.icon}</span>
                  <span>{entry.name}</span>
                </span>
                <span className="muted-note">
                  {CATEGORIES[entry.category].shortLabel}
                  {entry.defaultAmount ? ` · ${formatAmount(entry.defaultAmount, entry.defaultUnit)}` : ''}
                </span>
              </button>
            ))}
          </div>
        )}
      </form>

      {/* Food vs Household Filter */}
      <div className="chip-row" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`chip ${scopeFilter === 'all' ? 'active' : ''}`}
          onClick={() => setScopeFilter('all')}
        >
          Alles ({items.filter((i) => !i.checked).length})
        </button>
        <button
          type="button"
          className={`chip ${scopeFilter === 'food' ? 'active' : ''}`}
          onClick={() => setScopeFilter('food')}
        >
          🥗 Lebensmittel ({items.filter((i) => !i.checked && i.category !== 'household').length})
        </button>
        <button
          type="button"
          className={`chip ${scopeFilter === 'household' ? 'active' : ''}`}
          onClick={() => setScopeFilter('household')}
        >
          🧽 Haushalt &amp; Utensilien (
          {items.filter((i) => !i.checked && i.category === 'household').length})
        </button>
      </div>

      {/* Smart Consumption Tracker Suggestions */}
      {smartSuggestions.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div className="section-heading" style={{ marginTop: 4 }}>
            <h2>
              <Sparkles size={16} color="var(--ochre)" />
              Wahrscheinlich bald wieder nötig
            </h2>
            <span className="section-count">Antippen zum Hinzufügen</span>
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
                  })
                }
              >
                <span className="tile-emoji">{s.icon}</span>
                <span className="tile-name">{s.itemName}</span>
                <span className="tile-qty">Ø {formatPerWeek(s.perWeek)}</span>
                <span className="tile-source" style={{ color: 'var(--ochre)', fontWeight: 700 }}>
                  vor {Math.round(s.daysSinceLast)} Tagen
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Buy Items Grouped by Supermarket Aisle */}
      {openItems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 20 }}>
          <p style={{ margin: '0 0 6px', fontSize: '1.05rem', fontWeight: 700 }}>
            Alles erledigt — deine Liste ist leer!
          </p>
          <p className="muted-note">
            Wähle Gerichte aus, tippe oben einen Artikel ein oder nutze unten ein Kühlschrank-Paket.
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
                  const qtyText = formatAmount(item.amount, item.unit)
                  const subtitle =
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
                      {subtitle && <span className="tile-source">{subtitle}</span>}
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
                      {(item.specification || item.sourceRecipes.length > 0) && (
                        <div className="muted-note">
                          {item.specification || item.sourceRecipes.join(', ')}
                        </div>
                      )}
                    </div>
                    {item.amount && (
                      <span style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
                        {formatAmount(item.amount, item.unit)}
                      </span>
                    )}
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
        <div style={{ marginTop: 24, marginBottom: 24 }}>
          <div className="section-heading">
            <h2>
              <CheckCircle2 size={17} color="var(--sage)" />
              Im Einkaufswagen ({checkedItems.length})
            </h2>
            <button
              type="button"
              id="btn-finish-shopping"
              className="btn btn-sage btn-sm"
              onClick={() => {
                const est = checkedItems.reduce((s, i) => s + (i.estimatedPrice ?? 1.8), 0)
                setSpendInput(est.toFixed(0))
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
                {item.amount ? (
                  <span className="tile-qty">{formatAmount(item.amount, item.unit)}</span>
                ) : (
                  <span />
                )}
                <span className="tile-source">
                  <Check size={11} style={{ verticalAlign: '-1px' }} /> Erledigt
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Fridge Basics & 1-Tap Starter Packs */}
      <div className="section-heading" style={{ marginTop: 28 }}>
        <h2>
          <PackagePlus size={18} />
          Kühlschrank-Basics &amp; Pakete
        </h2>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setNewPackOpen(true)}
        >
          <Plus size={14} /> Eigenes Paket
        </button>
      </div>

      <div className="packs-grid">
        {starterPacks.map((pack) => {
          const missingCount = pack.items.filter(
            (pItem) => !openKeys.has(normalizeKey(pItem.name))
          ).length
          return (
            <div key={pack.id} className="pack-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>
                    {pack.emoji} {pack.name}
                  </div>
                  <div className="muted-note">{pack.description}</div>
                </div>
              </div>

              <div className="pack-chips">
                {pack.items.map((pItem) => {
                  const onList = openKeys.has(normalizeKey(pItem.name))
                  return (
                    <button
                      key={pItem.name}
                      type="button"
                      className={`pack-mini-chip ${onList ? 'active' : ''}`}
                      onClick={() => onAddPackItem(pack.id, pItem.name)}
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
                onClick={() => onAddEntirePack(pack.id)}
              >
                {missingCount === 0
                  ? '✓ Komplett auf der Liste'
                  : `Alle fehlenden hinzufügen (${missingCount})`}
              </button>
            </div>
          )
        })}
      </div>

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
                <span className="form-label">Hinweis / Details (z. B. Marke, Bio, Sorte)</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. laktosefrei, die grüne Packung…"
                  value={editingItem.specification ?? ''}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, specification: e.target.value })
                  }
                />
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

      {/* Checkout / Complete Shopping Modal */}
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
              <p style={{ margin: 0, fontSize: '0.92rem' }}>
                <strong>{checkedItems.length} abgehakte Artikel</strong> werden aus dem Einkaufswagen entfernt und automatisch im <strong>Verbrauchs-Tracker</strong> gespeichert — so lernt Speisekorb euren Rhythmus.
              </p>
              <label className="form-field">
                <span className="form-label">Kassenbon-Summe in € (optional für Budget-Statistik)</span>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  className="text-input"
                  placeholder="z. B. 42.50"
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
                <Check size={16} /> Abschließen &amp; merken
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Custom Pack Modal */}
      {newPackOpen && (
        <div className="modal-backdrop" onClick={() => setNewPackOpen(false)} role="dialog" aria-modal="true">
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Eigenes Basics-Paket anlegen</h2>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={() => setNewPackOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <label className="form-field">
                <span className="form-label">Paket-Name</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. Grill-Abend oder Wochenend-Basics"
                  value={packTitle}
                  onChange={(e) => setPackTitle(e.target.value)}
                />
              </label>
              <label className="form-field">
                <span className="form-label">Artikel (mit Komma oder Zeilenumbruch trennen)</span>
                <textarea
                  rows={4}
                  className="textarea-input"
                  placeholder="Butter, Frischkäse, Gouda, Brot, Eier"
                  value={packItemsText}
                  onChange={(e) => setPackItemsText(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setNewPackOpen(false)}>
                Abbrechen
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!packTitle.trim() || !packItemsText.trim()}
                onClick={handleCreateCustomPack}
              >
                Paket speichern
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

import { useMemo, useState } from 'react'
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react'
import type {
  BasicBoardItem,
  BasicCollection,
  CategoryId,
  CustomItemTemplate,
  PantryInventory,
  PurchaseRecord,
  ShoppingItem,
  SpendRecord,
  StoreType,
  Unit,
} from '../types'
import { createId } from '../utils/id'
import { formatAmount, formatEuro, inferItemMeta, normalizeKey } from '../utils/ingredients'
import {
  computeConsumptionInsights,
  formatPerWeek,
  getRecentUniquePurchases,
  getSmartRestockSuggestions,
  getWeeklyBasicsRecommendations,
} from '../utils/tracker'
import { ItemIcon } from './ItemIcon'
import type { BasicModalState, CollectionModalState } from './ShoppingModals'

interface ShoppingPlanningPanelsProps {
  items: ShoppingItem[]
  openKeys: Set<string>
  weeklyBasics: BasicBoardItem[]
  basicCollections: BasicCollection[]
  customItems: CustomItemTemplate[]
  purchaseHistory: PurchaseRecord[]
  spendHistory: SpendRecord[]
  budgetEnabled: boolean
  weeklyBudget: number
  pantry: PantryInventory
  onTriggerAddItem: (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
    store?: StoreType
    icon?: string
    sourceType?: 'staple' | 'manual'
  }) => void
  onDeleteCustomItem: (id: string) => void
  onSaveBasicItem: (item: BasicBoardItem) => void
  onDeleteBasicItem: (id: string) => void
  onAddEntireCollection: (collectionId: string) => void
  onDeleteCollection: (id: string) => void
  onUpdateBudget: (patch: { budgetEnabled?: boolean; weeklyBudget?: number }) => void
  onResetTrackerHistory: (loadDemo: boolean) => void
  onOpenBasicModal: (modal: BasicModalState) => void
  onOpenCollectionModal: (modal: CollectionModalState) => void
}

export function ShoppingPlanningPanels({
  items,
  openKeys,
  weeklyBasics,
  basicCollections,
  customItems,
  purchaseHistory,
  spendHistory,
  budgetEnabled,
  weeklyBudget,
  pantry,
  onTriggerAddItem,
  onDeleteCustomItem,
  onSaveBasicItem,
  onDeleteBasicItem,
  onAddEntireCollection,
  onDeleteCollection,
  onUpdateBudget,
  onResetTrackerHistory,
  onOpenBasicModal,
  onOpenCollectionModal,
}: ShoppingPlanningPanelsProps) {
  const [editBasicsMode, setEditBasicsMode] = useState(false)
  const [editCustomMode, setEditCustomMode] = useState(false)
  const [showCollections, setShowCollections] = useState(false)
  const [insightsOpen, setInsightsOpen] = useState(false)
  const [dismissedCurationKeys, setDismissedCurationKeys] = useState<string[]>([])
  const [nowMs] = useState(() => Date.now())

  const smartSuggestions = useMemo(
    () => getSmartRestockSuggestions(purchaseHistory, items, pantry),
    [purchaseHistory, items, pantry]
  )

  const recentQuickItems = useMemo(() => {
    const excluded = new Set<string>([
      ...smartSuggestions.slice(0, 6).map((s) => s.normalizedKey),
      ...customItems.map((c) => c.id),
      ...weeklyBasics.map((b) => normalizeKey(b.name)),
    ])
    return getRecentUniquePurchases(purchaseHistory, items, 10, excluded)
  }, [purchaseHistory, items, smartSuggestions, customItems, weeklyBasics])

  const stapleInsights = useMemo(
    () => computeConsumptionInsights(purchaseHistory, { onlyStaples: true }).slice(0, 8),
    [purchaseHistory]
  )

  const weekSpend = useMemo(() => {
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000
    return spendHistory
      .filter((s) => new Date(s.date).getTime() >= sevenDaysAgo)
      .reduce((acc, s) => acc + s.amount, 0)
  }, [spendHistory, nowMs])

  const recentSpendTotal = useMemo(
    () => spendHistory.slice(0, 4).reduce((s, r) => s + r.amount, 0),
    [spendHistory]
  )

  const basicsCuration = useMemo(() => {
    const raw = getWeeklyBasicsRecommendations(purchaseHistory, weeklyBasics)
    const dismissed = new Set(dismissedCurationKeys)
    return {
      ...raw,
      toAdd: raw.toAdd.filter((s) => !dismissed.has(`add:${s.normalizedKey}`)),
      toRemove: raw.toRemove.filter((s) => !dismissed.has(`rem:${s.basicId}`)),
    }
  }, [purchaseHistory, weeklyBasics, dismissedCurationKeys])

  return (
    <>
      {/* 3. MEINE SACHEN, FÄLLIG & ZULETZT PILLS */}
      {customItems.length > 0 && (
        <div className="my-items-card">
          <div className="my-items-head">
            <span className="recent-strip-label" style={{ color: 'var(--ink-primary)' }}>
              <Bookmark size={13} color="var(--terracotta)" />
              <span>Meine Sachen ({customItems.length})</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '2px 8px', fontSize: '0.74rem' }}
              onClick={() => setEditCustomMode((v) => !v)}
            >
              {editCustomMode ? 'Fertig' : 'Verwalten'}
            </button>
          </div>
          <div className="my-items-grid">
            {customItems.map((c) => {
              const onList = openKeys.has(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  className={`recent-quick-pill my-item-pill ${onList ? 'on-list' : ''} ${
                    editCustomMode ? 'editing' : ''
                  }`}
                  onClick={() => {
                    if (editCustomMode) {
                      onDeleteCustomItem(c.id)
                    } else {
                      onTriggerAddItem({
                        name: c.name,
                        amount: c.defaultAmount,
                        unit: c.defaultUnit,
                        specification: c.specification,
                        category: c.category,
                        store: c.store,
                        icon: c.icon,
                        sourceType: 'staple',
                      })
                    }
                  }}
                >
                  <ItemIcon name={c.name} fallback={c.icon} size={18} />
                  <span>{c.name}</span>
                  {editCustomMode ? (
                    <X size={13} color="var(--terracotta)" />
                  ) : onList ? (
                    <Check size={13} color="var(--sage)" />
                  ) : (
                    <span className="my-item-pill-qty">
                      {formatAmount(c.defaultAmount, c.defaultUnit)}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      )}

      {smartSuggestions.length > 0 && (
        <div className="recent-strip-wrap" style={{ marginTop: 10 }}>
          <span className="recent-strip-label" style={{ color: 'var(--ochre)' }}>
            <Sparkles size={13} />
            Fällig:
          </span>
          <div className="recent-strip">
            {smartSuggestions.slice(0, 6).map((s) => (
              <button
                key={s.normalizedKey}
                type="button"
                className="recent-quick-pill"
                onClick={() =>
                  onTriggerAddItem({
                    name: s.itemName,
                    category: s.category,
                    sourceType: 'staple',
                  })
                }
              >
                <ItemIcon name={s.itemName} fallback={s.icon} size={16} />
                <span>{s.itemName}</span>
                <Plus size={12} />
              </button>
            ))}
          </div>
        </div>
      )}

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
                  onTriggerAddItem({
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

      {/* 4. WOCHEN-BASICS BOARD */}
      <div className="section-heading" style={{ marginTop: 24, flexWrap: 'wrap' }}>
        <h2>Wochen-Basics</h2>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            id="btn-add-basic"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              onOpenBasicModal({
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
            <Plus size={14} /> Neu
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

      {/* Smart Wochen-Basics Curation (Add frequent 1-2 week staples / Remove rarely bought ones) */}
      {(basicsCuration.toAdd.length > 0 || basicsCuration.toRemove.length > 0) && (
        <div className="basics-curation-card">
          {basicsCuration.toAdd.length > 0 && (
            <div className="basics-curation-group">
              <div className="basics-curation-title">
                <Sparkles size={14} color="var(--sage)" />
                <span>Häufig gekauft — zu Wochen-Basics aufnehmen?</span>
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
                        const meta = inferItemMeta(s.itemName, s.category, customItems)
                        onSaveBasicItem({
                          id: createId(`basic-${s.normalizedKey}`),
                          name: s.itemName,
                          amount: meta.defaultAmount,
                          unit: s.unit ?? meta.defaultUnit,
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
                <span>Selten gekauft — aus Wochen-Basics entfernen?</span>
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
                  onOpenBasicModal({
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
                  onTriggerAddItem({
                    name: entry.name,
                    amount: entry.amount,
                    unit: entry.unit,
                    specification: entry.specification,
                    category: entry.category,
                    store: entry.store,
                    icon: entry.icon,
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
                    ? '✓ Auf Liste'
                    : formatAmount(entry.amount, entry.unit)}
              </span>
              {entry.specification && <span className="tile-pack-hint">{entry.specification}</span>}
            </button>
          )
        })}
      </div>

      {/* Collapsible Quick-Add Collections */}
      {showCollections && (
        <div style={{ marginTop: 8, marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span className="form-label">Schnell-Sammlungen</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenCollectionModal({ title: '', itemsText: '' })}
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
                          onOpenCollectionModal({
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
                            onTriggerAddItem({
                              name: pItem.name,
                              amount: pItem.amount,
                              unit: pItem.unit,
                              category: pItem.category,
                              store: pItem.store,
                              icon: pItem.icon,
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

      {/* 5. QUIET COLLAPSIBLE AUSGABEN & ALLTAGS-VERBRAUCH PANEL */}
      <div className="surface-card" style={{ marginTop: 8 }}>
        <button
          type="button"
          className="admin-accordion-btn"
          onClick={() => setInsightsOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <TrendingUp size={17} color="var(--terracotta)" />
            <span>Ausgaben &amp; Alltags-Verbrauch</span>
            {weekSpend > 0 && (
              <span className="tier-tag" style={{ fontWeight: 700 }}>
                7 Tage: {formatEuro(weekSpend)}
              </span>
            )}
          </span>
          {insightsOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {insightsOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div className="admin-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={budgetEnabled}
                    onChange={(e) => onUpdateBudget({ budgetEnabled: e.target.checked })}
                    style={{ width: 17, height: 17, accentColor: 'var(--terracotta)' }}
                  />
                  Wochenbudget verfolgen
                </label>

                {budgetEnabled && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      {formatEuro(weekSpend)} /
                    </span>
                    <input
                      type="number"
                      min={10}
                      max={600}
                      step={5}
                      className="text-input"
                      style={{ width: 80, padding: '6px 8px', textAlign: 'right' }}
                      value={weeklyBudget}
                      onChange={(e) =>
                        onUpdateBudget({ weeklyBudget: Math.max(10, Number(e.target.value) || 80) })
                      }
                    />
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>€</span>
                  </div>
                )}
              </div>

              {budgetEnabled && (
                <div className="budget-track">
                  <div
                    className={`budget-fill ${
                      weekSpend > weeklyBudget
                        ? 'over'
                        : weekSpend > weeklyBudget * 0.85
                          ? 'warn'
                          : ''
                    }`}
                    style={{
                      width: `${Math.min(100, Math.round((weekSpend / Math.max(1, weeklyBudget)) * 100))}%`,
                    }}
                  />
                </div>
              )}

              {spendHistory.length > 0 ? (
                <p className="muted-note">
                  Letzte {Math.min(4, spendHistory.length)} Einkäufe zusammen:{' '}
                  <strong>{formatEuro(recentSpendTotal)}</strong>
                </p>
              ) : (
                <p className="muted-note">
                  Beim Abschließen eines Einkaufs kannst du optional den Kassenbon-Betrag eintragen.
                </p>
              )}
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <strong style={{ fontSize: '0.88rem' }}>
                  Wöchentlicher Alltags-Verbrauch (ohne Rezepte)
                </strong>
                {purchaseHistory.length === 0 ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onResetTrackerHistory(true)}
                  >
                    <RefreshCw size={13} /> Vorschau
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => onResetTrackerHistory(false)}
                  >
                    <Trash2 size={13} /> Zurücksetzen
                  </button>
                )}
              </div>

              {stapleInsights.length === 0 ? (
                <p className="muted-note">
                  Nach 2–3 abgeschlossenen Einkäufen siehst du hier automatisch euren Schnitt pro Woche (z. B. Milch, Eier, Frischkäse).
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {stapleInsights.map((ins) => (
                    <div key={ins.normalizedKey} className="insight-row">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                        <ItemIcon name={ins.itemName} fallback={ins.icon} size={20} />
                        <span>{ins.itemName}</span>
                      </span>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          color: ins.status === 'overdue' ? 'var(--terracotta)' : 'var(--ink-secondary)',
                        }}
                      >
                        Ø {formatPerWeek(ins.perWeek)} · vor {Math.round(ins.daysSinceLast)} T.
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

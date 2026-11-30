import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Share2,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react'
import {
  CATEGORIES,
  GROCERY_CATALOG,
  STORE_LABELS,
  SUPERMARKETS,
} from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type { ReceiptScanCommitPayload } from '../store/stateActions'
import type {
  ActiveShopper,
  BasicBoardItem,
  BasicCollection,
  CategoryId,
  CustomItemTemplate,
  PantryInventory,
  PurchaseRecord,
  ShoppingItem,
  SpendRecord,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { resolveAisleOrder } from '../utils/exportShare'
import { createId } from '../utils/id'
import { formatAmount, formatEuro, inferItemMeta, normalizeKey } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { parseQuickAddEntries } from '../utils/smartItemMeta'
import {
  computeConsumptionInsights,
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
  customItems: CustomItemTemplate[]
  purchaseHistory: PurchaseRecord[]
  spendHistory: SpendRecord[]
  budgetEnabled: boolean
  weeklyBudget: number
  pantry: PantryInventory
  activeShopper: ActiveShopper | null
  currentMemberName: string
  geminiApiKey: string
  onChangeSupermarket: (store: SupermarketId) => void
  onUpdateCustomAisleOrder: (order: CategoryId[]) => void
  onUpdateBudget: (patch: { budgetEnabled?: boolean; weeklyBudget?: number }) => void
  onResetTrackerHistory: (loadDemo: boolean) => void
  onToggleItem: (itemId: string) => void
  onAddManualItem: (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
    store?: StoreType
    icon?: string
    sourceType?: 'staple' | 'manual'
  }) => void
  onUpdateItem: (itemId: string, patch: Partial<ShoppingItem>) => void
  onDeleteItem: (itemId: string) => void
  onDeleteCustomItem: (id: string) => void
  onSaveBasicItem: (item: BasicBoardItem) => void
  onDeleteBasicItem: (id: string) => void
  onAddEntireCollection: (collectionId: string) => void
  onSaveCustomCollection: (col: BasicCollection) => void
  onDeleteCollection: (id: string) => void
  onCompleteShopping: (actualSpend?: number) => void
  onApplyReceiptScan: (payload: ReceiptScanCommitPayload) => void
  onToggleShoppingNow: () => void
  onNotifyToast: (msg: string) => void
}

interface SearchCandidate {
  key: string
  name: string
  amount: number
  unit: Unit
  category: CategoryId
  store: StoreType
  icon: string
  specification?: string
  badge?: string
  score: number
}

export function ShoppingList({
  items,
  supermarket,
  customAisleOrder,
  weeklyBasics,
  basicCollections,
  customItems,
  purchaseHistory,
  spendHistory,
  budgetEnabled,
  weeklyBudget,
  pantry,
  activeShopper,
  currentMemberName,
  geminiApiKey,
  onChangeSupermarket,
  onUpdateCustomAisleOrder,
  onUpdateBudget,
  onResetTrackerHistory,
  onToggleItem,
  onAddManualItem,
  onUpdateItem,
  onDeleteItem,
  onDeleteCustomItem,
  onSaveBasicItem,
  onDeleteBasicItem,
  onAddEntireCollection,
  onSaveCustomCollection,
  onDeleteCollection,
  onCompleteShopping,
  onApplyReceiptScan,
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
  const [editCustomMode, setEditCustomMode] = useState(false)
  const [basicModal, setBasicModal] = useState<BasicModalState | null>(null)

  const [showCollections, setShowCollections] = useState(false)
  const [colModal, setColModal] = useState<CollectionModalState | null>(null)
  const [insightsOpen, setInsightsOpen] = useState(false)
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null)
  const justAddedTimerRef = useRef<number | null>(null)
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current) window.clearTimeout(justAddedTimerRef.current)
    }
  }, [])

  const armQuickAdjust = (key: string) => {
    if (!key) return
    setJustAddedKey(key)
    if (justAddedTimerRef.current) window.clearTimeout(justAddedTimerRef.current)
    justAddedTimerRef.current = window.setTimeout(() => {
      setJustAddedKey(null)
    }, 9000)
  }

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

  const parsedQuickEntries = useMemo(
    () => parseQuickAddEntries(quickInput),
    [quickInput]
  )

  const searchPreview = useMemo(() => {
    if (parsedQuickEntries.length === 0) {
      return {
        multiEntries: [] as typeof parsedQuickEntries,
        candidates: [] as SearchCandidate[],
        customNewOption: null as SearchCandidate | null,
      }
    }

    if (parsedQuickEntries.length > 1) {
      return {
        multiEntries: parsedQuickEntries,
        candidates: [] as SearchCandidate[],
        customNewOption: null as SearchCandidate | null,
      }
    }

    const entry = parsedQuickEntries[0]
    const q = entry.name.toLowerCase()
    const qKey = normalizeKey(entry.name)
    if (!q || !qKey) {
      return {
        multiEntries: [],
        candidates: [],
        customNewOption: null,
      }
    }

    const byKey = new Map<string, SearchCandidate>()

    const resolveQty = (defaultAmt: number, defaultUnit: Unit) => {
      const unit = entry.explicitUnit ?? defaultUnit
      if (
        entry.explicitAmount !== undefined &&
        entry.explicitUnit === undefined &&
        (defaultUnit === 'g' || defaultUnit === 'ml') &&
        entry.explicitAmount < 20
      ) {
        return { amount: entry.explicitAmount, unit: 'Pack.' as Unit }
      }
      return {
        amount: entry.explicitAmount ?? (entry.explicitUnit ? 1 : defaultAmt),
        unit,
      }
    }

    // 1. Household's own learned / custom items ("Meine Sachen")
    for (const c of customItems) {
      const cLower = c.name.toLowerCase()
      if (cLower.includes(q) || c.id.includes(qKey)) {
        const score = c.id === qKey ? 105 : cLower.startsWith(q) ? 95 : 80
        const qty = resolveQty(c.defaultAmount, c.defaultUnit)
        byKey.set(c.id, {
          key: c.id,
          name: c.name,
          amount: qty.amount,
          unit: qty.unit,
          category: c.category,
          store: c.store,
          icon: c.icon,
          specification: entry.specification ?? c.specification,
          badge: 'Meine Sachen',
          score,
        })
      }
    }

    // 2. Household's Wochen-Basics
    for (const b of weeklyBasics) {
      const bKey = normalizeKey(b.name)
      const bLower = b.name.toLowerCase()
      if (!byKey.has(bKey) && (bLower.includes(q) || bKey.includes(qKey))) {
        const score = bKey === qKey ? 102 : bLower.startsWith(q) ? 92 : 76
        const qty = resolveQty(b.amount, b.unit)
        byKey.set(bKey, {
          key: bKey,
          name: b.name,
          amount: qty.amount,
          unit: qty.unit,
          category: b.category,
          store: b.store,
          icon: b.icon,
          specification: entry.specification ?? b.specification,
          badge: 'Basic',
          score,
        })
      }
    }

    // 3. Built-in German Grocery & Drogerie Catalog (exact & prefix ranked above substring!)
    for (const c of GROCERY_CATALOG) {
      const cKey = normalizeKey(c.name)
      if (byKey.has(cKey)) continue
      const cLower = c.name.toLowerCase()
      const kwExact = c.keywords?.some((kw) => kw === q || normalizeKey(kw) === qKey)
      const kwPrefix = c.keywords?.some((kw) => kw.startsWith(q))
      const kwSub = c.keywords?.some((kw) => kw.includes(q))

      if (cLower.includes(q) || kwSub) {
        const score =
          cKey === qKey || cLower === q
            ? 100
            : kwExact
              ? 94
              : cLower.startsWith(q)
                ? 88
                : kwPrefix
                  ? 78
                  : 65
        const defAmt = c.defaultAmount ?? 1
        const defUnit = c.defaultUnit ?? 'Stk'
        const qty = resolveQty(defAmt, defUnit)
        byKey.set(cKey, {
          key: cKey,
          name: c.name,
          amount: qty.amount,
          unit: qty.unit,
          category: c.category,
          store: c.store ?? CATEGORIES[c.category].defaultStore,
          icon: c.icon,
          specification: entry.specification,
          score,
        })
      }
    }

    const candidates = Array.from(byKey.values())
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'de'))
      .slice(0, 6)

    // 4. Universal Bring!-style "Add anything" option whenever the exact typed item is new!
    const hasExactKey = byKey.has(qKey) || candidates.some((c) => c.score >= 94 && c.key === qKey)
    let customNewOption: SearchCandidate | null = null
    if (!hasExactKey) {
      const meta = inferItemMeta(entry.name, undefined, customItems)
      const qty = resolveQty(meta.defaultAmount, meta.defaultUnit)
      customNewOption = {
        key: qKey,
        name: entry.name,
        amount: qty.amount,
        unit: qty.unit,
        category: meta.category,
        store: meta.store,
        icon: meta.icon,
        specification: entry.specification,
        badge: 'Neu',
        score: 110,
      }
    }

    return {
      multiEntries: [],
      candidates,
      customNewOption,
    }
  }, [parsedQuickEntries, customItems, weeklyBasics])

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

  const showStoreFilter =
    storeCounts.drogerie > 0 || storeCounts.bakery > 0 || storeFilter !== 'all'

  const justAddedItem = useMemo(() => {
    if (!justAddedKey) return null
    return items.find((i) => !i.checked && i.normalizedKey === justAddedKey) ?? null
  }, [items, justAddedKey])

  const justAddedPresets = useMemo((): Array<{ label: string; amount: number; unit: Unit }> => {
    if (!justAddedItem) return []
    const u = justAddedItem.unit ?? 'Stk'
    if (u === 'g' || u === 'kg') {
      return [
        { label: '250 g', amount: 250, unit: 'g' },
        { label: '500 g', amount: 500, unit: 'g' },
        { label: '1 kg', amount: 1, unit: 'kg' },
        { label: '1 Pack.', amount: 1, unit: 'Pack.' },
      ]
    }
    if (u === 'l' || u === 'ml') {
      return [
        { label: '500 ml', amount: 500, unit: 'ml' },
        { label: '1 l', amount: 1, unit: 'l' },
        { label: '1,5 l', amount: 1.5, unit: 'l' },
        { label: '2 l', amount: 2, unit: 'l' },
      ]
    }
    if (u === 'Becher' || u === 'Dose' || u === 'Bund') {
      return [
        { label: `1 ${u}`, amount: 1, unit: u },
        { label: `2 ${u}`, amount: 2, unit: u },
        { label: `3 ${u}`, amount: 3, unit: u },
        { label: '1 Pack.', amount: 1, unit: 'Pack.' },
      ]
    }
    return [
      { label: '1 Stk', amount: 1, unit: 'Stk' },
      { label: '2 Stk', amount: 2, unit: 'Stk' },
      { label: '3 Stk', amount: 3, unit: 'Stk' },
      { label: '1 Pack.', amount: 1, unit: 'Pack.' },
    ]
  }, [justAddedItem])

  const triggerAddItem = (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    category?: CategoryId
    store?: StoreType
    icon?: string
    sourceType?: 'staple' | 'manual'
  }) => {
    const meta = inferItemMeta(payload.name, payload.category, customItems)
    const targetStore = payload.store ?? meta.store
    if (storeFilter !== 'all' && storeFilter !== targetStore) {
      setStoreFilter('all')
    }
    onAddManualItem(payload)
    armQuickAdjust(normalizeKey(payload.name))
  }

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (parsedQuickEntries.length === 0) return
    for (const entry of parsedQuickEntries) {
      triggerAddItem({
        name: entry.name,
        amount: entry.explicitAmount,
        unit: entry.explicitUnit,
        specification: entry.specification,
        sourceType: 'staple',
      })
    }
    setQuickInput('')
  }

  const handlePingHousehold = async () => {
    const storeName = SUPERMARKETS[supermarket].label
    const msg = `🛒 ${currentMemberName} geht jetzt einkaufen (${storeName}, ${storeCounts.all} Artikel auf der Liste). Braucht noch jemand etwas? Einfach schnell in Speisekorb ergänzen!`
    const res = await shareTextOrCopy('Ich gehe jetzt einkaufen', msg)
    onNotifyToast(res === 'shared' ? 'Nachricht geteilt' : 'Nachricht kopiert')
  }

  const handleSaveBasicModal = () => {
    if (!basicModal || !basicModal.name.trim()) return
    const cleanName = basicModal.name.trim()
    const meta = inferItemMeta(cleanName, basicModal.category, customItems)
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
        const meta = inferItemMeta(name, undefined, customItems)
        return {
          name,
          amount: meta.defaultAmount,
          unit: meta.defaultUnit,
          category: meta.category,
          store: meta.store,
          icon: meta.icon,
        }
      }),
    }
    onSaveCustomCollection(col)
    setColModal(null)
  }

  const showAutocomplete =
    searchPreview.multiEntries.length > 1 ||
    Boolean(searchPreview.customNewOption) ||
    searchPreview.candidates.length > 0

  return (
    <section aria-labelledby="shopping-heading">
      {/* Calm 1-Line Header */}
      <div className="page-head">
        <h1 id="shopping-heading" className="page-title">
          Einkaufen
        </h1>

        <div className="page-head-actions">
          <select
            aria-label="Supermarkt-Reihenfolge"
            className="select-input select-compact"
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
              title="Eigene Abteilungs-Reihenfolge bearbeiten"
              aria-label="Abteilungs-Reihenfolge bearbeiten"
              onClick={() => setAisleModalOpen(true)}
            >
              <ArrowUpDown size={15} />
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            aria-label={viewMode === 'tiles' ? 'Als Liste anzeigen' : 'Als Kacheln anzeigen'}
            title={viewMode === 'tiles' ? 'Listenansicht' : 'Kachelansicht'}
            onClick={() => setViewMode((m) => (m === 'tiles' ? 'list' : 'tiles'))}
          >
            {viewMode === 'tiles' ? <List size={16} /> : <LayoutGrid size={16} />}
          </button>

          {openItems.length > 0 && (
            <button
              type="button"
              id="btn-share-list"
              className="btn btn-secondary btn-icon"
              onClick={() => setShareOpen(true)}
              aria-label="Liste teilen"
              title="Liste teilen oder kopieren"
            >
              <Share2 size={15} />
            </button>
          )}

          <button
            type="button"
            id="btn-scan-receipt"
            className="btn btn-secondary btn-sm"
            onClick={() => setCheckoutOpen(true)}
            title="Kassenbon fotografieren oder Screenshot hochladen"
          >
            <Receipt size={14} />
            <span>Bon</span>
          </button>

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
        </div>
      </div>

      {activeShopper && (
        <div className="banner banner-shopper">
          <div className="banner-text">
            <ShoppingCart size={17} color="var(--sage)" />
            <span>
              <strong>{activeShopper.memberName}</strong> kauft gerade ein (
              {SUPERMARKETS[activeShopper.store]?.label ?? 'Supermarkt'})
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

      {/* Bring!-Style Universal Search & Quick Add Bar */}
      <form className="quick-add-box" onSubmit={handleQuickSubmit}>
        <div className="quick-add-row">
          <div className="quick-input-wrap">
            <input
              id="shopping-quick-add"
              type="text"
              className="text-input"
              placeholder="Alles suchen oder frei eintippen (z. B. Deo, Sprühdeo, 500g Erdbeeren)…"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              autoComplete="off"
            />
            {quickInput && (
              <button
                type="button"
                className="quick-input-clear"
                aria-label="Eingabe löschen"
                onClick={() => setQuickInput('')}
              >
                <X size={15} />
              </button>
            )}
          </div>
          <button type="submit" className="btn btn-primary btn-icon-lg" aria-label="Hinzufügen">
            <Plus size={19} />
          </button>
        </div>

        {showAutocomplete && (
          <div className="autocomplete-panel" role="listbox">
            {searchPreview.multiEntries.length > 1 ? (
              <button
                type="button"
                className="autocomplete-item autocomplete-new-item"
                onClick={() => {
                  for (const entry of searchPreview.multiEntries) {
                    triggerAddItem({
                      name: entry.name,
                      amount: entry.explicitAmount,
                      unit: entry.explicitUnit,
                      specification: entry.specification,
                      sourceType: 'staple',
                    })
                  }
                  setQuickInput('')
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>
                  <Plus size={18} color="var(--terracotta)" />
                  <span>
                    Alle {searchPreview.multiEntries.length} Artikel hinzufügen:{' '}
                    {searchPreview.multiEntries.map((m) => m.name).join(', ')}
                  </span>
                </span>
              </button>
            ) : (
              <>
                {searchPreview.customNewOption && (
                  <button
                    key={`new-${searchPreview.customNewOption.key}`}
                    type="button"
                    className="autocomplete-item autocomplete-new-item"
                    onClick={() => {
                      const opt = searchPreview.customNewOption!
                      triggerAddItem({
                        name: opt.name,
                        amount: opt.amount,
                        unit: opt.unit,
                        specification: opt.specification,
                        category: opt.category,
                        store: opt.store,
                        icon: opt.icon,
                        sourceType: 'staple',
                      })
                      setQuickInput('')
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700 }}>
                      <ItemIcon
                        name={searchPreview.customNewOption.name}
                        fallback={searchPreview.customNewOption.icon}
                        size={26}
                      />
                      <span>
                        „{searchPreview.customNewOption.name}“ hinzufügen
                      </span>
                    </span>
                    <span className="autocomplete-meta">
                      <span className="autocomplete-qty">
                        {formatAmount(
                          searchPreview.customNewOption.amount,
                          searchPreview.customNewOption.unit
                        )}
                      </span>
                      <span>
                        {STORE_LABELS[searchPreview.customNewOption.store].label}
                      </span>
                    </span>
                  </button>
                )}

                {searchPreview.candidates.map((cand) => {
                  const alreadyOpen = openKeys.has(cand.key)
                  return (
                    <button
                      key={cand.key}
                      type="button"
                      className="autocomplete-item"
                      onClick={() => {
                        triggerAddItem({
                          name: cand.name,
                          amount: cand.amount,
                          unit: cand.unit,
                          specification: cand.specification,
                          category: cand.category,
                          store: cand.store,
                          icon: cand.icon,
                          sourceType: 'staple',
                        })
                        setQuickInput('')
                      }}
                    >
                      <span
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          fontWeight: 600,
                          minWidth: 0,
                        }}
                      >
                        <ItemIcon name={cand.name} fallback={cand.icon} size={25} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {cand.name}
                        </span>
                        {cand.badge && <span className="autocomplete-badge">{cand.badge}</span>}
                      </span>
                      <span className="autocomplete-meta">
                        <span className={`autocomplete-qty ${alreadyOpen ? 'on-list' : ''}`}>
                          {alreadyOpen
                            ? `✓ +${formatAmount(cand.amount, cand.unit)}`
                            : formatAmount(cand.amount, cand.unit)}
                        </span>
                        <span>{STORE_LABELS[cand.store].label}</span>
                      </span>
                    </button>
                  )
                })}
              </>
            )}
          </div>
        )}
      </form>

      {/* Instant 1-Tap Quantity & Icon Quick-Adjust Bar after adding any item */}
      {justAddedItem && (
        <div className="quick-adjust-bar" role="region" aria-label="Menge schnell anpassen">
          <div className="quick-adjust-top">
            <span className="quick-adjust-title">
              <ItemIcon name={justAddedItem.name} fallback={justAddedItem.icon} size={20} />
              <strong>{justAddedItem.name}</strong>
              <span className="quick-adjust-current">
                {justAddedItem.displayAmount ||
                  formatAmount(justAddedItem.amount, justAddedItem.unit)}
              </span>
            </span>
            <button
              type="button"
              className="quick-adjust-close"
              aria-label="Mengenauswahl schließen"
              onClick={() => setJustAddedKey(null)}
            >
              <X size={14} />
            </button>
          </div>
          <div className="quick-adjust-chips">
            {justAddedPresets.map((preset) => {
              const active =
                justAddedItem.amount === preset.amount && justAddedItem.unit === preset.unit
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`quick-adjust-chip ${active ? 'active' : ''}`}
                  onClick={() => {
                    onUpdateItem(justAddedItem.id, { amount: preset.amount, unit: preset.unit })
                    armQuickAdjust(justAddedItem.normalizedKey)
                  }}
                >
                  {preset.label}
                </button>
              )
            })}
            <button
              type="button"
              className="quick-adjust-chip edit"
              onClick={() => {
                setEditingItem(justAddedItem)
                setJustAddedKey(null)
              }}
            >
              <SlidersHorizontal size={12} />
              <span>Mehr / Icon</span>
            </button>
          </div>
        </div>
      )}

      {/* Store Filter Tabs — only visible if Drogerie or Bäcker items exist */}
      {showStoreFilter && (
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
          {storeCounts.drogerie > 0 && (
            <button
              type="button"
              className={`chip ${storeFilter === 'drogerie' ? 'active' : ''}`}
              onClick={() => setStoreFilter('drogerie')}
            >
              Drogerie ({storeCounts.drogerie})
            </button>
          )}
          {storeCounts.bakery > 0 && (
            <button
              type="button"
              className={`chip ${storeFilter === 'bakery' ? 'active' : ''}`}
              onClick={() => setStoreFilter('bakery')}
            >
              Bäcker ({storeCounts.bakery})
            </button>
          )}
        </div>
      )}

      {/* 1. ACTIVE BUY ITEMS FIRST (so you never scroll past suggestions in the store!) */}
      {openItems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 18 }}>
          <p style={{ margin: '0 0 4px', fontSize: '0.98rem', fontWeight: 700 }}>
            Einkaufsliste ist leer
          </p>
          <p className="muted-note">
            Tippe unten auf deine Basics oder plane Gerichte ein.
          </p>
        </div>
      ) : (
        groupedOpen.map(({ category, items: catItems }) => (
          <div key={category.id} style={{ marginBottom: 16 }}>
            <div className="section-heading" style={{ marginTop: 6, marginBottom: 8 }}>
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

      {/* 2. CHECKED / IN CART SECTION */}
      {checkedItems.length > 0 && (
        <div style={{ marginTop: 20, marginBottom: 22 }}>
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

          {viewMode === 'tiles' ? (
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
          ) : (
            <div className="compact-list">
              {checkedItems.map((item) => (
                <div
                  key={item.id}
                  className="compact-row checked"
                  onClick={() => onToggleItem(item.id)}
                >
                  <button type="button" className="compact-check" aria-label="Wieder öffnen">
                    <Check size={13} />
                  </button>
                  <ItemIcon name={item.name} fallback={item.icon} size={24} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: '0.9rem',
                        textDecoration: 'line-through',
                      }}
                    >
                      {item.name}
                    </div>
                  </div>
                  <span style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                    {item.displayAmount || formatAmount(item.amount, item.unit)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                      triggerAddItem({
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
                  triggerAddItem({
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
                  triggerAddItem({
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
                  triggerAddItem({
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
                            triggerAddItem({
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

      {/* Extracted Modals */}
      {editingItem && (
        <EditShoppingItemModal
          item={editingItem}
          isPinnedBasic={weeklyBasics.some(
            (b) => normalizeKey(b.name) === editingItem.normalizedKey
          )}
          onChange={setEditingItem}
          onPinToBasics={() => {
            onSaveBasicItem({
              id: createId(`basic-${editingItem.normalizedKey}`),
              name: editingItem.name,
              amount: editingItem.amount ?? 1,
              unit: editingItem.unit ?? 'Stk',
              category: editingItem.category,
              store: editingItem.store,
              icon: editingItem.icon,
              specification: editingItem.specification?.trim() || undefined,
            })
          }}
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
              icon: editingItem.icon,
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
          allShoppingItems={items}
          geminiApiKey={geminiApiKey}
          onClose={() => setCheckoutOpen(false)}
          onConfirm={(spend) => {
            onCompleteShopping(spend)
            setCheckoutOpen(false)
          }}
          onApplyReceiptScan={(payload) => {
            onApplyReceiptScan(payload)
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
            onNotifyToast('Sortierung gespeichert')
          }}
          onClose={() => setAisleModalOpen(false)}
        />
      )}
    </section>
  )
}

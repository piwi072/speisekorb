import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Check,
  CheckCircle2,
  CloudOff,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  Share2,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sun,
  WifiOff,
  X,
} from 'lucide-react'
import {
  CATEGORIES,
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
import {
  CATALOG_SEARCH_INDEX,
  formatAmount,
  inferItemMeta,
  normalizeKey,
} from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { parseQuickAddEntries } from '../utils/smartItemMeta'
import { loadShoppingUiPrefs, saveShoppingUiPrefs, type SyncStatus } from '../utils/sync'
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
import { ShoppingPlanningPanels } from './ShoppingPlanningPanels'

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
  isOnline: boolean
  syncStatus: SyncStatus
  hasPendingSync: boolean
  onRetrySync: () => void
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

function triggerHapticTap(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(12)
    }
  } catch {
    // ignore on unsupported devices
  }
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
  isOnline,
  syncStatus,
  hasPendingSync,
  onRetrySync,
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
  const initialPrefs = useMemo(() => loadShoppingUiPrefs(), [])
  const [quickInput, setQuickInput] = useState('')
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>(initialPrefs.viewMode)
  const [storeMode, setStoreMode] = useState<boolean>(initialPrefs.storeMode)
  const [showQuickAddInStore, setShowQuickAddInStore] = useState(false)
  const [showPlanningInStore, setShowPlanningInStore] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [storeFilter, setStoreFilter] = useState<'all' | StoreType>('all')
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [aisleModalOpen, setAisleModalOpen] = useState(false)
  const [basicModal, setBasicModal] = useState<BasicModalState | null>(null)
  const [colModal, setColModal] = useState<CollectionModalState | null>(null)
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null)

  const justAddedTimerRef = useRef<number | null>(null)
  const quickInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    saveShoppingUiPrefs({ viewMode, storeMode })
  }, [viewMode, storeMode])

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current) window.clearTimeout(justAddedTimerRef.current)
    }
  }, [])

  // Keep phone screen awake in Laden-Modus (automatically re-acquires when unlocking in the aisle)
  useEffect(() => {
    if (!storeMode || typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return
    }
    let sentinel: WakeLockSentinel | null = null
    let cancelled = false

    const requestLock = () => {
      if (cancelled || document.visibilityState === 'hidden') return
      navigator.wakeLock
        .request('screen')
        .then((lock) => {
          if (cancelled) {
            void lock.release()
            return
          }
          sentinel = lock
          setWakeLockActive(true)
          lock.addEventListener('release', () => {
            if (!cancelled) setWakeLockActive(false)
          })
        })
        .catch(() => {
          if (!cancelled) setWakeLockActive(false)
        })
    }

    requestLock()
    const onVisibility = () => {
      if (document.visibilityState === 'visible') requestLock()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      cancelled = true
      setWakeLockActive(false)
      document.removeEventListener('visibilitychange', onVisibility)
      if (sentinel) void sentinel.release()
    }
  }, [storeMode])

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

    // 3. Pre-indexed German Grocery & Drogerie Catalog (zero regex work per keystroke!)
    for (const idx of CATALOG_SEARCH_INDEX) {
      const cKey = idx.normKey
      if (byKey.has(cKey)) continue
      const c = idx.item
      const cLower = idx.lowerName
      const kwExact = idx.keywordsLower.includes(q) || idx.keywordsNorm.includes(qKey)
      const kwPrefix = idx.keywordsLower.some((kw) => kw.startsWith(q))
      const kwSub = idx.keywordsLower.some((kw) => kw.includes(q))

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

  const totalTripItems = filteredItems.length
  const cartProgressPct =
    totalTripItems > 0 ? Math.round((checkedItems.length / totalTripItems) * 100) : 0

  const showOfflineBanner =
    !isOnline || syncStatus === 'offline' || syncStatus === 'error' || hasPendingSync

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

  const handleToggleWithHaptics = (itemId: string) => {
    triggerHapticTap()
    onToggleItem(itemId)
  }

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

  const scrollToAisle = (catId: CategoryId) => {
    const el = document.getElementById(`aisle-section-${catId}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const showAutocomplete =
    searchPreview.multiEntries.length > 1 ||
    Boolean(searchPreview.customNewOption) ||
    searchPreview.candidates.length > 0

  return (
    <section
      aria-labelledby="shopping-heading"
      className={storeMode ? 'shopping-store-mode' : undefined}
    >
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
            id="btn-store-mode"
            className={`btn btn-sm ${storeMode ? 'btn-sage' : 'btn-secondary'}`}
            aria-pressed={storeMode}
            title="Ein-Daumen-Laden-Modus mit großen Abhak-Zonen, Gang-Navigation & aktivem Display"
            onClick={() => {
              const next = !storeMode
              setStoreMode(next)
              if (!next) {
                setShowQuickAddInStore(false)
                setShowPlanningInStore(false)
              }
            }}
          >
            <ShoppingBag size={14} />
            <span>{storeMode ? 'Im Laden ✓' : 'Im Laden'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-icon"
            aria-label={viewMode === 'tiles' ? 'Als Liste anzeigen' : 'Als Kacheln anzeigen'}
            title={viewMode === 'tiles' ? 'Listenansicht' : 'Kachelansicht'}
            onClick={() => setViewMode((m) => (m === 'tiles' ? 'list' : 'tiles'))}
          >
            {viewMode === 'tiles' ? <List size={16} /> : <LayoutGrid size={16} />}
          </button>

          {openItems.length > 0 && !storeMode && (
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

          {!storeMode && (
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
          )}

          {!activeShopper && !storeMode && (
            <button
              type="button"
              id="btn-going-shopping"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                onToggleShoppingNow()
                setStoreMode(true)
              }}
              title="Familie informieren und Laden-Modus starten"
            >
              <ShoppingCart size={14} />
              <span className="hide-xs">Losgehen</span>
            </button>
          )}
        </div>
      </div>

      {/* Clear Offline & Pending Cloud Sync Feedback Banner */}
      {showOfflineBanner && (
        <div
          className={`offline-status-banner ${!isOnline || syncStatus === 'offline' ? 'offline' : syncStatus === 'error' ? 'error' : 'syncing'}`}
          role="status"
          aria-live="polite"
        >
          <div className="offline-status-text">
            {!isOnline || syncStatus === 'offline' ? (
              <WifiOff size={15} />
            ) : syncStatus === 'error' ? (
              <CloudOff size={15} />
            ) : (
              <RefreshCw size={15} className="spin-icon" />
            )}
            <span>
              {!isOnline
                ? 'Offline — alles wird lokal sicher gespeichert'
                : syncStatus === 'offline'
                  ? hasPendingSync
                    ? 'Cloud gerade nicht erreichbar — Änderungen warten lokal'
                    : 'Offline-Modus aktiv — lokal gespeichert'
                  : syncStatus === 'error'
                    ? 'Sync pausiert — Änderungen lokal gespeichert'
                    : 'Synchronisiere Änderungen…'}
            </span>
          </div>
          {isOnline && (syncStatus === 'offline' || syncStatus === 'error' || hasPendingSync) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ padding: '4px 10px', fontSize: '0.75rem' }}
              onClick={onRetrySync}
            >
              <RefreshCw size={12} /> Sync
            </button>
          )}
        </div>
      )}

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

      {/* Focused In-Store Progress & Quick Aisle-Jump Bar */}
      {storeMode && totalTripItems > 0 && (
        <div className="store-mode-bar">
          <div className="store-mode-bar-top">
            <div className="store-progress-meta">
              <strong>
                {checkedItems.length} / {totalTripItems} im Wagen
              </strong>
              {openItems.length === 0 ? (
                <span className="store-progress-badge done">Alles abgehakt!</span>
              ) : (
                <span className="store-progress-badge">
                  {openItems.length} offen · {SUPERMARKETS[supermarket].label}
                </span>
              )}
            </div>
            <div className="store-mode-pills">
              {wakeLockActive && (
                <span className="store-wake-pill" title="Display bleibt im Laden aktiv">
                  <Sun size={12} /> Display an
                </span>
              )}
            </div>
          </div>

          <div className="store-progress-track" aria-hidden="true">
            <div className="store-progress-fill" style={{ width: `${cartProgressPct}%` }} />
          </div>

          {groupedOpen.length > 1 && (
            <div className="aisle-jump-strip" aria-label="Schnell zum Gang springen">
              {groupedOpen.map(({ category, items: catItems }) => (
                <button
                  key={category.id}
                  type="button"
                  className="aisle-jump-pill"
                  onClick={() => scrollToAisle(category.id)}
                >
                  <span>{category.emoji}</span>
                  <span>{category.shortLabel}</span>
                  <span className="aisle-jump-count">{catItems.length}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bring!-Style Universal Search & Quick Add Bar (collapsible in Laden-Modus so aisles sit right under your thumb) */}
      {(!storeMode || showQuickAddInStore || quickInput.length > 0) && (
        <form className="quick-add-box" onSubmit={handleQuickSubmit}>
          <div className="quick-add-row">
            <div className="quick-input-wrap">
              <input
                ref={quickInputRef}
                id="shopping-quick-add"
                type="text"
                className="text-input"
                placeholder="Alles suchen oder frei eintippen (z. B. Deo, Sprühdeo, 500g Erdbeeren)…"
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && quickInput) {
                    e.stopPropagation()
                    setQuickInput('')
                  }
                }}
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
                        <span>„{searchPreview.customNewOption.name}“ hinzufügen</span>
                      </span>
                      <span className="autocomplete-meta">
                        <span className="autocomplete-qty">
                          {formatAmount(
                            searchPreview.customNewOption.amount,
                            searchPreview.customNewOption.unit
                          )}
                        </span>
                        <span>{STORE_LABELS[searchPreview.customNewOption.store].label}</span>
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
      )}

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

      {/* 1. ACTIVE BUY ITEMS FIRST (sorted in supermarket aisle order!) */}
      {openItems.length === 0 ? (
        <div className="empty-state" style={{ marginBottom: 18 }}>
          <p style={{ margin: '0 0 4px', fontSize: '0.98rem', fontWeight: 700 }}>
            {checkedItems.length > 0 ? 'Alles im Wagen!' : 'Einkaufsliste ist leer'}
          </p>
          <p className="muted-note">
            {checkedItems.length > 0
              ? 'Schließe den Einkauf ab oder scanne direkt den Kassenbon.'
              : 'Tippe unten auf deine Basics oder plane Gerichte ein.'}
          </p>
        </div>
      ) : (
        groupedOpen.map(({ category, items: catItems }) => (
          <div
            key={category.id}
            id={`aisle-section-${category.id}`}
            className="aisle-section"
            style={{ marginBottom: 16 }}
          >
            <div className="section-heading" style={{ marginTop: 6, marginBottom: 8 }}>
              <h2>
                <span>{category.emoji}</span>
                <span>{category.label}</span>
              </h2>
              <span className="section-count">{catItems.length}</span>
            </div>

            {viewMode === 'tiles' ? (
              <div className={`tile-grid ${storeMode ? 'store-mode' : ''}`}>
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
                      className={`bring-tile ${storeMode ? 'store-tile' : ''}`}
                      onClick={() => handleToggleWithHaptics(item.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleToggleWithHaptics(item.id)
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
                        <ItemIcon
                          name={item.name}
                          fallback={item.icon}
                          size={storeMode ? 42 : 36}
                        />
                      </span>
                      <span className="tile-name">{item.name}</span>
                      {qtyText ? <span className="tile-qty">{qtyText}</span> : <span />}
                      {subtitle && <span className="tile-pack-hint">{subtitle}</span>}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className={`compact-list ${storeMode ? 'store-mode' : ''}`}>
                {catItems.map((item) => (
                  <div
                    key={item.id}
                    className={`compact-row ${storeMode ? 'store-row' : ''}`}
                    onClick={() => handleToggleWithHaptics(item.id)}
                  >
                    <button type="button" className="compact-check" aria-label="Abhaken" />
                    <ItemIcon
                      name={item.name}
                      fallback={item.icon}
                      size={storeMode ? 30 : 26}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: storeMode ? '0.98rem' : '0.92rem' }}>
                        {item.name}
                      </div>
                      {(item.packHint || item.specification || item.sourceRecipes.length > 0) && (
                        <div className="muted-note">
                          {[item.packHint, item.specification, item.sourceRecipes.join(', ')]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: storeMode ? '0.9rem' : '0.84rem',
                        color: 'var(--ink-secondary)',
                      }}
                    >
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
            <div className={`tile-grid ${storeMode ? 'store-mode' : ''}`}>
              {checkedItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`bring-tile checked ${storeMode ? 'store-tile' : ''}`}
                  onClick={() => handleToggleWithHaptics(item.id)}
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
            <div className={`compact-list ${storeMode ? 'store-mode' : ''}`}>
              {checkedItems.map((item) => (
                <div
                  key={item.id}
                  className={`compact-row checked ${storeMode ? 'store-row' : ''}`}
                  onClick={() => handleToggleWithHaptics(item.id)}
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

      {/* 3-5. PLANNING, BASICS & ANALYTICS PANELS (tucked cleanly away in Laden-Modus unless requested) */}
      {storeMode && !showPlanningInStore ? (
        <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 88px' }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowPlanningInStore(true)}
          >
            Basics, Meine Sachen &amp; Ausgaben einblenden
          </button>
        </div>
      ) : (
        <div style={storeMode ? { paddingBottom: 88 } : undefined}>
          <ShoppingPlanningPanels
            items={items}
            openKeys={openKeys}
            weeklyBasics={weeklyBasics}
            basicCollections={basicCollections}
            customItems={customItems}
            purchaseHistory={purchaseHistory}
            spendHistory={spendHistory}
            budgetEnabled={budgetEnabled}
            weeklyBudget={weeklyBudget}
            pantry={pantry}
            onTriggerAddItem={triggerAddItem}
            onDeleteCustomItem={onDeleteCustomItem}
            onSaveBasicItem={onSaveBasicItem}
            onDeleteBasicItem={onDeleteBasicItem}
            onAddEntireCollection={onAddEntireCollection}
            onDeleteCollection={onDeleteCollection}
            onUpdateBudget={onUpdateBudget}
            onResetTrackerHistory={onResetTrackerHistory}
            onOpenBasicModal={setBasicModal}
            onOpenCollectionModal={setColModal}
          />
        </div>
      )}

      {/* One-Thumb Sticky Bottom Dock in Laden-Modus */}
      {storeMode && (
        <div className="store-thumb-dock" role="region" aria-label="Schnellaktionen im Laden">
          <div className="store-thumb-dock-inner">
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn btn-sm ${showQuickAddInStore ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setShowQuickAddInStore((v) => {
                    const next = !v
                    if (next) {
                      window.scrollTo({ top: 0, behavior: 'smooth' })
                      window.setTimeout(() => quickInputRef.current?.focus(), 220)
                    }
                    return next
                  })
                }}
              >
                <Plus size={15} />
                <span>Artikel</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCheckoutOpen(true)}
                title="Kassenbon scannen"
              >
                <Receipt size={15} />
                <span>Bon</span>
              </button>
            </div>

            {checkedItems.length > 0 ? (
              <button
                type="button"
                className="btn btn-sage btn-sm store-dock-cta"
                onClick={() => setCheckoutOpen(true)}
              >
                <Check size={15} />
                <span>Abschließen ({checkedItems.length})</span>
              </button>
            ) : (
              <span className="store-dock-counter">
                {openItems.length === 0 ? 'Liste leer' : `${openItems.length} offen`}
              </span>
            )}
          </div>
        </div>
      )}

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
          customItems={customItems}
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

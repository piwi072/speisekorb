import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Bell,
  BookOpen,
  Check,
  CheckCircle2,
  CloudOff,
  CreditCard,
  LayoutGrid,
  List,
  Mic,
  MicOff,
  MoreHorizontal,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Share2,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TrendingUp,
  WifiOff,
  X,
} from 'lucide-react'
import {
  CATEGORIES,
  STORE_LABELS,
  SUPERMARKETS,
} from '../data/catalog'
import { useEscapeClose, useOverlayBackGuard } from '../hooks/useEscapeClose'
import type { ReceiptScanCommitPayload } from '../store/stateActions'
import type {
  ActiveShopper,
  BasicBoardItem,
  BasicCollection,
  CategoryId,
  CustomItemTemplate,
  CustomShoppingList,
  HouseholdPing,
  ItemUrgency,
  LoyaltyCard,
  PantryInventory,
  PurchaseRecord,
  Recipe,
  ShoppingItem,
  SpendRecord,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { scoreLoyaltyCardForSupermarket } from '../utils/barcode'
import { getCompanionSuggestions } from '../utils/companions'
import { resolveAisleOrder } from '../utils/exportShare'
import { createId } from '../utils/id'
import {
  CATALOG_SEARCH_INDEX,
  formatAmount,
  formatEuro,
  formatShoppingItemMetaLines,
  inferItemMeta,
  keepUnitsTogether,
  normalizeKey,
} from '../utils/ingredients'
import { dismissPingId, loadDismissedPingIds } from '../utils/notifications'
import { parseQuickAddEntries } from '../utils/smartItemMeta'
import {
  isStoreModeActive,
  loadShoppingUiPrefs,
  nextStoreModeAfterToggle,
  saveShoppingUiPrefs,
  type StoreModeState,
  type SyncStatus,
} from '../utils/sync'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

const CatalogBrowserModal = lazy(() =>
  import('./BringExtrasModals').then((m) => ({ default: m.CatalogBrowserModal }))
)
const CustomListModal = lazy(() =>
  import('./BringExtrasModals').then((m) => ({ default: m.CustomListModal }))
)
const HouseholdPingModal = lazy(() =>
  import('./BringExtrasModals').then((m) => ({ default: m.HouseholdPingModal }))
)
const ItemPhotoPreviewModal = lazy(() =>
  import('./BringExtrasModals').then((m) => ({ default: m.ItemPhotoPreviewModal }))
)
const LoyaltyWalletModal = lazy(() =>
  import('./BringExtrasModals').then((m) => ({ default: m.LoyaltyWalletModal }))
)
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
import { ShoppingInsightsModal, ShoppingPlanningPanels } from './ShoppingPlanningPanels'

interface ShoppingListProps {
  items: ShoppingItem[]
  recipes: Recipe[]
  customLists: CustomShoppingList[]
  loyaltyCards: LoyaltyCard[]
  latestPing: HouseholdPing | null
  householdCode?: string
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
  initialVoiceTrigger?: 'voice' | null
  onConsumeVoiceTrigger?: () => void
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
    urgency?: ItemUrgency
    photo?: string
    listId?: string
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
  onCompleteShopping: (actualSpend?: number, listId?: string) => void
  onCancelShopping: (listId?: string) => void
  onSaveCustomList: (list: CustomShoppingList) => void
  onDeleteCustomList: (id: string) => void
  onSaveLoyaltyCard: (card: LoyaltyCard) => void
  onDeleteLoyaltyCard: (id: string) => void
  onSendHouseholdPing: (message: string) => void
  onApplyReceiptScan: (payload: ReceiptScanCommitPayload) => void
  onToggleShoppingNow: () => void
  onOpenGeminiSetup?: () => void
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

interface BrowserSpeechRecognition {
  lang: string
  interimResults: boolean
  maxAlternatives: number
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((ev?: { error?: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null
}

const URGENCY_RANK: Record<ItemUrgency, number> = {
  urgent: 0,
  offer: 2,
  whenever: 3,
}

const URGENCY_LABELS: Record<ItemUrgency, string> = {
  urgent: '🔥 Dringend',
  offer: '🏷️ Angebot',
  whenever: '👌 Wenn’s passt',
}

function triggerHapticTap(ms = 12): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(ms)
    }
  } catch {
    // ignore on unsupported devices
  }
}

export function ShoppingList({
  items,
  recipes,
  customLists,
  loyaltyCards,
  latestPing,
  householdCode,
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
  initialVoiceTrigger,
  onConsumeVoiceTrigger,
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
  onCancelShopping,
  onSaveCustomList,
  onDeleteCustomList,
  onSaveLoyaltyCard,
  onDeleteLoyaltyCard,
  onSendHouseholdPing,
  onApplyReceiptScan,
  onToggleShoppingNow,
  onOpenGeminiSetup,
  onNotifyToast,
}: ShoppingListProps) {
  const initialPrefs = useMemo(() => loadShoppingUiPrefs(), [])
  const [quickInput, setQuickInput] = useState('')
  const [activeListId, setActiveListId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'tiles' | 'list'>(initialPrefs.viewMode)
  const [storeModeState, setStoreModeState] = useState<StoreModeState>(() =>
    initialPrefs.storeMode && items.some((i) => i.checked) ? 'auto' : 'off'
  )
  const [showQuickAddInStore, setShowQuickAddInStore] = useState(false)
  const [showPlanningInStore, setShowPlanningInStore] = useState(false)
  const [wakeLockActive, setWakeLockActive] = useState(false)
  const [storeFilter, setStoreFilter] = useState<'all' | StoreType>('all')
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null)
  const [photoPreviewItem, setPhotoPreviewItem] = useState<ShoppingItem | null>(null)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [aisleModalOpen, setAisleModalOpen] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [loyaltyOpen, setLoyaltyOpen] = useState(false)
  const [pingOpen, setPingOpen] = useState(false)
  const [insightsOpen, setInsightsOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [dismissedPingIds, setDismissedPingIds] = useState<string[]>(() => loadDismissedPingIds())
  const [listModalState, setListModalState] = useState<{
    open: boolean
    editing: CustomShoppingList | null
  }>({ open: false, editing: null })
  const [basicModal, setBasicModal] = useState<BasicModalState | null>(null)
  const [colModal, setColModal] = useState<CollectionModalState | null>(null)
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null)
  const [isListening, setIsListening] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const refreshNow = () => setNowMs(Date.now())
    const timer = window.setInterval(refreshNow, 60_000)
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshNow()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])

  const hasMatchingLoyaltyCard = useMemo(
    () => loyaltyCards.some((card) => scoreLoyaltyCardForSupermarket(card.name, supermarket) > 0),
    [loyaltyCards, supermarket]
  )

  const weekSpend = useMemo(() => {
    const sevenDaysAgo = nowMs - 7 * 24 * 60 * 60 * 1000
    return spendHistory
      .filter((s) => new Date(s.date).getTime() >= sevenDaysAgo)
      .reduce((acc, s) => acc + s.amount, 0)
  }, [spendHistory, nowMs])

  const justAddedTimerRef = useRef<number | null>(null)
  const quickInputRef = useRef<HTMLInputElement | null>(null)
  const speechRef = useRef<BrowserSpeechRecognition | null>(null)
  const longPressTimerRef = useRef<number | null>(null)
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null)
  const suppressClickUntilRef = useRef(0)

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), [])

  // Reset activeListId back to main list if that custom list was deleted
  const resolvedActiveListId =
    activeListId && customLists.some((l) => l.id === activeListId) ? activeListId : null
  const activeCustomList = resolvedActiveListId
    ? customLists.find((l) => l.id === resolvedActiveListId) ?? null
    : null

  useEffect(() => {
    return () => {
      if (justAddedTimerRef.current) window.clearTimeout(justAddedTimerRef.current)
      if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current)
      speechRef.current?.stop()
    }
  }, [])

  const armQuickAdjust = (key: string) => {
    if (!key) return
    setJustAddedKey(key)
    if (justAddedTimerRef.current) window.clearTimeout(justAddedTimerRef.current)
    justAddedTimerRef.current = window.setTimeout(() => {
      setJustAddedKey(null)
    }, 10_000)
  }

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current)
      longPressTimerRef.current = null
    }
    longPressOriginRef.current = null
  }

  const beginLongPress = (item: ShoppingItem, e: React.PointerEvent) => {
    if (e.button && e.button !== 0) return
    cancelLongPress()
    longPressOriginRef.current = { x: e.clientX, y: e.clientY }
    longPressTimerRef.current = window.setTimeout(() => {
      // Short 650ms window avoids iOS bug where an uncaught click after modal open swallows a later tap forever
      suppressClickUntilRef.current = Date.now() + 650
      triggerHapticTap(22)
      setEditingItem(item)
      longPressTimerRef.current = null
    }, 520)
  }

  const moveLongPress = (e: React.PointerEvent) => {
    const origin = longPressOriginRef.current
    if (!origin) return
    if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 8) {
      cancelLongPress()
    }
  }

  const hasAnyModal = Boolean(
    editingItem ||
      photoPreviewItem ||
      basicModal ||
      colModal ||
      checkoutOpen ||
      shareOpen ||
      aisleModalOpen ||
      catalogOpen ||
      loyaltyOpen ||
      pingOpen ||
      insightsOpen ||
      moreMenuOpen ||
      listModalState.open
  )
  const closeTopModal = () => {
    if (photoPreviewItem) setPhotoPreviewItem(null)
    else if (editingItem) setEditingItem(null)
    else if (basicModal) setBasicModal(null)
    else if (colModal) setColModal(null)
    else if (listModalState.open) setListModalState({ open: false, editing: null })
    else if (catalogOpen) setCatalogOpen(false)
    else if (loyaltyOpen) setLoyaltyOpen(false)
    else if (pingOpen) setPingOpen(false)
    else if (insightsOpen) setInsightsOpen(false)
    else if (moreMenuOpen) setMoreMenuOpen(false)
    else if (shareOpen) setShareOpen(false)
    else if (aisleModalOpen) setAisleModalOpen(false)
    else if (checkoutOpen) setCheckoutOpen(false)
  }
  useEscapeClose(closeTopModal, hasAnyModal)
  useOverlayBackGuard(hasAnyModal, closeTopModal)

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

  const listScopedItems = useMemo(
    () => items.filter((i) => (i.listId ?? null) === resolvedActiveListId),
    [items, resolvedActiveListId]
  )

  const listOpenCounts = useMemo(() => {
    const counts = new Map<string, number>()
    let main = 0
    for (const item of items) {
      if (item.checked) continue
      if (!item.listId) main++
      else counts.set(item.listId, (counts.get(item.listId) ?? 0) + 1)
    }
    return { main, byId: counts }
  }, [items])

  const filteredItems = useMemo(() => {
    if (resolvedActiveListId || storeFilter === 'all') return listScopedItems
    return listScopedItems.filter((item) => item.store === storeFilter)
  }, [listScopedItems, resolvedActiveListId, storeFilter])

  const openItems = useMemo(() => filteredItems.filter((i) => !i.checked), [filteredItems])
  const checkedItems = useMemo(() => filteredItems.filter((i) => i.checked), [filteredItems])
  const checkedInListCount = useMemo(
    () => listScopedItems.filter((i) => i.checked).length,
    [listScopedItems]
  )

  const storeMode = isStoreModeActive(storeModeState, checkedInListCount)

  useEffect(() => {
    saveShoppingUiPrefs({ viewMode, storeMode })
  }, [viewMode, storeMode])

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

  const groupedOpen = useMemo(() => {
    const groups = new Map<CategoryId, ShoppingItem[]>()
    for (const item of openItems) {
      const list = groups.get(item.category) ?? []
      list.push(item)
      groups.set(item.category, list)
    }
    const rankOf = (u?: ItemUrgency) => (u ? URGENCY_RANK[u] : 1)
    return aisleOrder
      .filter((cat) => (groups.get(cat)?.length ?? 0) > 0)
      .map((cat) => ({
        category: CATEGORIES[cat],
        items: [...(groups.get(cat) ?? [])].sort((a, b) => rankOf(a.urgency) - rankOf(b.urgency)),
      }))
  }, [openItems, aisleOrder])

  const openKeys = useMemo(
    () => new Set(listScopedItems.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [listScopedItems]
  )

  const storeCounts = useMemo(() => {
    const openAll = listScopedItems.filter((i) => !i.checked)
    return {
      all: openAll.length,
      supermarket: openAll.filter((i) => i.store === 'supermarket').length,
      drogerie: openAll.filter((i) => i.store === 'drogerie').length,
      bakery: openAll.filter((i) => i.store === 'bakery').length,
    }
  }, [listScopedItems])

  const showStoreFilter =
    !resolvedActiveListId &&
    (storeCounts.drogerie > 0 || storeCounts.bakery > 0 || storeFilter !== 'all')

  const totalTripItems = filteredItems.length
  const cartProgressPct =
    totalTripItems > 0 ? Math.round((checkedItems.length / totalTripItems) * 100) : 0

  const showOfflineBanner =
    !isOnline ||
    syncStatus === 'offline' ||
    syncStatus === 'error' ||
    (hasPendingSync && syncStatus === 'connecting')

  const showRecentPing = useMemo(() => {
    if (!latestPing || dismissedPingIds.includes(latestPing.id)) return false
    const pingMs = new Date(latestPing.sentAt).getTime()
    const ageMs = nowMs - pingMs
    if (ageMs >= 90 * 60 * 1000) return false
    // Avoid stacking two nearly identical banners when the active shopper just started shopping
    if (activeShopper && activeShopper.memberName === latestPing.memberName) {
      const shopperMs = new Date(activeShopper.startedAt).getTime()
      if (Math.abs(pingMs - shopperMs) < 10 * 60 * 1000) return false
    }
    return true
  }, [latestPing, dismissedPingIds, nowMs, activeShopper])

  const justAddedItem = useMemo(() => {
    if (!justAddedKey) return null
    return listScopedItems.find((i) => !i.checked && i.normalizedKey === justAddedKey) ?? null
  }, [listScopedItems, justAddedKey])

  const companionSuggestions = useMemo(() => {
    if (!justAddedItem || resolvedActiveListId) return []
    return getCompanionSuggestions(justAddedItem.name, openKeys, recipes, 4)
  }, [justAddedItem, resolvedActiveListId, openKeys, recipes])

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
    if (Date.now() < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0
      return
    }
    const target = listScopedItems.find((i) => i.id === itemId)
    if (target) {
      const nextMode = nextStoreModeAfterToggle(
        storeModeState,
        target.checked,
        checkedInListCount
      )
      setStoreModeState(nextMode)
      if (nextMode === 'off') {
        setShowQuickAddInStore(false)
        setShowPlanningInStore(false)
      }
    }
    triggerHapticTap()
    onToggleItem(itemId)
  }

  const triggerAddItem = (payload: {
    name: string
    amount?: number
    unit?: Unit
    specification?: string
    urgency?: ItemUrgency
    photo?: string
    category?: CategoryId
    store?: StoreType
    icon?: string
    sourceType?: 'staple' | 'manual'
  }) => {
    const meta = inferItemMeta(payload.name, payload.category, customItems)
    const targetStore = payload.store ?? meta.store
    if (!resolvedActiveListId && storeFilter !== 'all' && storeFilter !== targetStore) {
      setStoreFilter('all')
    }
    onAddManualItem({
      ...payload,
      listId: resolvedActiveListId ?? undefined,
    })
    armQuickAdjust(normalizeKey(payload.name))
  }

  const handleToggleVoice = () => {
    if (isListening) {
      speechRef.current?.stop()
      setIsListening(false)
      return
    }
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) return
    try {
      const recognition = new Ctor()
      recognition.lang = 'de-DE'
      recognition.interimResults = false
      recognition.maxAlternatives = 1
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? ''
        if (!transcript) return
        const entries = parseQuickAddEntries(transcript)
        if (entries.length > 0) {
          for (const entry of entries) {
            triggerAddItem({
              name: entry.name,
              amount: entry.explicitAmount,
              unit: entry.explicitUnit,
              specification: entry.specification,
              sourceType: 'staple',
            })
          }
          onNotifyToast(
            `🎤 ${entries.map((e) => e.name).join(', ')} ergänzt`
          )
        } else {
          setQuickInput(transcript)
        }
      }
      recognition.onerror = (event) => {
        setIsListening(false)
        if (event?.error === 'aborted' || event?.error === 'no-speech') return
        onNotifyToast('Spracheingabe beendet — prüfe Mikrofon-Freigabe')
      }
      recognition.onend = () => {
        setIsListening(false)
      }
      speechRef.current = recognition
      setIsListening(true)
      recognition.start()
    } catch {
      setIsListening(false)
    }
  }

  // Trigger voice dictation (?voice=1) when opened via Google Assistant / Siri routine
  const voiceTriggerHandledRef = useRef(false)
  useEffect(() => {
    if (!initialVoiceTrigger || voiceTriggerHandledRef.current) return
    voiceTriggerHandledRef.current = true

    const timerId = window.setTimeout(() => {
      onConsumeVoiceTrigger?.()
      quickInputRef.current?.focus()
      if (speechSupported) {
        handleToggleVoice()
      } else {
        onNotifyToast('Tippe Artikel ein oder nutze die Tastatur-Diktierfunktion')
      }
    }, 60)

    return () => window.clearTimeout(timerId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVoiceTrigger])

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

  const exitStoreMode = () => {
    setStoreModeState('off')
    setShowQuickAddInStore(false)
    setShowPlanningInStore(false)
  }

  const handleCancelShopping = () => {
    triggerHapticTap()
    onCancelShopping(resolvedActiveListId ?? undefined)
    exitStoreMode()
  }

  const showAutocomplete =
    searchPreview.multiEntries.length > 1 ||
    Boolean(searchPreview.customNewOption) ||
    searchPreview.candidates.length > 0

  return (
    <section
      aria-labelledby="shopping-heading"
      className={storeMode ? 'shopping-store-mode' : undefined}
      style={storeMode ? { paddingBottom: 96 } : undefined}
    >
      {/* Calm 1-Line Header — ALWAYS identical controls (zero jump when checking off items!) */}
      <div className="page-head page-head-nowrap">
        <h1 id="shopping-heading" className="page-title">
          Einkaufen
        </h1>

        <div className="page-head-actions page-head-actions-nowrap">
          {!resolvedActiveListId && (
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
          )}

          <button
            type="button"
            id="btn-shopping-more"
            className="btn btn-secondary btn-icon"
            aria-label="Weitere Einkaufs-Optionen"
            title="Ansicht, Katalog, Kassenbon, Teilen & Listen"
            onClick={() => setMoreMenuOpen(true)}
          >
            <MoreHorizontal size={18} />
          </button>
        </div>
      </div>

      {/* 3 High-Value Action Pills: 1-Tap Go Shopping, Loyalty Card (with supermarket match dot), Family Ping */}
      {!storeMode && (
        <div className="shopping-action-bar" role="toolbar" aria-label="Schnellaktionen">
          <button
            type="button"
            id="btn-go-shopping"
            className={`shopping-action-pill ${activeShopper ? 'active' : ''}`}
            aria-pressed={Boolean(activeShopper)}
            onClick={() => {
              onToggleShoppingNow()
              if (!activeShopper) {
                setStoreModeState(checkedInListCount > 0 ? 'auto' : 'manual')
              }
            }}
            title={
              activeShopper
                ? 'Einkaufs-Status beenden'
                : 'Familie per Push informieren & Laden-Modus starten'
            }
          >
            <ShoppingCart size={15} />
            <span>{activeShopper ? 'Im Laden ✓' : 'Los geht’s'}</span>
          </button>

          <button
            type="button"
            id="btn-loyalty-cards"
            className="shopping-action-pill"
            onClick={() => setLoyaltyOpen(true)}
          >
            <CreditCard size={15} />
            <span>Kundenkarte</span>
            {hasMatchingLoyaltyCard && (
              <span
                className="shopping-action-dot"
                aria-hidden="true"
                title="Passende Karte für diesen Markt gespeichert"
              />
            )}
          </button>

          <button
            type="button"
            id="btn-family-ping"
            className="shopping-action-pill"
            onClick={() => setPingOpen(true)}
          >
            <Bell size={15} />
            <span>Nachricht</span>
          </button>
        </div>
      )}

      {/* Multi-List Switcher Strip — only visible once the family creates a second list */}
      {customLists.length > 0 && (
        <div className="list-switcher-strip" role="tablist" aria-label="Einkaufslisten">
          <button
            type="button"
            role="tab"
            aria-selected={resolvedActiveListId === null}
            className={`list-tab-pill ${resolvedActiveListId === null ? 'active' : ''}`}
            onClick={() => setActiveListId(null)}
          >
            <span>🛒</span>
            <span>Einkauf</span>
            <span className="list-tab-count">{listOpenCounts.main}</span>
          </button>

          {customLists.map((list) => {
            const isActive = resolvedActiveListId === list.id
            const count = listOpenCounts.byId.get(list.id) ?? 0
            return (
              <button
                key={list.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                className={`list-tab-pill ${isActive ? 'active' : ''}`}
                onClick={() => setActiveListId(list.id)}
              >
                <span>{list.emoji}</span>
                <span>{list.name}</span>
                <span className="list-tab-count">{count}</span>
              </button>
            )
          })}

          {activeCustomList && (
            <button
              type="button"
              className="list-tab-pill add-list"
              title={`Liste „${activeCustomList.name}“ bearbeiten oder löschen`}
              onClick={() => setListModalState({ open: true, editing: activeCustomList })}
            >
              <Pencil size={12} />
            </button>
          )}

          <button
            type="button"
            className="list-tab-pill add-list"
            onClick={() => setListModalState({ open: true, editing: null })}
          >
            <Plus size={13} />
            <span>Liste</span>
          </button>
        </div>
      )}

      {/* Calm Offline & Auto-Reconnect Status Banner */}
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
                ? 'Offline — lokal gespeichert, verbindet sobald Netz da ist'
                : syncStatus === 'offline'
                  ? hasPendingSync
                    ? 'Schwacher Empfang · lokal gespeichert — verbindet automatisch…'
                    : 'Offline-Modus · verbindet automatisch bei Empfang…'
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

      {/* Latest Family Quick Ping Banner */}
      {showRecentPing && latestPing && (
        <div className="banner banner-ping" role="status">
          <div className="banner-text">
            <Bell size={16} color="var(--terracotta)" style={{ flexShrink: 0 }} />
            <span>
              <strong>{latestPing.memberName}:</strong> {latestPing.message}
            </span>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            style={{ width: 34, height: 34, flexShrink: 0 }}
            aria-label="Nachricht ausblenden"
            onClick={() => setDismissedPingIds(dismissPingId(latestPing.id))}
          >
            <X size={16} />
          </button>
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
          <button type="button" className="btn btn-sage btn-sm" onClick={onToggleShoppingNow}>
            Fertig
          </button>
        </div>
      )}

      {/* Focused In-Store Bar: Progress, Quick Family Message, Cancel Trip & Aisle Jump */}
      {storeMode && (
        <div className="store-mode-bar">
          <div className="store-mode-bar-top">
            <div className="store-progress-meta">
              <span className="store-mode-live-dot" aria-hidden="true">
                <ShoppingBag size={14} />
              </span>
              {totalTripItems === 0 ? (
                <strong>Im Laden</strong>
              ) : openItems.length === 0 ? (
                <span className="store-progress-badge done">Alles im Wagen ✓</span>
              ) : (
                <strong>
                  Im Laden · {checkedItems.length} von {totalTripItems} im Wagen
                </strong>
              )}
            </div>
            <div className="store-mode-pills">
              {wakeLockActive && (
                <span className="store-wake-pill" title="Display bleibt im Laden aktiv">
                  <Sun size={12} />
                  <span className="hide-xs">Display an</span>
                </span>
              )}
              <button
                type="button"
                id="btn-store-mode"
                className="btn btn-ghost btn-icon"
                style={{ width: 30, height: 30 }}
                aria-label="Laden-Modus ausblenden"
                title="Laden-Modus schließen (Artikel bleiben im Wagen)"
                onClick={exitStoreMode}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {totalTripItems > 0 && (
            <div className="store-progress-track" aria-hidden="true">
              <div className="store-progress-fill" style={{ width: `${cartProgressPct}%` }} />
            </div>
          )}

          <div className="store-mode-actions-row">
            {!activeShopper && (
              <button
                type="button"
                className="store-mode-action-pill"
                onClick={onToggleShoppingNow}
                title="Familie per Push informieren, dass du einkaufen bist"
              >
                <ShoppingCart size={14} />
                <span>Bin im Laden</span>
              </button>
            )}

            <button
              type="button"
              id="btn-store-ping"
              className="store-mode-action-pill"
              onClick={() => setPingOpen(true)}
            >
              <Bell size={14} />
              <span>Nachricht</span>
            </button>

            {checkedInListCount > 0 && (
              <button
                type="button"
                id="btn-cancel-shopping"
                className="store-mode-action-pill danger"
                onClick={handleCancelShopping}
                title="Alle Artikel aus dem Wagen zurück auf die Liste legen"
              >
                <RotateCcw size={14} />
                <span>Einkauf abbrechen</span>
              </button>
            )}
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

      {/* Clean Universal Search & Voice Dictation Bar */}
      {(!storeMode || showQuickAddInStore || quickInput.length > 0) && (
        <form className="quick-add-box" onSubmit={handleQuickSubmit}>
          <div className="quick-add-row">
            <div className="quick-input-wrap">
              <input
                ref={quickInputRef}
                id="shopping-quick-add"
                type="text"
                className="text-input"
                style={speechSupported ? { paddingRight: quickInput ? 74 : 42 } : undefined}
                placeholder={
                  isListening
                    ? 'Höre zu… (z. B. „2 Liter Milch und Erdbeeren“)'
                    : activeCustomList
                      ? `Auf „${activeCustomList.name}“ setzen…`
                      : 'Artikel hinzufügen (z. B. Milch, 500g Erdbeeren)…'
                }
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
                  className={`quick-input-clear ${speechSupported ? 'with-mic' : ''}`}
                  aria-label="Eingabe löschen"
                  onClick={() => setQuickInput('')}
                >
                  <X size={15} />
                </button>
              )}
              {speechSupported && (
                <button
                  type="button"
                  className={`quick-input-mic ${isListening ? 'listening' : ''}`}
                  aria-label={isListening ? 'Spracheingabe stoppen' : 'Per Sprache hinzufügen'}
                  title="Artikel einsprechen"
                  onClick={handleToggleVoice}
                >
                  {isListening ? <MicOff size={15} /> : <Mic size={15} />}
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

      {/* Instant 1-Tap Quantity, Priority & Contextual "Passt dazu" Quick-Adjust Bar */}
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
              className={`quick-adjust-chip ${justAddedItem.urgency === 'urgent' ? 'active' : ''}`}
              onClick={() => {
                onUpdateItem(justAddedItem.id, {
                  urgency: justAddedItem.urgency === 'urgent' ? undefined : 'urgent',
                })
                armQuickAdjust(justAddedItem.normalizedKey)
              }}
            >
              🔥 Dringend
            </button>
            <button
              type="button"
              className="quick-adjust-chip edit"
              onClick={() => {
                setEditingItem(justAddedItem)
                setJustAddedKey(null)
              }}
            >
              <SlidersHorizontal size={12} />
              <span>Foto / Mehr</span>
            </button>
          </div>

          {companionSuggestions.length > 0 && (
            <div className="companion-strip">
              <span className="companion-label">
                <Sparkles size={12} />
                Passt dazu:
              </span>
              {companionSuggestions.map((comp) => (
                <button
                  key={comp.key}
                  type="button"
                  className="companion-chip"
                  onClick={() =>
                    triggerAddItem({
                      name: comp.name,
                      amount: comp.amount,
                      unit: comp.unit,
                      category: comp.category,
                      store: comp.store,
                      icon: comp.icon,
                      sourceType: 'staple',
                    })
                  }
                >
                  <ItemIcon name={comp.name} fallback={comp.icon} size={15} />
                  <span>{comp.name}</span>
                  <Plus size={11} />
                </button>
              ))}
            </div>
          )}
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
              dm ({storeCounts.drogerie})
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
            {checkedItems.length > 0
              ? 'Alles im Wagen!'
              : activeCustomList
                ? `„${activeCustomList.name}“ ist leer`
                : 'Einkaufsliste ist leer'}
          </p>
          <p className="muted-note">
            {checkedItems.length > 0
              ? 'Schließe den Einkauf ab oder scanne direkt den Kassenbon.'
              : activeCustomList
                ? 'Tippe oben Artikel ein oder nutze das Mikrofon.'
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
                  const qtyText = keepUnitsTogether(
                    item.displayAmount || formatAmount(item.amount, item.unit)
                  )
                  const metaLines = formatShoppingItemMetaLines(item)
                  const tileLines = metaLines
                    .filter((l) => l.kind !== 'source')
                    .slice(0, 2)
                  const fallbackTileLines =
                    tileLines.length > 0 ? tileLines : metaLines.slice(0, 1)

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      className={`bring-tile ${storeMode ? 'store-tile' : ''} ${
                        item.urgency ? `urgency-${item.urgency}` : ''
                      }`}
                      onClick={() => handleToggleWithHaptics(item.id)}
                      onPointerDown={(e) => beginLongPress(item, e)}
                      onPointerMove={moveLongPress}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onContextMenu={(e) => e.preventDefault()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleToggleWithHaptics(item.id)
                        }
                      }}
                    >
                      <button
                        type="button"
                        className="tile-edit-btn tile-remove-btn"
                        aria-label={`${item.name} entfernen`}
                        title="Von der Liste entfernen"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteItem(item.id)
                        }}
                      >
                        <X size={13} />
                      </button>

                      {item.photo ? (
                        <button
                          type="button"
                          className="tile-photo-btn"
                          aria-label={`Produktfoto für ${item.name} ansehen`}
                          title="Produktfoto vergrößern"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            setPhotoPreviewItem(item)
                          }}
                        >
                          <img src={item.photo} alt={item.name} />
                        </button>
                      ) : (
                        <span className="tile-emoji">
                          <ItemIcon
                            name={item.name}
                            fallback={item.icon}
                            size={storeMode ? 42 : 36}
                          />
                        </span>
                      )}
                      <span className="tile-name">{item.name}</span>
                      {qtyText ? <span className="tile-qty">{qtyText}</span> : <span />}
                      {item.urgency && (
                        <span className={`tile-urgency-pill ${item.urgency}`}>
                          {URGENCY_LABELS[item.urgency]}
                        </span>
                      )}
                      {fallbackTileLines.length > 0 && (
                        <span className="tile-pack-hint-stack">
                          {fallbackTileLines.map((line, idx) => (
                            <span
                              key={`${line.kind}-${idx}`}
                              className={`tile-hint-line ${line.kind === 'surplus' ? 'is-surplus' : ''}`}
                            >
                              {line.text}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className={`compact-list ${storeMode ? 'store-mode' : ''}`}>
                {catItems.map((item) => {
                  const qtyText = keepUnitsTogether(
                    item.displayAmount || formatAmount(item.amount, item.unit)
                  )
                  const metaLines = formatShoppingItemMetaLines(item)
                  return (
                    <div
                      key={item.id}
                      className={`compact-row ${storeMode ? 'store-row' : ''}`}
                      onClick={() => handleToggleWithHaptics(item.id)}
                      onPointerDown={(e) => beginLongPress(item, e)}
                      onPointerMove={moveLongPress}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onContextMenu={(e) => e.preventDefault()}
                    >
                      <button type="button" className="compact-check" aria-label="Abhaken" />
                      {item.photo ? (
                        <button
                          type="button"
                          className="row-photo-btn"
                          aria-label={`Produktfoto für ${item.name} ansehen`}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation()
                            setPhotoPreviewItem(item)
                          }}
                        >
                          <img src={item.photo} alt={item.name} />
                        </button>
                      ) : (
                        <ItemIcon
                          name={item.name}
                          fallback={item.icon}
                          size={storeMode ? 30 : 26}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          <span style={{ fontWeight: 700, fontSize: storeMode ? '0.98rem' : '0.92rem' }}>
                            {item.name}
                          </span>
                          {item.urgency && (
                            <span className={`tile-urgency-pill ${item.urgency}`}>
                              {URGENCY_LABELS[item.urgency]}
                            </span>
                          )}
                        </div>
                        {metaLines.length > 0 && (
                          <div className="compact-meta-stack">
                            {metaLines.map((line, idx) => (
                              <span
                                key={`${line.kind}-${idx}`}
                                className={`compact-meta-line ${line.kind === 'surplus' ? 'is-surplus' : ''}`}
                              >
                                {line.text}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {qtyText && (
                        <span
                          className="compact-row-qty"
                          style={{ fontSize: storeMode ? '0.9rem' : '0.84rem' }}
                        >
                          {qtyText}
                        </span>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={`${item.name} entfernen`}
                        title="Von der Liste entfernen"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation()
                          onDeleteItem(item.id)
                        }}
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )
                })}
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
            {!storeMode && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: 'var(--terracotta)' }}
                  title="Alle Artikel aus dem Wagen zurück auf die Liste legen"
                  onClick={handleCancelShopping}
                >
                  <RotateCcw size={13} />
                  <span>Abbrechen</span>
                </button>
                <button
                  type="button"
                  id="btn-finish-shopping"
                  className="btn btn-sage btn-sm"
                  onClick={() => setCheckoutOpen(true)}
                >
                  Abschließen
                </button>
              </div>
            )}
          </div>

          {viewMode === 'tiles' ? (
            <div className={`tile-grid ${storeMode ? 'store-mode' : ''}`}>
              {checkedItems.map((item) => {
                const qtyText = keepUnitsTogether(
                  item.displayAmount || formatAmount(item.amount, item.unit) || '✓'
                )
                const checkedMetaLines = formatShoppingItemMetaLines(item)
                  .filter((l) => l.kind !== 'source')
                  .slice(0, 2)
                return (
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
                    <span className="tile-qty">{qtyText}</span>
                    {checkedMetaLines.length > 0 && (
                      <span className="tile-pack-hint-stack">
                        {checkedMetaLines.map((line, idx) => (
                          <span
                            key={`${line.kind}-${idx}`}
                            className={`tile-hint-line ${line.kind === 'surplus' ? 'is-surplus' : ''}`}
                          >
                            {line.text}
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          ) : (
            <div className={`compact-list ${storeMode ? 'store-mode' : ''}`}>
              {checkedItems.map((item) => {
                const qtyText = keepUnitsTogether(
                  item.displayAmount || formatAmount(item.amount, item.unit)
                )
                const checkedMetaLines = formatShoppingItemMetaLines(item)
                return (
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
                      {checkedMetaLines.length > 0 && (
                        <div className="compact-meta-stack">
                          {checkedMetaLines.map((line, idx) => (
                            <span
                              key={`${line.kind}-${idx}`}
                              className={`compact-meta-line ${line.kind === 'surplus' ? 'is-surplus' : ''}`}
                            >
                              {line.text}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    {qtyText && (
                      <span
                        className="compact-row-qty"
                        style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}
                      >
                        {qtyText}
                      </span>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* 3-5. PLANNING, BASICS & ANALYTICS PANELS (main list only; tucked cleanly away in Laden-Modus unless requested) */}
      {!resolvedActiveListId &&
        (storeMode && !showPlanningInStore ? (
          <div style={{ display: 'flex', justifyContent: 'center', margin: '10px 0 18px' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setShowPlanningInStore(true)}
            >
              Wochen-Basics einblenden
            </button>
          </div>
        ) : (
          <ShoppingPlanningPanels
            items={listScopedItems}
            openKeys={openKeys}
            weeklyBasics={weeklyBasics}
            basicCollections={basicCollections}
            customItems={customItems}
            purchaseHistory={purchaseHistory}
            pantry={pantry}
            onTriggerAddItem={triggerAddItem}
            onDeleteCustomItem={onDeleteCustomItem}
            onSaveBasicItem={onSaveBasicItem}
            onDeleteBasicItem={onDeleteBasicItem}
            onAddEntireCollection={onAddEntireCollection}
            onDeleteCollection={onDeleteCollection}
            onOpenBasicModal={setBasicModal}
            onOpenCollectionModal={setColModal}
          />
        ))}

      {/* One-Thumb Sticky Bottom Dock in Laden-Modus (3 crystal-clear non-duplicate buttons) */}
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
                onClick={() => setLoyaltyOpen(true)}
                title="Kundenkarte an der Kasse zeigen"
              >
                <CreditCard size={15} />
                <span>Kundenkarte</span>
              </button>
            </div>

            {checkedItems.length > 0 ? (
              <button
                type="button"
                id="btn-finish-shopping"
                className="btn btn-sage btn-sm store-dock-cta"
                onClick={() => setCheckoutOpen(true)}
              >
                <Check size={15} />
                <span>Fertig ({checkedItems.length})</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCheckoutOpen(true)}
                title="Kassenbon fotografieren oder scannen"
              >
                <Receipt size={15} />
                <span>Kassenbon</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clean Einkaufs-Optionen Sheet (⋯ Mehr) */}
      {moreMenuOpen && (
        <ModalSheet onClose={() => setMoreMenuOpen(false)}>
          <div className="modal-header">
            <h2 className="modal-title">Einkaufs-Optionen</h2>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setMoreMenuOpen(false)}
              aria-label="Schließen"
            >
              <X size={18} />
            </button>
          </div>
          <div className="modal-body" style={{ gap: 8 }}>
            <button
              type="button"
              className="more-menu-row"
              onClick={() => {
                setViewMode((m) => (m === 'tiles' ? 'list' : 'tiles'))
                setMoreMenuOpen(false)
              }}
            >
              <span className="more-menu-icon">
                {viewMode === 'tiles' ? <List size={18} /> : <LayoutGrid size={18} />}
              </span>
              <span className="more-menu-text">
                <strong>{viewMode === 'tiles' ? 'Als Liste anzeigen' : 'Als Kacheln anzeigen'}</strong>
                <span>Aktuell: {viewMode === 'tiles' ? 'Kachelansicht' : 'Listenansicht'}</span>
              </span>
            </button>

            <button
              type="button"
              className="more-menu-row"
              onClick={() => {
                if (storeMode) {
                  setStoreModeState('off')
                  setShowQuickAddInStore(false)
                  setShowPlanningInStore(false)
                } else {
                  setStoreModeState(checkedInListCount > 0 ? 'auto' : 'manual')
                }
                setMoreMenuOpen(false)
              }}
            >
              <span className="more-menu-icon">
                <ShoppingBag size={18} />
              </span>
              <span className="more-menu-text">
                <strong>{storeMode ? 'Laden-Modus beenden' : 'Laden-Modus starten'}</strong>
                <span>Große Abhak-Zonen, Gang-Sprungleiste &amp; Display bleibt an</span>
              </span>
            </button>

            <button
              type="button"
              className="more-menu-row"
              onClick={() => {
                setMoreMenuOpen(false)
                setCatalogOpen(true)
              }}
            >
              <span className="more-menu-icon">
                <BookOpen size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Katalog durchstöbern</strong>
                <span>Artikel nach Supermarkt-Abteilungen antippen</span>
              </span>
            </button>

            {openItems.length > 0 && (
              <button
                type="button"
                id="btn-share-list"
                className="more-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setShareOpen(true)
                }}
              >
                <span className="more-menu-icon">
                  <Share2 size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Liste teilen oder kopieren</strong>
                  <span>{openItems.length} offene Artikel als Text versenden</span>
                </span>
              </button>
            )}

            <button
              type="button"
              className="more-menu-row"
              onClick={() => {
                setMoreMenuOpen(false)
                setListModalState({ open: true, editing: null })
              }}
            >
              <span className="more-menu-icon">
                <Plus size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Neue Einkaufsliste anlegen</strong>
                <span>z. B. Baumarkt, Urlaub, Party oder IKEA</span>
              </span>
            </button>

            {!resolvedActiveListId && (
              <button
                type="button"
                id="btn-scan-receipt"
                className="more-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setCheckoutOpen(true)
                }}
              >
                <span className="more-menu-icon">
                  <Receipt size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Kassenbon scannen</strong>
                  <span>Bon per KI auslesen, Ausgaben erfassen &amp; Küche aktualisieren</span>
                </span>
              </button>
            )}

            {!resolvedActiveListId && (
              <button
                type="button"
                className="more-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setAisleModalOpen(true)
                }}
              >
                <span className="more-menu-icon">
                  <ArrowUpDown size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Abteilungs-Reihenfolge anpassen</strong>
                  <span>Deinen persönlichen Laufweg im Supermarkt festlegen</span>
                </span>
              </button>
            )}

            {!resolvedActiveListId && (
              <button
                type="button"
                className="more-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false)
                  setInsightsOpen(true)
                }}
              >
                <span className="more-menu-icon">
                  <TrendingUp size={18} />
                </span>
                <span className="more-menu-text">
                  <strong>Ausgaben &amp; Alltags-Verbrauch</strong>
                  <span>
                    {weekSpend > 0
                      ? `Letzte 7 Tage: ${formatEuro(weekSpend)} · Budget & Verbrauch`
                      : 'Wochenbudget & wiederkehrende Einkäufe ansehen'}
                  </span>
                </span>
              </button>
            )}
          </div>
        </ModalSheet>
      )}

      {/* Extracted Modals */}
      {editingItem && (
        <EditShoppingItemModal
          item={editingItem}
          isPinnedBasic={weeklyBasics.some(
            (b) => normalizeKey(b.name) === editingItem.normalizedKey
          )}
          householdCode={householdCode}
          customLists={customLists}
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
          onClose={() => {
            suppressClickUntilRef.current = 0
            setEditingItem(null)
          }}
          onDelete={() => {
            suppressClickUntilRef.current = 0
            onDeleteItem(editingItem.id)
            setEditingItem(null)
          }}
          onSave={() => {
            suppressClickUntilRef.current = 0
            onUpdateItem(editingItem.id, {
              amount: editingItem.amount,
              unit: editingItem.unit,
              specification: editingItem.specification?.trim() || undefined,
              urgency: editingItem.urgency,
              photo: editingItem.photo,
              listId: editingItem.listId,
              category: editingItem.category,
              store: editingItem.store,
              icon: editingItem.icon,
            })
            setEditingItem(null)
          }}
        />
      )}

      <Suspense fallback={null}>
        {photoPreviewItem && (
          <ItemPhotoPreviewModal
            item={photoPreviewItem}
            onClose={() => setPhotoPreviewItem(null)}
          />
        )}

        {catalogOpen && (
          <CatalogBrowserModal
            openKeys={openKeys}
            activeListLabel={activeCustomList ? activeCustomList.name : 'Einkauf'}
            onAddItem={triggerAddItem}
            onClose={() => setCatalogOpen(false)}
          />
        )}

        {loyaltyOpen && (
          <LoyaltyWalletModal
            cards={loyaltyCards}
            activeSupermarket={supermarket}
            householdCode={householdCode}
            onSaveCard={onSaveLoyaltyCard}
            onDeleteCard={onDeleteLoyaltyCard}
            onClose={() => setLoyaltyOpen(false)}
          />
        )}

        {pingOpen && (
          <HouseholdPingModal
            currentMemberName={currentMemberName}
            openCount={openItems.length}
            isShoppingActive={Boolean(activeShopper)}
            onStartShopping={() => {
              onToggleShoppingNow()
              setStoreModeState(checkedInListCount > 0 ? 'auto' : 'manual')
            }}
            onSendPing={onSendHouseholdPing}
            onClose={() => setPingOpen(false)}
          />
        )}

        {listModalState.open && (
          <CustomListModal
            editingList={listModalState.editing}
            onSave={(list) => {
              onSaveCustomList(list)
              setActiveListId(list.id)
            }}
            onDelete={(id) => {
              onDeleteCustomList(id)
              if (activeListId === id) setActiveListId(null)
            }}
            onClose={() => setListModalState({ open: false, editing: null })}
          />
        )}
      </Suspense>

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
          allShoppingItems={listScopedItems}
          customItems={customItems}
          geminiApiKey={geminiApiKey}
          onOpenGeminiSetup={onOpenGeminiSetup}
          onClose={() => setCheckoutOpen(false)}
          onConfirm={(spend) => {
            onCompleteShopping(spend, resolvedActiveListId ?? undefined)
            setCheckoutOpen(false)
            exitStoreMode()
          }}
          onApplyReceiptScan={(payload) => {
            onApplyReceiptScan(payload)
            setCheckoutOpen(false)
            exitStoreMode()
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

      {insightsOpen && (
        <ShoppingInsightsModal
          purchaseHistory={purchaseHistory}
          spendHistory={spendHistory}
          budgetEnabled={budgetEnabled}
          weeklyBudget={weeklyBudget}
          onUpdateBudget={onUpdateBudget}
          onResetTrackerHistory={onResetTrackerHistory}
          onClose={() => setInsightsOpen(false)}
        />
      )}
    </section>
  )
}

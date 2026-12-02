import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Camera,
  Check,
  ChefHat,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  Settings2,
  ShoppingBasket,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react'
import { DRY_DRAWER_STAPLES, GROCERY_CATALOG } from '../data/catalog'
import { useEscapeClose, useOverlayBackGuard } from '../hooks/useEscapeClose'
import type { CookingGoal, PantryInventory, PurchaseRecord, Recipe, ShoppingItem } from '../types'
import { createId } from '../utils/id'
import { compressImageFile } from '../utils/image'
import {
  buildCanonicalKeySet,
  inferItemMeta,
  isExactCatalogMatch,
  isLongLastingIngredient,
  normalizeKey,
  resolveCanonicalCatalogKey,
} from '../utils/ingredients'
import {
  analyzeKitchenPhotoWithGemini,
  buildDynamicFridgeRecipe,
  matchRecipesToKitchen,
  prettyLabelForKey,
  type DetectedKitchenItem,
} from '../utils/kitchenMatcher'
import {
  loadGeminiApiKey,
  loadKitchenSubTab,
  saveKitchenSubTab,
  type KitchenSubTab,
} from '../utils/sync'
import { DishCover } from './DishCover'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

interface KitchenHubProps {
  pantry: PantryInventory
  recipes: Recipe[]
  openShoppingItems: ShoppingItem[]
  purchaseHistory: PurchaseRecord[]
  defaultServings: number
  geminiApiKey?: string
  onToggleDryStaple: (name: string) => void
  onToggleFridgeItem: (name: string) => void
  onAddPantryItemsBulk: (payload: { fridge?: string[]; dry?: string[] }) => void
  onMarkEmptyAndBuy?: (name: string, from: 'dry' | 'fridge') => void
  onAddMissingToShopping: (names: string[]) => void
  onOpenRecipeDetail: (recipe: Recipe) => void
  onOpenCookMode?: (recipe: Recipe) => void
  onSaveDynamicRecipe: (recipe: Recipe) => void
  onOpenGeminiSetup: () => void
  onNotifyToast: (msg: string) => void
}

const GOALS: Array<{ id: CookingGoal; label: string; emoji: string }> = [
  { id: 'leftovers', label: 'Reste', emoji: '♻️' },
  { id: 'quick', label: 'Schnell', emoji: '⚡' },
  { id: 'protein', label: 'Protein', emoji: '💪' },
  { id: 'veggie', label: 'Veggie', emoji: '🥦' },
]

export function KitchenHub({
  pantry,
  recipes,
  openShoppingItems,
  purchaseHistory,
  defaultServings,
  geminiApiKey,
  onToggleDryStaple,
  onToggleFridgeItem,
  onAddPantryItemsBulk,
  onMarkEmptyAndBuy,
  onAddMissingToShopping,
  onOpenRecipeDetail,
  onOpenCookMode,
  onSaveDynamicRecipe,
  onOpenGeminiSetup,
  onNotifyToast,
}: KitchenHubProps) {
  const [subTab, setSubTab] = useState<KitchenSubTab>(loadKitchenSubTab)
  const [goals, setGoals] = useState<CookingGoal[]>(['leftovers'])
  const [showAllMatches, setShowAllMatches] = useState(false)
  const [customFridgeInput, setCustomFridgeInput] = useState('')
  const [customDryInput, setCustomDryInput] = useState('')

  useEffect(() => {
    saveKitchenSubTab(subTab)
  }, [subTab])

  const switchSubTab = (next: KitchenSubTab) => {
    saveKitchenSubTab(next)
    setSubTab(next)
  }

  // Structured AI Kitchen Photo Scanner state
  const [scanPhotos, setScanPhotos] = useState<string[]>([])
  const [scanningPhoto, setScanningPhoto] = useState(false)
  const [scanSummary, setScanSummary] = useState<string | null>(null)
  const [scannedItems, setScannedItems] = useState<DetectedKitchenItem[]>([])
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanMissedInput, setScanMissedInput] = useState('')
  const [showKeyNeededHint, setShowKeyNeededHint] = useState(false)
  const [photoSourceOpen, setPhotoSourceOpen] = useState(false)

  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)

  useEscapeClose(() => setPhotoSourceOpen(false), photoSourceOpen)
  useOverlayBackGuard(photoSourceOpen, () => setPhotoSourceOpen(false))

  const effectiveKey = (geminiApiKey !== undefined ? geminiApiKey : loadGeminiApiKey()).trim()
  const hasGemini = Boolean(effectiveKey)

  const fridgeSet = useMemo(() => buildCanonicalKeySet(pantry.fridgeKeys), [pantry.fridgeKeys])
  const drySet = useMemo(() => buildCanonicalKeySet(pantry.dryStapleKeys), [pantry.dryStapleKeys])

  const fridgeQuery = customFridgeInput.trim().toLowerCase()
  const dryQuery = customDryInput.trim().toLowerCase()

  const freshGroups = useMemo(() => {
    const fresh = GROCERY_CATALOG.filter((c) => {
      if (!c.isFresh) return false
      if (!fridgeQuery) return true
      return (
        c.name.toLowerCase().includes(fridgeQuery) ||
        (c.shortLabel?.toLowerCase().includes(fridgeQuery) ?? false) ||
        Boolean(c.keywords?.some((kw) => kw.toLowerCase().includes(fridgeQuery)))
      )
    })
    return [
      { id: 'gemuese', title: 'Gemüse & Kräuter', items: fresh.filter((i) => i.fridgeGroup === 'gemuese') },
      { id: 'obst', title: 'Obst', items: fresh.filter((i) => i.fridgeGroup === 'obst') },
      { id: 'kuehlung', title: 'Kühlregal', items: fresh.filter((i) => i.fridgeGroup === 'kuehlung') },
      { id: 'protein', title: 'Proteine', items: fresh.filter((i) => i.fridgeGroup === 'protein') },
    ].filter((g) => g.items.length > 0)
  }, [fridgeQuery])

  const extraFridgeItems = useMemo(() => {
    const presetKeys = buildCanonicalKeySet(
      GROCERY_CATALOG.filter((c) => c.isFresh).map((c) => normalizeKey(c.name))
    )
    return pantry.fridgeKeys
      .filter((k) => !presetKeys.has(k) && !presetKeys.has(resolveCanonicalCatalogKey(k)))
      .map((k) => ({ key: k, ...prettyLabelForKey(k) }))
      .filter(
        (item) =>
          !fridgeQuery ||
          item.name.toLowerCase().includes(fridgeQuery) ||
          item.label.toLowerCase().includes(fridgeQuery)
      )
  }, [pantry.fridgeKeys, fridgeQuery])

  const drawerGroups = useMemo(() => {
    const matchesDry = (d: (typeof DRY_DRAWER_STAPLES)[number]) =>
      !dryQuery ||
      d.name.toLowerCase().includes(dryQuery) ||
      (d.shortLabel?.toLowerCase().includes(dryQuery) ?? false)
    return [
      { id: 'gewuerze', title: 'Gewürze', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'gewuerze' && matchesDry(i)) },
      { id: 'oele', title: 'Öle & Saucen', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'oele' && matchesDry(i)) },
      { id: 'backen', title: 'Backen & Süßes', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'backen' && matchesDry(i)) },
    ].filter((g) => g.items.length > 0)
  }, [dryQuery])

  const extraDryItems = useMemo(() => {
    const presetKeys = buildCanonicalKeySet(DRY_DRAWER_STAPLES.map((d) => normalizeKey(d.name)))
    return pantry.dryStapleKeys
      .filter((k) => !presetKeys.has(k) && !presetKeys.has(resolveCanonicalCatalogKey(k)))
      .map((k) => ({ key: k, ...prettyLabelForKey(k) }))
      .filter(
        (item) =>
          !dryQuery ||
          item.name.toLowerCase().includes(dryQuery) ||
          item.label.toLowerCase().includes(dryQuery)
      )
  }, [pantry.dryStapleKeys, dryQuery])

  const allMatches = useMemo(
    () =>
      matchRecipesToKitchen(recipes, pantry, goals, {
        purchaseHistory,
        shoppingItems: openShoppingItems,
      }),
    [recipes, pantry, goals, purchaseHistory, openShoppingItems]
  )
  const matches = useMemo(
    () => (showAllMatches ? allMatches : allMatches.slice(0, 6)),
    [allMatches, showAllMatches]
  )

  const dynamicIdea = useMemo(
    () =>
      buildDynamicFridgeRecipe(pantry, goals, defaultServings, {
        purchaseHistory,
        shoppingItems: openShoppingItems,
      }),
    [pantry, goals, defaultServings, purchaseHistory, openShoppingItems]
  )

  const toggleGoal = (id: CookingGoal) => {
    setGoals((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((g) => g !== id) : prev) : [...prev, id]
    )
  }

  const resetPhotoScan = () => {
    setScanPhotos([])
    setScanSummary(null)
    setScannedItems([])
    setScanError(null)
    setScanMissedInput('')
    setShowKeyNeededHint(false)
  }

  const runAnalysisOnDataUrls = async (dataUrls: string[], appendToExisting: boolean) => {
    if (!effectiveKey) {
      setShowKeyNeededHint(true)
      setScanError(null)
      return
    }

    setScanningPhoto(true)
    setScanError(null)
    setShowKeyNeededHint(false)

    try {
      const mergedMap = new Map<string, DetectedKitchenItem>()
      if (appendToExisting) {
        for (const existing of scannedItems) {
          mergedMap.set(resolveCanonicalCatalogKey(existing.normalizedKey), existing)
        }
      }

      let latestSummary: string | null = appendToExisting ? scanSummary : null
      let newlyFoundCount = 0

      for (const dataUrl of dataUrls) {
        const res = await analyzeKitchenPhotoWithGemini(dataUrl, effectiveKey, pantry)
        if (res.summary) latestSummary = res.summary
        for (const item of res.items) {
          const canon = resolveCanonicalCatalogKey(item.normalizedKey)
          if (!mergedMap.has(canon)) {
            mergedMap.set(canon, item)
            newlyFoundCount++
          }
        }
      }

      const mergedList = Array.from(mergedMap.values()).sort(
        (a, b) => Number(a.alreadyInPantry) - Number(b.alreadyInPantry)
      )
      setScanSummary(latestSummary)
      setScannedItems(mergedList)

      if (mergedList.length === 0) {
        setScanError(
          'Die KI konnte auf diesem Bild keine eindeutigen Lebensmittel erkennen. Mach ein etwas näher aufgenommenes, gut beleuchtetes Foto oder ergänze sie kurz unten.'
        )
      } else if (newlyFoundCount > 0) {
        onNotifyToast(`${mergedList.length} Lebensmittel auf dem Foto erkannt!`)
      }
    } catch (err) {
      setScanError(
        err instanceof Error
          ? err.message
          : 'Fotoanalyse fehlgeschlagen — prüfe Internetverbindung oder Gemini-Key.'
      )
    } finally {
      setScanningPhoto(false)
    }
  }

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return

    if (!effectiveKey) {
      setShowKeyNeededHint(true)
      return
    }

    try {
      const compressedList: string[] = []
      for (const file of files.slice(0, 3)) {
        const compressed = await compressImageFile(file, 1280, 0.82)
        compressedList.push(compressed)
      }
      const append = scanPhotos.length > 0 && scannedItems.length > 0
      setScanPhotos((prev) => (append ? [...prev, ...compressedList].slice(0, 4) : compressedList))
      await runAnalysisOnDataUrls(compressedList, append)
    } catch {
      onNotifyToast('Foto konnte nicht verarbeitet werden.')
    }
  }

  const handleRetryAnalysis = async () => {
    if (scanPhotos.length === 0) return
    await runAnalysisOnDataUrls(scanPhotos, false)
  }

  const toggleScannedItem = (id: string) => {
    setScannedItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, selected: !item.selected } : item))
    )
  }

  const handleAddMissedScanItem = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = scanMissedInput.trim()
    if (!clean) return
    const meta = inferItemMeta(clean)
    const displayName =
      meta.catalog && isExactCatalogMatch(clean, meta.catalog)
        ? meta.catalog.name
        : clean.charAt(0).toUpperCase() + clean.slice(1)
    const normKey = normalizeKey(displayName)
    if (!normKey) return
    const canon = resolveCanonicalCatalogKey(normKey)

    const storage: 'fridge' | 'dry' = isLongLastingIngredient(displayName, meta.category)
      ? 'dry'
      : 'fridge'
    const alreadyInPantry =
      storage === 'dry'
        ? drySet.has(normKey) || drySet.has(canon)
        : fridgeSet.has(normKey) || fridgeSet.has(canon)

    setScannedItems((prev) => {
      if (prev.some((p) => resolveCanonicalCatalogKey(p.normalizedKey) === canon)) return prev
      return [
        {
          id: createId('kscan-manual'),
          name: displayName,
          normalizedKey: normKey,
          storage,
          category: meta.category,
          icon: meta.icon,
          alreadyInPantry,
          selected: true,
        },
        ...prev,
      ]
    })
    setScanMissedInput('')
  }

  const selectedScanItems = scannedItems.filter((i) => i.selected)
  const newSelectedCount = selectedScanItems.filter((i) => !i.alreadyInPantry).length

  const handleApplyScanResults = (jumpToIdeas: boolean) => {
    const fridge = selectedScanItems.filter((i) => i.storage === 'fridge').map((i) => i.name)
    const dry = selectedScanItems.filter((i) => i.storage === 'dry').map((i) => i.name)
    if (fridge.length > 0 || dry.length > 0) {
      onAddPantryItemsBulk({ fridge, dry })
    }
    resetPhotoScan()
    if (jumpToIdeas) {
      setSubTab('cook')
    }
  }

  const triggerPhotoPicker = () => {
    if (!hasGemini) {
      setShowKeyNeededHint(true)
      return
    }
    setPhotoSourceOpen(true)
  }

  const hasActiveScanWorkspace =
    scanningPhoto || scanPhotos.length > 0 || scannedItems.length > 0 || Boolean(scanError)

  return (
    <section aria-labelledby="kitchen-heading">
      {/* Separate camera & gallery inputs guarantee live camera + gallery on BOTH Android 13-16 and iOS */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        style={{ display: 'none' }}
        onChange={handlePhotoFiles}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={handlePhotoFiles}
      />

      <div className="page-head">
        <h1 id="kitchen-heading" className="page-title">
          Küche
        </h1>
        <div className="page-head-actions">
          <button
            type="button"
            id="btn-kitchen-photo-scan"
            className="btn btn-secondary btn-sm"
            disabled={scanningPhoto}
            onClick={triggerPhotoPicker}
            title="Kühlschrank oder Vorrat fotografieren bzw. aus Galerie wählen — KI erkennt Zutaten"
          >
            <Camera size={15} />
            <span>{scanningPhoto ? 'Analysiere…' : 'Foto'}</span>
          </button>
        </div>
      </div>

      <div className="segment-group" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`segment-btn ${subTab === 'cook' ? 'active' : ''}`}
          onClick={() => switchSubTab('cook')}
        >
          Ideen
        </button>
        <button
          type="button"
          className={`segment-btn ${subTab === 'fridge' ? 'active' : ''}`}
          onClick={() => switchSubTab('fridge')}
        >
          Vorrat{pantry.fridgeKeys.length > 0 ? ` (${pantry.fridgeKeys.length})` : ''}
        </button>
        <button
          type="button"
          className={`segment-btn ${subTab === 'drawer' ? 'active' : ''}`}
          onClick={() => switchSubTab('drawer')}
        >
          Gewürze{pantry.dryStapleKeys.length > 0 ? ` (${pantry.dryStapleKeys.length})` : ''}
        </button>
      </div>

      {/* Clear, actionable setup prompt if user taps KI-Foto before adding a Gemini Key */}
      {showKeyNeededHint && !hasGemini && (
        <div className="kitchen-scan-card kitchen-scan-setup" role="status" style={{ marginBottom: 14 }}>
          <div className="kitchen-scan-header">
            <span className="kitchen-scan-title">
              <Sparkles size={15} color="var(--terracotta)" />
              <span>KI-Fotoerkennung einmal aktivieren</span>
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 28, height: 28 }}
              aria-label="Hinweis schließen"
              onClick={() => setShowKeyNeededHint(false)}
            >
              <X size={14} />
            </button>
          </div>
          <p className="muted-note" style={{ margin: 0 }}>
            Damit die KI deinen Kühlschrank &amp; Vorrat direkt per Foto erkennen kann, hinterlege
            einmal euren kostenlosen <strong>Gemini API-Key</strong> — gilt danach automatisch für
            die ganze Familie.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onOpenGeminiSetup}
            >
              <Settings2 size={14} />
              <span>KI jetzt einrichten</span>
            </button>
          </div>
        </div>
      )}

      {/* Active AI Kitchen Photo Analysis & Review Workspace */}
      {hasActiveScanWorkspace && (
        <div className="kitchen-scan-card" role="region" aria-label="KI-Kühlschrank-Analyse" style={{ marginBottom: 16 }}>
          <div className="kitchen-scan-header">
            <span className="kitchen-scan-title">
              {scanningPhoto ? (
                <RefreshCw size={15} className="spin-icon" color="var(--sage)" />
              ) : (
                <Sparkles size={15} color="var(--sage)" />
              )}
              <span>
                {scanningPhoto
                  ? 'KI analysiert dein Foto…'
                  : scannedItems.length > 0
                    ? `${scannedItems.length} Lebensmittel erkannt`
                    : 'KI-Fotoanalyse'}
              </span>
            </span>

            {!scanningPhoto && (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: 28, height: 28 }}
                aria-label="Scan verwerfen"
                onClick={resetPhotoScan}
              >
                <X size={15} />
              </button>
            )}
          </div>

          {/* Compact Thumbnails Strip with live scanning shimmer overlay */}
          {scanPhotos.length > 0 && (
            <div className="kitchen-scan-thumbs">
              {scanPhotos.map((src, idx) => (
                <div key={idx} className="kitchen-scan-thumb-wrap">
                  <img
                    src={src}
                    alt={`Küchenfoto ${idx + 1}`}
                    className="kitchen-scan-thumb"
                  />
                  {scanningPhoto && (
                    <div className="kitchen-scan-overlay" aria-hidden="true">
                      <RefreshCw size={18} className="spin-icon" color="#fff" />
                    </div>
                  )}
                </div>
              ))}
              <div className="kitchen-scan-meta">
                {scanningPhoto ? (
                  <p className="muted-note" style={{ margin: 0, fontWeight: 600 }}>
                    Erkenne Obst, Gemüse, Verpackungen &amp; Etiketten…
                  </p>
                ) : (
                  <>
                    {scanSummary && (
                      <p className="kitchen-scan-summary">{scanSummary}</p>
                    )}
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                        onClick={triggerPhotoPicker}
                      >
                        <Camera size={13} /> + Weiteres Foto
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                        onClick={handleRetryAnalysis}
                      >
                        <RefreshCw size={12} /> Neu prüfen
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {scanError && !scanningPhoto && (
            <div className="kitchen-scan-error">
              <span>{scanError}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'flex-start', padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={handleRetryAnalysis}
              >
                <RefreshCw size={13} /> Erneut analysieren
              </button>
            </div>
          )}

          {!scanningPhoto && scannedItems.length > 0 && (
            <>
              <div className="kitchen-scan-chips">
                {scannedItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`kitchen-scan-chip ${item.selected ? 'selected' : 'unselected'}`}
                    onClick={() => toggleScannedItem(item.id)}
                  >
                    <span className="kitchen-scan-check">
                      {item.selected && <Check size={11} />}
                    </span>
                    <ItemIcon name={item.name} fallback={item.icon} size={18} />
                    <span className="kitchen-scan-chip-name">{item.name}</span>
                    {item.note && <span className="kitchen-scan-chip-note">({item.note})</span>}
                    <span
                      className={`kitchen-scan-tag ${
                        item.alreadyInPantry ? 'already' : item.storage
                      }`}
                    >
                      {item.alreadyInPantry
                        ? 'Schon da'
                        : item.storage === 'dry'
                          ? 'Gewürz/Öl'
                          : 'Vorrat'}
                    </span>
                  </button>
                ))}
              </div>

              <form onSubmit={handleAddMissedScanItem} style={{ display: 'flex', gap: 6 }}>
                <input
                  type="text"
                  className="text-input"
                  style={{ padding: '7px 10px', fontSize: '0.84rem' }}
                  placeholder="Etwas verdeckt? Schnell ergänzen…"
                  value={scanMissedInput}
                  onChange={(e) => setScanMissedInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-secondary btn-sm"
                  disabled={!scanMissedInput.trim()}
                  aria-label="Zutat ergänzen"
                >
                  <Plus size={14} />
                </button>
              </form>

              <div className="kitchen-scan-actions">
                <button
                  type="button"
                  className="btn btn-sage btn-sm"
                  disabled={selectedScanItems.length === 0}
                  onClick={() => handleApplyScanResults(true)}
                >
                  <Check size={15} />
                  <span>
                    {newSelectedCount > 0
                      ? `${newSelectedCount} neue übernehmen & Ideen zeigen`
                      : `${selectedScanItems.length} bestätigen & Ideen zeigen`}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={resetPhotoScan}
                >
                  Verwerfen
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {subTab === 'cook' && (
        <div>
          <div className="chip-row" style={{ marginBottom: 14 }}>
            {GOALS.map((g) => (
              <button
                key={g.id}
                type="button"
                className={`chip ${goals.includes(g.id) ? 'sage-active' : ''}`}
                onClick={() => toggleGoal(g.id)}
              >
                <span>{g.emoji}</span>
                <span>{g.label}</span>
              </button>
            ))}
          </div>

          {dynamicIdea && (
            <div className="match-card dynamic-idea" style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span
                  style={{
                    fontSize: '0.73rem',
                    fontWeight: 800,
                    color: 'var(--sage)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <Wand2 size={14} />
                  Aus deinem Vorrat
                </span>
                <span className="muted-note" style={{ fontWeight: 600 }}>
                  {dynamicIdea.prepMinutes} Min.
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div className="flexible-meal-thumb" style={{ flexShrink: 0 }}>
                  <DishCover recipe={dynamicIdea} compact />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.08rem' }}>
                    {dynamicIdea.title}
                  </h2>
                  <p className="muted-note" style={{ marginTop: 4 }}>
                    {dynamicIdea.ingredients.map((i) => i.name).join(' · ')}
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sage btn-sm"
                  onClick={() =>
                    onOpenCookMode ? onOpenCookMode(dynamicIdea) : onOpenRecipeDetail(dynamicIdea)
                  }
                >
                  <ChefHat size={15} />
                  Kochen
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onSaveDynamicRecipe(dynamicIdea)}
                >
                  <Plus size={15} />
                  Speichern
                </button>
              </div>
            </div>
          )}

          <div className="section-heading" style={{ marginTop: 4 }}>
            <h2>Passende Gerichte</h2>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {matches.map((m) => {
              const allHave = m.missingIngredients.length === 0
              return (
                <div key={m.recipe.id} className="match-card">
                  <div className="kitchen-match-top">
                    <div
                      className="flexible-meal-thumb"
                      style={{ cursor: 'pointer' }}
                      onClick={() => onOpenRecipeDetail(m.recipe)}
                    >
                      <DishCover recipe={m.recipe} compact />
                    </div>
                    <div
                      style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                      onClick={() => onOpenRecipeDetail(m.recipe)}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{m.recipe.title}</div>
                      <div className={`kitchen-match-meta ${allHave ? 'ready' : ''}`}>
                        {allHave
                          ? `Alle Zutaten da · ${m.recipe.prepMinutes} Min.`
                          : `${m.haveCount}/${m.totalCount} da · ${m.recipe.prepMinutes} Min.`}
                      </div>
                    </div>
                    {allHave && (
                      <button
                        type="button"
                        className="btn btn-sage btn-sm"
                        style={{ flexShrink: 0 }}
                        onClick={() =>
                          onOpenCookMode ? onOpenCookMode(m.recipe) : onOpenRecipeDetail(m.recipe)
                        }
                      >
                        <ChefHat size={14} />
                        Kochen
                      </button>
                    )}
                  </div>

                  {!allHave && (
                    <div className="kitchen-match-missing">
                      <span className="muted-note" style={{ flex: 1, minWidth: 0 }}>
                        Fehlt:{' '}
                        <strong>
                          {m.missingIngredients
                            .slice(0, 3)
                            .map((i) => i.name)
                            .join(', ')}
                          {m.missingIngredients.length > 3
                            ? ` +${m.missingIngredients.length - 3}`
                            : ''}
                        </strong>
                      </span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onAddMissingToShopping(m.missingIngredients.map((i) => i.name))
                        }
                      >
                        <ShoppingBasket size={14} />
                        Auf Liste
                      </button>
                    </div>
                  )}
                </div>
              )
            })}

            {allMatches.length > 6 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ alignSelf: 'center', marginTop: 4 }}
                onClick={() => setShowAllMatches((v) => !v)}
              >
                {showAllMatches
                  ? 'Weniger anzeigen'
                  : `Alle ${allMatches.length} Gerichte anzeigen`}
              </button>
            )}
          </div>
        </div>
      )}

      {subTab === 'fridge' && (
        <div>
          <form
            style={{ display: 'flex', gap: 8, marginBottom: 12 }}
            onSubmit={(e) => {
              e.preventDefault()
              const clean = customFridgeInput.trim()
              if (!clean) return
              const key = normalizeKey(clean)
              if (fridgeSet.has(key) || fridgeSet.has(resolveCanonicalCatalogKey(key))) {
                onNotifyToast(`„${clean}“ ist schon im Vorrat`)
              } else {
                onToggleFridgeItem(clean)
              }
              setCustomFridgeInput('')
            }}
          >
            <div style={{ position: 'relative', flex: 1, display: 'flex' }}>
              <input
                type="text"
                className="text-input"
                style={customFridgeInput ? { paddingRight: 34 } : undefined}
                placeholder="Vorrat suchen oder ergänzen (z. B. Paprika)…"
                value={customFridgeInput}
                onChange={(e) => setCustomFridgeInput(e.target.value)}
              />
              {customFridgeInput && (
                <button
                  type="button"
                  className="quick-input-clear"
                  aria-label="Suche leeren"
                  onClick={() => setCustomFridgeInput('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="submit" className="btn btn-secondary btn-icon" aria-label="Ergänzen">
              <Plus size={18} />
            </button>
          </form>

          {onMarkEmptyAndBuy && pantry.fridgeKeys.length > 0 && (
            <p className="muted-note" style={{ margin: '0 0 10px', fontSize: '0.76rem' }}>
              Tipp: Mit <ShoppingBasket size={12} style={{ verticalAlign: '-2px' }} /> setzt du
              etwas Leeres direkt auf die Einkaufsliste.
            </p>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {extraFridgeItems.length > 0 && (
              <div className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>Eigene</h2>
                <div className="pantry-fixed-grid">
                  {extraFridgeItems.map((item) => (
                    <div key={item.key} className="pantry-tile-wrap">
                      <button
                        type="button"
                        className={`pantry-tile in-stock ${onMarkEmptyAndBuy ? 'has-buy-btn' : ''}`}
                        aria-pressed={true}
                        onClick={() => onToggleFridgeItem(item.name)}
                      >
                        <ItemIcon name={item.name} fallback={item.icon} size={18} />
                        <span className="pantry-tile-name">{item.label}</span>
                      </button>
                      {onMarkEmptyAndBuy && (
                        <button
                          type="button"
                          className="pantry-empty-buy-btn"
                          aria-label={`${item.name} leer — auf Einkaufsliste`}
                          title="Leer → auf Einkaufsliste"
                          onClick={() => onMarkEmptyAndBuy(item.name, 'fridge')}
                        >
                          <ShoppingBasket size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {freshGroups.map((grp) => (
              <div key={grp.id} className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>{grp.title}</h2>
                <div className="pantry-fixed-grid">
                  {grp.items.map((item) => {
                    const key = normalizeKey(item.name)
                    const canon = resolveCanonicalCatalogKey(key)
                    const active = fridgeSet.has(key) || fridgeSet.has(canon)
                    return (
                      <div key={item.name} className="pantry-tile-wrap">
                        <button
                          type="button"
                          className={`pantry-tile ${active ? 'in-stock' : ''} ${active && onMarkEmptyAndBuy ? 'has-buy-btn' : ''}`}
                          aria-pressed={active}
                          onClick={() => onToggleFridgeItem(item.name)}
                        >
                          <ItemIcon name={item.name} fallback={item.icon} size={18} />
                          <span className="pantry-tile-name">{item.shortLabel ?? item.name}</span>
                        </button>
                        {active && onMarkEmptyAndBuy && (
                          <button
                            type="button"
                            className="pantry-empty-buy-btn"
                            aria-label={`${item.name} leer — auf Einkaufsliste`}
                            title="Leer → auf Einkaufsliste"
                            onClick={() => onMarkEmptyAndBuy(item.name, 'fridge')}
                          >
                            <ShoppingBasket size={13} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            {fridgeQuery && freshGroups.length === 0 && extraFridgeItems.length === 0 && (
              <div className="empty-state">
                <p style={{ margin: '0 0 4px', fontWeight: 700 }}>
                  Nichts zu „{customFridgeInput.trim()}“ gefunden
                </p>
                <p className="muted-note">
                  Tippe rechts auf <strong>+</strong>, um „{customFridgeInput.trim()}“ direkt als
                  eigenen Vorrat hinzuzufügen.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'drawer' && (
        <div>
          <form
            style={{ display: 'flex', gap: 8, marginBottom: 12 }}
            onSubmit={(e) => {
              e.preventDefault()
              const clean = customDryInput.trim()
              if (!clean) return
              const key = normalizeKey(clean)
              if (drySet.has(key) || drySet.has(resolveCanonicalCatalogKey(key))) {
                onNotifyToast(`„${clean}“ ist schon im Gewürzregal`)
              } else {
                onToggleDryStaple(clean)
              }
              setCustomDryInput('')
            }}
          >
            <div style={{ position: 'relative', flex: 1, display: 'flex' }}>
              <input
                type="text"
                className="text-input"
                style={customDryInput ? { paddingRight: 34 } : undefined}
                placeholder="Gewürz oder Öl suchen bzw. ergänzen…"
                value={customDryInput}
                onChange={(e) => setCustomDryInput(e.target.value)}
              />
              {customDryInput && (
                <button
                  type="button"
                  className="quick-input-clear"
                  aria-label="Suche leeren"
                  onClick={() => setCustomDryInput('')}
                >
                  <X size={14} />
                </button>
              )}
            </div>
            <button type="submit" className="btn btn-secondary btn-icon" aria-label="Ergänzen">
              <Plus size={18} />
            </button>
          </form>

          {onMarkEmptyAndBuy && pantry.dryStapleKeys.length > 0 && (
            <p className="muted-note" style={{ margin: '0 0 10px', fontSize: '0.76rem' }}>
              Tipp: Mit <ShoppingBasket size={12} style={{ verticalAlign: '-2px' }} /> setzt du ein
              leeres Gewürz oder Öl direkt auf die Einkaufsliste.
            </p>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {extraDryItems.length > 0 && (
              <div className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>Eigene</h2>
                <div className="pantry-fixed-grid">
                  {extraDryItems.map((item) => (
                    <div key={item.key} className="pantry-tile-wrap">
                      <button
                        type="button"
                        className={`pantry-tile in-stock ${onMarkEmptyAndBuy ? 'has-buy-btn' : ''}`}
                        aria-pressed={true}
                        onClick={() => onToggleDryStaple(item.name)}
                      >
                        <span className="pantry-tile-emoji">{item.icon}</span>
                        <span className="pantry-tile-name">{item.label}</span>
                      </button>
                      {onMarkEmptyAndBuy && (
                        <button
                          type="button"
                          className="pantry-empty-buy-btn"
                          aria-label={`${item.name} leer — auf Einkaufsliste`}
                          title="Leer → auf Einkaufsliste"
                          onClick={() => onMarkEmptyAndBuy(item.name, 'dry')}
                        >
                          <ShoppingBasket size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {drawerGroups.map((grp) => (
              <div key={grp.id} className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>{grp.title}</h2>
                <div className="pantry-fixed-grid">
                  {grp.items.map((item) => {
                    const key = normalizeKey(item.name)
                    const active = drySet.has(key) || drySet.has(resolveCanonicalCatalogKey(key))
                    return (
                      <div key={item.name} className="pantry-tile-wrap">
                        <button
                          type="button"
                          className={`pantry-tile ${active ? 'in-stock' : ''} ${active && onMarkEmptyAndBuy ? 'has-buy-btn' : ''}`}
                          aria-pressed={active}
                          onClick={() => onToggleDryStaple(item.name)}
                        >
                          <span className="pantry-tile-emoji">{item.icon}</span>
                          <span className="pantry-tile-name">{item.shortLabel ?? item.name}</span>
                        </button>
                        {active && onMarkEmptyAndBuy && (
                          <button
                            type="button"
                            className="pantry-empty-buy-btn"
                            aria-label={`${item.name} leer — auf Einkaufsliste`}
                            title="Leer → auf Einkaufsliste"
                            onClick={() => onMarkEmptyAndBuy(item.name, 'dry')}
                          >
                            <ShoppingBasket size={13} />
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}

            {dryQuery && drawerGroups.length === 0 && extraDryItems.length === 0 && (
              <div className="empty-state">
                <p style={{ margin: '0 0 4px', fontWeight: 700 }}>
                  Nichts zu „{customDryInput.trim()}“ gefunden
                </p>
                <p className="muted-note">
                  Tippe rechts auf <strong>+</strong>, um „{customDryInput.trim()}“ direkt ins
                  Gewürzregal aufzunehmen.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {photoSourceOpen && (
        <ModalSheet onClose={() => setPhotoSourceOpen(false)}>
          <div className="modal-header">
            <h2 className="modal-title">Kühlschrank oder Vorrat scannen</h2>
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              onClick={() => setPhotoSourceOpen(false)}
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
                setPhotoSourceOpen(false)
                cameraInputRef.current?.click()
              }}
            >
              <span className="more-menu-icon">
                <Camera size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Kamera öffnen</strong>
                <span>Direkt ein Foto von Kühlschrank oder Regal aufnehmen</span>
              </span>
            </button>
            <button
              type="button"
              className="more-menu-row"
              onClick={() => {
                setPhotoSourceOpen(false)
                galleryInputRef.current?.click()
              }}
            >
              <span className="more-menu-icon">
                <ImageIcon size={18} />
              </span>
              <span className="more-menu-text">
                <strong>Aus Galerie wählen</strong>
                <span>1 bis 3 vorhandene Fotos gleichzeitig analysieren</span>
              </span>
            </button>
          </div>
        </ModalSheet>
      )}
    </section>
  )
}

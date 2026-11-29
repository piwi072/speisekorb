import { useMemo, useRef, useState } from 'react'
import {
  Camera,
  Check,
  ChefHat,
  Plus,
  ShoppingBasket,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react'
import { DRY_DRAWER_STAPLES, GROCERY_CATALOG } from '../data/catalog'
import type { CookingGoal, PantryInventory, Recipe, ShoppingItem } from '../types'
import {
  buildDynamicFridgeRecipe,
  compressImageFile,
  detectFridgeItemsWithGemini,
  inferItemMeta,
  matchRecipesToKitchen,
  normalizeKey,
} from '../utils/ingredients'
import { loadGeminiApiKey } from '../utils/sync'
import { DishCover } from './DishCover'
import { ItemIcon } from './ItemIcon'

interface KitchenHubProps {
  pantry: PantryInventory
  recipes: Recipe[]
  openShoppingItems: ShoppingItem[]
  defaultServings: number
  geminiApiKey?: string
  onToggleDryStaple: (name: string) => void
  onToggleFridgeItem: (name: string) => void
  onAddFridgeItemsBulk: (names: string[]) => void
  onMarkEmptyAndBuy: (name: string, from: 'dry' | 'fridge') => void
  onAddMissingToShopping: (names: string[]) => void
  onOpenRecipeDetail: (recipe: Recipe) => void
  onSaveDynamicRecipe: (recipe: Recipe) => void
  onNotifyToast: (msg: string) => void
}

const GOALS: Array<{ id: CookingGoal; label: string; emoji: string }> = [
  { id: 'leftovers', label: 'Reste verwerten', emoji: '♻️' },
  { id: 'protein', label: 'Nach dem Sport / Protein', emoji: '💪' },
  { id: 'quick', label: 'Schnell (< 20 Min.)', emoji: '⚡' },
  { id: 'basic', label: 'Günstig (Basic)', emoji: '€' },
  { id: 'veggie', label: 'Vegetarisch', emoji: '🥦' },
]

function prettyLabelForKey(key: string): { name: string; icon: string } {
  const catMatch = GROCERY_CATALOG.find((c) => normalizeKey(c.name) === key)
  if (catMatch) return { name: catMatch.name, icon: catMatch.icon }
  const dryMatch = DRY_DRAWER_STAPLES.find((d) => normalizeKey(d.name) === key)
  if (dryMatch) return { name: dryMatch.name, icon: dryMatch.icon }

  const readable = key
    .replace(/ae/g, 'ä')
    .replace(/oe/g, 'ö')
    .replace(/ue/g, 'ü')
    .replace(/-/g, ' ')
    .trim()
  const capitalized = readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : key
  return { name: capitalized, icon: inferItemMeta(capitalized).icon }
}

export function KitchenHub({
  pantry,
  recipes,
  openShoppingItems,
  defaultServings,
  geminiApiKey,
  onToggleDryStaple,
  onToggleFridgeItem,
  onAddFridgeItemsBulk,
  onMarkEmptyAndBuy,
  onAddMissingToShopping,
  onOpenRecipeDetail,
  onSaveDynamicRecipe,
  onNotifyToast,
}: KitchenHubProps) {
  const [subTab, setSubTab] = useState<'cook' | 'fridge' | 'drawer'>('cook')
  const [goals, setGoals] = useState<CookingGoal[]>(['leftovers'])
  const [customFridgeInput, setCustomFridgeInput] = useState('')
  const [customDryInput, setCustomDryInput] = useState('')
  const [fridgePhoto, setFridgePhoto] = useState<string | null>(null)
  const [scanningPhoto, setScanningPhoto] = useState(false)
  const [scanResultNote, setScanResultNote] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const fridgeSet = useMemo(() => new Set(pantry.fridgeKeys), [pantry.fridgeKeys])
  const drySet = useMemo(() => new Set(pantry.dryStapleKeys), [pantry.dryStapleKeys])
  const onListSet = useMemo(
    () => new Set(openShoppingItems.filter((i) => !i.checked).map((i) => i.normalizedKey)),
    [openShoppingItems]
  )

  const freshGroups = useMemo(() => {
    const fresh = GROCERY_CATALOG.filter((c) => c.isFresh)
    return [
      { id: 'gemuese', title: '🥬 Gemüse & Kräuter', items: fresh.filter((i) => i.fridgeGroup === 'gemuese') },
      { id: 'obst', title: '🍎 Obst', items: fresh.filter((i) => i.fridgeGroup === 'obst') },
      { id: 'kuehlung', title: '🧀 Kühlregal & Milchprodukte', items: fresh.filter((i) => i.fridgeGroup === 'kuehlung') },
      { id: 'protein', title: '💪 Proteine (Fleisch, Fisch, Eier, Skyr)', items: fresh.filter((i) => i.fridgeGroup === 'protein') },
    ]
  }, [])

  const extraFridgeItems = useMemo(() => {
    const presetKeys = new Set(
      GROCERY_CATALOG.filter((c) => c.isFresh).map((c) => normalizeKey(c.name))
    )
    return pantry.fridgeKeys
      .filter((k) => !presetKeys.has(k))
      .map((k) => ({ key: k, ...prettyLabelForKey(k) }))
  }, [pantry.fridgeKeys])

  const drawerGroups = useMemo(
    () => [
      { id: 'gewuerze', title: '🧂 Gewürzregal (lernt automatisch mit)', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'gewuerze') },
      { id: 'oele', title: '🫒 Öle, Essig & Saucen', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'oele') },
      { id: 'backen', title: '🧁 Zucker, Backpulver & Süßes', items: DRY_DRAWER_STAPLES.filter((i) => i.group === 'backen') },
    ],
    []
  )

  const extraDryItems = useMemo(() => {
    const presetKeys = new Set(DRY_DRAWER_STAPLES.map((d) => normalizeKey(d.name)))
    return pantry.dryStapleKeys
      .filter((k) => !presetKeys.has(k))
      .map((k) => ({ key: k, ...prettyLabelForKey(k) }))
  }, [pantry.dryStapleKeys])

  const matches = useMemo(
    () => matchRecipesToKitchen(recipes, pantry, goals).slice(0, 6),
    [recipes, pantry, goals]
  )

  const dynamicIdea = useMemo(
    () => buildDynamicFridgeRecipe(pantry, goals, defaultServings),
    [pantry, goals, defaultServings]
  )

  const toggleGoal = (id: CookingGoal) => {
    setGoals((prev) =>
      prev.includes(id) ? (prev.length > 1 ? prev.filter((g) => g !== id) : prev) : [...prev, id]
    )
  }

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setScanResultNote(null)
    try {
      const dataUrl = await compressImageFile(file, 720, 0.72)
      setFridgePhoto(dataUrl)

      const effectiveKey = geminiApiKey !== undefined ? geminiApiKey : loadGeminiApiKey()
      if (effectiveKey) {
        setScanningPhoto(true)
        try {
          const detected = await detectFridgeItemsWithGemini(dataUrl, effectiveKey)
          if (detected.length > 0) {
            onAddFridgeItemsBulk(detected)
            setScanResultNote(`KI hat erkannt & abgehakt: ${detected.join(', ')}`)
            onNotifyToast(`${detected.length} Kühlschrank-Zutaten erkannt!`)
          } else {
            setScanResultNote('Keine eindeutigen Zutaten erkannt — tippe sie unten einfach fix an.')
          }
        } catch (err) {
          setScanResultNote(err instanceof Error ? err.message : 'Erkennung nicht möglich.')
        } finally {
          setScanningPhoto(false)
        }
      } else {
        setScanResultNote(
          'Foto gespeichert! Schau kurz drauf und tippe unten an, was da ist (optional: kostenlose KI-Fotoerkennung unter Haushalt → Admin aktivierbar).'
        )
      }
    } catch {
      onNotifyToast('Foto konnte nicht geladen werden.')
    }
    e.target.value = ''
  }

  return (
    <section aria-labelledby="kitchen-heading">
      <div className="page-head">
        <div>
          <h1 id="kitchen-heading" className="page-title">
            Küche &amp; Was koche ich?
          </h1>
          <p className="page-subtitle">
            Ergänze Frisches aus dem Kühlschrank &amp; finde das perfekte Gericht — dein Gewürzregal lernt automatisch mit.
          </p>
        </div>
      </div>

      <div className="segment-group" style={{ marginBottom: 18 }}>
        <button
          type="button"
          className={`segment-btn ${subTab === 'cook' ? 'active' : ''}`}
          onClick={() => setSubTab('cook')}
        >
          🍳 Was koche ich?
        </button>
        <button
          type="button"
          className={`segment-btn ${subTab === 'fridge' ? 'active' : ''}`}
          onClick={() => setSubTab('fridge')}
        >
          🥬 Frisches ({pantry.fridgeKeys.length})
        </button>
        <button
          type="button"
          className={`segment-btn ${subTab === 'drawer' ? 'active' : ''}`}
          onClick={() => setSubTab('drawer')}
        >
          🧂 Gewürze ({pantry.dryStapleKeys.length})
        </button>
      </div>

      {subTab === 'cook' && (
        <div>
          <div className="surface-card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                Worauf willst du gerade achten?
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSubTab('fridge')}
              >
                🥬 Frisches pflegen ({pantry.fridgeKeys.length})
              </button>
            </div>

            <div className="goal-row" style={{ marginBottom: 0 }}>
              {GOALS.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className={`goal-chip ${goals.includes(g.id) ? 'active' : ''}`}
                  onClick={() => toggleGoal(g.id)}
                >
                  <span>{g.emoji}</span>
                  <span>{g.label}</span>
                </button>
              ))}
            </div>
          </div>

          {dynamicIdea && (
            <div className="match-card dynamic-idea" style={{ marginBottom: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '0.74rem',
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
                  Direkt aus deinem Kühlschrank gebaut
                </span>
                <span className="tier-tag">
                  ⚡ {dynamicIdea.prepMinutes} Min. · 💪 ~{dynamicIdea.proteinGrams} g Protein
                </span>
              </div>

              <div>
                <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: '1.2rem' }}>
                  {dynamicIdea.coverEmoji} {dynamicIdea.title}
                </h2>
                <p className="muted-note" style={{ marginTop: 4 }}>
                  Nutzt: {dynamicIdea.ingredients.map((i) => i.name).join(' · ')}
                </p>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sage btn-sm"
                  onClick={() => onOpenRecipeDetail(dynamicIdea)}
                >
                  <ChefHat size={15} />
                  Jetzt kochen
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onSaveDynamicRecipe(dynamicIdea)}
                >
                  <Plus size={15} />
                  In meine Gerichte speichern
                </button>
              </div>
            </div>
          )}

          <div className="section-heading">
            <h2>
              <Sparkles size={17} color="var(--terracotta)" />
              Passende Gerichte für dich
            </h2>
            <span className="section-count">Nach Kühlschrank &amp; Ziel sortiert</span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {matches.map((m) => (
              <div key={m.recipe.id} className="match-card">
                <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                  <div
                    className="flexible-meal-thumb"
                    style={{ overflow: 'hidden', cursor: 'pointer' }}
                    onClick={() => onOpenRecipeDetail(m.recipe)}
                  >
                    <DishCover recipe={m.recipe} compact className="flexible-meal-thumb" />
                  </div>
                  <div style={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => onOpenRecipeDetail(m.recipe)}>
                    <div style={{ fontWeight: 700, fontSize: '0.98rem' }}>{m.recipe.title}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      <span className="tier-tag basic" style={{ fontSize: '0.72rem' }}>
                        ✓ {m.haveCount}/{m.totalCount} Zutaten da
                      </span>
                      {m.reasons.map((r) => (
                        <span key={r} className="tier-tag">
                          {r}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {m.missingIngredients.length > 0 ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                      paddingTop: 8,
                      borderTop: '1px solid var(--border-soft)',
                    }}
                  >
                    <span className="muted-note">
                      Fehlt noch:{' '}
                      <strong>
                        {m.missingIngredients
                          .slice(0, 4)
                          .map((i) => i.name)
                          .join(', ')}
                        {m.missingIngredients.length > 4
                          ? ` +${m.missingIngredients.length - 4}`
                          : ''}
                      </strong>
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          onAddMissingToShopping(m.missingIngredients.map((i) => i.name))
                        }
                      >
                        <ShoppingBasket size={14} />
                        Fehlende auf Liste
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => onOpenRecipeDetail(m.recipe)}
                      >
                        Öffnen
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingTop: 8,
                      borderTop: '1px solid var(--border-soft)',
                    }}
                  >
                    <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--sage)' }}>
                      ✓ Alles im Kühlschrank &amp; in der Schublade!
                    </span>
                    <button
                      type="button"
                      className="btn btn-sage btn-sm"
                      onClick={() => onOpenRecipeDetail(m.recipe)}
                    >
                      <ChefHat size={14} />
                      Jetzt kochen
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'fridge' && (
        <div>
          <div className="fridge-photo-box">
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>
                📸 Foto von Kühlschrank oder Vorrat
              </div>
              <p className="muted-note" style={{ marginTop: 2 }}>
                Knips kurz rein, damit du direkt siehst, was da ist — mit optionalem Gemini-Key sogar mit automatischer Zutaten-Erkennung.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={handlePhotoUpload}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={scanningPhoto}
                onClick={() => fileInputRef.current?.click()}
              >
                <Camera size={15} />
                {scanningPhoto ? 'Analysiere Foto…' : fridgePhoto ? 'Neues Foto' : 'Foto aufnehmen'}
              </button>
              {fridgePhoto && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  aria-label="Foto entfernen"
                  onClick={() => {
                    setFridgePhoto(null)
                    setScanResultNote(null)
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            {fridgePhoto && (
              <div style={{ width: '100%' }}>
                <img src={fridgePhoto} alt="Kühlschrank Foto" className="fridge-photo-preview" />
                {scanResultNote && (
                  <p className="muted-note" style={{ marginTop: 8, fontWeight: 600 }}>
                    {scanResultNote}
                  </p>
                )}
              </div>
            )}
          </div>

          <form
            style={{ display: 'flex', gap: 8, marginBottom: 16 }}
            onSubmit={(e) => {
              e.preventDefault()
              const clean = customFridgeInput.trim()
              if (!clean) return
              if (!fridgeSet.has(normalizeKey(clean))) {
                onToggleFridgeItem(clean)
              }
              onNotifyToast(`${clean} als vorhanden markiert`)
              setCustomFridgeInput('')
            }}
          >
            <input
              type="text"
              className="text-input"
              placeholder="Weiteres Obst, Gemüse oder Reste eintragen…"
              value={customFridgeInput}
              onChange={(e) => setCustomFridgeInput(e.target.value)}
            />
            <button type="submit" className="btn btn-secondary" aria-label="Ergänzen">
              <Plus size={16} />
            </button>
          </form>

          <p className="muted-note" style={{ marginBottom: 14 }}>
            <strong>Live synchronisiert:</strong> Eingekaufte Lebensmittel erscheinen hier automatisch als <strong>da</strong> — und verschwinden wieder, sobald ihr sie kocht oder auf die Einkaufsliste setzt. Du kannst jederzeit manuell ergänzen oder 🛒 antippen.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {extraFridgeItems.length > 0 && (
              <div className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.94rem' }}>
                  📦 Gekaufte &amp; weitere Vorräte zu Hause
                </h2>
                <div className="pantry-grid">
                  {extraFridgeItems.map((item) => (
                    <div key={item.key} className="pantry-pill-group">
                      <button
                        type="button"
                        className="pantry-pill-main"
                        onClick={() => onToggleFridgeItem(item.name)}
                      >
                        <ItemIcon name={item.name} fallback={item.icon} size={18} />
                        <span>{item.name}</span>
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        className="pantry-pill-buy"
                        title="Leer → auf Einkaufsliste"
                        aria-label={`${item.name} als leer auf die Einkaufsliste setzen`}
                        onClick={() => onMarkEmptyAndBuy(item.name, 'fridge')}
                      >
                        🛒
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {freshGroups.map((grp) => (
              <div key={grp.id} className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.94rem' }}>{grp.title}</h2>
                <div className="pantry-grid">
                  {grp.items.map((item) => {
                    const key = normalizeKey(item.name)
                    const active = fridgeSet.has(key)
                    const onList = onListSet.has(key)
                    if (!active) {
                      return (
                        <button
                          key={item.name}
                          type="button"
                          className={`pantry-chip ${onList ? 'on-list-chip' : ''}`}
                          onClick={() => onToggleFridgeItem(item.name)}
                        >
                          <ItemIcon name={item.name} fallback={item.icon} size={18} />
                          <span>{item.name}</span>
                          {onList && <span style={{ fontSize: '0.7rem' }}>· 🛒</span>}
                        </button>
                      )
                    }
                    return (
                      <div key={item.name} className="pantry-pill-group">
                        <button
                          type="button"
                          className="pantry-pill-main"
                          onClick={() => onToggleFridgeItem(item.name)}
                        >
                          <ItemIcon name={item.name} fallback={item.icon} size={18} />
                          <span>{item.name}</span>
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className="pantry-pill-buy"
                          title="Leer → auf Einkaufsliste"
                          aria-label={`${item.name} als leer auf die Einkaufsliste setzen`}
                          onClick={() => onMarkEmptyAndBuy(item.name, 'fridge')}
                        >
                          🛒
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'drawer' && (
        <div>
          <div className="surface-card" style={{ marginBottom: 16 }}>
            <p style={{ margin: '0 0 10px', fontSize: '0.88rem' }}>
              <strong>Lernendes Gewürz- &amp; Basis-Regal:</strong> Nur wirklich langlebige Basics (Gewürze, Öle, Zucker, Backpulver) gelten als vorhanden — und Speisekorb lernt automatisch mit, wenn ihr kocht oder einkauft. <em>Nudeln &amp; Reis</em> landen beim Planen ganz normal auf der Liste (mit 1-Tap „Hab ich noch“ im Kurz-Check).
            </p>
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault()
                const clean = customDryInput.trim()
                if (!clean) return
                if (!drySet.has(normalizeKey(clean))) {
                  onToggleDryStaple(clean)
                }
                onNotifyToast(`${clean} im Gewürzregal gemerkt`)
                setCustomDryInput('')
              }}
            >
              <input
                type="text"
                className="text-input"
                placeholder="Gewürz oder Öl ergänzen (z. B. Kurkuma, Balsamico)…"
                value={customDryInput}
                onChange={(e) => setCustomDryInput(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary" aria-label="Ergänzen">
                <Plus size={16} />
              </button>
            </form>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {extraDryItems.length > 0 && (
              <div className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.94rem' }}>
                  ✨ Weitere gemerkte Gewürze &amp; Basics
                </h2>
                <div className="pantry-grid">
                  {extraDryItems.map((item) => (
                    <div key={item.key} className="pantry-pill-group">
                      <button
                        type="button"
                        className="pantry-pill-main"
                        onClick={() => onToggleDryStaple(item.name)}
                      >
                        <span>{item.icon}</span>
                        <span>{item.name}</span>
                        <Check size={13} />
                      </button>
                      <button
                        type="button"
                        className="pantry-pill-buy"
                        title="Fast leer → auf Einkaufsliste"
                        aria-label={`${item.name} als leer auf die Einkaufsliste setzen`}
                        onClick={() => onMarkEmptyAndBuy(item.name, 'dry')}
                      >
                        🛒
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {drawerGroups.map((grp) => (
              <div key={grp.id} className="surface-card">
                <h2 style={{ margin: '0 0 10px', fontSize: '0.94rem' }}>{grp.title}</h2>
                <div className="pantry-grid">
                  {grp.items.map((item) => {
                    const active = drySet.has(normalizeKey(item.name))
                    if (!active) {
                      return (
                        <button
                          key={item.name}
                          type="button"
                          className="pantry-chip"
                          onClick={() => onToggleDryStaple(item.name)}
                        >
                          <span>{item.icon}</span>
                          <span>{item.name}</span>
                        </button>
                      )
                    }
                    return (
                      <div key={item.name} className="pantry-pill-group">
                        <button
                          type="button"
                          className="pantry-pill-main"
                          onClick={() => onToggleDryStaple(item.name)}
                        >
                          <span>{item.icon}</span>
                          <span>{item.name}</span>
                          <Check size={13} />
                        </button>
                        <button
                          type="button"
                          className="pantry-pill-buy"
                          title="Fast leer → auf Einkaufsliste"
                          aria-label={`${item.name} als leer auf die Einkaufsliste setzen`}
                          onClick={() => onMarkEmptyAndBuy(item.name, 'dry')}
                        >
                          🛒
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

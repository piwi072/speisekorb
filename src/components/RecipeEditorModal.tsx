import { useRef, useState } from 'react'
import { Camera, Download, FileText, Globe, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { CATEGORIES } from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type { BudgetTier, CategoryId, IngredientSpec, Recipe, Unit } from '../types'
import { createId } from '../utils/id'
import {
  compressImageFile,
  importRecipeFromImage,
  importRecipeFromTextSmart,
  importRecipeFromUrl,
  inferItemMeta,
  type ImportedRecipeDraft,
} from '../utils/ingredients'
import { loadGeminiApiKey } from '../utils/sync'

export interface SharedRecipePayload {
  title?: string
  text?: string
  url?: string
}

interface RecipeEditorModalProps {
  initialRecipe?: Recipe | null
  initialShareDraft?: SharedRecipePayload | null
  geminiApiKey?: string
  onClose: () => void
  onSave: (recipe: Recipe) => void
}

const ACCENT_CHOICES = [
  { color: '#D8523A', emoji: '🍝' },
  { color: '#2B7A54', emoji: '🥗' },
  { color: '#C87B1A', emoji: '🍛' },
  { color: '#3A6684', emoji: '🐟' },
  { color: '#9A632C', emoji: '🥘' },
  { color: '#5C7A47', emoji: '🍳' },
]

const UNITS: Unit[] = [
  'g',
  'kg',
  'ml',
  'l',
  'Stk',
  'Pack.',
  'Dose',
  'Becher',
  'Bund',
  'EL',
  'TL',
  'Scheiben',
  'Prise',
]

const TAG_SUGGESTIONS = [
  'Klassiker',
  'Schnell',
  'Proteinreich',
  'Basic',
  'Vegetarisch',
  'Familie',
  'Frühstück',
  'Mealprep',
]

function extractSharedUrlAndText(share?: SharedRecipePayload | null): {
  mode: 'edit' | 'text' | 'url'
  url: string
  text: string
} {
  if (!share) return { mode: 'edit', url: '', text: '' }
  if (share.url && /^https?:\/\//i.test(share.url)) {
    return { mode: 'url', url: share.url, text: share.text ?? '' }
  }
  const combined = [share.title, share.text].filter(Boolean).join('\n').trim()
  const urlInText = combined.match(/https?:\/\/[^\s]+/i)?.[0]
  if (urlInText && combined.length < 180) {
    return { mode: 'url', url: urlInText, text: combined }
  }
  if (combined) {
    return { mode: 'text', url: '', text: combined }
  }
  return { mode: 'edit', url: '', text: '' }
}

export function RecipeEditorModal({
  initialRecipe,
  initialShareDraft,
  geminiApiKey,
  onClose,
  onSave,
}: RecipeEditorModalProps) {
  useEscapeClose(onClose)
  const geminiKey = geminiApiKey !== undefined ? geminiApiKey : loadGeminiApiKey()
  const hasGemini = Boolean(geminiKey)
  const shareInit = extractSharedUrlAndText(initialShareDraft)
  const [tab, setTab] = useState<'edit' | 'text' | 'url' | 'photo'>(
    initialRecipe ? 'edit' : shareInit.mode
  )
  const [importUrl, setImportUrl] = useState(shareInit.url)
  const [importText, setImportText] = useState(shareInit.text)
  const [importLoading, setImportLoading] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState<string | null>(null)

  const [title, setTitle] = useState(initialRecipe?.title ?? '')
  const [subtitle, setSubtitle] = useState(initialRecipe?.subtitle ?? '')
  const [image, setImage] = useState<string | undefined>(initialRecipe?.image)
  const [coverAccent, setCoverAccent] = useState(initialRecipe?.coverAccent ?? '#D8523A')
  const [coverEmoji, setCoverEmoji] = useState(initialRecipe?.coverEmoji ?? '🍽️')
  const [prepMinutes, setPrepMinutes] = useState(initialRecipe?.prepMinutes ?? 25)
  const [defaultServings, setDefaultServings] = useState(initialRecipe?.defaultServings ?? 4)
  const [proteinGrams, setProteinGrams] = useState(initialRecipe?.proteinGrams ?? 25)
  const [tier, setTier] = useState<BudgetTier>(initialRecipe?.tier ?? 'normal')
  const [tags, setTags] = useState<string[]>(initialRecipe?.tags ?? ['Familie'])
  const [sourceUrl, setSourceUrl] = useState(initialRecipe?.sourceUrl ?? '')
  const [ingredients, setIngredients] = useState<IngredientSpec[]>(
    initialRecipe?.ingredients ?? [{ name: '', amount: 1, unit: 'Stk', category: 'produce' }]
  )
  const [stepsText, setStepsText] = useState(initialRecipe?.steps.join('\n') ?? '')

  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const scanPhotoInputRef = useRef<HTMLInputElement | null>(null)

  const applyImportedDraft = (draft: ImportedRecipeDraft, fallbackUrl?: string) => {
    setTitle(draft.title)
    setSubtitle(draft.subtitle)
    setPrepMinutes(draft.prepMinutes)
    setDefaultServings(draft.defaultServings)
    if (draft.proteinGrams !== undefined) setProteinGrams(draft.proteinGrams)
    if (draft.tier) setTier(draft.tier)
    if (draft.tags && draft.tags.length > 0) setTags(draft.tags)
    setIngredients(
      draft.ingredients.length > 0
        ? draft.ingredients
        : [{ name: '', amount: 1, unit: 'Stk', category: 'produce' }]
    )
    setStepsText(draft.steps.join('\n'))
    if (draft.sourceUrl || fallbackUrl) {
      setSourceUrl(draft.sourceUrl ?? fallbackUrl ?? '')
    }
    setImportSuccess(
      `${draft.usedAi ? '✨ KI hat ' : ''}„${draft.title}“ mit ${draft.ingredients.length} Zutaten ausgelesen — prüfe kurz alles & speichere ab!`
    )
    setTab('edit')
  }

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const compressed = await compressImageFile(file, 480, 0.68)
      setImage(compressed)
    } catch {
      setImportError('Foto konnte nicht verarbeitet werden.')
    }
    e.target.value = ''
  }

  const handleRecipeScanPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    try {
      const compressed = await compressImageFile(file, 960, 0.78)
      const draft = await importRecipeFromImage(compressed, geminiKey)
      applyImportedDraft(draft)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Foto-Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      e.target.value = ''
    }
  }

  const handleTextImport = async () => {
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    try {
      const draft = await importRecipeFromTextSmart(importText, geminiKey)
      if (draft.ingredients.length === 0) {
        setImportError('Bitte füge mindestens eine Zutat oder einen Rezepttext ein.')
        return
      }
      applyImportedDraft(draft)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Text-Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
    }
  }

  const handleUrlImport = async () => {
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    try {
      const draft = await importRecipeFromUrl(importUrl, { apiKey: geminiKey })
      applyImportedDraft(draft, importUrl)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
    }
  }

  const updateIngredient = (idx: number, patch: Partial<IngredientSpec>) => {
    setIngredients((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item
        const updated = { ...item, ...patch }
        if (patch.name !== undefined && !patch.category) {
          updated.category = inferItemMeta(patch.name).category
        }
        return updated
      })
    )
  }

  const toggleTag = (t: string) => {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  const handleSubmit = () => {
    const cleanTitle = title.trim()
    const validIngredients = ingredients
      .filter((i) => i.name.trim().length > 0)
      .map((i) => ({
        ...i,
        name: i.name.trim(),
        amount: Number(i.amount) > 0 ? Number(i.amount) : 1,
      }))

    if (!cleanTitle || validIngredients.length === 0) {
      setImportError('Bitte gib einen Namen und mindestens eine Zutat ein.')
      return
    }

    const steps = stepsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)

    const recipe: Recipe = {
      id: initialRecipe?.id ?? createId('custom'),
      title: cleanTitle,
      subtitle: subtitle.trim() || `${validIngredients.length} Zutaten · ${prepMinutes} Min.`,
      image,
      coverAccent,
      coverEmoji,
      prepMinutes: Math.max(5, Number(prepMinutes) || 25),
      defaultServings: Math.max(1, Math.min(12, Number(defaultServings) || 4)),
      proteinGrams: Math.max(0, Number(proteinGrams) || 20),
      tier,
      mealTypes: tags.includes('Frühstück') ? ['breakfast', 'main'] : ['main', 'lunch', 'dinner'],
      tags,
      ingredients: validIngredients,
      steps: steps.length > 0 ? steps : ['Zutaten vorbereiten und nach Geschmack zubereiten.'],
      sourceUrl: sourceUrl.trim() || undefined,
      isCustom: initialRecipe ? initialRecipe.isCustom : true,
      favorite: initialRecipe?.favorite ?? false,
    }

    onSave(recipe)
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="editor-title">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 id="editor-title" className="modal-title">
            {initialRecipe ? 'Gericht bearbeiten' : 'Neues Gericht & Import'}
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!initialRecipe && (
            <div className="segment-group" role="tablist">
              <button
                type="button"
                className={`segment-btn ${tab === 'edit' ? 'active' : ''}`}
                onClick={() => setTab('edit')}
              >
                <Plus size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Editor
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'url' ? 'active' : ''}`}
                onClick={() => setTab('url')}
              >
                <Globe size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Link
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'text' ? 'active' : ''}`}
                onClick={() => setTab('text')}
              >
                <FileText size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Text
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'photo' ? 'active' : ''}`}
                onClick={() => setTab('photo')}
              >
                <Camera size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Foto
              </button>
            </div>
          )}

          {!initialRecipe && tab !== 'edit' && hasGemini && (
            <div className="ai-active-badge">
              <Sparkles size={13} />
              <span>Gemini KI aktiv — liest Rezepte, Mengen &amp; Schritte automatisch sauber aus</span>
            </div>
          )}

          {importError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--terracotta-soft)',
                color: 'var(--terracotta-deep)',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              {importError}
            </div>
          )}

          {importSuccess && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--sage-soft)',
                color: 'var(--sage)',
                fontSize: '0.84rem',
                fontWeight: 600,
              }}
            >
              {importSuccess}
            </div>
          )}

          {tab === 'text' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="muted-note">
                Kopiere Text von Chefkoch, Instagram, WhatsApp oder aus einem Kochbuch hier rein — {hasGemini ? 'Gemini KI liest daraus ein sauberes Gericht ohne Webseiten-Müll.' : 'Mengen & Abteilungen werden automatisch erkannt (Webseiten-Müll wird gefiltert).'}
              </p>
              <textarea
                rows={9}
                className="textarea-input"
                placeholder={`Beispiel:\nCremige Pilz-Pasta\n4 Personen · 20 Min\n\nZutaten:\n500 g Penne\n400 g Champignons\n200 ml Sahne\n1 Zwiebel\n100 g Parmesan`}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={importLoading || !importText.trim()}
                onClick={handleTextImport}
              >
                {hasGemini ? <Sparkles size={16} /> : <FileText size={16} />}
                {importLoading
                  ? 'KI liest Rezept aus…'
                  : hasGemini
                    ? 'Mit KI auslesen & überarbeiten'
                    : 'Zutaten erkennen & überarbeiten'}
              </button>
            </div>
          )}

          {tab === 'url' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="muted-note">
                Liest Rezepte von Chefkoch, Food-Blogs &amp; Co. per Schema.org {hasGemini ? '+ Gemini KI ' : ''}aus — oder teile sie am Handy direkt über <em>„Teilen → Speisekorb“</em>.
              </p>
              <label className="form-field">
                <span className="form-label">Rezept-URL</span>
                <input
                  type="url"
                  className="text-input"
                  placeholder="https://www.chefkoch.de/rezepte/..."
                  value={importUrl}
                  onChange={(e) => setImportUrl(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={importLoading || !importUrl.trim()}
                onClick={handleUrlImport}
              >
                {hasGemini ? <Sparkles size={16} /> : <Download size={16} />}
                {importLoading ? 'Lese Rezeptseite…' : 'Link laden & überarbeiten'}
              </button>
            </div>
          )}

          {tab === 'photo' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="muted-note">
                Fotografiere eine Kochbuchseite oder wähle einen Screenshot (z. B. von Instagram, TikTok oder Chefkoch) — Gemini KI baut daraus direkt das komplette Gericht mit Zutaten &amp; Schritten!
              </p>
              <input
                ref={scanPhotoInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleRecipeScanPhoto}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={importLoading}
                onClick={() => scanPhotoInputRef.current?.click()}
              >
                <Camera size={16} />
                {importLoading ? 'KI liest Foto aus…' : 'Rezept-Foto oder Screenshot wählen'}
              </button>
              {!hasGemini && (
                <p className="muted-note">
                  Hinweis: Hinterlege dafür einmal deinen kostenlosen Google AI Studio API-Key unter <strong>Haushalt → Einrichtung &amp; Admin</strong>.
                </p>
              )}
            </div>
          )}

          {tab === 'edit' && (
            <>
              <label className="form-field">
                <span className="form-label">Name des Gerichts *</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. Cremige Pilz-Pasta"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>

              <label className="form-field">
                <span className="form-label">Kurzbeschreibung</span>
                <input
                  type="text"
                  className="text-input"
                  placeholder="z. B. Schnell gemacht & ideal unter der Woche"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                <label className="form-field">
                  <span className="form-label">Portionen</span>
                  <input
                    type="number"
                    min={1}
                    max={12}
                    className="text-input"
                    value={defaultServings}
                    onChange={(e) => setDefaultServings(Number(e.target.value))}
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">Zeit (Min.)</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    className="text-input"
                    value={prepMinutes}
                    onChange={(e) => setPrepMinutes(Number(e.target.value))}
                  />
                </label>
                <label className="form-field">
                  <span className="form-label">Protein (g)</span>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    className="text-input"
                    value={proteinGrams}
                    onChange={(e) => setProteinGrams(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="form-field">
                <span className="form-label">Stufe</span>
                <div className="segment-group">
                  {(['basic', 'normal'] as BudgetTier[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`segment-btn ${tier === t ? 'active' : ''}`}
                      onClick={() => setTier(t)}
                    >
                      {t === 'basic' ? '€ Günstig (Basic)' : 'Normal'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Own Camera Photo OR Clean Editorial Card */}
              <div className="form-field">
                <span className="form-label">Eigenes Teller-Foto oder Farbkarte</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handlePhotoSelect}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => photoInputRef.current?.click()}
                  >
                    <Camera size={15} />
                    {image ? 'Foto wechseln' : 'Eigenes Foto wählen'}
                  </button>
                  {image && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setImage(undefined)}
                    >
                      Foto entfernen
                    </button>
                  )}
                  <div style={{ display: 'flex', gap: 6 }}>
                    {ACCENT_CHOICES.map((c) => (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => {
                          setImage(undefined)
                          setCoverAccent(c.color)
                          setCoverEmoji(c.emoji)
                        }}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 9,
                          border:
                            !image && coverAccent === c.color
                              ? '2px solid var(--ink-primary)'
                              : 'none',
                          background: c.color,
                          fontSize: '0.95rem',
                        }}
                      >
                        {c.emoji}
                      </button>
                    ))}
                  </div>
                </div>
                {image && (
                  <img
                    src={image}
                    alt="Vorschau"
                    style={{ width: 140, height: 92, objectFit: 'cover', borderRadius: 10, marginTop: 6 }}
                  />
                )}
              </div>

              <div className="form-field">
                <span className="form-label">Tags</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {TAG_SUGGESTIONS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`chip ${tags.includes(t) ? 'active' : ''}`}
                      onClick={() => toggleTag(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="form-label">Zutaten (für {defaultServings} Pers.) *</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setIngredients((prev) => [
                        ...prev,
                        { name: '', amount: 1, unit: 'Stk', category: 'produce' },
                      ])
                    }
                  >
                    <Plus size={14} /> Zutat
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ingredients.map((ing, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '64px 80px 1fr auto',
                        gap: 6,
                        alignItems: 'center',
                      }}
                    >
                      <input
                        type="number"
                        step="any"
                        min={0.1}
                        className="text-input"
                        style={{ padding: '8px 8px' }}
                        value={ing.amount}
                        onChange={(e) => updateIngredient(idx, { amount: Number(e.target.value) })}
                        aria-label="Menge"
                      />
                      <select
                        className="select-input"
                        style={{ padding: '8px 6px' }}
                        value={ing.unit}
                        onChange={(e) => updateIngredient(idx, { unit: e.target.value as Unit })}
                        aria-label="Einheit"
                      >
                        {UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        className="text-input"
                        style={{ padding: '8px 10px' }}
                        placeholder="Zutat"
                        value={ing.name}
                        onChange={(e) => updateIngredient(idx, { name: e.target.value })}
                        aria-label="Zutat"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={ingredients.length <= 1}
                        aria-label="Entfernen"
                      >
                        <Trash2 size={15} />
                      </button>

                      <select
                        className="select-input"
                        style={{ gridColumn: '1 / -1', padding: '6px 10px', fontSize: '0.78rem' }}
                        value={ing.category}
                        onChange={(e) =>
                          updateIngredient(idx, { category: e.target.value as CategoryId })
                        }
                        aria-label="Abteilung"
                      >
                        {Object.values(CATEGORIES).map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.emoji} {cat.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <label className="form-field">
                <span className="form-label">Zubereitungsschritte (eine Zeile pro Schritt)</span>
                <textarea
                  rows={4}
                  className="textarea-input"
                  placeholder="1. Gemüse schneiden&#10;2. Anbraten und würzen…"
                  value={stepsText}
                  onChange={(e) => setStepsText(e.target.value)}
                />
              </label>
            </>
          )}
        </div>

        {tab === 'edit' && (
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Abbrechen
            </button>
            <button type="button" id="btn-save-recipe" className="btn btn-primary" onClick={handleSubmit}>
              Gericht speichern
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

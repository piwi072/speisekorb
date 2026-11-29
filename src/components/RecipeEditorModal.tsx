import { useState } from 'react'
import { Download, FileText, Globe, Plus, Trash2, X } from 'lucide-react'
import { CATEGORIES } from '../data/catalog'
import type { BudgetTier, CategoryId, IngredientSpec, Recipe, Unit } from '../types'
import {
  importRecipeFromUrl,
  inferCategoryAndIcon,
  parseRecipeFromText,
} from '../utils/ingredients'

interface RecipeEditorModalProps {
  initialRecipe?: Recipe | null
  onClose: () => void
  onSave: (recipe: Recipe) => void
}

const IMAGE_CHOICES = [
  { label: 'Pasta', path: './images/pasta.jpg' },
  { label: 'Curry', path: './images/curry.jpg' },
  { label: 'Ofengemüse', path: './images/oven-veggies.jpg' },
  { label: 'Wraps', path: './images/wraps.jpg' },
  { label: 'Pfannkuchen', path: './images/pancakes.jpg' },
  { label: 'Suppe', path: './images/soup.jpg' },
  { label: 'Lachs', path: './images/salmon.jpg' },
  { label: 'Flammkuchen', path: './images/flammkuchen.jpg' },
  { label: 'Burger', path: './images/burger.jpg' },
  { label: 'Salat', path: './images/salad.jpg' },
  { label: 'Frühstück', path: './images/breakfast.jpg' },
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

const TAG_SUGGESTIONS = ['Klassiker', 'Schnell', 'Basic', 'Vegetarisch', 'Familie', 'Frühstück', 'Mealprep']

export function RecipeEditorModal({ initialRecipe, onClose, onSave }: RecipeEditorModalProps) {
  const [tab, setTab] = useState<'edit' | 'url' | 'text'>(initialRecipe ? 'edit' : 'edit')
  const [importUrl, setImportUrl] = useState('')
  const [importText, setImportText] = useState('')
  const [importLoading, setImportLoading] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState<string | null>(null)

  const [title, setTitle] = useState(initialRecipe?.title ?? '')
  const [subtitle, setSubtitle] = useState(initialRecipe?.subtitle ?? '')
  const [image, setImage] = useState(initialRecipe?.image ?? './images/pasta.jpg')
  const [prepMinutes, setPrepMinutes] = useState(initialRecipe?.prepMinutes ?? 25)
  const [defaultServings, setDefaultServings] = useState(initialRecipe?.defaultServings ?? 4)
  const [tier, setTier] = useState<BudgetTier>(initialRecipe?.tier ?? 'normal')
  const [tags, setTags] = useState<string[]>(initialRecipe?.tags ?? ['Familie'])
  const [sourceUrl, setSourceUrl] = useState(initialRecipe?.sourceUrl ?? '')
  const [ingredients, setIngredients] = useState<IngredientSpec[]>(
    initialRecipe?.ingredients ?? [
      { name: '', amount: 1, unit: 'Stk', category: 'produce' },
    ]
  )
  const [stepsText, setStepsText] = useState(
    initialRecipe?.steps.join('\n') ?? ''
  )

  const handleUrlImport = async () => {
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    try {
      const draft = await importRecipeFromUrl(importUrl)
      setTitle(draft.title)
      setSubtitle(draft.subtitle)
      setPrepMinutes(draft.prepMinutes)
      setDefaultServings(draft.defaultServings)
      setIngredients(
        draft.ingredients.length > 0
          ? draft.ingredients
          : [{ name: '', amount: 1, unit: 'Stk', category: 'produce' }]
      )
      setStepsText(draft.steps.join('\n'))
      setSourceUrl(draft.sourceUrl ?? importUrl)
      setImportSuccess(
        `„${draft.title}“ mit ${draft.ingredients.length} Zutaten geladen — du kannst jetzt alles frei überarbeiten!`
      )
      setTab('edit')
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
    }
  }

  const handleTextImport = () => {
    setImportError(null)
    const draft = parseRecipeFromText(importText)
    if (draft.ingredients.length === 0) {
      setImportError('Bitte füge mindestens eine Zutat oder einen Rezepttext ein.')
      return
    }
    setTitle(draft.title)
    setSubtitle(draft.subtitle)
    setPrepMinutes(draft.prepMinutes)
    setDefaultServings(draft.defaultServings)
    setIngredients(draft.ingredients)
    setStepsText(draft.steps.join('\n'))
    setImportSuccess(
      `${draft.ingredients.length} Zutaten erkannt — prüfe kurz die Mengen und speichere ab.`
    )
    setTab('edit')
  }

  const updateIngredient = (idx: number, patch: Partial<IngredientSpec>) => {
    setIngredients((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item
        const updated = { ...item, ...patch }
        if (patch.name !== undefined && !patch.category) {
          const inferred = inferCategoryAndIcon(patch.name)
          updated.category = inferred.category
          updated.estimatedPrice = inferred.estimatedPrice
        }
        return updated
      })
    )
  }

  const addIngredientRow = () => {
    setIngredients((prev) => [
      ...prev,
      { name: '', amount: 1, unit: 'Stk', category: 'produce' },
    ])
  }

  const removeIngredientRow = (idx: number) => {
    setIngredients((prev) => prev.filter((_, i) => i !== idx))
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
      id: initialRecipe?.id ?? `custom-${Date.now()}`,
      title: cleanTitle,
      subtitle: subtitle.trim() || `${validIngredients.length} Zutaten · ${prepMinutes} Min.`,
      image,
      prepMinutes: Math.max(5, Number(prepMinutes) || 25),
      defaultServings: Math.max(1, Math.min(12, Number(defaultServings) || 4)),
      tier,
      mealTypes: tags.includes('Frühstück')
        ? ['breakfast', 'main']
        : ['main', 'lunch', 'dinner'],
      tags,
      ingredients: validIngredients,
      steps: steps.length > 0 ? steps : ['Zutaten vorbereiten und nach Wunsch zubereiten.'],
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
                <Plus size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                Editor
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'url' ? 'active' : ''}`}
                onClick={() => setTab('url')}
              >
                <Globe size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                Link-Import
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'text' ? 'active' : ''}`}
                onClick={() => setTab('text')}
              >
                <FileText size={14} style={{ verticalAlign: '-2px', marginRight: 4 }} />
                Text-Import
              </button>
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

          {tab === 'url' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="muted-note">
                Füge einen Rezept-Link aus dem Internet ein (z. B. Chefkoch, EatSmarter, Rewe oder Foodblogs mit Schema.org-Daten). Nach dem Laden kannst du alle Zutaten frei überarbeiten.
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
                <Download size={16} />
                {importLoading ? 'Rezept wird ausgelesen…' : 'Importieren & überarbeiten'}
              </button>
              <p className="muted-note">
                Tipp: Manche Seiten blockieren automatische Abrufe im Browser — kopiere dann einfach die Zutaten in den <strong>Text-Import</strong>.
              </p>
            </div>
          )}

          {tab === 'text' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p className="muted-note">
                Kopiere ein Rezept von einer Website, aus Instagram oder aus einem Chat hier hinein. Mengen, Einheiten und Supermarkt-Kategorien werden automatisch erkannt.
              </p>
              <textarea
                rows={9}
                className="textarea-input"
                placeholder={`Beispiel:\nCremige Pilz-Pasta\n4 Personen · 20 Min\n\nZutaten:\n500 g Penne\n400 g Champignons\n200 ml Sahne\n1 Zwiebel\n100 g Parmesan\n\nZubereitung:\nNudeln kochen, Pilze anbraten und mit Sahne ablöschen.`}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={!importText.trim()}
                onClick={handleTextImport}
              >
                <FileText size={16} />
                Zutaten erkennen &amp; überarbeiten
              </button>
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
                  placeholder="z. B. Schnell gemacht, cremig & ideal unter der Woche"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </label>

              <div className="form-grid-2">
                <label className="form-field">
                  <span className="form-label">Basis-Portionen</span>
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
                  <span className="form-label">Zubereitung (Min.)</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    className="text-input"
                    value={prepMinutes}
                    onChange={(e) => setPrepMinutes(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="form-field">
                <span className="form-label">Kostenstufe</span>
                <div className="segment-group">
                  {(['basic', 'normal', 'genuss'] as BudgetTier[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`segment-btn ${tier === t ? 'active' : ''}`}
                      onClick={() => setTier(t)}
                    >
                      {t === 'basic' ? '€ Basic' : t === 'normal' ? '€€ Normal' : '€€€ Genuss'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-field">
                <span className="form-label">Bild auswählen</span>
                <div className="chip-row" style={{ marginBottom: 0 }}>
                  {IMAGE_CHOICES.map((img) => (
                    <button
                      key={img.path}
                      type="button"
                      onClick={() => setImage(img.path)}
                      style={{
                        border: image === img.path ? '2px solid var(--terracotta)' : '1px solid var(--border-soft)',
                        borderRadius: 10,
                        padding: 3,
                        background: 'var(--bg-surface)',
                        flexShrink: 0,
                      }}
                    >
                      <img
                        src={img.path}
                        alt={img.label}
                        style={{ width: 54, height: 38, objectFit: 'cover', borderRadius: 7 }}
                      />
                    </button>
                  ))}
                </div>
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
                  <button type="button" className="btn btn-secondary btn-sm" onClick={addIngredientRow}>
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
                        placeholder="Zutat (z. B. Tomaten)"
                        value={ing.name}
                        onChange={(e) => updateIngredient(idx, { name: e.target.value })}
                        aria-label="Zutat"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        onClick={() => removeIngredientRow(idx)}
                        aria-label="Zutat entfernen"
                        disabled={ingredients.length <= 1}
                      >
                        <Trash2 size={15} />
                      </button>

                      <select
                        className="select-input"
                        style={{ gridColumn: '1 / -1', padding: '6px 10px', fontSize: '0.78rem' }}
                        value={ing.category}
                        onChange={(e) => updateIngredient(idx, { category: e.target.value as CategoryId })}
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

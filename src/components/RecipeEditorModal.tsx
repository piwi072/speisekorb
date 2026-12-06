import { useRef, useState } from 'react'
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react'
import { CATEGORIES } from '../data/catalog'
import { useEscapeClose } from '../hooks/useEscapeClose'
import type {
  BudgetTier,
  CategoryId,
  IngredientSpec,
  NutritionLabel,
  Recipe,
  RecipeNutrition,
  Unit,
} from '../types'
import { createId } from '../utils/id'
import { inferItemMeta } from '../utils/ingredients'
import { compressImageFile } from '../utils/image'
import {
  detectSocialRecipeSource,
  importRecipeFromImage,
  importRecipeFromImages,
  importRecipeFromTextSmart,
  importRecipeFromUrl,
  importRecipeFromVideo,
  normalizeRecipeUrl,
  parseQuickIngredientsInput,
  type ImportedRecipeDraft,
} from '../utils/recipeImport'
import { DISH_ART_PRESETS, inferDishArtId, type DishArtId } from '../utils/dishArt'
import { uploadRecipePhotoIfPossible } from '../utils/photoStorage'
import { loadGeminiApiKey } from '../utils/sync'
import { DishCover } from './DishCover'
import { GeminiSetupPrompt } from './GeminiSetupPrompt'
import { ModalSheet } from './ModalSheet'

export interface SharedRecipePayload {
  title?: string
  text?: string
  url?: string
}

export type RecipeEditorTab = 'edit' | 'instagram' | 'url' | 'text' | 'photo'

type IngredientDraft = IngredientSpec & {
  amountText?: string
  categoryLocked?: boolean
}

interface RecipeEditorModalProps {
  initialRecipe?: Recipe | null
  initialShareDraft?: SharedRecipePayload | null
  initialTab?: RecipeEditorTab
  householdCode?: string
  geminiApiKey?: string
  onOpenGeminiSetup?: () => void
  onClose: () => void
  onSave: (recipe: Recipe) => void
}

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
  'Vegetarisch',
  'Schnell',
  'Pasta',
  'Reis',
  'Ofengericht',
  'Pfanne',
  'Suppe',
  'Salat',
  'Fleisch',
  'Fisch',
  'Frühstück',
  'Süß',
]

const LEGACY_NON_FOOD_TAGS = new Set(['Klassiker', 'Familie', 'Basic', 'Proteinreich'])

const NUTRITION_BADGES: Array<{ id: NutritionLabel; emoji: string }> = [
  { id: 'Proteinreich', emoji: '💪' },
  { id: 'Sättigend', emoji: '🥣' },
  { id: 'Leicht', emoji: '🪶' },
  { id: 'Ballaststoffreich', emoji: '🌾' },
]

function extractSharedUrlAndText(share?: SharedRecipePayload | null): {
  mode: RecipeEditorTab
  url: string
  text: string
  titleHint: string
} {
  if (!share) return { mode: 'edit', url: '', text: '', titleHint: '' }
  const titleHint = share.title?.trim() ?? ''
  if (share.url && /^https?:\/\//i.test(share.url)) {
    const cleanUrl = normalizeRecipeUrl(share.url)
    const social = detectSocialRecipeSource(cleanUrl)
    return {
      mode: social === 'instagram' || social === 'tiktok' ? 'instagram' : 'url',
      url: cleanUrl,
      text: share.text ?? '',
      titleHint,
    }
  }
  const combined = [share.title, share.text].filter(Boolean).join('\n').trim()
  const urlInText = combined.match(/https?:\/\/[^\s]+/i)?.[0]
  if (urlInText) {
    const cleanUrl = normalizeRecipeUrl(urlInText)
    const social = detectSocialRecipeSource(cleanUrl)
    if (social === 'instagram' || social === 'tiktok') {
      return {
        mode: 'instagram',
        url: cleanUrl,
        text: combined.replace(urlInText, '').trim(),
        titleHint,
      }
    }
    if (combined.length < 180) {
      return { mode: 'url', url: cleanUrl, text: combined, titleHint }
    }
  }
  if (combined) {
    return { mode: 'text', url: '', text: combined, titleHint }
  }
  return { mode: 'edit', url: '', text: '', titleHint: '' }
}

export function RecipeEditorModal({
  initialRecipe,
  initialShareDraft,
  initialTab,
  householdCode,
  geminiApiKey,
  onOpenGeminiSetup,
  onClose,
  onSave,
}: RecipeEditorModalProps) {
  useEscapeClose(onClose)
  const geminiKey = geminiApiKey !== undefined ? geminiApiKey : loadGeminiApiKey()
  const hasGemini = Boolean(geminiKey)
  const shareInit = extractSharedUrlAndText(initialShareDraft)
  const [tab, setTab] = useState<RecipeEditorTab>(
    initialRecipe ? 'edit' : initialTab ?? shareInit.mode
  )
  const [importUrl, setImportUrl] = useState(shareInit.url)
  const [importText, setImportText] = useState(shareInit.text)
  const [socialUrl, setSocialUrl] = useState(shareInit.mode === 'instagram' ? shareInit.url : '')
  const [socialTitle, setSocialTitle] = useState(
    shareInit.mode === 'instagram' ? shareInit.titleHint : ''
  )
  const [socialIngredientsText, setSocialIngredientsText] = useState('')
  const [socialCaptionText, setSocialCaptionText] = useState(
    shareInit.mode === 'instagram' ? shareInit.text : ''
  )
  const [importLoading, setImportLoading] = useState(false)
  const [importStatus, setImportStatus] = useState<string | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [importSuccess, setImportSuccess] = useState<string | null>(null)

  const [title, setTitle] = useState(initialRecipe?.title ?? '')
  const [subtitle, setSubtitle] = useState(initialRecipe?.subtitle ?? '')
  const [image, setImage] = useState<string | undefined>(initialRecipe?.image)
  const [artChoice, setArtChoice] = useState<'auto' | DishArtId>(() => {
    if (initialRecipe?.coverEmoji?.startsWith('art:')) {
      const id = initialRecipe.coverEmoji.slice(4) as DishArtId
      if (DISH_ART_PRESETS.some((p) => p.id === id)) return id
    }
    return 'auto'
  })
  const [prepMinutesInput, setPrepMinutesInput] = useState(
    initialRecipe && initialRecipe.prepMinutes > 0 ? String(initialRecipe.prepMinutes) : ''
  )
  const [defaultServingsInput, setDefaultServingsInput] = useState(
    String(initialRecipe?.defaultServings ?? 4)
  )
  const prepMinutes =
    prepMinutesInput.trim() === '' ? 0 : Math.max(1, Math.min(360, Number(prepMinutesInput) || 0))
  const defaultServings = Math.max(1, Math.min(12, Number(defaultServingsInput) || 4))
  const [nutritionLabels, setNutritionLabels] = useState<NutritionLabel[]>(() => {
    if (initialRecipe?.nutritionLabels && initialRecipe.nutritionLabels.length > 0) {
      return initialRecipe.nutritionLabels
    }
    if (initialRecipe?.tags.includes('Proteinreich')) {
      return ['Proteinreich']
    }
    return []
  })
  const [showExactNutrition, setShowExactNutrition] = useState(() =>
    Boolean(
      initialRecipe?.nutrition &&
        (initialRecipe.nutrition.kcal ||
          initialRecipe.nutrition.protein ||
          initialRecipe.nutrition.carbs ||
          initialRecipe.nutrition.fat)
    )
  )
  const [nutKcal, setNutKcal] = useState<string>(
    initialRecipe?.nutrition?.kcal ? String(initialRecipe.nutrition.kcal) : ''
  )
  const [nutProtein, setNutProtein] = useState<string>(
    initialRecipe?.nutrition?.protein ? String(initialRecipe.nutrition.protein) : ''
  )
  const [nutCarbs, setNutCarbs] = useState<string>(
    initialRecipe?.nutrition?.carbs ? String(initialRecipe.nutrition.carbs) : ''
  )
  const [nutFat, setNutFat] = useState<string>(
    initialRecipe?.nutrition?.fat ? String(initialRecipe.nutrition.fat) : ''
  )

  const [tier, setTier] = useState<BudgetTier>(initialRecipe?.tier ?? 'normal')
  const [tags, setTags] = useState<string[]>(() =>
    (initialRecipe?.tags ?? []).filter((t) => !LEGACY_NON_FOOD_TAGS.has(t))
  )
  const [sourceUrl, setSourceUrl] = useState(initialRecipe?.sourceUrl ?? '')
  const [ingredients, setIngredients] = useState<IngredientDraft[]>(() =>
    initialRecipe?.ingredients
      ? initialRecipe.ingredients.map((i) => ({
          ...i,
          amountText: String(i.amount),
          categoryLocked: true,
        }))
      : []
  )
  const [stepsText, setStepsText] = useState(initialRecipe?.steps.join('\n') ?? '')
  const [showMoreDetails, setShowMoreDetails] = useState(() =>
    Boolean(
      initialRecipe &&
        (initialRecipe.subtitle ||
          initialRecipe.sourceUrl ||
          initialRecipe.prepMinutes > 0 ||
          initialRecipe.image ||
          initialRecipe.tags.length > 0 ||
          initialRecipe.steps.length > 0 ||
          initialRecipe.nutrition ||
          (initialRecipe.nutritionLabels?.length ?? 0) > 0)
    )
  )

  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const scanPhotoInputRef = useRef<HTMLInputElement | null>(null)
  const socialVideoInputRef = useRef<HTMLInputElement | null>(null)
  const socialShotsInputRef = useRef<HTMLInputElement | null>(null)

  const autoArtId = inferDishArtId({
    title: title.trim() || 'Gericht',
    tags,
    ingredients,
  })
  const autoArtLabel =
    DISH_ART_PRESETS.find((p) => p.id === autoArtId)?.label ?? 'Teller (Klassisch)'

  const normalizedSocialUrl = normalizeRecipeUrl(socialUrl)
  const socialUrlValid = /^https?:\/\//i.test(normalizedSocialUrl)
  const detectedUrlTabSocial = detectSocialRecipeSource(importUrl)

  const applyImportedDraft = (draft: ImportedRecipeDraft, fallbackUrl?: string) => {
    setTitle(draft.title)
    setSubtitle(draft.subtitle)
    setPrepMinutesInput(draft.prepMinutes > 0 ? String(draft.prepMinutes) : '')
    setDefaultServingsInput(String(draft.defaultServings))
    if (draft.tier) setTier(draft.tier)
    if (draft.tags) {
      setTags(draft.tags.filter((t) => !LEGACY_NON_FOOD_TAGS.has(t)))
    }
    if (draft.nutritionLabels && draft.nutritionLabels.length > 0) {
      setNutritionLabels(draft.nutritionLabels)
    }
    if (draft.nutrition) {
      setNutKcal(draft.nutrition.kcal ? String(draft.nutrition.kcal) : '')
      setNutProtein(draft.nutrition.protein ? String(draft.nutrition.protein) : '')
      setNutCarbs(draft.nutrition.carbs ? String(draft.nutrition.carbs) : '')
      setNutFat(draft.nutrition.fat ? String(draft.nutrition.fat) : '')
      setShowExactNutrition(true)
    }
    setIngredients(
      draft.ingredients.length > 0
        ? draft.ingredients.map((i) => ({
            ...i,
            amountText: String(i.amount),
            categoryLocked: true,
          }))
        : []
    )
    setStepsText(draft.steps.join('\n'))
    const resolvedUrl = normalizeRecipeUrl(draft.sourceUrl || fallbackUrl || '')
    if (resolvedUrl) {
      setSourceUrl(resolvedUrl)
    }
    setShowMoreDetails(true)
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
      const storedUrl = await uploadRecipePhotoIfPossible(compressed, householdCode ?? 'shared')
      setImage(storedUrl)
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
    setImportStatus('KI liest Foto aus…')
    try {
      const compressed = await compressImageFile(file, 960, 0.78)
      const draft = await importRecipeFromImage(compressed, geminiKey)
      applyImportedDraft(draft)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Foto-Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      setImportStatus(null)
      e.target.value = ''
    }
  }

  const handleSocialVideoConvert = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    setImportStatus('KI analysiert Video, Ton & Einblendungen…')
    try {
      const draft = await importRecipeFromVideo(file, geminiKey, {
        sourceUrl: socialUrlValid ? normalizedSocialUrl : undefined,
        captionText: socialCaptionText.trim() || socialTitle.trim() || undefined,
      })
      if (socialTitle.trim() && (!draft.title || draft.title === 'Importiertes Gericht')) {
        draft.title = socialTitle.trim()
      }
      applyImportedDraft(draft, socialUrlValid ? normalizedSocialUrl : undefined)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Video-Umwandlung fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      setImportStatus(null)
      e.target.value = ''
    }
  }

  const handleSocialScreenshotsConvert = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 5)
    if (files.length === 0) return
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    setImportStatus(
      files.length > 1
        ? `KI liest ${files.length} Screenshots zusammen aus…`
        : 'KI liest Screenshot aus…'
    )
    try {
      const compressedList = await Promise.all(
        files.map((f) => compressImageFile(f, 960, 0.78))
      )
      const draft = await importRecipeFromImages(compressedList, geminiKey, {
        sourceUrl: socialUrlValid ? normalizedSocialUrl : undefined,
        captionText: socialCaptionText.trim() || socialTitle.trim() || undefined,
      })
      if (socialTitle.trim() && (!draft.title || draft.title === 'Importiertes Gericht')) {
        draft.title = socialTitle.trim()
      }
      applyImportedDraft(draft, socialUrlValid ? normalizedSocialUrl : undefined)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Screenshot-Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      setImportStatus(null)
      e.target.value = ''
    }
  }

  const handleSocialCaptionConvert = async () => {
    const combined = [socialTitle.trim(), socialCaptionText.trim()].filter(Boolean).join('\n')
    if (!combined) return
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    setImportStatus(hasGemini ? 'KI liest Beschreibung aus…' : 'Erkenne Zutaten…')
    try {
      const draft = await importRecipeFromTextSmart(
        combined,
        geminiKey,
        socialUrlValid ? normalizedSocialUrl : undefined
      )
      if (socialTitle.trim()) {
        draft.title = socialTitle.trim()
      }
      if (draft.ingredients.length === 0) {
        setImportError('Keine Zutaten erkannt — füge sie einfach oben ins Zutatenfeld ein oder speichere das Rezept direkt mit Link.')
        return
      }
      applyImportedDraft(draft, socialUrlValid ? normalizedSocialUrl : undefined)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Auslesen fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      setImportStatus(null)
    }
  }

  const handleSaveInstagramQuick = (openInEditor: boolean) => {
    setImportError(null)
    const cleanTitle = socialTitle.trim()
    if (!cleanTitle) {
      setImportError('Bitte gib zuerst einen Namen für das Instagram-Rezept ein.')
      return
    }
    const cleanUrl = normalizedSocialUrl
    if (!/^https?:\/\//i.test(cleanUrl)) {
      setImportError('Bitte füge den Instagram- oder Video-Link ein (beginnend mit https://).')
      return
    }

    const parsedIngredients = parseQuickIngredientsInput(socialIngredientsText)
    const sourceKind = detectSocialRecipeSource(cleanUrl)
    const sourceLabel =
      sourceKind === 'instagram'
        ? 'Instagram-Rezept'
        : sourceKind === 'tiktok'
          ? 'TikTok-Rezept'
          : sourceKind === 'youtube'
            ? 'Video-Rezept'
            : 'Link-Rezept'

    if (openInEditor) {
      setTitle(cleanTitle)
      setSubtitle(
        parsedIngredients.length > 0
          ? `${sourceLabel} · ${parsedIngredients.length} Zutaten`
          : `${sourceLabel} — Original-Video verlinkt`
      )
      setSourceUrl(cleanUrl)
      setIngredients(
        parsedIngredients.length > 0
          ? parsedIngredients.map((i) => ({
              ...i,
              amountText: String(i.amount),
              categoryLocked: true,
            }))
          : []
      )
      setStepsText(
        socialCaptionText.trim() || `Zubereitung direkt im verlinkten ${sourceLabel} ansehen.`
      )
      setShowMoreDetails(true)
      setImportSuccess(`„${cleanTitle}“ vorbereitet — du kannst jetzt Details ergänzen & speichern!`)
      setTab('edit')
      return
    }

    const recipe: Recipe = {
      id: createId('custom'),
      title: cleanTitle,
      subtitle:
        parsedIngredients.length > 0
          ? `${sourceLabel} · ${parsedIngredients.length} Zutaten`
          : `${sourceLabel} — Original-Video verlinkt`,
      prepMinutes: 25,
      defaultServings: 4,
      proteinGrams: 0,
      tier: 'normal',
      mealTypes: ['main', 'lunch', 'dinner'],
      tags: [],
      ingredients: parsedIngredients,
      steps: socialCaptionText.trim()
        ? socialCaptionText
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [`Zubereitung direkt im verlinkten ${sourceLabel} ansehen.`],
      sourceUrl: cleanUrl,
      isCustom: true,
      favorite: false,
    }

    onSave(recipe)
    onClose()
  }

  const handleTextImport = async () => {
    setImportError(null)
    setImportSuccess(null)
    setImportLoading(true)
    setImportStatus(hasGemini ? 'KI liest Rezept aus…' : 'Erkenne Zutaten…')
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
      setImportStatus(null)
    }
  }

  const handleUrlImport = async () => {
    setImportError(null)
    setImportSuccess(null)
    const normalized = normalizeRecipeUrl(importUrl)
    const social = detectSocialRecipeSource(normalized)
    if (social === 'instagram' || social === 'tiktok') {
      setSocialUrl(normalized)
      setTab('instagram')
      setImportSuccess(
        `${social === 'instagram' ? 'Instagram' : 'TikTok'}-Link übernommen — gib einfach einen Namen ein oder wandle das Video/Screenshots direkt mit KI um!`
      )
      return
    }

    setImportLoading(true)
    setImportStatus('Lese Rezeptseite…')
    try {
      const draft = await importRecipeFromUrl(normalized, {
        apiKey: geminiKey,
        householdCode,
      })
      applyImportedDraft(draft, normalized)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import fehlgeschlagen.')
    } finally {
      setImportLoading(false)
      setImportStatus(null)
    }
  }

  const updateIngredient = (idx: number, patch: Partial<IngredientDraft>) => {
    setIngredients((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item
        const updated: IngredientDraft = { ...item, ...patch }
        if (patch.category !== undefined) {
          updated.categoryLocked = true
        } else if (patch.name !== undefined && !item.categoryLocked && patch.name.trim().length >= 2) {
          updated.category = inferItemMeta(patch.name).category
        }
        return updated
      })
    )
  }

  const toggleTag = (t: string) => {
    setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))
  }

  const toggleNutritionLabel = (label: NutritionLabel) => {
    setNutritionLabels((prev) =>
      prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]
    )
  }

  const handleSubmit = () => {
    const cleanTitle = title.trim()
    const cleanSourceUrl = normalizeRecipeUrl(sourceUrl)
    const hasLink = /^https?:\/\//i.test(cleanSourceUrl)
    const validIngredients: IngredientSpec[] = ingredients
      .filter((i) => i.name.trim().length > 0)
      .map((i) => {
        const parsedFromText =
          i.amountText !== undefined ? Number(i.amountText.replace(',', '.')) : i.amount
        const safeAmount = Number.isFinite(parsedFromText) && parsedFromText > 0 ? parsedFromText : 1
        return {
          name: i.name.trim(),
          amount: safeAmount,
          unit: i.unit,
          category: i.category,
          ...(i.note ? { note: i.note } : {}),
        }
      })

    if (!cleanTitle) {
      setImportError('Bitte gib einen Namen für das Gericht ein.')
      return
    }

    const steps = stepsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)

    const kcalNum = Math.max(0, Math.round(Number(nutKcal) || 0))
    const protNum = Math.max(0, Math.round(Number(nutProtein) || 0))
    const carbsNum = Math.max(0, Math.round(Number(nutCarbs) || 0))
    const fatNum = Math.max(0, Math.round(Number(nutFat) || 0))
    const hasExactNutrition =
      showExactNutrition && (kcalNum > 0 || protNum > 0 || carbsNum > 0 || fatNum > 0)
    const nutrition: RecipeNutrition | undefined = hasExactNutrition
      ? {
          ...(kcalNum > 0 ? { kcal: kcalNum } : {}),
          ...(protNum > 0 ? { protein: protNum } : {}),
          ...(carbsNum > 0 ? { carbs: carbsNum } : {}),
          ...(fatNum > 0 ? { fat: fatNum } : {}),
        }
      : undefined

    const finalLabels = [...nutritionLabels]
    if (protNum >= 28 && !finalLabels.includes('Proteinreich')) {
      finalLabels.push('Proteinreich')
    }

    const computedProteinGrams =
      nutrition?.protein ??
      (finalLabels.includes('Proteinreich')
        ? Math.max(30, initialRecipe?.proteinGrams ?? 30)
        : !initialRecipe?.isCustom && initialRecipe?.proteinGrams
          ? initialRecipe.proteinGrams
          : 0)

    const fallbackSubtitle =
      validIngredients.length > 0
        ? `${validIngredients.length} Zutaten${prepMinutes > 0 ? ` · ${prepMinutes} Min.` : ''}`
        : hasLink
          ? detectSocialRecipeSource(cleanSourceUrl) === 'instagram'
            ? 'Instagram-Rezept — Original-Video verlinkt'
            : 'Verlinktes Rezept'
          : 'Quick-Gericht'

    const resolvedMealTypes = initialRecipe?.mealTypes?.length
      ? tags.includes('Frühstück') && !initialRecipe.mealTypes.includes('breakfast')
        ? (['breakfast', ...initialRecipe.mealTypes] as Recipe['mealTypes'])
        : initialRecipe.mealTypes
      : tags.includes('Frühstück')
        ? (['breakfast', 'main'] as Recipe['mealTypes'])
        : (['main', 'lunch', 'dinner'] as Recipe['mealTypes'])

    const recipe: Recipe = {
      id: initialRecipe?.id ?? createId('custom'),
      title: cleanTitle,
      subtitle: subtitle.trim() || fallbackSubtitle,
      image,
      coverEmoji: artChoice === 'auto' ? undefined : `art:${artChoice}`,
      prepMinutes,
      defaultServings,
      proteinGrams: computedProteinGrams,
      nutritionLabels: finalLabels.length > 0 ? finalLabels : undefined,
      nutrition,
      tier,
      mealTypes: resolvedMealTypes,
      tags: tags.filter((t) => !LEGACY_NON_FOOD_TAGS.has(t)),
      ingredients: validIngredients,
      steps:
        steps.length > 0
          ? steps
          : hasLink
            ? ['Zubereitung direkt im verlinkten Original-Rezept ansehen.']
            : [],
      sourceUrl: cleanSourceUrl || undefined,
      familyNote: initialRecipe?.familyNote,
      cookedCount: initialRecipe?.cookedCount,
      lastCookedAt: initialRecipe?.lastCookedAt,
      isCustom: initialRecipe ? initialRecipe.isCustom : true,
      favorite: initialRecipe?.favorite ?? false,
    }

    onSave(recipe)
    onClose()
  }

  return (
    <ModalSheet onClose={onClose} ariaLabelledBy="editor-title">
        <div className="modal-header">
          <h2 id="editor-title" className="modal-title">
            {initialRecipe
              ? 'Gericht bearbeiten'
              : tab === 'instagram'
                ? 'Instagram & Video-Rezept'
                : 'Neues Gericht & Import'}
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {!initialRecipe && (
            <div className="segment-group segment-group-scroll" role="tablist">
              <button
                type="button"
                className={`segment-btn ${tab === 'edit' ? 'active' : ''}`}
                onClick={() => {
                  setImportError(null)
                  setTab('edit')
                }}
              >
                <Plus size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Editor
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'instagram' ? 'active' : ''}`}
                onClick={() => {
                  setImportError(null)
                  setTab('instagram')
                }}
              >
                <Film size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Instagram
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'url' ? 'active' : ''}`}
                onClick={() => {
                  setImportError(null)
                  setTab('url')
                }}
              >
                <Globe size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Link
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'text' ? 'active' : ''}`}
                onClick={() => {
                  setImportError(null)
                  setTab('text')
                }}
              >
                <FileText size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Text
              </button>
              <button
                type="button"
                className={`segment-btn ${tab === 'photo' ? 'active' : ''}`}
                onClick={() => {
                  setImportError(null)
                  setTab('photo')
                }}
              >
                <Camera size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
                Foto
              </button>
            </div>
          )}

          {!initialRecipe && tab !== 'edit' && hasGemini && (
            <div className="ai-active-badge">
              <Sparkles size={13} />
              <span>
                {tab === 'instagram'
                  ? 'Gemini KI bereit — wandelt Reel-Videos (mit Ton!), Screenshots & Beschreibungen direkt um'
                  : 'Gemini KI aktiv — liest Rezepte, Mengen & Schritte automatisch sauber aus'}
              </span>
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

          {tab === 'instagram' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label className="form-field">
                <span className="form-label">Instagram- / Reel-Link *</span>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    type="url"
                    className="text-input"
                    placeholder="https://www.instagram.com/reel/…"
                    value={socialUrl}
                    onChange={(e) => setSocialUrl(e.target.value)}
                  />
                  {socialUrlValid && (
                    <a
                      href={normalizedSocialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-secondary btn-icon"
                      title="Link testen & öffnen"
                      aria-label="Link öffnen"
                    >
                      <ExternalLink size={16} />
                    </a>
                  )}
                </div>
              </label>

              {/* Path A: Fast Bookmark + Optional Ingredients */}
              <div className="instagram-card-box">
                <div className="instagram-card-head">
                  <Link2 size={15} />
                  <strong>1. Schnell als Instagram-Rezept speichern</strong>
                </div>
                <p className="muted-note" style={{ margin: 0 }}>
                  Name rein, optional kurz die wichtigsten Zutaten — und du kannst das Video später mit einem Tipp direkt auf Instagram öffnen.
                </p>

                <label className="form-field">
                  <span className="form-label">Name des Gerichts *</span>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="z. B. Cremige Feta-Gnocchi aus dem Ofen"
                    value={socialTitle}
                    onChange={(e) => setSocialTitle(e.target.value)}
                  />
                </label>

                <label className="form-field">
                  <span className="form-label">Zutaten (optional — mit Komma oder neuer Zeile)</span>
                  <textarea
                    rows={3}
                    className="textarea-input"
                    placeholder="z. B. 500 g Gnocchi, 200 g Feta, 250 g Kirschtomaten, Babyspinat, Knoblauch"
                    value={socialIngredientsText}
                    onChange={(e) => setSocialIngredientsText(e.target.value)}
                  />
                </label>

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    id="btn-save-instagram-quick"
                    className="btn btn-instagram"
                    style={{ flex: 1 }}
                    disabled={importLoading || !socialTitle.trim() || !socialUrlValid}
                    onClick={() => handleSaveInstagramQuick(false)}
                  >
                    <Check size={16} />
                    Direkt speichern
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={importLoading || !socialTitle.trim() || !socialUrlValid}
                    onClick={() => handleSaveInstagramQuick(true)}
                  >
                    Im Editor verfeinern
                  </button>
                </div>
              </div>

              {/* Path B: Convert Reel Video / Screenshots / Caption with Gemini AI */}
              <div className="instagram-card-box">
                <div className="instagram-card-head">
                  <Sparkles size={15} color="var(--sage)" />
                  <strong>2. Oder Reel-Video / Screenshots mit KI umwandeln</strong>
                </div>
                <p className="muted-note" style={{ margin: 0 }}>
                  Lade ein gespeichertes Reel oder eine kurze Bildschirmaufnahme hoch (Gemini hört den Ton &amp; liest Text-Einblendungen!), wähle 1–5 Screenshots oder füge die Instagram-Beschreibung ein. Dein Link oben bleibt automatisch verknüpft!
                </p>

                <input
                  ref={socialVideoInputRef}
                  type="file"
                  accept="video/*"
                  style={{ display: 'none' }}
                  onChange={handleSocialVideoConvert}
                />
                <input
                  ref={socialShotsInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleSocialScreenshotsConvert}
                />

                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ flex: 1 }}
                    disabled={importLoading}
                    onClick={() => socialVideoInputRef.current?.click()}
                  >
                    <Video size={15} />
                    {importLoading && importStatus ? importStatus : 'Reel / Video umwandeln'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1 }}
                    disabled={importLoading}
                    onClick={() => socialShotsInputRef.current?.click()}
                  >
                    <ImageIcon size={15} />
                    Screenshots (1–5)
                  </button>
                </div>

                <label className="form-field">
                  <span className="form-label">Oder Instagram-Beschreibung (Caption) einfügen</span>
                  <textarea
                    rows={3}
                    className="textarea-input"
                    placeholder="Text unter dem Instagram-Reel hier einfügen…"
                    value={socialCaptionText}
                    onChange={(e) => setSocialCaptionText(e.target.value)}
                  />
                </label>

                {socialCaptionText.trim().length > 0 && (
                  <button
                    type="button"
                    className="btn btn-sage btn-sm"
                    disabled={importLoading}
                    onClick={handleSocialCaptionConvert}
                  >
                    <Sparkles size={14} />
                    {importLoading
                      ? 'Lese Beschreibung aus…'
                      : hasGemini
                        ? 'Beschreibung mit KI in Rezept umwandeln'
                        : 'Zutaten aus Beschreibung erkennen'}
                  </button>
                )}

                {!hasGemini && (
                  <GeminiSetupPrompt
                    compact
                    description="Für Video- & Screenshot-Umwandlung einmal euren kostenlosen Gemini API-Key hinterlegen. Direktes Speichern & Caption-Erkennung funktionieren auch ohne Key!"
                    onOpenSetup={onOpenGeminiSetup}
                  />
                )}
              </div>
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

              {(detectedUrlTabSocial === 'instagram' || detectedUrlTabSocial === 'tiktok') && (
                <div className="instagram-card-box">
                  <p className="muted-note" style={{ margin: 0 }}>
                    <strong>{detectedUrlTabSocial === 'instagram' ? 'Instagram' : 'TikTok'}</strong> blockiert automatisches Auslesen von Links. Im Tab <strong>Instagram</strong> kannst du den Link direkt klickbar speichern oder das Reel-Video / Screenshots mit KI umwandeln!
                  </p>
                  <button
                    type="button"
                    className="btn btn-instagram btn-sm"
                    onClick={() => {
                      setSocialUrl(normalizeRecipeUrl(importUrl))
                      setTab('instagram')
                    }}
                  >
                    <Film size={14} /> Als Instagram-Rezept öffnen
                  </button>
                </div>
              )}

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
                <GeminiSetupPrompt
                  compact
                  description="Für die Fotoerkennung einmal euren kostenlosen Gemini API-Key hinterlegen."
                  onOpenSetup={onOpenGeminiSetup}
                />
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
                  placeholder="z. B. Eier mit Speck, Brotzeit oder Pilz-Pasta"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  autoFocus={!initialRecipe}
                />
                <span className="muted-note">
                  Name reicht — Zutaten, Zeit, Portionen &amp; Nährwerte sind optional.
                </span>
              </label>

              <div className="form-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="form-label">
                    Zutaten (optional{ingredients.length > 0 ? ` · für ${defaultServings} Pers.` : ''})
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setIngredients((prev) => [
                        ...prev,
                        { name: '', amount: 1, amountText: '1', unit: 'Stk', category: 'produce' },
                      ])
                    }
                  >
                    <Plus size={14} /> Zutat
                  </button>
                </div>

                {ingredients.length === 0 ? (
                  <p className="muted-note" style={{ margin: '4px 0 0' }}>
                    Ohne Zutaten wird das Gericht als Quick-Gericht gespeichert (direkt abhakbar, nichts landet auf der Liste).
                  </p>
                ) : (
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
                          type="text"
                          inputMode="decimal"
                          className="text-input"
                          style={{ padding: '8px 8px' }}
                          value={ing.amountText ?? String(ing.amount)}
                          onChange={(e) => {
                            const raw = e.target.value
                            const parsed = Number(raw.replace(',', '.'))
                            updateIngredient(idx, {
                              amountText: raw,
                              ...(Number.isFinite(parsed) && parsed > 0 ? { amount: parsed } : {}),
                            })
                          }}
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
                )}
              </div>

              <div
                style={{
                  borderTop: '1px solid var(--border-soft)',
                  paddingTop: 10,
                  marginTop: 2,
                }}
              >
                <button
                  type="button"
                  className="admin-accordion-btn"
                  aria-expanded={showMoreDetails}
                  onClick={() => setShowMoreDetails((v) => !v)}
                >
                  <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                      Weitere Details (optional)
                    </span>
                    <span className="muted-note" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                      Zeit · Portionen · Nährwerte/Protein · Foto · Tags · Link · Schritte
                    </span>
                  </span>
                  {showMoreDetails ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                </button>
              </div>

              {showMoreDetails && (
                <>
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

                  <div className="form-grid-2">
                    <label className="form-field">
                      <span className="form-label">Portionen</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="text-input"
                        value={defaultServingsInput}
                        onChange={(e) => setDefaultServingsInput(e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => setDefaultServingsInput(String(defaultServings))}
                      />
                    </label>
                    <label className="form-field">
                      <span className="form-label">Zeit (Min., optional)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="z. B. 20"
                        className="text-input"
                        value={prepMinutesInput}
                        onChange={(e) => setPrepMinutesInput(e.target.value.replace(/[^\d]/g, ''))}
                        onBlur={() => setPrepMinutesInput(prepMinutes > 0 ? String(prepMinutes) : '')}
                      />
                    </label>
                  </div>

                  {/* Optional Nutrition: Quick Badges OR Exact Numbers */}
                  <div className="form-field">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span className="form-label">Nährwerte (optional)</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                        onClick={() => setShowExactNutrition((v) => !v)}
                      >
                        {showExactNutrition ? 'Zahlen ausblenden' : '+ Genaue Zahlen'}
                      </button>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {NUTRITION_BADGES.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          className={`chip ${nutritionLabels.includes(b.id) ? 'sage-active' : ''}`}
                          onClick={() => toggleNutritionLabel(b.id)}
                        >
                          {b.emoji} {b.id}
                        </button>
                      ))}
                    </div>

                    {showExactNutrition && (
                      <div className="nutrition-grid-4">
                        <label className="form-field">
                          <span className="form-label">Kalorien (kcal)</span>
                          <input
                            type="number"
                            min={0}
                            max={3000}
                            placeholder="z. B. 520"
                            className="text-input"
                            value={nutKcal}
                            onChange={(e) => setNutKcal(e.target.value)}
                          />
                        </label>
                        <label className="form-field">
                          <span className="form-label">Protein (g)</span>
                          <input
                            type="number"
                            min={0}
                            max={180}
                            placeholder="z. B. 32"
                            className="text-input"
                            value={nutProtein}
                            onChange={(e) => setNutProtein(e.target.value)}
                          />
                        </label>
                        <label className="form-field">
                          <span className="form-label">Kohlenhydrate (g)</span>
                          <input
                            type="number"
                            min={0}
                            max={400}
                            placeholder="z. B. 58"
                            className="text-input"
                            value={nutCarbs}
                            onChange={(e) => setNutCarbs(e.target.value)}
                          />
                        </label>
                        <label className="form-field">
                          <span className="form-label">Fett (g)</span>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            placeholder="z. B. 16"
                            className="text-input"
                            value={nutFat}
                            onChange={(e) => setNutFat(e.target.value)}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Own Photo Upload OR Automatic Painted Dish Illustration */}
                  <div className="form-field">
                    <span className="form-label">Gericht-Bild (eigenes Foto oder automatisches Motiv)</span>
                    <div className="editor-cover-row">
                      <div className="editor-cover-preview">
                        <DishCover
                          recipe={{
                            title: title.trim() || 'Gericht',
                            image,
                            tags,
                            ingredients,
                            coverEmoji: artChoice === 'auto' ? undefined : `art:${artChoice}`,
                          }}
                        />
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 }}>
                        <input
                          ref={photoInputRef}
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={handlePhotoSelect}
                        />
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => photoInputRef.current?.click()}
                          >
                            <Camera size={15} />
                            {image ? 'Foto wechseln' : 'Eigenes Foto hochladen'}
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
                        </div>
                        {!image && (
                          <select
                            className="select-input"
                            style={{ padding: '7px 32px 7px 10px', fontSize: '0.8rem' }}
                            value={artChoice}
                            onChange={(e) => setArtChoice(e.target.value as 'auto' | DishArtId)}
                            aria-label="Gemaltes Gericht-Motiv wählen"
                          >
                            <option value="auto">Motiv: Automatisch ({autoArtLabel})</option>
                            {DISH_ART_PRESETS.map((p) => (
                              <option key={p.id} value={p.id}>
                                Motiv: {p.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="form-field">
                    <span className="form-label">Tags (optional)</span>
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

                  <label className="form-field">
                    <span className="form-label">Instagram- / Rezept-Link (optional — direkt klickbar)</span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="url"
                        className="text-input"
                        placeholder="https://www.instagram.com/reel/… oder Rezept-URL"
                        value={sourceUrl}
                        onChange={(e) => setSourceUrl(e.target.value)}
                      />
                      {/^https?:\/\//i.test(normalizeRecipeUrl(sourceUrl)) && (
                        <a
                          href={normalizeRecipeUrl(sourceUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-secondary btn-icon"
                          title="Link öffnen"
                          aria-label="Link öffnen"
                        >
                          <ExternalLink size={16} />
                        </a>
                      )}
                    </div>
                  </label>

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
    </ModalSheet>
  )
}

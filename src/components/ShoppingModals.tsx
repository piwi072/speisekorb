import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Copy,
  Image as ImageIcon,
  Plus,
  Receipt,
  Settings2,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import { CATEGORIES, STORE_LABELS, SUPERMARKETS } from '../data/catalog'
import type { ReceiptScanCommitPayload } from '../store/stateActions'
import type {
  BasicBoardItem,
  CategoryId,
  CustomItemTemplate,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { formatShoppingListText, resolveAisleOrder } from '../utils/exportShare'
import { createId } from '../utils/id'
import { formatAmount, inferItemMeta, normalizeKey } from '../utils/ingredients'
import { compressImageFile } from '../utils/image'
import { shareTextOrCopy } from '../utils/notifications'
import { uploadHouseholdPhotoIfPossible } from '../utils/photoStorage'
import {
  extractReceiptWithGemini,
  matchReceiptItemToShoppingList,
  type ScannedReceiptItem,
} from '../utils/receipt'
import { QUICK_ICON_PALETTE } from '../utils/smartItemMeta'
import { ItemIcon } from './ItemIcon'
import { ModalSheet } from './ModalSheet'

const UNITS: Unit[] = [
  'Stk',
  'Pack.',
  'Becher',
  'Dose',
  'g',
  'kg',
  'ml',
  'l',
  'Bund',
  'EL',
  'TL',
  'Scheiben',
  'Prise',
]

export interface BasicModalState {
  open: boolean
  editingId?: string
  name: string
  amount: number
  unit: Unit
  category: CategoryId
  store: StoreType
  specification: string
}

export interface CollectionModalState {
  editingId?: string
  title: string
  itemsText: string
}

export function EditShoppingItemModal({
  item,
  isPinnedBasic,
  householdCode,
  customLists = [],
  onChange,
  onPinToBasics,
  onClose,
  onSave,
  onDelete,
}: {
  item: ShoppingItem
  isPinnedBasic?: boolean
  householdCode?: string
  customLists?: Array<{ id: string; name: string; emoji: string }>
  onChange: (next: ShoppingItem) => void
  onPinToBasics?: () => void
  onClose: () => void
  onSave: () => void
  onDelete: () => void
}) {
  const itemCameraRef = useRef<HTMLInputElement | null>(null)
  const itemGalleryRef = useRef<HTMLInputElement | null>(null)
  const [uploadingPhoto, setUploadingPhoto] = useState(false)

  const handleItemPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setUploadingPhoto(true)
    try {
      const compressed = await compressImageFile(file, 520, 0.72)
      const storedUrl = await uploadHouseholdPhotoIfPossible(compressed, householdCode, 'item')
      onChange({ ...item, photo: storedUrl })
    } catch {
      // ignore
    } finally {
      setUploadingPhoto(false)
    }
  }

  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ItemIcon name={item.name} fallback={item.icon} size={28} />
            <span>{item.name}</span>
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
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
                value={item.amount ?? ''}
                onChange={(e) =>
                  onChange({
                    ...item,
                    amount: e.target.value ? Number(e.target.value) : undefined,
                  })
                }
              />
            </label>
            <label className="form-field">
              <span className="form-label">Einheit</span>
              <select
                className="select-input"
                value={item.unit ?? 'Stk'}
                onChange={(e) => onChange({ ...item, unit: e.target.value as Unit })}
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="quick-preset-chips">
            {[
              { label: '1 Stk', amount: 1, unit: 'Stk' as Unit },
              { label: '2 Stk', amount: 2, unit: 'Stk' as Unit },
              { label: '1 Pack.', amount: 1, unit: 'Pack.' as Unit },
              { label: '250 g', amount: 250, unit: 'g' as Unit },
              { label: '500 g', amount: 500, unit: 'g' as Unit },
              { label: '1 l', amount: 1, unit: 'l' as Unit },
            ].map((preset) => {
              const active = item.amount === preset.amount && item.unit === preset.unit
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`chip ${active ? 'active' : ''}`}
                  onClick={() => onChange({ ...item, amount: preset.amount, unit: preset.unit })}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>

          {/* Bring!-style Priority / Urgency Labels */}
          <div className="form-field">
            <span className="form-label">Priorität</span>
            <div className="chip-row">
              {(
                [
                  { id: undefined, label: 'Normal' },
                  { id: 'urgent', label: '🔥 Dringend' },
                  { id: 'offer', label: '🏷️ Im Angebot' },
                  { id: 'whenever', label: '👌 Wenn’s passt' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={`chip ${item.urgency === opt.id ? 'active' : ''}`}
                  onClick={() => onChange({ ...item, urgency: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <label className="form-field">
            <span className="form-label">Details / Notiz</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. laktosefrei, Bio, sensitiv…"
              value={item.specification ?? ''}
              onChange={(e) => onChange({ ...item, specification: e.target.value })}
            />
          </label>

          {/* Product Photo Attachment (prevents wrong purchases between family members!) */}
          <div className="form-field">
            <span className="form-label">Produktfoto (gegen Fehleinkäufe)</span>
            <input
              ref={itemCameraRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleItemPhoto}
            />
            <input
              ref={itemGalleryRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleItemPhoto}
            />
            {item.photo ? (
              <div className="item-photo-edit-row">
                <img src={item.photo} alt={item.name} className="item-photo-edit-thumb" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={uploadingPhoto}
                    onClick={() => itemCameraRef.current?.click()}
                  >
                    <Camera size={14} /> {uploadingPhoto ? 'Speichere…' : 'Neues Foto'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: 'var(--terracotta)' }}
                    disabled={uploadingPhoto}
                    onClick={() => onChange({ ...item, photo: undefined })}
                  >
                    <Trash2 size={13} /> Foto entfernen
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={uploadingPhoto}
                  onClick={() => itemCameraRef.current?.click()}
                >
                  <Camera size={14} /> {uploadingPhoto ? 'Speichere…' : 'Foto machen'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={uploadingPhoto}
                  onClick={() => itemGalleryRef.current?.click()}
                >
                  <ImageIcon size={14} /> Aus Galerie
                </button>
              </div>
            )}
          </div>

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Laden</span>
              <select
                className="select-input"
                value={item.store}
                onChange={(e) => onChange({ ...item, store: e.target.value as StoreType })}
              >
                {Object.entries(STORE_LABELS).map(([id, meta]) => (
                  <option key={id} value={id}>
                    {meta.emoji} {meta.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Abteilung</span>
              <select
                className="select-input"
                value={item.category}
                onChange={(e) => onChange({ ...item, category: e.target.value as CategoryId })}
              >
                {Object.values(CATEGORIES).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {customLists.length > 0 && (
            <label className="form-field">
              <span className="form-label">Liste</span>
              <select
                className="select-input"
                value={item.listId ?? ''}
                onChange={(e) => onChange({ ...item, listId: e.target.value || undefined })}
              >
                <option value="">🛒 Einkauf (Hauptliste)</option>
                {customLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.emoji} {list.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="form-field">
            <span className="form-label">Icon wählen (wird für diesen Artikel gemerkt)</span>
            <div className="icon-picker-grid">
              {QUICK_ICON_PALETTE.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  className={`icon-picker-btn ${item.icon === ic ? 'active' : ''}`}
                  onClick={() => onChange({ ...item, icon: ic })}
                  aria-label={`Icon ${ic}`}
                >
                  <ItemIcon name="" fallback={ic} size={22} />
                </button>
              ))}
            </div>
          </div>

          {onPinToBasics && (
            <button
              type="button"
              className={`btn btn-sm ${isPinnedBasic ? 'btn-sage' : 'btn-secondary'}`}
              style={{ alignSelf: 'flex-start' }}
              disabled={isPinnedBasic}
              onClick={onPinToBasics}
            >
              {isPinnedBasic ? (
                <>
                  <Check size={14} /> In Wochen-Basics enthalten
                </>
              ) : (
                <>
                  <Plus size={14} /> Zu Wochen-Basics aufnehmen
                </>
              )}
            </button>
          )}

          {item.packHint && <p className="muted-note">Berechnung: {item.packHint}</p>}
          {item.sourceRecipes.length > 0 && (
            <p className="muted-note">
              Geplant für: <strong>{item.sourceRecipes.join(', ')}</strong>
            </p>
          )}
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ color: 'var(--terracotta)' }}
            onClick={onDelete}
          >
            <Trash2 size={15} /> Entfernen
          </button>
          <button type="button" className="btn btn-primary" onClick={onSave}>
            Speichern
          </button>
        </div>
    </ModalSheet>
  )
}

export function BasicBoardModal({
  modal,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  modal: BasicModalState
  onChange: (next: BasicModalState) => void
  onClose: () => void
  onSave: () => void
  onDelete: (id: string) => void
}) {
  const [touched, setTouched] = useState<{
    category: boolean
    store: boolean
    amount: boolean
    unit: boolean
  }>(() => ({
    category: Boolean(modal.editingId),
    store: Boolean(modal.editingId),
    amount: Boolean(modal.editingId),
    unit: Boolean(modal.editingId),
  }))
  const [amountInput, setAmountInput] = useState(() => String(modal.amount))

  useEffect(() => {
    setTouched({
      category: Boolean(modal.editingId),
      store: Boolean(modal.editingId),
      amount: Boolean(modal.editingId),
      unit: Boolean(modal.editingId),
    })
    setAmountInput(String(modal.amount))
    // Reset touched state only when switching between different edited/new basics
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modal.editingId])

  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title">
            {modal.editingId ? 'Basic bearbeiten' : 'Neues Basic hinzufügen'}
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-field">
            <span className="form-label">Artikelname *</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. Hafermilch, Deo, Sprühdeo, Müllbeutel…"
              value={modal.name}
              onChange={(e) => {
                const val = e.target.value
                const canInfer = val.trim().length >= 2
                const meta = canInfer ? inferItemMeta(val) : null
                const nextAmount =
                  canInfer && meta && !touched.amount ? meta.defaultAmount : modal.amount
                if (canInfer && meta && !touched.amount) {
                  setAmountInput(String(meta.defaultAmount))
                }
                onChange({
                  ...modal,
                  name: val,
                  category: canInfer && meta && !touched.category ? meta.category : modal.category,
                  store: canInfer && meta && !touched.store ? meta.store : modal.store,
                  amount: nextAmount,
                  unit: canInfer && meta && !touched.unit ? meta.defaultUnit : modal.unit,
                })
              }}
              autoFocus
            />
          </label>

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Standard-Menge</span>
              <input
                type="text"
                inputMode="decimal"
                className="text-input"
                value={amountInput}
                onChange={(e) => {
                  const raw = e.target.value
                  setAmountInput(raw)
                  setTouched((prev) => ({ ...prev, amount: true }))
                  const parsed = Number(raw.replace(',', '.'))
                  if (Number.isFinite(parsed) && parsed > 0) {
                    onChange({ ...modal, amount: parsed })
                  }
                }}
                onBlur={() => {
                  const parsed = Number(amountInput.replace(',', '.'))
                  const safe = Number.isFinite(parsed) && parsed > 0 ? parsed : 1
                  setAmountInput(String(safe))
                  if (safe !== modal.amount) onChange({ ...modal, amount: safe })
                }}
              />
            </label>
            <label className="form-field">
              <span className="form-label">Einheit</span>
              <select
                className="select-input"
                value={modal.unit}
                onChange={(e) => {
                  setTouched((prev) => ({ ...prev, unit: true }))
                  onChange({ ...modal, unit: e.target.value as Unit })
                }}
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
            <span className="form-label">Hinweis / Sorte (optional)</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. Kräuter, Vollkorn, 3,5 %…"
              value={modal.specification}
              onChange={(e) => onChange({ ...modal, specification: e.target.value })}
            />
          </label>

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Laden</span>
              <select
                className="select-input"
                value={modal.store}
                onChange={(e) => {
                  setTouched((prev) => ({ ...prev, store: true }))
                  onChange({ ...modal, store: e.target.value as StoreType })
                }}
              >
                {Object.entries(STORE_LABELS).map(([id, meta]) => (
                  <option key={id} value={id}>
                    {meta.emoji} {meta.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span className="form-label">Abteilung</span>
              <select
                className="select-input"
                value={modal.category}
                onChange={(e) => {
                  setTouched((prev) => ({ ...prev, category: true }))
                  onChange({ ...modal, category: e.target.value as CategoryId })
                }}
              >
                {Object.values(CATEGORIES).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.emoji} {c.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {modal.editingId && (
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ color: 'var(--terracotta)' }}
                aria-label="Basic löschen"
                title="Löschen"
                onClick={() => onDelete(modal.editingId!)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Abbrechen
            </button>
            <button
              type="button"
              id="btn-save-basic"
              className="btn btn-primary btn-sm"
              disabled={!modal.name.trim()}
              onClick={onSave}
            >
              Speichern
            </button>
          </div>
        </div>
    </ModalSheet>
  )
}

export function CheckoutModal({
  checkedCount,
  allShoppingItems,
  customItems,
  geminiApiKey,
  onOpenGeminiSetup,
  onClose,
  onConfirm,
  onApplyReceiptScan,
}: {
  checkedCount: number
  allShoppingItems: ShoppingItem[]
  customItems?: CustomItemTemplate[]
  geminiApiKey: string
  onOpenGeminiSetup?: () => void
  onClose: () => void
  onConfirm: (spend?: number) => void
  onApplyReceiptScan: (payload: ReceiptScanCommitPayload) => void
}) {
  const [spendInput, setSpendInput] = useState('')
  const [detectedStore, setDetectedStore] = useState<SupermarketId | undefined>(undefined)
  const [scannedItems, setScannedItems] = useState<ScannedReceiptItem[]>([])
  const [receiptThumbs, setReceiptThumbs] = useState<string[]>([])
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [updateKitchen, setUpdateKitchen] = useState(true)
  const [updateShoppingList, setUpdateShoppingList] = useState(true)
  const [manualAddText, setManualAddText] = useState('')

  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const uploadInputRef = useRef<HTMLInputElement | null>(null)
  const hasGemini = Boolean(geminiApiKey.trim())

  const handleReceiptFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return

    setScanError(null)
    setScanning(true)
    try {
      let latestStore = detectedStore
      let latestTotal = spendInput ? Number(spendInput) : undefined
      const mergedMap = new Map<string, ScannedReceiptItem>(
        scannedItems.map((it) => [it.normalizedKey, { ...it }])
      )
      const newThumbs: string[] = []

      for (const file of files) {
        const compressed = await compressImageFile(file, 1280, 0.82)
        newThumbs.push(compressed)
        const result = await extractReceiptWithGemini(
          compressed,
          geminiApiKey,
          allShoppingItems,
          customItems
        )
        if (result.store) latestStore = result.store
        if (result.totalAmount && !latestTotal) latestTotal = result.totalAmount

        for (const item of result.items) {
          const existing = mergedMap.get(item.normalizedKey)
          if (existing) {
            existing.quantity = Math.round((existing.quantity + item.quantity) * 100) / 100
            existing.matchedShoppingItemIds = Array.from(
              new Set([...existing.matchedShoppingItemIds, ...item.matchedShoppingItemIds])
            )
          } else {
            mergedMap.set(item.normalizedKey, item)
          }
        }
      }

      setReceiptThumbs((prev) => [...prev, ...newThumbs])
      setDetectedStore(latestStore)
      if (latestTotal && latestTotal > 0) {
        setSpendInput(latestTotal.toFixed(2))
      }
      setScannedItems(Array.from(mergedMap.values()))
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Kassenbon konnte nicht gelesen werden.')
    } finally {
      setScanning(false)
    }
  }

  const toggleScannedItem = (id: string) => {
    setScannedItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, selected: !it.selected } : it))
    )
  }

  const handleAddMissedReceiptItem = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = manualAddText.trim()
    if (!clean) return
    const meta = inferItemMeta(clean, undefined, customItems)
    const displayName =
      meta.customItem?.name ?? meta.catalog?.name ?? clean.charAt(0).toUpperCase() + clean.slice(1)
    const norm = normalizeKey(displayName)
    if (!norm) return

    setScannedItems((prev) => {
      if (prev.some((p) => p.normalizedKey === norm)) return prev
      const matched = matchReceiptItemToShoppingList(displayName, allShoppingItems)
      return [
        {
          id: createId('bon-manual'),
          rawLabel: clean,
          name: displayName,
          normalizedKey: norm,
          quantity: meta.defaultAmount,
          unit: meta.defaultUnit,
          category: meta.category,
          icon: meta.icon,
          selected: true,
          matchedShoppingItemIds: matched,
          goesToKitchen: meta.category !== 'household' && meta.category !== 'drinks',
        },
        ...prev,
      ]
    })
    setManualAddText('')
  }

  const selectedItems = scannedItems.filter((i) => i.selected)
  const matchedListCount = selectedItems.filter((i) => i.matchedShoppingItemIds.length > 0).length
  const affectedListIds = new Set<string>()
  for (const item of allShoppingItems) {
    if (item.checked) affectedListIds.add(item.id)
  }
  for (const item of selectedItems) {
    for (const id of item.matchedShoppingItemIds) affectedListIds.add(id)
  }
  const uniqueAffectedListCount = affectedListIds.size
  const kitchenCount = selectedItems.filter((i) => i.goesToKitchen).length
  const hasScanResults = scannedItems.length > 0

  const handleConfirm = () => {
    const parsedSpend = spendInput ? Number(spendInput.replace(',', '.')) : undefined
    const validSpend = parsedSpend && parsedSpend > 0 ? parsedSpend : undefined

    if (hasScanResults) {
      onApplyReceiptScan({
        items: scannedItems,
        actualSpend: validSpend,
        detectedStore,
        updateKitchen,
        updateShoppingList,
        alsoCompleteCheckedItems: checkedCount > 0,
      })
      onClose()
      return
    }

    if (checkedCount > 0) {
      onConfirm(validSpend)
      onClose()
    } else if (validSpend) {
      onApplyReceiptScan({
        items: [],
        actualSpend: validSpend,
        detectedStore,
        updateKitchen: false,
        updateShoppingList: false,
      })
      onClose()
    }
  }

  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Receipt size={19} color="var(--sage)" />
            <span>{checkedCount > 0 ? 'Einkauf & Kassenbon' : 'Kassenbon scannen'}</span>
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {checkedCount > 0 && !hasScanResults && (
            <p className="muted-note" style={{ margin: 0 }}>
              <strong>{checkedCount} abgehakte Artikel</strong> im Wagen bereit — du kannst direkt
              abschließen oder zusätzlich deinen Kassenbon scannen.
            </p>
          )}

          {/* Camera Photo OR Screenshot / Gallery Image Upload */}
          <div className="receipt-scan-box">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontWeight: 700, fontSize: '0.86rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={15} color="var(--sage)" />
                Kassenbon oder digitalen Bon auslesen
              </span>
              {detectedStore && SUPERMARKETS[detectedStore] && (
                <span className="tier-tag basic">{SUPERMARKETS[detectedStore].label}</span>
              )}
            </div>
            <p className="muted-note" style={{ margin: 0 }}>
              Fotografiere den Bon oder lade einen Screenshot / ein Bild hoch — Artikel, Summe,{' '}
              <strong>Küche</strong> und <strong>Einkaufsliste</strong> werden automatisch abgeglichen.
            </p>

            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleReceiptFiles}
            />
            <input
              ref={uploadInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={handleReceiptFiles}
            />

            <div className="receipt-scan-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={scanning}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={15} />
                {scanning ? 'Lese Bon…' : 'Foto aufnehmen'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={scanning}
                onClick={() => uploadInputRef.current?.click()}
              >
                <ImageIcon size={15} />
                {scanning
                  ? 'Bitte warten…'
                  : hasScanResults
                    ? '+ Weiteres Bild'
                    : 'Screenshot / Bild'}
              </button>
            </div>

            {!hasGemini && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p className="muted-note" style={{ margin: 0 }}>
                  Für den automatischen Kassenbon-Scan einmal euren kostenlosen Gemini API-Key hinterlegen.
                </p>
                {onOpenGeminiSetup && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => {
                      onClose()
                      onOpenGeminiSetup()
                    }}
                  >
                    <Settings2 size={14} />
                    <span>KI jetzt einrichten</span>
                  </button>
                )}
              </div>
            )}

            {receiptThumbs.length > 0 && (
              <div className="receipt-thumb-strip">
                {receiptThumbs.map((src, i) => (
                  <img key={i} src={src} alt={`Bon ${i + 1}`} className="receipt-thumb" />
                ))}
                <span className="muted-note">
                  {scannedItems.length} Artikel erkannt
                  {matchedListCount > 0 ? ` · ${matchedListCount} auf Einkaufsliste` : ''}
                </span>
              </div>
            )}
          </div>

          {scanError && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--terracotta-soft)',
                color: 'var(--terracotta-deep)',
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              {scanError}
            </div>
          )}

          {hasScanResults && (
            <>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="form-label">
                    Erkannte Artikel ({selectedItems.length}/{scannedItems.length} ausgewählt)
                  </span>
                </div>

                <div className="receipt-items-list">
                  {scannedItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      className={`receipt-item-row ${it.selected ? 'selected' : 'unselected'}`}
                      onClick={() => toggleScannedItem(it.id)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <span className="receipt-check-circle">
                          {it.selected && <Check size={12} />}
                        </span>
                        <ItemIcon name={it.name} fallback={it.icon} size={20} />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                            {it.name}
                            {it.quantity > 1 || it.unit !== 'Stk'
                              ? ` (${formatAmount(it.quantity, it.unit)})`
                              : ''}
                          </div>
                          {it.price !== undefined && (
                            <div className="muted-note" style={{ fontSize: '0.72rem' }}>
                              {it.price.toFixed(2).replace('.', ',')} €
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="receipt-badges">
                        {it.matchedShoppingItemIds.length > 0 && (
                          <span className="receipt-badge matched">✓ Einkaufsliste</span>
                        )}
                        {it.goesToKitchen ? (
                          <span className="receipt-badge kitchen">→ Küche</span>
                        ) : (
                          <span className="receipt-badge neutral">Haushalt</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>

                <form onSubmit={handleAddMissedReceiptItem} style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                  <input
                    type="text"
                    className="text-input"
                    style={{ padding: '7px 10px', fontSize: '0.84rem' }}
                    placeholder="Artikel auf Bon gefehlt? Schnell ergänzen…"
                    value={manualAddText}
                    onChange={(e) => setManualAddText(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="btn btn-secondary btn-sm"
                    disabled={!manualAddText.trim()}
                  >
                    <Plus size={14} />
                  </button>
                </form>
              </div>

              <div className="receipt-sync-options">
                <label className="receipt-toggle-opt">
                  <input
                    type="checkbox"
                    checked={updateKitchen}
                    onChange={(e) => setUpdateKitchen(e.target.checked)}
                  />
                  <span>
                    Mit <strong>Küche</strong> synchronisieren ({kitchenCount} Lebensmittel als „Da“)
                  </span>
                </label>
                <label className="receipt-toggle-opt">
                  <input
                    type="checkbox"
                    checked={updateShoppingList}
                    onChange={(e) => setUpdateShoppingList(e.target.checked)}
                  />
                  <span>
                    <strong>Einkaufsliste</strong> aktualisieren (
                    {uniqueAffectedListCount > 0
                      ? `${uniqueAffectedListCount} Artikel abhaken`
                      : 'gekaufte Artikel abgleichen'}
                    )
                  </span>
                </label>
              </div>
            </>
          )}

          <label className="form-field">
            <span className="form-label">Kassenbon-Summe in € (optional)</span>
            <input
              type="number"
              step="0.01"
              min={0}
              className="text-input"
              placeholder="z. B. 48.90"
              value={spendInput}
              onChange={(e) => setSpendInput(e.target.value)}
            />
          </label>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Schließen
          </button>
          <button
            type="button"
            className="btn btn-sage"
            disabled={
              scanning ||
              (!hasScanResults && checkedCount === 0 && !(Number(spendInput.replace(',', '.')) > 0))
            }
            onClick={handleConfirm}
          >
            <Check size={16} />
            {hasScanResults ? 'Übernehmen & Aktualisieren' : 'Abschließen'}
          </button>
        </div>
    </ModalSheet>
  )
}

export function CollectionEditorModal({
  modal,
  onChange,
  onClose,
  onSave,
}: {
  modal: CollectionModalState
  onChange: (next: CollectionModalState) => void
  onClose: () => void
  onSave: () => void
}) {
  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title">
            {modal.editingId ? 'Sammlung bearbeiten' : 'Eigene Basics-Sammlung'}
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-field">
            <span className="form-label">Name</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. Frühstück & Abendbrot oder Wochenende"
              value={modal.title}
              onChange={(e) => onChange({ ...modal, title: e.target.value })}
            />
          </label>
          <label className="form-field">
            <span className="form-label">Artikel (mit Komma oder Zeilenumbruch trennen)</span>
            <textarea
              rows={4}
              className="textarea-input"
              placeholder="Butter, Frischkäse, Brot, Eier, Milch"
              value={modal.itemsText}
              onChange={(e) => onChange({ ...modal, itemsText: e.target.value })}
            />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!modal.title.trim() || !modal.itemsText.trim()}
            onClick={onSave}
          >
            Speichern
          </button>
        </div>
    </ModalSheet>
  )
}

export function ShareListModal({
  openItems,
  supermarket,
  customAisleOrder,
  onClose,
  onNotifyToast,
}: {
  openItems: ShoppingItem[]
  supermarket: SupermarketId
  customAisleOrder?: CategoryId[]
  onClose: () => void
  onNotifyToast: (msg: string) => void
}) {
  const [mode, setMode] = useState<'grouped' | 'plain'>('grouped')
  const storeLabel = SUPERMARKETS[supermarket]?.label ?? 'Einkaufsliste'
  const text = formatShoppingListText(openItems, {
    mode,
    supermarket,
    customAisleOrder,
    title: `Einkaufsliste (${storeLabel})`,
  })

  const handleCopy = async () => {
    await navigator.clipboard.writeText(text)
    onNotifyToast('Einkaufsliste kopiert!')
    onClose()
  }

  const handleShare = async () => {
    const res = await shareTextOrCopy('Einkaufsliste', text)
    onNotifyToast(res === 'shared' ? 'Liste geteilt!' : 'Einkaufsliste kopiert!')
    onClose()
  }

  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title">Liste teilen &amp; exportieren</h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="segment-group">
            <button
              type="button"
              className={`segment-btn ${mode === 'grouped' ? 'active' : ''}`}
              onClick={() => setMode('grouped')}
            >
              WhatsApp / Familie
            </button>
            <button
              type="button"
              className={`segment-btn ${mode === 'plain' ? 'active' : ''}`}
              onClick={() => setMode('plain')}
            >
              Reine Zeilen (Bring! / Notizen)
            </button>
          </div>
          <p className="muted-note">
            {mode === 'grouped'
              ? 'Übersichtlich nach deinen Supermarkt-Abteilungen sortiert.'
              : 'Ein Artikel pro Zeile — ideal zum schnellen Einfügen in Bring!, Erinnerungen oder Notizen.'}
          </p>
          <textarea
            readOnly
            rows={9}
            className="textarea-input"
            value={text}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={handleCopy}>
            <Copy size={15} /> Kopieren
          </button>
          <button type="button" className="btn btn-primary" onClick={handleShare}>
            <Share2 size={15} /> Teilen
          </button>
        </div>
    </ModalSheet>
  )
}

export function AisleOrderModal({
  currentOrder,
  onSaveOrder,
  onClose,
}: {
  currentOrder?: CategoryId[]
  onSaveOrder: (order: CategoryId[]) => void
  onClose: () => void
}) {
  const [order, setOrder] = useState<CategoryId[]>(() =>
    resolveAisleOrder('custom', currentOrder)
  )

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta
    if (target < 0 || target >= order.length) return
    const next = [...order]
    const [removed] = next.splice(idx, 1)
    next.splice(target, 0, removed)
    setOrder(next)
  }

  return (
    <ModalSheet onClose={onClose}>
        <div className="modal-header">
          <h2 className="modal-title">Eigene Laufweg-Reihenfolge</h2>
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onClose}
            aria-label="Schließen"
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <p className="muted-note">
            Sortiere die Abteilungen genau so, wie du durch deinen Stamm-Supermarkt läufst.
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {order.map((catId, idx) => {
              const cat = CATEGORIES[catId]
              return (
                <div key={catId} className="aisle-sort-row">
                  <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                    {idx + 1}. {cat.emoji} {cat.label}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-icon"
                      style={{ width: 30, height: 30 }}
                      disabled={idx === 0}
                      aria-label={`${cat.label} nach oben`}
                      onClick={() => move(idx, -1)}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-icon"
                      style={{ width: 30, height: 30 }}
                      disabled={idx === order.length - 1}
                      aria-label={`${cat.label} nach unten`}
                      onClick={() => move(idx, 1)}
                    >
                      <ArrowDown size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSaveOrder(order)
              onClose()
            }}
          >
            Sortierung speichern
          </button>
        </div>
    </ModalSheet>
  )
}

export type { BasicBoardItem }

import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, Copy, Share2, Trash2, X } from 'lucide-react'
import { CATEGORIES, STORE_LABELS, SUPERMARKETS } from '../data/catalog'
import type {
  BasicBoardItem,
  CategoryId,
  ShoppingItem,
  StoreType,
  SupermarketId,
  Unit,
} from '../types'
import { formatShoppingListText, resolveAisleOrder } from '../utils/exportShare'
import { inferItemMeta } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import { ItemIcon } from './ItemIcon'

const UNITS: Unit[] = ['Stk', 'Pack.', 'Becher', 'Dose', 'g', 'kg', 'ml', 'l', 'Bund']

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
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  item: ShoppingItem
  onChange: (next: ShoppingItem) => void
  onClose: () => void
  onSave: () => void
  onDelete: () => void
}) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ItemIcon name={item.name} fallback={item.icon} size={28} />
            <span>{item.name}</span>
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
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

          <label className="form-field">
            <span className="form-label">Details / Notiz</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. laktosefrei, Bio, Kräuter…"
              value={item.specification ?? ''}
              onChange={(e) => onChange({ ...item, specification: e.target.value })}
            />
          </label>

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
      </div>
    </div>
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
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title">
            {modal.editingId ? 'Basic bearbeiten' : 'Neues Basic hinzufügen'}
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <label className="form-field">
            <span className="form-label">Artikelname *</span>
            <input
              type="text"
              className="text-input"
              placeholder="z. B. Hafermilch, Frischkäse, Toast, Müllbeutel…"
              value={modal.name}
              onChange={(e) => {
                const val = e.target.value
                const meta = inferItemMeta(val)
                onChange({
                  ...modal,
                  name: val,
                  category: meta.catalog ? meta.category : modal.category,
                  store: meta.catalog ? meta.store : modal.store,
                })
              }}
              autoFocus
            />
          </label>

          <div className="form-grid-2">
            <label className="form-field">
              <span className="form-label">Standard-Menge</span>
              <input
                type="number"
                step="any"
                min={0.5}
                className="text-input"
                value={modal.amount}
                onChange={(e) => onChange({ ...modal, amount: Number(e.target.value) })}
              />
            </label>
            <label className="form-field">
              <span className="form-label">Einheit</span>
              <select
                className="select-input"
                value={modal.unit}
                onChange={(e) => onChange({ ...modal, unit: e.target.value as Unit })}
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
                onChange={(e) => onChange({ ...modal, store: e.target.value as StoreType })}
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
                onChange={(e) => onChange({ ...modal, category: e.target.value as CategoryId })}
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
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--terracotta)' }}
                onClick={() => onDelete(modal.editingId!)}
              >
                <Trash2 size={15} /> Löschen
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Abbrechen
            </button>
            <button
              type="button"
              id="btn-save-basic"
              className="btn btn-primary"
              disabled={!modal.name.trim()}
              onClick={onSave}
            >
              Speichern
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export function CheckoutModal({
  checkedCount,
  onClose,
  onConfirm,
}: {
  checkedCount: number
  onClose: () => void
  onConfirm: (spend?: number) => void
}) {
  const [spendInput, setSpendInput] = useState('')
  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title">Einkauf abschließen</h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: '0.9rem' }}>
            <strong>{checkedCount} gekaufte Artikel</strong> werden in deinen{' '}
            <strong>Vorrat</strong> übernommen und im <strong>Alltags-Verbrauch</strong>{' '}
            (isoliert von Rezepten) erfasst.
          </p>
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
            Abbrechen
          </button>
          <button
            type="button"
            className="btn btn-sage"
            onClick={() => {
              const val = spendInput ? Number(spendInput) : undefined
              onConfirm(val && val > 0 ? val : undefined)
            }}
          >
            <Check size={16} /> Abschließen
          </button>
        </div>
      </div>
    </div>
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title">
            {modal.editingId ? 'Sammlung bearbeiten' : 'Eigene Basics-Sammlung'}
          </h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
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
      </div>
    </div>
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title">Liste teilen &amp; exportieren</h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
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
      </div>
    </div>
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
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grabber" aria-hidden="true" />
        <div className="modal-header">
          <h2 className="modal-title">Eigene Laufweg-Reihenfolge</h2>
          <button type="button" className="btn btn-secondary btn-icon" onClick={onClose}>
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
      </div>
    </div>
  )
}

export type { BasicBoardItem }

import {
  Bell,
  Check,
  CreditCard,
  Plus,
  Receipt,
  RotateCcw,
  ShoppingBag,
  ShoppingCart,
  Sun,
  X,
} from 'lucide-react'
import type { CategoryId } from '../types'

interface AisleGroupSummary {
  category: {
    id: CategoryId
    emoji: string
    shortLabel: string
  }
  items: unknown[]
}

interface ShoppingStoreBarProps {
  totalTripItems: number
  openCount: number
  checkedCount: number
  checkedInListCount: number
  cartProgressPct: number
  wakeLockActive: boolean
  hasActiveShopper: boolean
  groupedOpen: AisleGroupSummary[]
  onExitStoreMode: () => void
  onToggleShoppingNow: () => void
  onOpenPing: () => void
  onCancelShopping: () => void
  onScrollToAisle: (categoryId: CategoryId) => void
}

export function ShoppingStoreBar({
  totalTripItems,
  openCount,
  checkedCount,
  checkedInListCount,
  cartProgressPct,
  wakeLockActive,
  hasActiveShopper,
  groupedOpen,
  onExitStoreMode,
  onToggleShoppingNow,
  onOpenPing,
  onCancelShopping,
  onScrollToAisle,
}: ShoppingStoreBarProps) {
  return (
    <div className="store-mode-bar">
      <div className="store-mode-bar-top">
        <div className="store-progress-meta">
          <span className="store-mode-live-dot" aria-hidden="true">
            <ShoppingBag size={14} />
          </span>
          {totalTripItems === 0 ? (
            <strong>Im Laden</strong>
          ) : openCount === 0 ? (
            <span className="store-progress-badge done">Alles im Wagen ✓</span>
          ) : (
            <strong>
              Im Laden · {checkedCount} von {totalTripItems} im Wagen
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
            onClick={onExitStoreMode}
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
        {!hasActiveShopper && (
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
          onClick={onOpenPing}
        >
          <Bell size={14} />
          <span>Nachricht</span>
        </button>

        {checkedInListCount > 0 && (
          <button
            type="button"
            id="btn-cancel-shopping"
            className="store-mode-action-pill danger"
            onClick={onCancelShopping}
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
              onClick={() => onScrollToAisle(category.id)}
            >
              <span>{category.emoji}</span>
              <span>{category.shortLabel}</span>
              <span className="aisle-jump-count">{catItems.length}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

interface ShoppingStoreDockProps {
  showQuickAddInStore: boolean
  checkedCount: number
  onToggleQuickAdd: () => void
  onOpenLoyalty: () => void
  onOpenCheckout: () => void
}

export function ShoppingStoreDock({
  showQuickAddInStore,
  checkedCount,
  onToggleQuickAdd,
  onOpenLoyalty,
  onOpenCheckout,
}: ShoppingStoreDockProps) {
  return (
    <div className="store-thumb-dock" role="region" aria-label="Schnellaktionen im Laden">
      <div className="store-thumb-dock-inner">
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm ${showQuickAddInStore ? 'btn-primary' : 'btn-secondary'}`}
            onClick={onToggleQuickAdd}
          >
            <Plus size={15} />
            <span>Artikel</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenLoyalty}
            title="Kundenkarte an der Kasse zeigen"
          >
            <CreditCard size={15} />
            <span>Kundenkarte</span>
          </button>
        </div>

        {checkedCount > 0 ? (
          <button
            type="button"
            id="btn-finish-shopping"
            className="btn btn-sage btn-sm store-dock-cta"
            onClick={onOpenCheckout}
          >
            <Check size={15} />
            <span>Fertig ({checkedCount})</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenCheckout}
            title="Kassenbon fotografieren oder scannen"
          >
            <Receipt size={15} />
            <span>Kassenbon</span>
          </button>
        )}
      </div>
    </div>
  )
}

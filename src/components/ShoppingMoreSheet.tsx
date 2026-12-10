import {
  ArrowUpDown,
  BookOpen,
  LayoutGrid,
  List,
  Plus,
  Receipt,
  Share2,
  ShoppingBag,
  TrendingUp,
  X,
} from 'lucide-react'
import { formatEuro } from '../utils/ingredients'
import { ModalSheet } from './ModalSheet'

interface ShoppingMoreSheetProps {
  viewMode: 'tiles' | 'list'
  storeMode: boolean
  openCount: number
  isMainList: boolean
  weekSpend: number
  onToggleViewMode: () => void
  onToggleStoreMode: () => void
  onOpenCatalog: () => void
  onOpenShare: () => void
  onOpenNewList: () => void
  onOpenCheckout: () => void
  onOpenAisleOrder: () => void
  onOpenInsights: () => void
  onClose: () => void
}

export function ShoppingMoreSheet({
  viewMode,
  storeMode,
  openCount,
  isMainList,
  weekSpend,
  onToggleViewMode,
  onToggleStoreMode,
  onOpenCatalog,
  onOpenShare,
  onOpenNewList,
  onOpenCheckout,
  onOpenAisleOrder,
  onOpenInsights,
  onClose,
}: ShoppingMoreSheetProps) {
  return (
    <ModalSheet onClose={onClose}>
      <div className="modal-header">
        <h2 className="modal-title">Einkaufs-Optionen</h2>
        <button
          type="button"
          className="btn btn-secondary btn-icon"
          onClick={onClose}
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
            onToggleViewMode()
            onClose()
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
            onToggleStoreMode()
            onClose()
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
            onClose()
            onOpenCatalog()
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

        {openCount > 0 && (
          <button
            type="button"
            id="btn-share-list"
            className="more-menu-row"
            onClick={() => {
              onClose()
              onOpenShare()
            }}
          >
            <span className="more-menu-icon">
              <Share2 size={18} />
            </span>
            <span className="more-menu-text">
              <strong>Liste teilen oder kopieren</strong>
              <span>{openCount} offene Artikel als Text versenden</span>
            </span>
          </button>
        )}

        <button
          type="button"
          className="more-menu-row"
          onClick={() => {
            onClose()
            onOpenNewList()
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

        {isMainList && (
          <button
            type="button"
            id="btn-scan-receipt"
            className="more-menu-row"
            onClick={() => {
              onClose()
              onOpenCheckout()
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

        {isMainList && (
          <button
            type="button"
            className="more-menu-row"
            onClick={() => {
              onClose()
              onOpenAisleOrder()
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

        {isMainList && (
          <button
            type="button"
            className="more-menu-row"
            onClick={() => {
              onClose()
              onOpenInsights()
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
  )
}

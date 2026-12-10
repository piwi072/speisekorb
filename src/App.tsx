import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Bell,
  CalendarDays,
  RefreshCw,
  Refrigerator,
  ShoppingBasket,
  UtensilsCrossed,
  X,
} from 'lucide-react'
import { PlanQuickCheckModal } from './components/PlanQuickCheckModal'
import type { SharedRecipePayload } from './components/RecipeEditorModal'
import { ShoppingList } from './components/ShoppingList'
import { useOverlayBackGuard } from './hooks/useEscapeClose'
import { useSpeisekorbStore } from './store/useSpeisekorbStore'
import type { MealSlot, PlannedMeal, Recipe, TabId } from './types'
import {
  dismissReminderForToday,
  getActiveReminderNow,
  isReminderDismissedToday,
} from './utils/notifications'
import { getJoinParamsFromUrl, resolveInitialTab, saveActiveTab } from './utils/sync'

const DishDetailSheet = lazy(() =>
  import('./components/DishDetailSheet').then((m) => ({ default: m.DishDetailSheet }))
)
const DishOverview = lazy(() =>
  import('./components/DishOverview').then((m) => ({ default: m.DishOverview }))
)
const HouseholdHub = lazy(() =>
  import('./components/HouseholdHub').then((m) => ({ default: m.HouseholdHub }))
)
const KitchenHub = lazy(() =>
  import('./components/KitchenHub').then((m) => ({ default: m.KitchenHub }))
)
const RecipeEditorModal = lazy(() =>
  import('./components/RecipeEditorModal').then((m) => ({ default: m.RecipeEditorModal }))
)
const WeekPlanner = lazy(() =>
  import('./components/WeekPlanner').then((m) => ({ default: m.WeekPlanner }))
)

const TAB_FALLBACK = (
  <div className="lazy-loading-fallback" role="status" aria-live="polite">
    <span className="lazy-loading-spinner" aria-hidden="true" />
    <span>Lade Ansicht…</span>
  </div>
)

type MainTabId = Exclude<TabId, 'household'>

export function App() {
  const store = useSpeisekorbStore()

  const [activeTab, setActiveTab] = useState<TabId>(resolveInitialTab)
  const [openAdminOnHousehold, setOpenAdminOnHousehold] = useState(false)
  const [initialVoiceTrigger, setInitialVoiceTrigger] = useState<'voice' | null>(() => {
    const params = getJoinParamsFromUrl()
    return params.startVoice ? 'voice' : null
  })

  const [lastMainTab, setLastMainTab] = useState<MainTabId>(() => {
    const initial = resolveInitialTab()
    return initial !== 'household' ? initial : 'shopping'
  })

  useEffect(() => {
    saveActiveTab(activeTab)
  }, [activeTab])

  const switchMainTab = (tab: MainTabId) => {
    setOpenAdminOnHousehold(false)
    setLastMainTab(tab)
    saveActiveTab(tab)
    setActiveTab(tab)
  }

  const toggleProfileView = () => {
    setOpenAdminOnHousehold(false)
    if (activeTab === 'household') {
      saveActiveTab(lastMainTab)
      setActiveTab(lastMainTab)
    } else {
      saveActiveTab('household')
      setActiveTab('household')
    }
  }

  const openGeminiSetup = () => {
    setOpenAdminOnHousehold(true)
    saveActiveTab('household')
    setActiveTab('household')
  }

  const [detailTarget, setDetailTarget] = useState<{
    recipe: Recipe
    meal?: PlannedMeal
    initialViewMode?: 'plan' | 'cook'
  } | null>(null)
  const [quickCheckTarget, setQuickCheckTarget] = useState<{
    recipe: Recipe
    dayIndex?: number
    slot?: MealSlot
    weekKey?: string
  } | null>(null)
  const [editorTarget, setEditorTarget] = useState<{
    open: boolean
    recipe: Recipe | null
    shareDraft?: SharedRecipePayload | null
    initialTab?: 'edit' | 'instagram' | 'url' | 'text' | 'photo'
  }>(() => {
    const params = getJoinParamsFromUrl()
    if (params.shareUrl || params.shareText || params.shareTitle) {
      return {
        open: true,
        recipe: null,
        shareDraft: {
          title: params.shareTitle,
          text: params.shareText,
          url: params.shareUrl,
        },
      }
    }
    return { open: false, recipe: null, shareDraft: null }
  })

  const hasTopOverlay = Boolean(
    editorTarget.open || quickCheckTarget || detailTarget || activeTab === 'household'
  )
  useOverlayBackGuard(hasTopOverlay, () => {
    if (editorTarget.open) {
      setEditorTarget({ open: false, recipe: null, shareDraft: null })
    } else if (quickCheckTarget) {
      setQuickCheckTarget(null)
    } else if (detailTarget) {
      setDetailTarget(null)
    } else if (activeTab === 'household') {
      setActiveTab(lastMainTab)
    }
  })

  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null)
  const [dismissedReminderId, setDismissedReminderId] = useState<string | null>(null)

  useEffect(() => {
    const onSwUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ worker?: ServiceWorker }>).detail
      if (detail?.worker) setWaitingWorker(detail.worker)
    }
    window.addEventListener('speisekorb-sw-update', onSwUpdate)

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | undefined
      if (data?.type !== 'SPEISEKORB_NAVIGATE' || typeof data.url !== 'string') return
      try {
        const target = new URL(data.url, window.location.href)
        const tab = target.searchParams.get('tab') as TabId | null
        if (tab === 'shopping' || tab === 'plan' || tab === 'dishes' || tab === 'kitchen') {
          setOpenAdminOnHousehold(false)
          setLastMainTab(tab)
          saveActiveTab(tab)
          setActiveTab(tab)
        } else if (tab === 'household') {
          saveActiveTab('household')
          setActiveTab('household')
        }
      } catch {
        // ignore invalid URL
      }
    }
    navigator.serviceWorker?.addEventListener('message', onSwMessage)

    return () => {
      window.removeEventListener('speisekorb-sw-update', onSwUpdate)
      navigator.serviceWorker?.removeEventListener('message', onSwMessage)
    }
  }, [])

  const openShoppingCount = store.liveShoppingItems.filter((i) => !i.checked && !i.listId).length
  const activeReminder =
    openShoppingCount > 0 ? getActiveReminderNow(store.state.reminders) : null
  const showReminderBanner = Boolean(
    activeReminder &&
      activeReminder.id !== dismissedReminderId &&
      !isReminderDismissedToday(activeReminder.id) &&
      activeTab !== 'shopping'
  )

  return (
    <div className="app-shell">
      {/* Minimalist Sticky Top Header (handles iOS Dynamic Island safe-area-inset-top cleanly) */}
      <header className="app-header">
        {waitingWorker && (
          <div className="update-banner" role="status">
            <span>Update verfügbar</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                window.dispatchEvent(new CustomEvent('speisekorb-sw-apply-update'))
                waitingWorker.postMessage({ type: 'SKIP_WAITING' })
              }}
            >
              <RefreshCw size={13} /> Aktualisieren
            </button>
          </div>
        )}

        {showReminderBanner && activeReminder && (
          <div className="reminder-top-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <Bell size={15} color="var(--ochre)" />
              <span>
                <strong>{activeReminder.label}</strong> · {openShoppingCount} offen
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => switchMainTab('shopping')}
              >
                Zur Liste
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-icon"
                style={{ width: 30, height: 30, flexShrink: 0 }}
                aria-label="Erinnerung ausblenden"
                onClick={() => {
                  dismissReminderForToday(activeReminder.id)
                  setDismissedReminderId(activeReminder.id)
                }}
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        <div className="app-header-inner">
          <button
            type="button"
            className="brand brand-btn"
            onClick={() => switchMainTab('shopping')}
            aria-label="Speisekorb Einkaufsliste"
          >
            <img src="./icon-192.png" alt="" className="brand-logo" />
            <span className="brand-name">Speisekorb</span>
          </button>

          <nav className="desktop-nav" aria-label="Hauptnavigation">
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'shopping' ? 'active' : ''}`}
              onClick={() => switchMainTab('shopping')}
            >
              <ShoppingBasket size={16} />
              Einkaufen
              {openShoppingCount > 0 && (
                <span className="nav-badge-inline">{openShoppingCount}</span>
              )}
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
              onClick={() => switchMainTab('plan')}
            >
              <CalendarDays size={16} />
              Plan
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'dishes' ? 'active' : ''}`}
              onClick={() => switchMainTab('dishes')}
            >
              <UtensilsCrossed size={16} />
              Gerichte
            </button>
            <button
              type="button"
              className={`desktop-nav-btn ${activeTab === 'kitchen' ? 'active' : ''}`}
              onClick={() => switchMainTab('kitchen')}
            >
              <Refrigerator size={16} />
              Küche
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              id="btn-open-profile"
              className={`member-pill ${activeTab === 'household' ? 'active' : ''}`}
              onClick={toggleProfileView}
              title="Profil & Haushalt öffnen"
            >
              <span
                className="member-avatar-sm"
                style={{ background: `${store.currentMember.color}20` }}
              >
                {store.currentMember.avatar}
              </span>
              <span className="member-pill-name">{store.currentMember.name}</span>
              <span
                className={`sync-dot ${!store.isOnline ? 'offline' : store.syncStatus}`}
                title={
                  !store.isOnline || store.syncStatus === 'offline'
                    ? 'Offline — lokal gespeichert'
                    : store.syncStatus === 'synced'
                      ? 'Live synchronisiert'
                      : 'Lokal gespeichert'
                }
              />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="app-main">
        {activeTab === 'dishes' && (
          <Suspense fallback={TAB_FALLBACK}>
            <DishOverview
              recipes={store.liveRecipes}
              plannedMeals={store.livePlannedMeals}
              pantry={store.state.pantry}
              purchaseHistory={store.state.purchaseHistory}
              shoppingItems={store.liveShoppingItems}
              votes={store.state.votes}
              members={store.state.household.members}
              currentMemberId={store.currentMember.id}
              onOpenDetail={(recipe) => {
                const existing = store.livePlannedMeals.find(
                  (m) => m.recipeId === recipe.id && !m.cooked
                )
                setDetailTarget({ recipe, meal: existing })
              }}
              onQuickPlan={(recipe) => setQuickCheckTarget({ recipe })}
              onChangePlannedServings={store.changePlannedServings}
              onRemovePlanned={store.removePlannedMeal}
              onToggleVote={store.toggleVote}
              onToggleFavorite={store.toggleFavorite}
              onOpenNewRecipe={() => setEditorTarget({ open: true, recipe: null, shareDraft: null })}
              onQuickCreateRecipe={store.createQuickDish}
              onOpenInstagramRecipe={() =>
                setEditorTarget({
                  open: true,
                  recipe: null,
                  shareDraft: null,
                  initialTab: 'instagram',
                })
              }
            />
          </Suspense>
        )}

        {activeTab === 'plan' && (
          <Suspense fallback={TAB_FALLBACK}>
            <WeekPlanner
              householdName={store.state.household.name}
              settings={store.state.settings}
              recipes={store.liveRecipes}
              plannedMeals={store.livePlannedMeals}
              votes={store.state.votes}
              weekTemplates={store.liveWeekTemplates}
              onUpdateSettings={store.updateSettings}
              onApplyPeopleToAll={store.applyPeopleToAll}
              onOpenDishDetail={(recipe, meal) => setDetailTarget({ recipe, meal })}
              onOpenCookMode={(recipe, meal) =>
                setDetailTarget({ recipe, meal, initialViewMode: 'cook' })
              }
              onSelectRecipeForCheck={(recipe, dayIndex, slot, weekKey) =>
                setQuickCheckTarget({ recipe, dayIndex, slot, weekKey })
              }
              onQuickPlanNewDish={store.quickPlanNewDish}
              onMoveMeal={store.movePlannedMeal}
              onToggleMealCooked={store.toggleMealCooked}
              onToggleFavorite={store.toggleFavorite}
              onUpdateFamilyNote={store.updateRecipeFamilyNote}
              onChangeMealServings={store.changePlannedServings}
              onRemoveMeal={store.removePlannedMeal}
              onAutoFillWeek={store.autoFillWeek}
              onClearWeek={store.clearWeek}
              onSaveWeekTemplate={store.saveWeekTemplate}
              onLoadWeekTemplate={store.loadWeekTemplate}
              onDeleteWeekTemplate={store.deleteWeekTemplate}
              onNotifyToast={(msg) => store.showToast(msg)}
            />
          </Suspense>
        )}

        {activeTab === 'kitchen' && (
          <Suspense fallback={TAB_FALLBACK}>
            <KitchenHub
              pantry={store.state.pantry}
              recipes={store.liveRecipes}
              openShoppingItems={store.liveShoppingItems}
              purchaseHistory={store.state.purchaseHistory}
              defaultServings={store.state.settings.peopleCount}
              geminiApiKey={store.effectiveGeminiKey}
              onToggleDryStaple={store.toggleDryStaple}
              onToggleFridgeItem={store.toggleFridgeItem}
              onAddPantryItemsBulk={store.addPantryItemsBulk}
              onMarkEmptyAndBuy={store.markEmptyAndBuy}
              onAddMissingToShopping={(names) => store.addShoppingItemsBulk(names, 'recipe')}
              onOpenRecipeDetail={(recipe) => setDetailTarget({ recipe })}
              onOpenCookMode={(recipe) => setDetailTarget({ recipe, initialViewMode: 'cook' })}
              onSaveDynamicRecipe={(recipe) => store.saveRecipe(recipe)}
              onOpenGeminiSetup={openGeminiSetup}
              onNotifyToast={(msg) => store.showToast(msg)}
            />
          </Suspense>
        )}

        {activeTab === 'shopping' && (
          <ShoppingList
            items={store.liveShoppingItems}
            recipes={store.liveRecipes}
            customLists={store.liveCustomLists}
            loyaltyCards={store.liveLoyaltyCards}
            latestPing={store.state.household.latestPing ?? null}
            householdCode={store.state.household.code}
            supermarket={store.state.settings.supermarket}
            customAisleOrder={store.state.settings.customAisleOrder}
            weeklyBasics={store.liveWeeklyBasics}
            basicCollections={store.liveBasicCollections}
            customItems={store.liveCustomItems}
            purchaseHistory={store.state.purchaseHistory}
            spendHistory={store.state.spendHistory}
            budgetEnabled={store.state.settings.budgetEnabled}
            weeklyBudget={store.state.settings.weeklyBudget}
            pantry={store.state.pantry}
            activeShopper={store.state.household.activeShopper}
            currentMemberName={store.currentMember.name}
            geminiApiKey={store.effectiveGeminiKey}
            isOnline={store.isOnline}
            syncStatus={store.syncStatus}
            hasPendingSync={store.hasPendingSync}
            initialVoiceTrigger={initialVoiceTrigger}
            onConsumeVoiceTrigger={() => setInitialVoiceTrigger(null)}
            onRetrySync={store.syncNow}
            onChangeSupermarket={(s) => store.updateSettings({ supermarket: s })}
            onUpdateCustomAisleOrder={(order) =>
              store.updateSettings({ supermarket: 'custom', customAisleOrder: order })
            }
            onUpdateBudget={(patch) => store.updateSettings(patch)}
            onResetTrackerHistory={store.resetTrackerHistory}
            onToggleItem={store.toggleShoppingItem}
            onAddManualItem={store.addShoppingItem}
            onUpdateItem={store.updateShoppingItem}
            onDeleteItem={store.deleteShoppingItem}
            onDeleteCustomItem={store.deleteCustomItem}
            onSaveBasicItem={store.saveBasicBoardItem}
            onDeleteBasicItem={store.deleteBasicBoardItem}
            onAddEntireCollection={store.addEntireCollection}
            onSaveCustomCollection={store.saveCustomCollection}
            onDeleteCollection={store.deleteBasicCollection}
            onCompleteShopping={store.completeShopping}
            onCancelShopping={store.cancelShopping}
            onSaveCustomList={store.saveCustomList}
            onDeleteCustomList={store.deleteCustomList}
            onSaveLoyaltyCard={store.saveLoyaltyCard}
            onDeleteLoyaltyCard={store.deleteLoyaltyCard}
            onSendHouseholdPing={store.sendHouseholdPing}
            onApplyReceiptScan={store.applyReceiptScan}
            onToggleShoppingNow={store.toggleShoppingNow}
            onOpenGeminiSetup={openGeminiSetup}
            onNotifyToast={(msg) => store.showToast(msg)}
          />
        )}

        {activeTab === 'household' && (
          <Suspense fallback={TAB_FALLBACK}>
            <HouseholdHub
              state={store.state}
              currentMemberId={store.currentMember.id}
              geminiApiKey={store.effectiveGeminiKey}
              syncStatus={store.syncStatus}
              syncError={store.syncError}
              theme={store.theme}
              defaultOpenAdmin={openAdminOnHousehold}
              onBack={() => {
                setOpenAdminOnHousehold(false)
                setActiveTab(lastMainTab)
              }}
              onSelectMember={store.selectMember}
              onUpdateHouseholdName={store.updateHouseholdName}
              onUpdateGeminiKey={store.updateHouseholdGeminiKey}
              onAddMember={store.addMember}
              onRenameMember={store.renameMember}
              onRemoveMember={store.removeMember}
              onJoinHouseholdCode={store.joinHouseholdCode}
              onReconnectSync={store.reconnectSync}
              onUpdateReminder={store.updateReminder}
              onAddReminder={store.addReminder}
              onDeleteReminder={store.deleteReminder}
              onRestoreBackup={store.restoreFromBackup}
              onToggleTheme={store.toggleTheme}
              onNotifyToast={(msg) => store.showToast(msg)}
            />
          </Suspense>
        )}
      </main>

      {/* Mobile 4-Tab Bottom Navigation: Einkaufen (Start) -> Plan -> Gerichte -> Küche */}
      <nav className="bottom-nav" aria-label="Mobile Navigation">
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'shopping' ? 'active' : ''}`}
          onClick={() => switchMainTab('shopping')}
        >
          <ShoppingBasket size={20} />
          <span>Einkaufen</span>
          {openShoppingCount > 0 && <span className="nav-badge">{openShoppingCount}</span>}
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'plan' ? 'active' : ''}`}
          onClick={() => switchMainTab('plan')}
        >
          <CalendarDays size={20} />
          <span>Plan</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'dishes' ? 'active' : ''}`}
          onClick={() => switchMainTab('dishes')}
        >
          <UtensilsCrossed size={20} />
          <span>Gerichte</span>
        </button>
        <button
          type="button"
          className={`bottom-nav-btn ${activeTab === 'kitchen' ? 'active' : ''}`}
          onClick={() => switchMainTab('kitchen')}
        >
          <Refrigerator size={20} />
          <span>Küche</span>
        </button>
      </nav>

      {/* 3-Second "Was habe ich schon?" Quick-Check Modal */}
      {quickCheckTarget && (
        <PlanQuickCheckModal
          recipe={quickCheckTarget.recipe}
          defaultServings={store.state.settings.peopleCount}
          defaultDayIndex={
            quickCheckTarget.dayIndex ??
            store.livePlannedMeals.filter((m) => !m.cooked).length %
              Math.max(1, store.state.settings.daysCount)
          }
          defaultWeekKey={quickCheckTarget.weekKey}
          defaultSlot={quickCheckTarget.slot}
          planLayout={store.state.settings.planLayout}
          daysCount={store.state.settings.daysCount}
          mealMode={store.state.settings.mealMode}
          pantry={store.state.pantry}
          openShoppingItems={store.liveShoppingItems}
          onClose={() => setQuickCheckTarget(null)}
          onConfirm={(payload) => store.savePlanFromDetail(payload)}
        />
      )}

      {/* Dish Detail & Cooking Mode Modal */}
      {detailTarget && (
        <Suspense fallback={null}>
          <DishDetailSheet
            recipe={
              store.liveRecipes.find((r) => r.id === detailTarget.recipe.id) ?? detailTarget.recipe
            }
            existingPlan={detailTarget.meal}
            initialViewMode={detailTarget.initialViewMode}
            defaultServings={store.state.settings.peopleCount}
            daysCount={store.state.settings.daysCount}
            planLayout={store.state.settings.planLayout}
            mealMode={store.state.settings.mealMode}
            pantry={store.state.pantry}
            openShoppingItems={store.liveShoppingItems}
            onClose={() => setDetailTarget(null)}
            onSavePlan={(payload) => {
              if (!store.liveRecipes.some((r) => r.id === detailTarget.recipe.id)) {
                store.saveRecipe(detailTarget.recipe, { silent: true })
              }
              store.savePlanFromDetail(payload)
            }}
            onRemovePlan={store.removePlannedMeal}
            onToggleMealCooked={store.toggleMealCooked}
            onMarkRecipeCooked={store.markRecipeCooked}
            onToggleDryStaple={store.toggleDryStaple}
            onToggleFavorite={(recipeId) => {
              if (!store.liveRecipes.some((r) => r.id === recipeId)) {
                store.saveRecipe({ ...detailTarget.recipe, favorite: true }, { silent: true })
                return
              }
              store.toggleFavorite(recipeId)
            }}
            onUpdateFamilyNote={store.updateRecipeFamilyNote}
            onEditRecipe={(r) => {
              setDetailTarget(null)
              setEditorTarget({ open: true, recipe: r, shareDraft: null })
            }}
            onDeleteRecipe={(id) => {
              store.deleteRecipe(id)
              setDetailTarget(null)
            }}
          />
        </Suspense>
      )}

      {/* Custom Recipe & Import Modal */}
      {editorTarget.open && (
        <Suspense fallback={null}>
          <RecipeEditorModal
            initialRecipe={editorTarget.recipe}
            initialShareDraft={editorTarget.shareDraft}
            initialTab={editorTarget.initialTab}
            householdCode={store.state.household.code}
            geminiApiKey={store.effectiveGeminiKey}
            onOpenGeminiSetup={() => {
              setEditorTarget({ open: false, recipe: null, shareDraft: null })
              openGeminiSetup()
            }}
            onClose={() => setEditorTarget({ open: false, recipe: null, shareDraft: null })}
            onSave={store.saveRecipe}
          />
        </Suspense>
      )}

      {/* Soft Apple-Style Frosted Floating Toast */}
      {store.toast && (
        <div className="toast" role="status" aria-live="polite">
          <span className="toast-dot" aria-hidden="true" />
          <span className="toast-text">{store.toast.message}</span>
          {store.toast.canUndo && (
            <button type="button" className="toast-undo" onClick={store.handleUndo}>
              Rückgängig
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default App

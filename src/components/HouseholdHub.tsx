import { useMemo, useState } from 'react'
import {
  Bell,
  CalendarPlus,
  Check,
  Cloud,
  Copy,
  Moon,
  Plus,
  RefreshCw,
  Share2,
  Smartphone,
  Sun,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react'
import { DEFAULT_PANTRY_STAPLES, WEEKDAYS_SHORT } from '../data/catalog'
import type {
  AppState,
  HouseholdMember,
  ReminderSetting,
} from '../types'
import { formatEuro, normalizeKey } from '../utils/ingredients'
import {
  downloadReminderIcs,
  notificationsSupported,
  requestNotificationPermission,
  sendLocalNotification,
  shareTextOrCopy,
} from '../utils/notifications'
import {
  buildInviteLink,
  clearLocalSupabaseConfig,
  getSupabaseConfig,
  saveLocalSupabaseConfig,
  type SyncStatus,
} from '../utils/sync'
import { computeConsumptionInsights, formatPerWeek } from '../utils/tracker'

interface HouseholdHubProps {
  state: AppState
  currentMemberId: string
  syncStatus: SyncStatus
  syncError: string | null
  theme: 'light' | 'dark'
  onSelectMember: (memberId: string) => void
  onUpdateHouseholdName: (name: string) => void
  onAddMember: (name: string, avatar: string) => void
  onRenameMember: (memberId: string, name: string) => void
  onRemoveMember: (memberId: string) => void
  onJoinHouseholdCode: (code: string) => void
  onReconnectSync: () => void
  onToggleReminder: (id: string) => void
  onUpdateReminder: (id: string, patch: Partial<ReminderSetting>) => void
  onAddReminder: (reminder: ReminderSetting) => void
  onDeleteReminder: (id: string) => void
  onTogglePantry: (name: string) => void
  onResetTrackerHistory: (loadDemo: boolean) => void
  onToggleTheme: () => void
  onNotifyToast: (msg: string) => void
}

const AVATARS = ['🧑‍🍳', '🥗', '🍝', '🥑', '🍕', '🍓', '🥐', '🍋']

export function HouseholdHub({
  state,
  currentMemberId,
  syncStatus,
  syncError,
  theme,
  onSelectMember,
  onUpdateHouseholdName,
  onAddMember,
  onRenameMember,
  onRemoveMember,
  onJoinHouseholdCode,
  onReconnectSync,
  onToggleReminder,
  onUpdateReminder,
  onAddReminder,
  onDeleteReminder,
  onTogglePantry,
  onResetTrackerHistory,
  onToggleTheme,
  onNotifyToast,
}: HouseholdHubProps) {
  const existingCfg = getSupabaseConfig()
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberAvatar, setNewMemberAvatar] = useState(AVATARS[0])
  const [editingMember, setEditingMember] = useState<HouseholdMember | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [showCloudSetup, setShowCloudSetup] = useState(false)
  const [sbUrl, setSbUrl] = useState(existingCfg?.url ?? '')
  const [sbKey, setSbKey] = useState(existingCfg?.anonKey ?? '')
  const [newPantryItem, setNewPantryItem] = useState('')
  const [notifPerm, setNotifPerm] = useState<string>(
    notificationsSupported() ? Notification.permission : 'unsupported'
  )

  const insights = useMemo(
    () => computeConsumptionInsights(state.purchaseHistory).slice(0, 8),
    [state.purchaseHistory]
  )

  const pantrySet = useMemo(() => new Set(state.pantryKeys), [state.pantryKeys])

  const recentSpendTotal = useMemo(
    () => state.spendHistory.slice(0, 4).reduce((s, r) => s + r.amount, 0),
    [state.spendHistory]
  )

  const handleShareInvite = async () => {
    const link = buildInviteLink(state.household.code, existingCfg?.source === 'local')
    const result = await shareTextOrCopy(
      `Einladung zu ${state.household.name} in Speisekorb`,
      `Tritt unserem gemeinsamen Speisekorb-Haushalt bei (Code: ${state.household.code}):`,
      link
    )
    onNotifyToast(
      result === 'shared' ? 'Einladungslink geteilt!' : 'Einladungslink kopiert!'
    )
  }

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(state.household.code)
    onNotifyToast(`Code ${state.household.code} kopiert!`)
  }

  const handleSaveCloud = () => {
    if (!sbUrl.trim() || !sbKey.trim()) return
    saveLocalSupabaseConfig(sbUrl, sbKey)
    onReconnectSync()
    onNotifyToast('Cloud-Sync gespeichert & wird verbunden…')
    setShowCloudSetup(false)
  }

  const handleEnableNotifications = async () => {
    const perm = await requestNotificationPermission()
    setNotifPerm(perm)
    if (perm === 'granted') {
      sendLocalNotification(
        'Speisekorb Reminder aktiv',
        'Du wirst pünktlich an deine Einkaufszeiten erinnert.'
      )
      onNotifyToast('Benachrichtigungen aktiviert!')
    } else {
      onNotifyToast('Bitte Benachrichtigungen im Browser erlauben.')
    }
  }

  const handleAddNewReminder = () => {
    onAddReminder({
      id: `rem-${Date.now()}`,
      label: 'Kurz einkaufen prüfen',
      days: [1, 3, 5],
      time: '18:00',
      enabled: true,
      hint: 'Checke kurz die gemeinsame Einkaufsliste.',
    })
  }

  return (
    <section aria-labelledby="household-heading">
      <div className="page-head">
        <div>
          <h1 id="household-heading" className="page-title">
            Haushalt &amp; Einstellungen
          </h1>
          <p className="page-subtitle">
            Gemeinsam synchron bleiben, Reminder planen und den Verbrauch im Blick behalten.
          </p>
        </div>

        <button
          type="button"
          id="btn-theme-toggle"
          className="btn btn-secondary btn-sm"
          onClick={onToggleTheme}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          {theme === 'light' ? 'Dunkelmodus' : 'Hellmodus'}
        </button>
      </div>

      <div className="hub-grid">
        {/* Card 1: Household & Members */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={18} color="var(--terracotta)" />
              Mitglieder &amp; Profil
            </h2>
            <span className="section-count">{state.household.members.length} Personen</span>
          </div>

          <label className="form-field">
            <span className="form-label">Name des Haushalts</span>
            <input
              type="text"
              className="text-input"
              value={state.household.name}
              onChange={(e) => onUpdateHouseholdName(e.target.value)}
            />
          </label>

          <div>
            <span className="form-label" style={{ display: 'block', marginBottom: 8 }}>
              Wer nutzt dieses Handy? (Antippen zum Wechseln)
            </span>
            <div className="member-cards">
              {state.household.members.map((m) => (
                <div key={m.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <button
                    type="button"
                    className={`member-card ${m.id === currentMemberId ? 'active' : ''}`}
                    onClick={() => onSelectMember(m.id)}
                  >
                    <span>{m.avatar}</span>
                    <span>{m.name}</span>
                    {m.id === currentMemberId && <Check size={14} color="var(--terracotta)" />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: '4px 6px', fontSize: '0.72rem' }}
                    onClick={() => setEditingMember(m)}
                    aria-label={`${m.name} umbenennen`}
                  >
                    ✎
                  </button>
                </div>
              ))}
            </div>
          </div>

          {editingMember && (
            <div
              style={{
                display: 'flex',
                gap: 6,
                alignItems: 'center',
                padding: 10,
                background: 'var(--bg-subtle)',
                borderRadius: 'var(--radius-sm)',
              }}
            >
              <input
                type="text"
                className="text-input"
                style={{ padding: '7px 10px' }}
                value={editingMember.name}
                onChange={(e) => setEditingMember({ ...editingMember, name: e.target.value })}
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  if (editingMember.name.trim()) {
                    onRenameMember(editingMember.id, editingMember.name.trim())
                  }
                  setEditingMember(null)
                }}
              >
                OK
              </button>
              {state.household.members.length > 1 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  style={{ color: 'var(--terracotta)' }}
                  onClick={() => {
                    onRemoveMember(editingMember.id)
                    setEditingMember(null)
                  }}
                  aria-label="Entfernen"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <select
              className="select-input"
              style={{ width: 62, padding: '9px 6px' }}
              value={newMemberAvatar}
              onChange={(e) => setNewMemberAvatar(e.target.value)}
              aria-label="Avatar"
            >
              {AVATARS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="text-input"
              style={{ padding: '9px 12px' }}
              placeholder="Weitere Person hinzufügen…"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={!newMemberName.trim()}
              onClick={() => {
                onAddMember(newMemberName.trim(), newMemberAvatar)
                setNewMemberName('')
              }}
            >
              <UserPlus size={15} />
            </button>
          </div>
        </div>

        {/* Card 2: Multi-Phone Real-Time Sync */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={18} color="var(--sage)" />
              Echtzeit-Sync (0 €)
            </h2>
            <span className="sync-pill">
              <span className={`sync-dot ${syncStatus}`} />
              {syncStatus === 'synced'
                ? 'Live verbunden'
                : syncStatus === 'connecting'
                  ? 'Verbindet…'
                  : syncStatus === 'error'
                    ? 'Fehler'
                    : 'Lokal aktiv'}
            </span>
          </div>

          <p className="muted-note">
            Teile einfach den Einladungslink mit weiteren Geräten — kein Account-Stress, kein Datei-Upload.
          </p>

          <div className="code-box">
            <div>
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
                HAUSHALTS-CODE
              </div>
              <div className="code-value">{state.household.code}</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-secondary btn-icon" onClick={handleCopyCode} aria-label="Code kopieren">
                <Copy size={16} />
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleShareInvite}>
                <Share2 size={15} />
                Einladen
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="text-input"
              style={{ padding: '9px 12px', textTransform: 'uppercase' }}
              placeholder="Anderem Code beitreten (z. B. KORB-482)"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={joinCode.trim().length < 4}
              onClick={() => {
                onJoinHouseholdCode(joinCode.trim().toUpperCase())
                setJoinCode('')
              }}
            >
              Beitreten
            </button>
          </div>

          {syncError && (
            <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--terracotta)' }}>
              Hinweis: {syncError}
            </p>
          )}

          <div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ paddingLeft: 0 }}
              onClick={() => setShowCloudSetup((v) => !v)}
            >
              {showCloudSetup ? '▾ Cloud-Einrichtung ausblenden' : '▸ Kostenlosen Supabase-Sync einrichten / prüfen'}
            </button>

            {showCloudSetup && (
              <div
                style={{
                  marginTop: 10,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <p className="muted-note">
                  {existingCfg?.source === 'env'
                    ? 'Dieser Build ist bereits fest mit Supabase verbunden — alle Geräte synchronisieren automatisch.'
                    : 'Einmalig kostenlos auf supabase.com ein Projekt erstellen, supabase/schema.sql ausführen und hier Project URL & Anon Key eintragen.'}
                </p>
                {existingCfg?.source !== 'env' && (
                  <>
                    <input
                      type="url"
                      className="text-input"
                      placeholder="https://xyz.supabase.co"
                      value={sbUrl}
                      onChange={(e) => setSbUrl(e.target.value)}
                    />
                    <input
                      type="text"
                      className="text-input"
                      placeholder="Supabase Anon Public Key"
                      value={sbKey}
                      onChange={(e) => setSbKey(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn btn-sage btn-sm" onClick={handleSaveCloud}>
                        Verbinden
                      </button>
                      {existingCfg && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            clearLocalSupabaseConfig()
                            setSbUrl('')
                            setSbKey('')
                            onReconnectSync()
                            onNotifyToast('Cloud-Sync getrennt — läuft lokal.')
                          }}
                        >
                          Trennen
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Card 3: Shopping Reminders */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bell size={18} color="var(--ochre)" />
              Einkaufs-Reminder
            </h2>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddNewReminder}>
              <Plus size={14} /> Neu
            </button>
          </div>

          <p className="muted-note">
            Erinnert dich z. B. abends auf dem Heimweg daran, kurz die Einkaufsliste zu prüfen.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {state.reminders.map((rem) => (
              <div
                key={rem.id}
                style={{
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <input
                    type="text"
                    className="text-input"
                    style={{ padding: '6px 10px', fontWeight: 600 }}
                    value={rem.label}
                    onChange={(e) => onUpdateReminder(rem.id, { label: e.target.value })}
                  />
                  <input
                    type="time"
                    className="text-input"
                    style={{ width: 100, padding: '6px 8px' }}
                    value={rem.time}
                    onChange={(e) => onUpdateReminder(rem.id, { time: e.target.value })}
                  />
                  <input
                    type="checkbox"
                    checked={rem.enabled}
                    onChange={() => onToggleReminder(rem.id)}
                    style={{ width: 18, height: 18, accentColor: 'var(--terracotta)' }}
                    aria-label="Reminder aktivieren"
                  />
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                      const active = rem.days.includes(d)
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? rem.days.filter((x) => x !== d)
                              : [...rem.days, d]
                            onUpdateReminder(rem.id, { days: next })
                          }}
                          style={{
                            width: 30,
                            height: 28,
                            borderRadius: 8,
                            border: 'none',
                            fontSize: '0.73rem',
                            fontWeight: 700,
                            background: active ? 'var(--ink-primary)' : 'var(--bg-surface)',
                            color: active ? 'var(--bg-canvas)' : 'var(--ink-muted)',
                          }}
                        >
                          {WEEKDAYS_SHORT[d]}
                        </button>
                      )
                    })}
                  </div>

                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ padding: '5px 9px', fontSize: '0.74rem' }}
                      onClick={() => {
                        downloadReminderIcs(rem)
                        onNotifyToast('Kalender-Reminder (.ics) heruntergeladen!')
                      }}
                    >
                      <CalendarPlus size={13} /> Kalender
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      style={{ width: 30, height: 30 }}
                      onClick={() => onDeleteReminder(rem.id)}
                      aria-label="Reminder löschen"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleEnableNotifications}
            >
              <Bell size={14} />
              {notifPerm === 'granted' ? 'Test-Benachrichtigung senden' : 'Push-Reminder aktivieren'}
            </button>
          </div>
        </div>

        {/* Card 4: Consumption Tracker & Stats */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <TrendingUp size={18} color="var(--terracotta)" />
              Verbrauchs-Tracker
            </h2>
            <span className="section-count">{state.purchaseHistory.length} Käufe</span>
          </div>

          <p className="muted-note">
            Lernt mit jedem abgeschlossenen Einkauf euren Durchschnitt und schlägt leere Basics automatisch auf der Einkaufsliste vor.
          </p>

          {insights.length === 0 ? (
            <p className="muted-note">
              Noch keine Auswertung — schließe einfach 2–3 Einkäufe ab oder lade kurz Beispieldaten zum Testen.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              {insights.map((ins) => (
                <div
                  key={ins.normalizedKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-subtle)',
                    fontSize: '0.85rem',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                    <span>{ins.icon}</span>
                    <span>{ins.itemName}</span>
                  </span>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: ins.status === 'overdue' ? 'var(--terracotta)' : 'var(--ink-secondary)' }}>
                    Ø {formatPerWeek(ins.perWeek)} · vor {Math.round(ins.daysSinceLast)} T.
                  </span>
                </div>
              ))}
            </div>
          )}

          {state.spendHistory.length > 0 && (
            <div className="muted-note">
              Letzte {Math.min(4, state.spendHistory.length)} Einkäufe gesamt:{' '}
              <strong>{formatEuro(recentSpendTotal)}</strong>
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onResetTrackerHistory(false)}
            >
              <Trash2 size={14} /> Verlauf leeren
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onResetTrackerHistory(true)}
            >
              <RefreshCw size={14} /> Beispieldaten laden
            </button>
          </div>
        </div>

        {/* Card 5: Pantry Management */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem' }}>🏠 Dauer-Vorrat in der Küche</h2>
          <p className="muted-note">
            Grüne Artikel sind als vorhanden markiert und werden beim Planen nicht auf die Einkaufsliste gesetzt.
          </p>
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault()
              if (!newPantryItem.trim()) return
              onTogglePantry(newPantryItem.trim())
              setNewPantryItem('')
            }}
          >
            <input
              type="text"
              className="text-input"
              style={{ padding: '8px 12px' }}
              placeholder="Vorrat ergänzen (z. B. Balsamico)…"
              value={newPantryItem}
              onChange={(e) => setNewPantryItem(e.target.value)}
            />
            <button type="submit" className="btn btn-secondary btn-sm">
              <Plus size={15} />
            </button>
          </form>
          <div className="pantry-grid">
            {DEFAULT_PANTRY_STAPLES.map((st) => {
              const active = pantrySet.has(normalizeKey(st.name))
              return (
                <button
                  key={st.name}
                  type="button"
                  className={`pantry-chip ${active ? 'in-stock' : ''}`}
                  onClick={() => onTogglePantry(st.name)}
                >
                  <span>{st.icon}</span>
                  <span>{st.name}</span>
                  {active && <Check size={13} />}
                </button>
              )
            })}
          </div>
        </div>

        {/* Card 6: Install as App on Smartphone */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={18} color="var(--sage)" />
            Als App aufs Handy holen (0 €)
          </h2>
          <p className="muted-note">
            Speisekorb funktioniert wie eine echte App — ganz ohne App Store und komplett kostenlos:
          </p>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: '0.84rem',
              color: 'var(--ink-secondary)',
            }}
          >
            <div style={{ padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <strong>iPhone (Safari):</strong> Unten auf <em>Teilen</em> tippen → <em>„Zum Home-Bildschirm“</em> wählen → fertig!
            </div>
            <div style={{ padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <strong>Android (Chrome):</strong> Oben rechts auf die <em>3 Punkte</em> → <em>„App installieren“</em> bzw. <em>„Zum Startbildschirm“</em>.
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

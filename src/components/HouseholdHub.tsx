import { useMemo, useState } from 'react'
import {
  Bell,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Moon,
  Plus,
  RefreshCw,
  Settings2,
  Share2,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  UserPlus,
  Users,
} from 'lucide-react'
import { WEEKDAYS_SHORT } from '../data/catalog'
import type { AppState, HouseholdMember, ReminderSetting } from '../types'
import { formatEuro } from '../utils/ingredients'
import { downloadReminderIcs, shareTextOrCopy } from '../utils/notifications'
import {
  buildInviteLink,
  clearLocalSupabaseConfig,
  getSupabaseConfig,
  loadGeminiApiKey,
  saveGeminiApiKey,
  saveLocalSupabaseConfig,
  type SyncStatus,
} from '../utils/sync'
import { computeConsumptionInsights, formatPerWeek } from '../utils/tracker'
import { ItemIcon } from './ItemIcon'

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
  onUpdateReminder: (id: string, patch: Partial<ReminderSetting>) => void
  onAddReminder: (reminder: ReminderSetting) => void
  onDeleteReminder: (id: string) => void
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
  onUpdateReminder,
  onAddReminder,
  onDeleteReminder,
  onResetTrackerHistory,
  onToggleTheme,
  onNotifyToast,
}: HouseholdHubProps) {
  const existingCfg = getSupabaseConfig()
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberAvatar, setNewMemberAvatar] = useState(AVATARS[0])
  const [editingMember, setEditingMember] = useState<HouseholdMember | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [adminOpen, setAdminOpen] = useState(false)
  const [sbUrl, setSbUrl] = useState(existingCfg?.url ?? '')
  const [sbKey, setSbKey] = useState(existingCfg?.anonKey ?? '')
  const [geminiKey, setGeminiKey] = useState(() => loadGeminiApiKey())

  const stapleInsights = useMemo(
    () => computeConsumptionInsights(state.purchaseHistory, { onlyStaples: true }).slice(0, 8),
    [state.purchaseHistory]
  )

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
    onNotifyToast(result === 'shared' ? 'Einladungslink geteilt!' : 'Einladungslink kopiert!')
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
  }

  const handleSaveGemini = () => {
    saveGeminiApiKey(geminiKey)
    onNotifyToast(
      geminiKey.trim()
        ? 'KI-Fotoerkennung für Kühlschrank-Fotos aktiviert!'
        : 'KI-Key entfernt (Foto-Ansicht bleibt aktiv).'
    )
  }

  return (
    <section aria-labelledby="household-heading">
      <div className="page-head">
        <div>
          <h1 id="household-heading" className="page-title">
            Haushalt
          </h1>
          <p className="page-subtitle">
            Profil wählen, Geräte verbinden und euren Alltagsverbrauch ansehen.
          </p>
        </div>

        <button
          type="button"
          id="btn-theme-toggle"
          className="btn btn-secondary btn-sm"
          onClick={onToggleTheme}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          {theme === 'light' ? 'Dunkel' : 'Hell'}
        </button>
      </div>

      {/* Clean Family-Friendly Top Grid */}
      <div className="hub-grid" style={{ marginBottom: 18 }}>
        {/* Card 1: Profile & Members */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={18} color="var(--terracotta)" />
              Wer bist du?
            </h2>
            <span className="section-count">{state.household.members.length} Mitglieder</span>
          </div>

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
                  aria-label={`${m.name} bearbeiten`}
                >
                  ✎
                </button>
              </div>
            ))}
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
              placeholder="Name hinzufügen…"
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

        {/* Card 2: Invite & Connect Phones */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Cloud size={18} color="var(--sage)" />
              Handys verbinden
            </h2>
            <span className="sync-pill">
              <span className={`sync-dot ${syncStatus}`} />
              {syncStatus === 'synced'
                ? 'Live synchron'
                : syncStatus === 'connecting'
                  ? 'Verbindet…'
                  : 'Lokal'}
            </span>
          </div>

          <div className="code-box">
            <div>
              <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
                HAUSHALTS-CODE
              </div>
              <div className="code-value">{state.household.code}</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-secondary btn-icon" onClick={handleCopyCode} aria-label="Kopieren">
                <Copy size={16} />
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={handleShareInvite}>
                <Share2 size={15} /> Einladen
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              className="text-input"
              style={{ padding: '9px 12px', textTransform: 'uppercase' }}
              placeholder="Code eines Haushalts eingeben…"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={joinCode.trim().length < 8}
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
              {syncError}
            </p>
          )}
        </div>

        {/* Card 3: Isolated Everyday Consumption Analytics */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <TrendingUp size={18} color="var(--terracotta)" />
              Alltags-Verbrauch (ohne Rezepte)
            </h2>
            <span className="section-count">{state.purchaseHistory.length} Einträge</span>
          </div>

          <p className="muted-note">
            Analysiert isoliert eure wöchentlichen Basics (Frühstück, Abendbrot, Haushalt) und schlägt Artikel rechtzeitig vor.
          </p>

          {stapleInsights.length === 0 ? (
            <div
              style={{
                padding: 12,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
                fontSize: '0.84rem',
                color: 'var(--ink-secondary)',
              }}
            >
              Startet sauber ohne Testdaten — schließe einfach 2–3 Einkäufe ab, dann siehst du hier z. B. <em>Frischkäse: Ø 1,5× / Woche</em>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {stapleInsights.map((ins) => (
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
                    <ItemIcon name={ins.itemName} fallback={ins.icon} size={22} />
                    <span>{ins.itemName}</span>
                  </span>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      fontWeight: 700,
                      color: ins.status === 'overdue' ? 'var(--terracotta)' : 'var(--ink-secondary)',
                    }}
                  >
                    Ø {formatPerWeek(ins.perWeek)} · vor {Math.round(ins.daysSinceLast)} T.
                  </span>
                </div>
              ))}
            </div>
          )}

          {state.spendHistory.length > 0 && (
            <p className="muted-note">
              Letzte {Math.min(4, state.spendHistory.length)} Einkäufe: <strong>{formatEuro(recentSpendTotal)}</strong>
            </p>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onResetTrackerHistory(true)}
            >
              <RefreshCw size={14} /> Beispiel-Analyse testen
            </button>
            {state.purchaseHistory.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onResetTrackerHistory(false)}
              >
                <Trash2 size={14} /> Zurücksetzen
              </button>
            )}
          </div>
        </div>

        {/* Card 4: Install as App */}
        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={18} color="var(--sage)" />
            Auf den Home-Bildschirm (0 €)
          </h2>
          <p className="muted-note">
            So fühlt sich Speisekorb auf jedem Handy wie eine normale App an — ohne App Store:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            <div style={{ padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <strong>iPhone (Safari):</strong> Unten auf <em>Teilen</em> → <em>„Zum Home-Bildschirm“</em>.
            </div>
            <div style={{ padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)' }}>
              <strong>Android (Chrome):</strong> Oben auf die <em>3 Punkte</em> → <em>„App installieren“</em>.
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Admin & Setup Section (hidden from casual family users!) */}
      <div className="surface-card">
        <button
          type="button"
          id="btn-toggle-admin-setup"
          style={{
            width: '100%',
            border: 'none',
            background: 'transparent',
            padding: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontWeight: 700,
            fontSize: '0.96rem',
          }}
          onClick={() => setAdminOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Settings2 size={18} color="var(--ink-secondary)" />
            Einrichtung &amp; Admin (Cloud-Sync, Reminder, KI-Foto)
          </span>
          {adminOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {adminOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 18 }}>
            {/* Household Name */}
            <label className="form-field">
              <span className="form-label">Haushaltsname</span>
              <input
                type="text"
                className="text-input"
                value={state.household.name}
                onChange={(e) => onUpdateHouseholdName(e.target.value)}
              />
            </label>

            {/* Supabase 0 EUR Sync */}
            <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: '0.9rem' }}>☁️ Kostenloser Echtzeit-Sync (Supabase Free Tier)</strong>
              <p className="muted-note">
                {existingCfg?.source === 'env'
                  ? 'Bereits fest über die App-Konfiguration verbunden — alle Geräte synchronisieren konfliktfrei.'
                  : 'Einmalig kostenloses Supabase-Projekt anlegen, supabase/schema.sql ausführen und URL + Anon Key eintragen. Über den Einladungslink erhalten die anderen Geräte alles automatisch.'}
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
                          onNotifyToast('Cloud-Sync getrennt')
                        }}
                      >
                        Trennen
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Optional Gemini Vision Key for Fridge Photos */}
            <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Sparkles size={15} color="var(--sage)" />
                Optional: KI-Fotoerkennung für Kühlschrank-Fotos (0 €)
              </strong>
              <p className="muted-note">
                Optionaler kostenloser Google AI Studio API-Key (bleibt lokal auf diesem Gerät). Damit erkennt der Tab <em>Küche</em> Obst, Gemüse &amp; Milchprodukte automatisch auf deinen Kühlschrank-Fotos.
              </p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  className="text-input"
                  placeholder="Gemini API-Key (optional)"
                  value={geminiKey}
                  onChange={(e) => setGeminiKey(e.target.value)}
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSaveGemini}>
                  Speichern
                </button>
              </div>
            </div>

            {/* Honest Reminders: .ics Calendar Export + iOS Shortcut / Android Routine Tip */}
            <div style={{ padding: 14, borderRadius: 'var(--radius-sm)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Bell size={15} color="var(--ochre)" />
                  Zuverlässige Einkaufs-Reminder (Kalender &amp; Automation)
                </strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    onAddReminder({
                      id: `rem-${Date.now()}`,
                      label: 'Kurz einkaufen prüfen',
                      days: [1, 3, 5],
                      time: '18:00',
                      enabled: true,
                    })
                  }
                >
                  <Plus size={14} /> Neu
                </button>
              </div>
              <p className="muted-note">
                Da Browser-Apps im Sperrbildschirm keine lokalen Timer feuern, nutze für 100 % zuverlässige Erinnerungen den 1-Klick-Kalenderexport (<code>.ics</code>) — oder richte auf dem Handy eine Orts-Automation (iOS <em>Kurzbefehle</em> / Android <em>Modi &amp; Routinen</em> → „Beim Verlassen eines Orts: Speisekorb öffnen“) ein.
              </p>

              {state.reminders.map((rem) => (
                <div
                  key={rem.id}
                  style={{
                    padding: 10,
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-surface)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="text"
                      className="text-input"
                      style={{ padding: '6px 10px' }}
                      value={rem.label}
                      onChange={(e) => onUpdateReminder(rem.id, { label: e.target.value })}
                    />
                    <input
                      type="time"
                      className="text-input"
                      style={{ width: 96, padding: '6px 8px' }}
                      value={rem.time}
                      onChange={(e) => onUpdateReminder(rem.id, { time: e.target.value })}
                    />
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      onClick={() => onDeleteReminder(rem.id)}
                      aria-label="Löschen"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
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
                              width: 28,
                              height: 26,
                              borderRadius: 7,
                              border: 'none',
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              background: active ? 'var(--ink-primary)' : 'var(--bg-subtle)',
                              color: active ? 'var(--bg-canvas)' : 'var(--ink-muted)',
                            }}
                          >
                            {WEEKDAYS_SHORT[d]}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        downloadReminderIcs(rem)
                        onNotifyToast('Kalender-Reminder (.ics) geladen!')
                      }}
                    >
                      <CalendarPlus size={14} /> In Kalender eintragen
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

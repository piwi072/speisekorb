import { useMemo, useRef, useState } from 'react'
import {
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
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
  Upload,
  UserPlus,
  Users,
} from 'lucide-react'
import { WEEKDAYS_SHORT } from '../data/catalog'
import type { AppState, HouseholdMember, ReminderSetting } from '../types'
import { downloadBackupFile } from '../utils/exportShare'
import { testGeminiApiKey } from '../utils/gemini'
import { createId } from '../utils/id'
import { formatEuro } from '../utils/ingredients'
import { shareTextOrCopy } from '../utils/notifications'
import {
  buildInviteLink,
  clearLocalSupabaseConfig,
  getSupabaseConfig,
  saveLocalSupabaseConfig,
  type SyncStatus,
} from '../utils/sync'
import { computeConsumptionInsights, formatPerWeek } from '../utils/tracker'
import { ItemIcon } from './ItemIcon'

interface HouseholdHubProps {
  state: AppState
  currentMemberId: string
  geminiApiKey: string
  syncStatus: SyncStatus
  syncError: string | null
  theme: 'light' | 'dark'
  onSelectMember: (memberId: string) => void
  onUpdateHouseholdName: (name: string) => void
  onUpdateGeminiKey: (key: string) => void
  onAddMember: (name: string, avatar: string) => void
  onRenameMember: (memberId: string, name: string) => void
  onRemoveMember: (memberId: string) => void
  onJoinHouseholdCode: (code: string) => void
  onReconnectSync: () => void
  onUpdateReminder: (id: string, patch: Partial<ReminderSetting>) => void
  onAddReminder: (reminder: ReminderSetting) => void
  onDeleteReminder: (id: string) => void
  onResetTrackerHistory: (loadDemo: boolean) => void
  onRestoreBackup: (jsonText: string) => void
  onToggleTheme: () => void
  onNotifyToast: (msg: string) => void
}

const AVATARS = ['🧑‍🍳', '🥗', '🍝', '🥑', '🍕', '🍓', '🥐', '🍋']

export function HouseholdHub({
  state,
  currentMemberId,
  geminiApiKey,
  syncStatus,
  syncError,
  theme,
  onSelectMember,
  onUpdateHouseholdName,
  onUpdateGeminiKey,
  onAddMember,
  onRenameMember,
  onRemoveMember,
  onJoinHouseholdCode,
  onReconnectSync,
  onUpdateReminder,
  onAddReminder,
  onDeleteReminder,
  onResetTrackerHistory,
  onRestoreBackup,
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
  const [geminiKeyDraft, setGeminiKeyDraft] = useState<string | null>(null)
  const geminiKey = geminiKeyDraft ?? geminiApiKey
  const [geminiTesting, setGeminiTesting] = useState(false)
  const [geminiTestStatus, setGeminiTestStatus] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const backupFileRef = useRef<HTMLInputElement | null>(null)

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
    onUpdateGeminiKey(geminiKey)
    setGeminiKeyDraft(null)
    setGeminiTestStatus(null)
    onNotifyToast(
      geminiKey.trim()
        ? 'Gemini KI für alle Handys im Haushalt aktiviert!'
        : 'KI-Key aus dem Haushalt entfernt.'
    )
  }

  const handleTestGemini = async () => {
    if (!geminiKey.trim()) return
    onUpdateGeminiKey(geminiKey)
    setGeminiKeyDraft(null)
    setGeminiTesting(true)
    setGeminiTestStatus(null)
    try {
      const res = await testGeminiApiKey(geminiKey)
      setGeminiTestStatus({
        ok: true,
        message: `✓ Verbunden (${res.model}) — automatisch für alle Handys im Haushalt aktiv!`,
      })
      onNotifyToast('Gemini KI getestet & für den gesamten Haushalt geteilt!')
    } catch (err) {
      setGeminiTestStatus({
        ok: false,
        message: err instanceof Error ? err.message : 'Verbindung fehlgeschlagen.',
      })
    } finally {
      setGeminiTesting(false)
    }
  }

  const handleBackupImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      onRestoreBackup(text)
    } catch (err) {
      onNotifyToast(err instanceof Error ? err.message : 'Backup konnte nicht gelesen werden.')
    }
    e.target.value = ''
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

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="tier-tag">v2.6</span>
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
      </div>

      <div className="hub-grid" style={{ marginBottom: 18 }}>
        {/* Card 1: Profile & Members */}
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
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
            <div className="inline-edit-bar">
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
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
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
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
              <TrendingUp size={18} color="var(--terracotta)" />
              Alltags-Verbrauch (ohne Rezepte)
            </h2>
            <span className="section-count">{state.purchaseHistory.length} Einträge</span>
          </div>

          <p className="muted-note">
            Analysiert isoliert eure wöchentlichen Basics (Frühstück, Abendbrot, Haushalt) und schlägt Artikel rechtzeitig vor.
          </p>

          {stapleInsights.length === 0 ? (
            <div className="subtle-info-box">
              Startet sauber ohne Testdaten — schließe einfach 2–3 Einkäufe ab, dann siehst du hier z. B. <em>Frischkäse: Ø 1,5× / Woche</em>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {stapleInsights.map((ins) => (
                <div key={ins.normalizedKey} className="insight-row">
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
              Letzte {Math.min(4, state.spendHistory.length)} Einkäufe:{' '}
              <strong>{formatEuro(recentSpendTotal)}</strong>
            </p>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {state.purchaseHistory.length === 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onResetTrackerHistory(true)}
              >
                <RefreshCw size={14} /> Beispiel-Vorschau ansehen
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onResetTrackerHistory(false)}
              >
                <Trash2 size={14} /> Verlauf zurücksetzen
              </button>
            )}
          </div>
        </div>

        {/* Card 4: Install as App + 1-Click Backup */}
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
              <Smartphone size={18} color="var(--sage)" />
              Als App &amp; Datensicherung
            </h2>
          </div>

          <div className="subtle-info-box">
            <strong>iPhone (Safari):</strong> <em>Teilen → „Zum Home-Bildschirm“</em>.<br />
            <strong>Android (Chrome):</strong> <em>Menü → „App installieren“</em> (aktiviert auch Rezept-Import über <em>Teilen</em>!).
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
            <button
              type="button"
              id="btn-export-backup"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                downloadBackupFile(state)
                onNotifyToast('Backup (.json) gespeichert!')
              }}
            >
              <Download size={14} /> Backup sichern
            </button>
            <input
              ref={backupFileRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleBackupImportFile}
            />
            <button
              type="button"
              id="btn-import-backup"
              className="btn btn-ghost btn-sm"
              onClick={() => backupFileRef.current?.click()}
            >
              <Upload size={14} /> Wiederherstellen
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Admin & Setup Section */}
      <div className="surface-card">
        <button
          type="button"
          id="btn-toggle-admin-setup"
          className="admin-accordion-btn"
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
            <label className="form-field">
              <span className="form-label">Haushaltsname</span>
              <input
                type="text"
                className="text-input"
                value={state.household.name}
                onChange={(e) => onUpdateHouseholdName(e.target.value)}
              />
            </label>

            <div className="admin-box">
              <strong style={{ fontSize: '0.9rem' }}>
                ☁️ Abgesicherter Echtzeit-Sync (Supabase Free Tier, 0 €)
              </strong>
              <p className="muted-note">
                {existingCfg?.source === 'env'
                  ? 'Bereits fest über die App-Konfiguration verbunden — geschützter RPC-Zugriff & Echtzeit-Broadcast aktiv.'
                  : 'Einmalig kostenloses Supabase-Projekt anlegen, supabase/schema.sql ausführen und URL + Anon Key eintragen. Direkter Tabellen-Lesezugriff ist gesperrt; nur wer euren Code kennt, kann synchronisieren.'}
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

            <div className="admin-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={15} color="var(--sage)" />
                  Gemini KI (Kühlschrank-Foto + Rezept-Import, 0 €)
                </strong>
                {state.household.geminiApiKey && (
                  <span className="tier-tag basic">✓ Für alle im Haushalt aktiv</span>
                )}
              </div>
              <p className="muted-note">
                Nur <strong>eine Person</strong> muss hier den kostenlosen Google AI Studio Key (beginnt mit <code>AQ.</code> oder <code>AIza</code>) speichern — er wird über euren Haushalts-Code automatisch an alle verbundenen Handys im Haushalt verteilt. Aktiviert <strong>Kühlschrank-Fotoerkennung</strong> und <strong>KI-Rezept-Import</strong> (Link, Text, Foto).
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="password"
                  className="text-input"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Google AI Studio API-Key (AQ.…)"
                  value={geminiKey}
                  onChange={(e) => setGeminiKeyDraft(e.target.value)}
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSaveGemini}>
                  Für alle speichern
                </button>
                <button
                  type="button"
                  className="btn btn-sage btn-sm"
                  disabled={geminiTesting || !geminiKey.trim()}
                  onClick={handleTestGemini}
                >
                  {geminiTesting ? 'Prüfe…' : 'KI testen'}
                </button>
              </div>
              {geminiTestStatus && (
                <p
                  style={{
                    margin: 0,
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    color: geminiTestStatus.ok ? 'var(--sage)' : 'var(--terracotta)',
                  }}
                >
                  {geminiTestStatus.message}
                </p>
              )}
            </div>

            <div className="admin-box">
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
                      id: createId('rem'),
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
                Zur eingestellten Uhrzeit zeigt Speisekorb automatisch ein Erinnerungs-Banner mit deinen offenen Artikeln an (für Sperrbildschirm-Hinweise zusätzlich einfach eine Handy-Routine wie iOS <em>Kurzbefehle</em> / Android <em>Modi &amp; Routinen</em> nutzen).
              </p>

              {state.reminders.map((rem) => (
                <div key={rem.id} className="reminder-item-card">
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
                            className={`weekday-pill ${active ? 'active' : ''}`}
                            onClick={() => {
                              const next = active
                                ? rem.days.filter((x) => x !== d)
                                : [...rem.days, d]
                              onUpdateReminder(rem.id, { days: next })
                            }}
                          >
                            {WEEKDAYS_SHORT[d]}
                          </button>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${rem.enabled ? 'btn-sage' : 'btn-secondary'}`}
                      onClick={() => onUpdateReminder(rem.id, { enabled: !rem.enabled })}
                    >
                      {rem.enabled ? '✓ Aktiv' : 'Aus'}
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

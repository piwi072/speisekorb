import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  Mic,
  Moon,
  Plus,
  Settings2,
  Share2,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react'
import { WEEKDAYS_SHORT } from '../data/catalog'
import type { AppState, HouseholdMember, ReminderSetting } from '../types'
import { downloadBackupFile } from '../utils/exportShare'
import { testGeminiApiKey } from '../utils/gemini'
import { createId } from '../utils/id'
import {
  checkActiveWebPushSubscription,
  getLastPushDispatchResult,
  getLastPushSubscribeResult,
  getNotificationPermission,
  getPushDiagnostics,
  sendLocalNotification,
  shareTextOrCopy,
  subscribeFromUserGesture,
  triggerHouseholdWebPush,
} from '../utils/notifications'
import { usePwaInstallPrompt } from '../utils/pwaInstall'
import {
  buildInviteLink,
  clearLocalSupabaseConfig,
  getSupabaseConfig,
  saveLocalSupabaseConfig,
  type SyncStatus,
} from '../utils/sync'
import { buildVoiceAssistantUrls } from '../utils/voiceAssistant'
import { APP_VERSION } from '../version'

interface HouseholdHubProps {
  state: AppState
  currentMemberId: string
  geminiApiKey: string
  syncStatus: SyncStatus
  syncError: string | null
  theme: 'light' | 'dark'
  defaultOpenAdmin?: boolean
  onBack: () => void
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
  defaultOpenAdmin = false,
  onBack,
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
  onRestoreBackup,
  onToggleTheme,
  onNotifyToast,
}: HouseholdHubProps) {
  const existingCfg = getSupabaseConfig()
  const { canInstall, triggerInstall } = usePwaInstallPrompt()
  const [newMemberName, setNewMemberName] = useState('')
  const [newMemberAvatar, setNewMemberAvatar] = useState(AVATARS[0])
  const [editingMember, setEditingMember] = useState<HouseholdMember | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [voiceOpen, setVoiceOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(defaultOpenAdmin)
  const [householdNameDraft, setHouseholdNameDraft] = useState<string | null>(null)
  const [reminderLabelDrafts, setReminderLabelDrafts] = useState<Record<string, string>>({})
  const [sbUrl, setSbUrl] = useState(existingCfg?.url ?? '')
  const [sbKey, setSbKey] = useState(existingCfg?.anonKey ?? '')
  const [geminiKeyDraft, setGeminiKeyDraft] = useState<string | null>(null)
  const geminiKey = geminiKeyDraft ?? geminiApiKey
  const [geminiTesting, setGeminiTesting] = useState(false)
  const [geminiTestStatus, setGeminiTestStatus] = useState<{
    ok: boolean
    message: string
  } | null>(null)
  const [notifPerm, setNotifPerm] = useState(() => getNotificationPermission())
  const [hasWebPushSub, setHasWebPushSub] = useState(false)
  const [pushBusy, setPushBusy] = useState(false)
  const [pushTesting, setPushTesting] = useState(false)
  const [pushDiagMsg, setPushDiagMsg] = useState<{ ok: boolean; text: string } | null>(() => {
    const lastSub = getLastPushSubscribeResult()
    if (lastSub && !lastSub.ok) return { ok: false, text: lastSub.detail }
    const lastDisp = getLastPushDispatchResult()
    if (lastDisp && !lastDisp.ok && lastDisp.reason) {
      return { ok: false, text: `Letzter Push-Versand: ${lastDisp.reason}` }
    }
    return null
  })
  const pushDiag = getPushDiagnostics()
  const backupFileRef = useRef<HTMLInputElement | null>(null)

  const appBaseUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : ''
  const voiceUrls = buildVoiceAssistantUrls(appBaseUrl, existingCfg?.url, state.household.code)

  const copyVoiceUrl = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url)
      onNotifyToast(`${label} kopiert ✓`)
    } catch {
      onNotifyToast(url)
    }
  }

  const currentMemberName =
    state.household.members.find((m) => m.id === currentMemberId)?.name ?? 'Mitglied'

  useEffect(() => {
    void checkActiveWebPushSubscription().then((active) => {
      setHasWebPushSub(active)
      setNotifPerm(getNotificationPermission())
    })
  }, [state.household.code])

  const handleEnableNotifications = () => {
    // CRITICAL FOR iOS SAFARI PWA: invoke pushManager.subscribe() synchronously on line 1
    // with ZERO preceding awaits so WebKit's transient user-gesture token stays valid!
    const subPromise = subscribeFromUserGesture(state.household.code, currentMemberName)
    setPushBusy(true)
    void subPromise
      .then((subRes) => {
        setNotifPerm(getNotificationPermission())
        setHasWebPushSub(subRes.ok)
        setPushDiagMsg({ ok: subRes.ok, text: subRes.detail })
        if (subRes.ok) {
          sendLocalNotification(
            '🔔 Speisekorb Push aktiv',
            'Du erhältst Familien-Nachrichten jetzt auch bei geschlossener App.',
            { tag: 'speisekorb-welcome' }
          )
          onNotifyToast('Hintergrund-Push aktiviert ✓')
        } else {
          onNotifyToast('Push noch nicht aktiv — siehe Hinweis')
        }
      })
      .finally(() => {
        setPushBusy(false)
      })
  }

  const handleServerPushTest = () => {
    // CRITICAL FOR iOS SAFARI PWA: keep gesture intact on line 1 before any await!
    const subPromise = subscribeFromUserGesture(state.household.code, currentMemberName)
    setPushTesting(true)
    setPushDiagMsg({
      ok: true,
      text: 'Sende echten Server-Push (kommt in 4 Sek. — App jetzt kurz schließen oder Handy sperren)…',
    })
    void subPromise
      .then(async (subRes) => {
        setNotifPerm(getNotificationPermission())
        setHasWebPushSub(subRes.ok)
        if (!subRes.ok) {
          setPushDiagMsg({ ok: false, text: `Abo-Fehler: ${subRes.detail}` })
          onNotifyToast('Push-Abo fehlgeschlagen')
          return
        }

        const res = await triggerHouseholdWebPush({
          householdCode: state.household.code,
          senderName: currentMemberName,
          title: `🛒 ${currentMemberName} (Push-Test)`,
          body: 'Hintergrund-Push funktioniert auch bei geschlossener App!',
          tag: `speisekorb-server-test-${Date.now()}`,
          url: './?tab=shopping',
          includeSelf: true,
          delayMs: 4000,
        })

        if (res.ok && res.sent > 0) {
          const hosts = res.deliveredHosts?.length ? ` (${res.deliveredHosts.join(', ')})` : ''
          const multiHint =
            res.total === 1
              ? ' Bisher ist nur dieses 1 Handy registriert — auf weiteren Familien-Handys auch einmal „Push aktivieren“ tippen!'
              : ''
          setPushDiagMsg({
            ok: true,
            text: `✓ Server-Push an ${res.sent}/${res.total} Gerät(e) gesendet${hosts}!${multiHint}`,
          })
          onNotifyToast(`Server-Push gesendet (${res.sent}/${res.total})`)
        } else if (res.reason) {
          setPushDiagMsg({ ok: false, text: `Server-Fehler: ${res.reason}` })
          onNotifyToast('Server-Push fehlgeschlagen')
        } else if (res.errors && res.errors.length > 0) {
          const first = res.errors[0]
          setPushDiagMsg({
            ok: false,
            text: `Push-Server (${first.host}) meldet HTTP ${first.status}: ${first.message}`,
          })
          onNotifyToast(`Push-Fehler HTTP ${first.status}`)
        } else {
          setPushDiagMsg({
            ok: false,
            text: `0 von ${res.total} Geräten erreicht — bitte auf allen Handys einmal auf „Push aktivieren“ tippen.`,
          })
          onNotifyToast('Keine Push-Geräte erreicht')
        }
      })
      .finally(() => {
        setPushTesting(false)
      })
  }

  const handleShareInvite = async () => {
    const link = buildInviteLink(state.household.code, existingCfg?.source === 'local')
    const result = await shareTextOrCopy(
      `Einladung zu ${state.household.name} in Speisekorb`,
      `Tritt unserem gemeinsamen Speisekorb-Haushalt bei (Code: ${state.household.code}):`,
      link
    )
    onNotifyToast(result === 'shared' ? 'Einladungslink geteilt' : 'Einladungslink kopiert')
  }

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(state.household.code)
    onNotifyToast(`Code ${state.household.code} kopiert`)
  }

  const handleSaveCloud = () => {
    if (!sbUrl.trim() || !sbKey.trim()) return
    saveLocalSupabaseConfig(sbUrl, sbKey)
    onReconnectSync()
    onNotifyToast('Cloud-Sync verbunden')
  }

  const handleSaveGemini = () => {
    onUpdateGeminiKey(geminiKey)
    setGeminiKeyDraft(null)
    setGeminiTestStatus(null)
    onNotifyToast(
      geminiKey.trim()
        ? 'KI-Key für alle im Haushalt gespeichert'
        : 'KI-Key entfernt'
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
      onNotifyToast('Gemini KI bereit für alle')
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
      <div className="page-head page-head-nowrap">
        <div className="page-head-title-group">
          <button
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onBack}
            aria-label="Zurück"
          >
            <ArrowLeft size={17} />
          </button>
          <h1 id="household-heading" className="page-title">
            Profil &amp; Haushalt
          </h1>
        </div>

        <div className="page-head-actions page-head-actions-nowrap">
          <button
            type="button"
            id="btn-theme-toggle"
            className="btn btn-secondary btn-sm theme-toggle-btn"
            onClick={onToggleTheme}
          >
            {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
            <span>{theme === 'light' ? 'Dunkel' : 'Hell'}</span>
          </button>
        </div>
      </div>

      <div className="hub-grid" style={{ marginBottom: 16 }}>
        {/* Card 1: Profile & Members */}
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
              <Users size={18} color="var(--terracotta)" />
              Wer bist du?
            </h2>
            <span className="section-count">{state.household.members.length} Personen</span>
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
              style={{ width: 68, paddingLeft: 10 }}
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
              placeholder="Name ergänzen…"
              value={newMemberName}
              onChange={(e) => setNewMemberName(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-secondary btn-icon"
              disabled={!newMemberName.trim()}
              onClick={() => {
                onAddMember(newMemberName.trim(), newMemberAvatar)
                setNewMemberName('')
              }}
              aria-label="Mitglied hinzufügen"
            >
              <UserPlus size={16} />
            </button>
          </div>
        </div>

        {/* Card 2: Invite & Connect Phones */}
        <div className="surface-card hub-card-stack">
          <div className="hub-card-head">
            <h2>
              <Cloud size={18} color="var(--sage)" />
              Familie verbinden
            </h2>
            <span className="sync-pill">
              <span className={`sync-dot ${syncStatus}`} />
              {syncStatus === 'synced'
                ? 'Live'
                : syncStatus === 'connecting'
                  ? 'Verbindet…'
                  : syncStatus === 'offline'
                    ? 'Offline'
                    : syncStatus === 'error'
                      ? 'Fehler'
                      : 'Lokal'}
            </span>
          </div>

          <div className="code-box">
            <div>
              <div style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--ink-muted)' }}>
                HAUSHALTS-CODE
              </div>
              <div className="code-value">{state.household.code}</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                onClick={handleCopyCode}
                aria-label="Kopieren"
              >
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
              style={{ textTransform: 'uppercase' }}
              placeholder="Anderen Code eingeben…"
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

        {/* Card 3: Dedicated, Crystal-Clear Push Notifications Card */}
        <div className="surface-card hub-card-stack" style={{ gridColumn: '1 / -1' }}>
          <div className="hub-card-head">
            <h2>
              <Bell size={18} color="var(--terracotta)" />
              Push-Mitteilungen
            </h2>
            <span className="sync-pill">
              <span
                className={`sync-dot ${hasWebPushSub && notifPerm === 'granted' ? 'synced' : 'offline'}`}
              />
              {hasWebPushSub && notifPerm === 'granted' ? 'Aktiv ✓' : 'Nicht aktiv'}
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <span className="muted-note">
              {pushDiag.isIos && !pushDiag.isStandalonePwa ? (
                <>
                  Für Push auf dem iPhone zuerst in Safari auf{' '}
                  <strong>Teilen → Zum Home-Bildschirm</strong> tippen und über das App-Icon öffnen.
                </>
              ) : hasWebPushSub && notifPerm === 'granted' ? (
                <>
                  Dieses Handy empfängt Familien-Nachrichten auch bei geschlossener App.
                </>
              ) : (
                <>
                  Auf jedem Familien-Handy einmal aktivieren, damit „Bin im Laden“-Nachrichten als
                  Push ankommen.
                </>
              )}
            </span>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canInstall && (
                <button
                  type="button"
                  id="btn-install-pwa"
                  className="btn btn-secondary btn-sm"
                  onClick={async () => {
                    const ok = await triggerInstall()
                    if (ok) onNotifyToast('App wird installiert')
                  }}
                >
                  <Smartphone size={14} /> App installieren
                </button>
              )}

              {!(hasWebPushSub && notifPerm === 'granted') ? (
                <button
                  type="button"
                  id="btn-enable-push"
                  className="btn btn-primary btn-sm"
                  disabled={pushBusy}
                  onClick={handleEnableNotifications}
                >
                  <Bell size={14} />
                  {pushBusy ? 'Aktiviere…' : 'Push aktivieren'}
                </button>
              ) : (
                <button
                  type="button"
                  id="btn-test-push"
                  className="btn btn-sage btn-sm"
                  disabled={pushTesting}
                  onClick={handleServerPushTest}
                  title="Sendet in 4 Sekunden einen echten Hintergrund-Push über Supabase an dieses Gerät"
                >
                  <Bell size={14} />
                  {pushTesting ? 'Kommt in 4 Sek.…' : 'Push testen (4s)'}
                </button>
              )}
            </div>
          </div>

          {pushDiagMsg && (
            <p
              style={{
                margin: 0,
                fontSize: '0.8rem',
                fontWeight: 600,
                lineHeight: 1.4,
                color: pushDiagMsg.ok ? 'var(--sage)' : 'var(--terracotta-deep)',
              }}
            >
              {pushDiagMsg.text}
            </p>
          )}

          {pushDiag.isIos && hasWebPushSub && (
            <p className="muted-note" style={{ margin: 0, lineHeight: 1.45 }}>
              <strong>iPhone-Tipp:</strong> Falls auf dem Sperrbildschirm nur „Mitteilung“ statt
              Text steht: <em>Einstellungen → Mitteilungen → Speisekorb → Vorschauen zeigen</em>{' '}
              auf <strong>Immer</strong> stellen.
            </p>
          )}
        </div>
      </div>

      {/* Collapsible Voice Assistant Card (Google Assistant & Siri) */}
      <div className="surface-card" style={{ marginBottom: 16 }}>
        <button
          type="button"
          id="btn-toggle-voice-setup"
          className="admin-accordion-btn"
          aria-expanded={voiceOpen}
          onClick={() => setVoiceOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Mic size={18} color="var(--terracotta)" />
            <span>Sprachsteuerung (Google Assistant &amp; Siri)</span>
          </span>
          {voiceOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {voiceOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <p className="muted-note" style={{ margin: 0, lineHeight: 1.5 }}>
              Mit diesen Links bindest du Speisekorb in <strong>Google Assistant Routinen</strong>{' '}
              (Android) &amp; <strong>Apple Kurzbefehle</strong> (iPhone) ein:
            </p>

            {/* Instant Deep-Links (work immediately, zero extra setup) */}
            <div className="admin-box">
              <strong style={{ fontSize: '0.88rem' }}>
                ⚡ Schnell-Links (Google Assistant Routine / Siri Kurzbefehl)
              </strong>
              <p className="muted-note" style={{ margin: 0, lineHeight: 1.45 }}>
                In der Google Home / Assistant App unter <em>Abläufe → Neuer Ablauf → Aktion hinzufügen → Benutzerdefinierter Befehl</em> z. B.{' '}
                <strong>„Öffne [Link]“</strong> hinterlegen:
              </p>
              <div className="voice-url-grid">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => copyVoiceUrl(voiceUrls.appAddUrl, 'Hinzufügen-Link (?add=)')}
                >
                  <Copy size={13} /> Artikel (?add=)
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => copyVoiceUrl(voiceUrls.appVoiceUrl, 'Diktier-Link (?voice=1)')}
                >
                  <Copy size={13} /> Mikrofon (?voice=1)
                </button>
              </div>
            </div>

            {/* Hands-free Background Webhook (via Supabase Edge Function household-voice) */}
            {voiceUrls.webhookAddUrl && voiceUrls.webhookReadUrl && (
              <div className="admin-box">
                <strong style={{ fontSize: '0.88rem' }}>
                  🤖 Ohne App öffnen (Hintergrund-Webhook für Android &amp; Siri)
                </strong>
                <p className="muted-note" style={{ margin: 0, lineHeight: 1.45 }}>
                  Für echtes Hinzufügen &amp; Vorlesen im Hintergrund (Android:{' '}
                  <em>HTTP Shortcuts</em> / <em>MacroDroid</em> + Google Assistant; iPhone:{' '}
                  <em>Kurzbefehle → Inhalte von URL abrufen → Text sprechen</em>).
                </p>
                <div className="voice-url-grid">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      copyVoiceUrl(voiceUrls.webhookAddUrl!, 'Webhook: Artikel hinzufügen')
                    }
                  >
                    <Copy size={13} /> Webhook Hinzufügen
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      copyVoiceUrl(voiceUrls.webhookReadUrl!, 'Webhook: Liste vorlesen')
                    }
                  >
                    <Copy size={13} /> Webhook Vorlesen
                  </button>
                </div>
                <details style={{ marginTop: 4, fontSize: '0.76rem', color: 'var(--ink-muted)' }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                    Technik &amp; Setup (einmalige Einrichtung)
                  </summary>
                  <p style={{ margin: '6px 0 0', lineHeight: 1.45 }}>
                    Einmalig per Supabase CLI aktivieren:{' '}
                    <code>supabase functions deploy household-voice --no-verify-jwt</code>
                  </p>
                </details>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Collapsible Admin & Setup Section */}
      <div className="surface-card">
        <button
          type="button"
          id="btn-toggle-admin-setup"
          className="admin-accordion-btn"
          aria-expanded={adminOpen}
          onClick={() => setAdminOpen((v) => !v)}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Settings2 size={18} color="var(--ink-secondary)" />
            <span>Einrichtung &amp; Admin (KI, Reminder, Backup, Cloud)</span>
          </span>
          {adminOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {adminOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 16 }}>
            <label className="form-field">
              <span className="form-label">Haushaltsname</span>
              <input
                type="text"
                className="text-input"
                value={householdNameDraft ?? state.household.name}
                onChange={(e) => setHouseholdNameDraft(e.target.value)}
                onBlur={() => {
                  if (householdNameDraft === null) return
                  const next = householdNameDraft.trim()
                  if (next && next !== state.household.name) {
                    onUpdateHouseholdName(next)
                  }
                  setHouseholdNameDraft(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur()
                  }
                }}
              />
            </label>

            <div className="admin-box">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <strong style={{ fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Sparkles size={15} color="var(--sage)" />
                  Gemini KI (Foto &amp; Rezept-Import)
                </strong>
                {state.household.geminiApiKey && (
                  <span className="tier-tag basic">✓ Für alle im Haushalt aktiv</span>
                )}
              </div>
              <p className="muted-note">
                Einmal eintragen reicht — der Key wird automatisch für alle Handys in eurem Haushalt aktiviert.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="password"
                  className="text-input"
                  style={{ flex: 1, minWidth: 180 }}
                  placeholder="Google AI Studio Key (AQ.…)"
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
                  Einkaufs-Erinnerungen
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

              {state.reminders.map((rem) => {
                const draftVal = reminderLabelDrafts[rem.id]
                const commitReminderLabel = () => {
                  if (draftVal === undefined) return
                  const clean = draftVal.trim()
                  if (clean && clean !== rem.label) {
                    onUpdateReminder(rem.id, { label: clean })
                  }
                  setReminderLabelDrafts((prev) => {
                    const next = { ...prev }
                    delete next[rem.id]
                    return next
                  })
                }
                return (
                  <div key={rem.id} className="reminder-item-card">
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="text"
                        className="text-input"
                        value={draftVal ?? rem.label}
                        onChange={(e) =>
                          setReminderLabelDrafts((prev) => ({ ...prev, [rem.id]: e.target.value }))
                        }
                        onBlur={commitReminderLabel}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur()
                        }}
                      />
                      <input
                        type="time"
                        className="text-input"
                        style={{ width: 108 }}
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
                )
              })}
            </div>

            <div className="admin-box">
              <strong style={{ fontSize: '0.9rem' }}>
                💾 Backup sichern &amp; wiederherstellen
              </strong>
              <p className="muted-note">
                Sichere alle Rezepte, Wochenpläne &amp; Listen jederzeit als JSON-Datei.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  id="btn-export-backup"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    downloadBackupFile(state)
                    onNotifyToast('Backup gespeichert')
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

            <div className="admin-box">
              <strong style={{ fontSize: '0.9rem' }}>
                ☁️ Echtzeit-Sync (Supabase)
              </strong>
              <p className="muted-note">
                {existingCfg?.source === 'env'
                  ? 'Fest über die App-Konfiguration verbunden — Echtzeit-Sync aktiv.'
                  : 'Supabase URL + Anon Key für den gemeinsamen Echtzeit-Sync.'}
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
          </div>
        )}
      </div>

      <p
        className="muted-note"
        style={{ textAlign: 'center', margin: '14px 0 6px', fontSize: '0.74rem' }}
      >
        Speisekorb v{APP_VERSION}
      </p>
    </section>
  )
}

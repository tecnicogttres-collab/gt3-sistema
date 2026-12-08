'use client'

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Sidebar from './Sidebar'
import { TabContentCache } from './TabContentCache'
import { MODULE_COMPONENT_MAP } from './moduleComponentMap'
import Tabbar from './Tabbar'
import CsTimerFloat from '../custo-servir/CsTimerFloat'
import CsAmostraAviso from '../custo-servir/CsAmostraAviso'
import PdiPopupAviso from '../pdi/PdiPopupAviso'
import Assistente from './assistente/Assistente'
import { ASSISTENTE_PARA_TODOS } from '../lib/assistente/permissoes'
import type { Role } from '../lib/modules'
import { useUser } from './UserContext'
import { useModules } from './ModulesContext'
import {
  DEFAULT_SPLIT, loadSplitState, saveSplitState, pinnableModules,
  SplitDivider, PinnedPane, SplitViewButton, useSplitDrag,
  type SplitState,
} from './SplitView'
import { createClient } from '../lib/supabase'
import { VENCIDOS_EXIBIR_DESDE, isLembreteOverdue, ocorrenciaVigente } from '../lib/lembretes'
import PrioridadeNotificacao from './PrioridadeNotificacao'
import AtaNotificacao from './AtaNotificacao'
import SugestaoNotificacao from './SugestaoNotificacao'
import EnqueteNotificacao from './EnqueteNotificacao'
import LembreteNotificacao from './LembreteNotificacao'
import PdiCriadoNotificacao from './PdiCriadoNotificacao'
import QuoteBanner from './QuoteBanner'
import IntroScreen, { shouldShowIntro } from './IntroScreen'
import { useTemaSazonal, useSuprimirTemaSazonal } from './tema/TemaSazonal'
import { useEhMeuAniversario } from './useEhMeuAniversario'
import { DecoracaoTopo, Gorro } from './tema/DecoracoesTema'
import { displayName } from './UserContext'

function useBreadcrumb(pathname: string): string {
  const { modules } = useModules()
  if (pathname === '/') return ''
  const mod = modules.find((m) => m.path === pathname)
  return mod ? `Sistema Interno GT3 › ${mod.label}` : 'Sistema Interno GT3'
}

const PAPEL_LABELS: Record<string, string> = {
  admin: 'Admin',
  gestor: 'Gestor',
  colaborador: 'Colaborador',
  trainee: 'Trainee',
}

// ─── UserMenu ─────────────────────────────────────────────────────────────────

const ROLE_COMMANDS: Record<string, Role> = {
  '/gestor/':      'gestor',
  '/colaborador/': 'colaborador',
  '/admin/':       'admin',
  '/trainee/':     'trainee',
}

function HeaderSearch() {
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const router = useRouter()
  const { profile, roleOverride, setRoleOverride, papelReal } = useUser()
  const { modules: MODULES } = useModules()
  const papel = profile?.papel as Role | null

  const results = query.trim() && !ROLE_COMMANDS[query.trim().toLowerCase()]
    ? MODULES.filter(m => {
        if (!papel) return m.allowedRoles.includes('colaborador')
        if (papel === 'admin') return true
        return m.allowedRoles.includes(papel)
      }).filter(m => m.label.toLowerCase().includes(query.toLowerCase()))
    : []

  function go(path: string) {
    setQuery('')
    setFocused(false)
    router.push(path)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const cmd = ROLE_COMMANDS[query.trim().toLowerCase()]
    if (cmd) {
      setRoleOverride(cmd)
      setQuery('')
      setFocused(false)
      router.push('/')
    }
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {/* Para admin real, quem mostra o modo é o "Ver como". Só depois do perfil carregar (papelReal):
          o override vem do sessionStorage, que não existe no servidor — mostrar antes quebra a hidratação. */}
      {roleOverride && papelReal && papelReal !== 'admin' && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 4,
          background: '#FEF3C7', border: '1px solid #F59E0B',
          borderRadius: 12, padding: '2px 8px', fontSize: 11, fontWeight: 600, color: '#92400E',
          cursor: 'pointer', userSelect: 'none',
        }}
          title="Clique para voltar ao perfil original"
          onClick={() => { setRoleOverride(null); router.push('/') }}
        >
          ⚡ Modo {roleOverride}  ✕
        </div>
      )}
      <div style={{ position: 'relative' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 6,
          border: '1px solid #E2E8F0', borderRadius: 20,
          padding: '5px 12px', background: focused ? '#fff' : '#F8FAFC',
          transition: 'background 0.15s, border-color 0.15s',
          borderColor: focused ? '#2A4F96' : '#E2E8F0',
          width: 200,
        }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#A0AEC0" strokeWidth="2.5" style={{ flexShrink: 0 }}>
            <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
          </svg>
          <input
            type="text"
            placeholder="Buscar módulo..."
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 150)}
            style={{
              border: 'none', outline: 'none', background: 'transparent',
              fontSize: 12, color: '#1E293B', width: '100%', fontFamily: 'inherit',
            }}
          />
        </div>
        {focused && results.length > 0 && (
          <div style={{
            position: 'absolute', top: 'calc(100% + 6px)', left: 0,
            background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8,
            boxShadow: '0 4px 16px rgba(0,0,0,0.10)', zIndex: 300,
            minWidth: 200, overflow: 'hidden',
          }}>
            {results.map(m => (
              <button key={m.id} onMouseDown={() => go(m.path)} style={{
                display: 'block', width: '100%', textAlign: 'left',
                padding: '8px 12px', border: 'none', background: 'transparent',
                fontSize: 13, color: '#1E293B', cursor: 'pointer',
                borderBottom: '1px solid #F1F5F9',
              }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#EBF0FB' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
              >
                {m.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Ver como (só admin real) ────────────────────────────────────────────────
// Marcar um perfil faz o sistema inteiro se comportar como aquele perfil (menu, módulos,
// abas e telas). Nenhum marcado = admin padrão. Só muda a visão: no banco o usuário continua admin.

const VER_COMO: { papel: Role; label: string }[] = [
  { papel: 'gestor', label: 'Gestor' },
  { papel: 'colaborador', label: 'Colaborador' },
  { papel: 'trainee', label: 'Trainee' },
]

function VerComoPerfil() {
  const { papelReal, roleOverride, setRoleOverride } = useUser()
  const { modules } = useModules()
  const pathname = usePathname()
  const router = useRouter()
  if (papelReal !== 'admin') return null

  function marcar(p: Role) {
    const novo = roleOverride === p ? null : p
    setRoleOverride(novo)
    // Se o módulo aberto não existe para o perfil escolhido, volta para o início
    const mod = modules.find(m => m.path === pathname)
    if (novo && mod && !mod.allowedRoles.includes(novo)) { router.push('/'); return }
    // Recarrega a tela para os dados virem de novo do servidor já com o perfil escolhido
    window.location.reload()
  }

  const ativo = !!roleOverride && roleOverride !== 'admin'
  return (
    <div
      title="Marque um perfil para ver o sistema exatamente como ele vê. Nenhum marcado = admin padrão."
      style={{
        display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        border: `1px solid ${ativo ? '#F59E0B' : '#E2E8F0'}`, background: ativo ? '#FEF3C7' : '#F8FAFC',
        borderRadius: 20, padding: '4px 12px', fontSize: 12, color: ativo ? '#92400E' : '#475569',
      }}>
      <span style={{ fontWeight: 700 }}>{ativo ? '👁 Vendo como:' : '👁 Ver como:'}</span>
      {VER_COMO.map(o => (
        <label key={o.papel} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontWeight: roleOverride === o.papel ? 700 : 500 }}>
          <input type="checkbox" checked={roleOverride === o.papel} onChange={() => marcar(o.papel)} style={{ cursor: 'pointer', accentColor: '#D97706' }} />
          {o.label}
        </label>
      ))}
      {!ativo && <span style={{ color: '#94A3B8' }}>(admin)</span>}
    </div>
  )
}

function UserMenu({ name, onSignOut, onAlterarSenha }: { name: string; onSignOut: () => void; onAlterarSenha: () => void }) {
  const [open, setOpen] = useState(false)

  const btnStyle: React.CSSProperties = {
    display: 'block', width: '100%', padding: '9px 16px',
    background: 'transparent', border: 'none', textAlign: 'left',
    fontSize: 13, color: '#1E293B', cursor: 'pointer',
    transition: 'background 0.12s',
  }

  return (
    <div
      style={{ position: 'relative' }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      {/* Trigger */}
      <div className="gt3-user-trigger" style={{
        display: 'flex', alignItems: 'center', gap: 6,
        fontSize: 13, fontWeight: 500, color: '#1E293B',
        padding: '4px 10px', borderRadius: 6, cursor: 'default', userSelect: 'none',
        background: open ? '#F1F5F9' : 'transparent',
        transition: 'background 0.15s',
      }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#6B7A99" strokeWidth="2">
          <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/>
          <circle cx="12" cy="7" r="4"/>
        </svg>
        {name}
      </div>

      {/* Dropdown — top:100% sem gap para o mouse não sair do wrapper */}
      <div style={{
        position: 'absolute', right: 0, top: '100%',
        paddingTop: 6,
        background: 'transparent',
        minWidth: 180, zIndex: 200,
        opacity: open ? 1 : 0,
        transform: open ? 'translateY(0)' : 'translateY(-6px)',
        pointerEvents: open ? 'auto' : 'none',
        transition: 'opacity 0.18s, transform 0.18s',
      }}>
        <div style={{
          background: '#fff', borderRadius: 8,
          boxShadow: '0 4px 20px rgba(0,0,0,0.12)', border: '1px solid #E2E8F0',
          overflow: 'hidden',
        }}>
        <button
          onClick={onAlterarSenha}
          style={btnStyle}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#F8FAFC' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
        >
          🔑 Alterar senha
        </button>
        <div style={{ height: 1, background: '#F1F5F9' }} />
        <button
          onClick={onSignOut}
          style={{ ...btnStyle, color: '#DC2626' }}
          onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#FEF2F2' }}
          onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent' }}
        >
          ← Sair
        </button>
        </div>
      </div>
    </div>
  )
}

// ─── Prioridades helpers ──────────────────────────────────────────────────────

type PrioridadeNotif = { id: string; empresa: string }

export async function markPrioridadeVista(id: string, userId: string) {
  try {
    const supabase = createClient()
    await supabase.from('prioridades_vistas')
      .upsert({ aviso_id: id, user_id: userId }, { onConflict: 'aviso_id,user_id', ignoreDuplicates: true })
  } catch { /* noop */ }
}

// ─── Atas helpers ─────────────────────────────────────────────────────────────

type CampanhaAviso = { id: string; titulo: string; link: string; cor: string; lida: boolean; para_mim: boolean; created_at: string }

/** Texto da barra de campanha: branco em cor escura, escuro em cor clara (ex.: amarelo). */
function corTextoSobre(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#fff'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.65 ? '#1F2937' : '#fff'
}

type AtaNotif = { id: string; data: string; titulo: string | null; created_at: string; status?: string; autor_id?: string | null }

/** Atas internas: gestor/admin passaram a receber o pop-up só para atas criadas a partir desta data
 *  (colaborador/trainee seguem como sempre). */
const ATAS_POPUP_GESTAO_DESDE = '2026-11-16T00:00:00-03:00'

/** Ata validada que deve avisar este usuário: todos, menos quem gerou a ata. */
function ataNotificavel(a: AtaNotif, userId: string, colabOuTrainee: boolean, profileCreatedAt: string | null | undefined) {
  if (a.status && a.status !== 'Validada') return false
  if (a.autor_id && a.autor_id === userId) return false
  if (!criadoAposConta(a.created_at, profileCreatedAt)) return false
  if (!colabOuTrainee && new Date(a.created_at).getTime() < new Date(ATAS_POPUP_GESTAO_DESDE).getTime()) return false
  return true
}
type AtaContratanteNotif = { id: string; data: string; titulo: string | null; cliente: string | null }

/** Itens criados antes da conta do usuário existir não devem virar notificação/leitura pendente. */
function criadoAposConta(createdAt: string | null | undefined, profileCreatedAt: string | null | undefined) {
  if (!createdAt || !profileCreatedAt) return true
  return new Date(createdAt).getTime() >= new Date(profileCreatedAt).getTime()
}

export async function markAtaNotifVista(id: string, userId: string) {
  try {
    const supabase = createClient()
    await supabase.from('atas_leituras')
      .upsert({ ata_id: id, user_id: userId }, { onConflict: 'ata_id,user_id', ignoreDuplicates: true })
  } catch { /* noop */ }
}

// (atas banner dismiss moved to DB-only — no session storage)

// ─── Sugestões helpers ────────────────────────────────────────────────────────

function sugestaoNotifDismissKey(userId: string) { return `sugestoes_notif_dismissed_${userId}` }
function getSugestaoNotifDismissed(userId: string): string[] {
  try { return JSON.parse(sessionStorage.getItem(sugestaoNotifDismissKey(userId)) ?? '[]') } catch { return [] }
}
function dismissSugestaoNotifStorage(id: string, userId: string) {
  try {
    const dismissed = getSugestaoNotifDismissed(userId)
    if (!dismissed.includes(id)) {
      sessionStorage.setItem(sugestaoNotifDismissKey(userId), JSON.stringify([...dismissed, id]))
    }
  } catch { /* noop */ }
}

// ─── PDI Conversa helpers ─────────────────────────────────────────────────────

type PdiConversaBanner = { cicloId: string; pdiId: string; dataConversa: string }
type PdiNotifBanner = { pdiId: string; dataAcao: string | null }

function pdiConversaDismissKey(userId: string) { return `pdi_conversa_dismissed_${userId}` }
// Armazena { [cicloId]: dataConversa } — invalida automaticamente ao reagendar
function getPdiConversaDismissed(userId: string): Record<string, string> {
  try { return JSON.parse(sessionStorage.getItem(pdiConversaDismissKey(userId)) ?? '{}') } catch { return {} }
}
function dismissPdiConversaBannerStorage(cicloId: string, dataConversa: string, userId: string) {
  try {
    const dismissed = getPdiConversaDismissed(userId)
    dismissed[cicloId] = dataConversa
    sessionStorage.setItem(pdiConversaDismissKey(userId), JSON.stringify(dismissed))
  } catch { /* noop */ }
}

function pdiNotifDismissKey(userId: string) { return `pdi_notif_dismissed_${userId}` }
function getPdiNotifDismissed(userId: string): string[] {
  try { return JSON.parse(sessionStorage.getItem(pdiNotifDismissKey(userId)) ?? '[]') } catch { return [] }
}
function dismissPdiNotifStorage(pdiId: string, userId: string) {
  try {
    const dismissed = getPdiNotifDismissed(userId)
    if (!dismissed.includes(pdiId)) {
      sessionStorage.setItem(pdiNotifDismissKey(userId), JSON.stringify([...dismissed, pdiId]))
    }
  } catch { /* noop */ }
}

// ─── Lembretes helpers ────────────────────────────────────────────────────────

function lembreteSnoozeKey(userId: string) { return `lembretes_notif_snoozed_ate_${userId}` }
function getLembreteSnoozedAte(userId: string): string {
  try { return localStorage.getItem(lembreteSnoozeKey(userId)) ?? '' } catch { return '' }
}
/** Adia o pop-up de lembretes pendentes até a data informada (YYYY-MM-DD), inclusive. */
function snoozeLembreteNotifStorage(userId: string, ateIso: string) {
  try { localStorage.setItem(lembreteSnoozeKey(userId), ateIso) } catch { /* noop */ }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function AppShell({ children }: { children: React.ReactNode }) {
  const [hoverVisible, setHoverVisible] = useState(false)

  // ── Tela dividida ──────────────────────────────────────────────────────
  const [split, setSplit] = useState<SplitState>(DEFAULT_SPLIT)
  const [splitHydrated, setSplitHydrated] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setSplit(loadSplitState())
    setSplitHydrated(true)
  }, [])

  useEffect(() => {
    if (!splitHydrated) return
    saveSplitState(split)
  }, [split, splitHydrated])

  const setSplitRatio = useCallback((ratio: number) => {
    setSplit(prev => ({ ...prev, ratio }))
  }, [])
  const startDrag = useSplitDrag(containerRef, split.side, setSplitRatio)

  const [prioQueue, setPrioQueue] = useState<PrioridadeNotif[]>([])
  const [ataQueue, setAtaQueue] = useState<AtaNotif[]>([])
  const [ataContratanteQueue, setAtaContratanteQueue] = useState<AtaContratanteNotif[]>([])
  const [sugestaoQueue, setSugestaoQueue] = useState<Array<{ id: string }>>([])
  const [enqueteQueue, setEnqueteQueue] = useState<Array<{ id: string; titulo: string }>>([])
  const [lembreteCount, setLembreteCount] = useState(0)
  const [showLembreteNotif, setShowLembreteNotif] = useState(false)
  // Lembretes que o pop-up está avisando — "Adiar" no pop-up adia cada um de verdade.
  // Lembretes atrasados + data original da ocorrência (vai para lembretes_adiamentos.data_original ao adiar)
  const [lembretesVencidos, setLembretesVencidos] = useState<{ id: string; original: string | null }[]>([])

  const [unreadAtas, setUnreadAtas] = useState<AtaNotif[]>([])
  const [legislacoesPendentes, setLegislacoesPendentes] = useState(0)
  const [campanhasPendentes, setCampanhasPendentes] = useState<CampanhaAviso[]>([])
  const [pdiConversaBanner, setPdiConversaBanner] = useState<PdiConversaBanner | null>(null)
  const [pdiNotifBanner, setPdiNotifBanner] = useState<PdiNotifBanner | null>(null)
  const [pdiCriadoNotif, setPdiCriadoNotif] = useState<PdiNotifBanner | null>(null)
  const pathname = usePathname()
  const breadcrumb = useBreadcrumb(pathname)
  const { profile, loading, signOut, roleOverride } = useUser()
  const { modules } = useModules()
  const router = useRouter()
  // No "Ver como" (admin simulando outro perfil) os pop-ups de atas ficam de fora
  const vendoComo = !!roleOverride

  const splitModules = pinnableModules(
    modules,
    (profile?.papel as Role | null) ?? null,
    profile?.modulos_permitidos ?? null,
  )
  const splitActive = split.open && !!split.path && !!MODULE_COMPONENT_MAP[split.path]

  const [introVisible, setIntroVisible] = useState(false)
  const temaSazonal = useTemaSazonal()

  useLayoutEffect(() => {
    if (shouldShowIntro()) setIntroVisible(true)
  }, [])

  // Aniversário do usuário logado: no dia, ou no último dia útil antes (lib/aniversario).
  const isBirthdayToday = useEhMeuAniversario()
  // Conflito de temas: no aniversário, o tema da época (Natal/Ano Novo) fica desligado
  useSuprimirTemaSazonal(isBirthdayToday)
  // Marca o <html> (igual ao data-tema): o CSS dos cards e do banner de frases usa isso
  useEffect(() => {
    const el = document.documentElement
    if (isBirthdayToday) el.dataset.aniversario = ''
    else delete el.dataset.aniversario
  }, [isBirthdayToday])

  const isColabOrTrainee = profile?.papel === 'colaborador' || profile?.papel === 'trainee'

  const loadLegislacoesPendentes = useCallback(async (profileCreatedAt: string | null | undefined) => {
    try {
      const res = await fetch('/api/legislacoes')
      if (!res.ok) return
      const data: Array<{ lida: boolean; para_mim: boolean; created_at: string }> = await res.json()
      setLegislacoesPendentes(data.filter(l => !l.lida && l.para_mim && criadoAposConta(l.created_at, profileCreatedAt)).length)
    } catch { /* noop */ }
  }, [])

  // Campanhas pendentes: o aviso fica fixo no topo (na cor da campanha) até a pessoa abrir o link.
  const loadCampanhasPendentes = useCallback(async (profileCreatedAt: string | null | undefined) => {
    try {
      const res = await fetch('/api/campanhas')
      if (!res.ok) return
      const data: CampanhaAviso[] = await res.json()
      setCampanhasPendentes(data.filter(c => !c.lida && c.para_mim && criadoAposConta(c.created_at, profileCreatedAt)))
    } catch { /* noop */ }
  }, [])

  function abrirCampanha(c: CampanhaAviso) {
    window.open(c.link, '_blank')
    setCampanhasPendentes(prev => prev.filter(x => x.id !== c.id))
    fetch(`/api/campanhas/${c.id}/lida`, { method: 'POST' }).catch(() => {})
  }

  const loadUnreadAtas = useCallback(async (userId: string, profileCreatedAt: string | null | undefined) => {
    if (vendoComo) return
    try {
      const res = await fetch('/api/atas')
      if (!res.ok) return
      const atas: AtaNotif[] = await res.json()
      const sup = createClient()
      const { data: leituras } = await sup
        .from('atas_leituras')
        .select('ata_id')
        .eq('user_id', userId)
      const seenSet = new Set((leituras ?? []).map(r => r.ata_id))
      setUnreadAtas(atas.filter(a => !seenSet.has(a.id) && ataNotificavel(a, userId, isColabOrTrainee, profileCreatedAt)))
    } catch { /* noop */ }
  }, [isColabOrTrainee, vendoComo])

  useEffect(() => {
    if (!profile) return
    const userId = profile.id
    const userPapel = profile.papel
    const supabase = createClient()
    let mounted = true

    async function checkUnseenPrio() {
      try {
        const { data: avisos } = await supabase
          .from('prioridades_avisos')
          .select('id, empresa, created_at')
          .order('created_at', { ascending: true })
        if (!mounted || !avisos) return
        const { data: vistas } = await supabase
          .from('prioridades_vistas')
          .select('aviso_id')
          .eq('user_id', userId)
        const seenSet = new Set((vistas ?? []).map(r => r.aviso_id))
        // Usuário novo não recebe as prioridades criadas antes da conta dele
        const unseen = avisos.filter(r => !seenSet.has(r.id) && criadoAposConta(r.created_at, profile?.created_at))
        if (unseen.length > 0) setPrioQueue(unseen)
      } catch { /* tabela não existe */ }
    }

    async function checkUnseenAtas() {
      if (vendoComo) return
      try {
        const res = await fetch('/api/atas')
        if (!mounted || !res.ok) return
        const atas: AtaNotif[] = await res.json()
        const { data: leituras } = await supabase
          .from('atas_leituras')
          .select('ata_id')
          .eq('user_id', userId)
        const seenSet = new Set((leituras ?? []).map(r => r.ata_id))
        const unnotified = atas.filter(a => !seenSet.has(a.id) && ataNotificavel(a, userId, isColabOrTrainee, profile?.created_at))
        if (unnotified.length > 0) setAtaQueue(unnotified)
        setUnreadAtas(unnotified)
      } catch { /* noop */ }
    }

    // Atas Contratantes: só quem foi escolhido no "Notificar" ao validar (atas_contratantes_notificacoes)
    async function checkAtasContratantes() {
      try {
        const res = await fetch('/api/atas-contratantes/notificacoes')
        if (!mounted || !res.ok) return
        setAtaContratanteQueue(await res.json())
      } catch { /* noop */ }
    }

    async function checkUnseenPdiConversa() {
      if (!isColabOrTrainee) return
      try {
        const res = await fetch('/api/pdi/conversa-pendente')
        if (!mounted || !res.ok) return
        const row = await res.json() as { cicloId: string; pdiId: string; dataConversa: string } | null
        if (!row) { if (mounted) setPdiConversaBanner(null); return }
        if (mounted) setPdiConversaBanner(row)
      } catch { /* noop */ }
    }

    async function checkPdiNotif() {
      if (!isColabOrTrainee) return
      try {
        const res = await fetch('/api/pdi/notificacoes')
        if (!mounted || !res.ok) return
        const { count, pdiId, tipo, dataAcao } = await res.json() as { count: number; pdiId: string | null; tipo: string; dataAcao: string | null }
        if (count > 0 && pdiId) {
          const dismissed = getPdiNotifDismissed(userId)
          if (!dismissed.includes(pdiId)) {
            if (tipo === 'criado') {
              setPdiCriadoNotif({ pdiId, dataAcao: null })
            } else {
              setPdiNotifBanner({ pdiId, dataAcao })
            }
          }
        }
      } catch { /* noop */ }
    }

    async function checkUnseenSugestoes() {
      if (isColabOrTrainee) return
      try {
        const res = await fetch('/api/sugestoes')
        if (!mounted || !res.ok) return
        const data: Array<{ id: string; lida: boolean }> = await res.json()
        const dismissed = getSugestaoNotifDismissed(userId)
        const unnotified = data.filter(s => !s.lida && !dismissed.includes(s.id))
        if (unnotified.length > 0) setSugestaoQueue(unnotified)
      } catch { /* noop */ }
    }

    async function checkUnseenEnquetes() {
      try {
        const res = await fetch('/api/enquetes')
        if (!mounted || !res.ok) return
        const data: Array<{ id: string; titulo: string; status: string; ja_votou: boolean; para_mim: boolean }> = await res.json()
        // Só as enquetes enviadas para este usuário (público-alvo ou usuários escolhidos)
        const pendentes = data.filter(e => e.status === 'active' && !e.ja_votou && e.para_mim)
        setEnqueteQueue(pendentes)
      } catch { /* noop */ }
    }

    async function checkLembretesPendentes() {
      try {
        const res = await fetch('/api/lembretes')
        if (!mounted || !res.ok) return
        const data: Array<{ id: string; data_inicio: string; periodo: 'unico' | 'diario' | 'semanal' | 'mensal' | 'trimestral' | 'semestral' | 'anual' | 'mensal_dia_semana'; hora_inicio: string | null; dia_semana?: number | null; semana_ordinal?: number | null; concluido: boolean; confirmadas: string[]; criado_por: string | null }> = await res.json()
        const today = new Date().toISOString().split('T')[0]
        const snoozedAte = getLembreteSnoozedAte(userId)
        if (snoozedAte && today <= snoozedAte) return
        // Gestor/admin enxergam lembrete de toda a equipe (visibilidade "todos"), mas o
        // pop-up de atraso é só sobre o próprio — lembrete de colaborador fica visível
        // na tela inicial do módulo, sem interromper com pop-up quem não é o dono dele.
        const isGestorOuAdmin = userPapel === 'gestor' || userPapel === 'admin'
        const meus = isGestorOuAdmin ? data.filter(r => r.criado_por === userId) : data
        const { data: adiRows } = await supabase
          .from('lembretes_adiamentos')
          .select('lembrete_id, mostrar_a_partir_de, data_original')
          .eq('usuario_id', userId)
          .eq('adiado', true)
        const adiados = new Map((adiRows ?? []).map(a => [a.lembrete_id as string, a.mostrar_a_partir_de as string]))
        const originais = new Map((adiRows ?? []).map(a => [a.lembrete_id as string, (a.data_original as string | null) ?? null]))
        const vencidos = meus.filter(r => !(r.concluido && r.periodo === 'unico') && isLembreteOverdue(r, new Set(r.confirmadas), new Date(), adiados.get(r.id))
          && (ocorrenciaVigente(r, new Set(r.confirmadas), new Date(), adiados.get(r.id))?.data ?? '') >= VENCIDOS_EXIBIR_DESDE)
        if (vencidos.length > 0) {
          setLembretesVencidos(vencidos.map(r => {
            const occ = ocorrenciaVigente(r, new Set(r.confirmadas), new Date(), adiados.get(r.id))?.data ?? null
            // Se a ocorrência atrasada já é a data de um adiamento, mantém a data original guardada nele.
            const original = occ && occ === adiados.get(r.id) ? (originais.get(r.id) ?? occ) : occ
            return { id: r.id, original }
          }))
          setLembreteCount(vencidos.length)
          setShowLembreteNotif(true)
        }
      } catch { /* noop */ }
    }

    void Promise.all([
      checkUnseenPrio(),
      checkUnseenAtas(),
      checkAtasContratantes(),
      checkUnseenPdiConversa(),
      checkPdiNotif(),
      checkUnseenSugestoes(),
      checkUnseenEnquetes(),
      checkLembretesPendentes(),
      loadLegislacoesPendentes(profile.created_at),
      loadCampanhasPendentes(profile.created_at),
    ])

    // Campanha criada/excluída/editada (por aqui ou por outra pessoa): recarrega os avisos.
    const recarregarCampanhas = () => { void loadCampanhasPendentes(profile.created_at) }
    window.addEventListener('campanhas:atualizar', recarregarCampanhas)
    // Enquete respondida no Dashboard ou no módulo: tira do pop-up de pendentes
    const recarregarEnquetes = () => { void checkUnseenEnquetes() }
    window.addEventListener('enquetes:atualizar', recarregarEnquetes)

    let pollTimer: ReturnType<typeof setInterval> | null = null
    function startPoll() {
      if (pollTimer !== null) return
      // Backstop pro realtime abaixo (que já cobre pdi_ciclos ao vivo) — não precisa ser tão frequente.
      pollTimer = setInterval(() => {
        checkUnseenPdiConversa()
        checkPdiNotif()
        checkAtasContratantes()
      }, 120_000)
    }
    function stopPoll() {
      if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null }
    }
    startPoll()
    const onVisibilityChange = () => {
      if (document.hidden) stopPoll()
      else { startPoll(); void Promise.all([checkUnseenPdiConversa(), checkPdiNotif(), checkAtasContratantes()]) }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const channel = supabase
      .channel(`global-notif-${userId}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'prioridades_avisos' },
        (payload) => {
          const record = payload.new as PrioridadeNotif
          if (!record?.id) return
          setPrioQueue(prev => prev.some(p => p.id === record.id) ? prev : [...prev, record])
        }
      )
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'atas', filter: 'status=eq.Validada' },
        (payload) => {
          const record = payload.new as { id: string; data: string; titulo: string | null; status: string; created_at: string; autor_id: string | null }
          if (record?.status !== 'Validada' || !record?.id) return
          if (vendoComo || !ataNotificavel(record, userId, isColabOrTrainee, profile?.created_at)) return
          setAtaQueue(prev => prev.some(a => a.id === record.id) ? prev : [...prev, record])
          setUnreadAtas(prev =>
            prev.some(a => a.id === record.id) ? prev : [...prev, { id: record.id, data: record.data, titulo: record.titulo, created_at: record.created_at }]
          )
        }
      )
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'atas', filter: 'status=eq.Validada' },
        (payload) => {
          const record = payload.new as { id: string; data: string; titulo: string | null; status: string; created_at: string; autor_id: string | null }
          if (record?.status !== 'Validada' || !record?.id) return
          if (vendoComo || !ataNotificavel(record, userId, isColabOrTrainee, profile?.created_at)) return
          setAtaQueue(prev => prev.some(a => a.id === record.id) ? prev : [...prev, record])
          setUnreadAtas(prev =>
            prev.some(a => a.id === record.id) ? prev : [...prev, { id: record.id, data: record.data, titulo: record.titulo, created_at: record.created_at }]
          )
        }
      )
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'campanhas' },
        () => { recarregarCampanhas() }
      )
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'sugestoes' },
        (payload) => {
          if (isColabOrTrainee) return
          const record = payload.new as { id: string }
          if (!record?.id) return
          setSugestaoQueue(prev => prev.some(s => s.id === record.id) ? prev : [...prev, record])
        }
      )
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'enquetes', filter: 'status=eq.active' },
        // Recarrega pela API em vez de usar o registro: é ela que sabe se a enquete é para este usuário
        () => { void checkUnseenEnquetes() }
      )
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'enquetes', filter: 'status=eq.active' },
        () => { void checkUnseenEnquetes() }
      )
      .on('postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'pdi_ciclos' },
        (payload) => {
          if (!isColabOrTrainee) return
          const anterior = payload.old as { data_conversa?: string | null; autoavaliacao_salva?: boolean }
          const atual = payload.new as { id: string; pdi_id: string; data_conversa?: string | null; autoavaliacao_salva?: boolean }
          // Nova conversa agendada
          if (!anterior.data_conversa && atual.data_conversa) {
            setPdiConversaBanner({ cicloId: atual.id, pdiId: atual.pdi_id, dataConversa: atual.data_conversa! })
          }
          // Autoavaliação salva → limpa o banner imediatamente
          if (!anterior.autoavaliacao_salva && atual.autoavaliacao_salva) {
            setPdiConversaBanner(prev => prev?.cicloId === atual.id ? null : prev)
          }
        }
      )
      .subscribe()

    return () => {
      mounted = false
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('campanhas:atualizar', recarregarCampanhas)
      window.removeEventListener('enquetes:atualizar', recarregarEnquetes)
      stopPoll()
      supabase.removeChannel(channel)
    }
  }, [profile, isColabOrTrainee, vendoComo, loadLegislacoesPendentes, loadCampanhasPendentes])

  // Recarrega os avisos de atas/legislações só ao SAIR dessas telas (é lá que "lida" muda).
  // A carga inicial já acontece no efeito acima; antes, toda troca de tela refazia as duas consultas.
  const pathAnterior = useRef(pathname)
  useEffect(() => {
    const anterior = pathAnterior.current
    pathAnterior.current = pathname
    if (anterior === pathname || !profile) return
    if (anterior === '/atas') loadUnreadAtas(profile.id, profile.created_at)
    if (anterior === '/legislacoes') loadLegislacoesPendentes(profile.created_at)
    if (anterior === '/atas-contratantes') {
      fetch('/api/atas-contratantes/notificacoes')
        .then(r => r.ok ? r.json() : null)
        .then((d: AtaContratanteNotif[] | null) => { if (d) setAtaContratanteQueue(d) })
        .catch(() => {})
    }
  },[pathname, profile, isColabOrTrainee, loadUnreadAtas, loadLegislacoesPendentes])

  // Login e link público do questionário (respondente externo) aparecem sem o shell do sistema
  if (pathname === '/login' || pathname.startsWith('/questionario/')) return <>{children}</>

  const fullName = profile?.nome?.trim() || profile?.usuario?.trim() || '—'

  if (introVisible) {
    return <IntroScreen name={profile ? displayName(profile).split(' ')[0] : ''} isBirthday={isBirthdayToday} tema={temaSazonal} onDone={() => setIntroVisible(false)} />
  }

  function dismissTopPrio() {
    const top = prioQueue[0]
    if (!top || !profile) return
    void markPrioridadeVista(top.id, profile.id)
    setPrioQueue(prev => prev.slice(1))
  }

  function dismissTopAta() {
    // "Ver depois": fecha o popup, mas o banner persiste até a ata ser lida
    setAtaQueue(prev => prev.slice(1))
  }

  function handleLerAgora(ataId: string) {
    if (!profile) return
    void markAtaNotifVista(ataId, profile.id)
    setAtaQueue(prev => prev.slice(1))
    setUnreadAtas(prev => prev.filter(a => a.id !== ataId))
    router.push(`/atas?ata=${ataId}`)
  }

  function dismissTopAtaContratante() {
    // "Ver depois": volta a avisar na próxima carga até a ata ser aberta
    setAtaContratanteQueue(prev => prev.slice(1))
  }

  function handleLerAtaContratante(ataId: string) {
    setAtaContratanteQueue(prev => prev.filter(a => a.id !== ataId))
    fetch(`/api/atas-contratantes/${ataId}/leitura`, { method: 'POST' }).catch(() => {})
    router.push(`/atas-contratantes?ata=${ataId}`)
  }

  async function handleVerPdi() {
    if (!pdiConversaBanner) return
    const { cicloId, pdiId } = pdiConversaBanner
    // Não dispensa o banner — ele some apenas quando autoavaliação for salva
    try {
      await fetch(`/api/pdi/ciclos/${cicloId}/confirmar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversa_confirmada_em: new Date().toISOString() }),
      })
    } catch { /* noop */ }
    router.push(`/pdi/${pdiId}?tab=avaliacoes`)
  }

  async function handleVerPdiNotif() {
    if (!pdiNotifBanner) return
    const { pdiId } = pdiNotifBanner
    setPdiNotifBanner(null)
    try {
      await fetch(`/api/pdi/${pdiId}/notificacoes/vista`, { method: 'POST' })
    } catch { /* noop */ }
    router.push(`/pdi/${pdiId}?tab=avaliacoes`)
  }

  function dispensarPdiNotif() {
    if (!pdiNotifBanner || !profile) return
    dismissPdiNotifStorage(pdiNotifBanner.pdiId, profile.id)
    setPdiNotifBanner(null)
  }

  function handleVerPdiCriado() {
    if (!pdiCriadoNotif || !profile) return
    dismissPdiNotifStorage(pdiCriadoNotif.pdiId, profile.id)
    setPdiCriadoNotif(null)
    router.push('/pdi')
  }

  function dismissTopSugestao() {
    const top = sugestaoQueue[0]
    if (!top || !profile) return
    dismissSugestaoNotifStorage(top.id, profile.id)
    setSugestaoQueue(prev => prev.slice(1))
  }

  function handleVerSugestao() {
    const top = sugestaoQueue[0]
    if (!top || !profile) return
    dismissSugestaoNotifStorage(top.id, profile.id)
    setSugestaoQueue(prev => prev.slice(1))
    router.push('/sugestoes')
  }

  function dismissTopEnquete() {
    setEnqueteQueue(prev => prev.slice(1))
  }

  function handleResponderAgora() {
    const top = enqueteQueue[0]
    setEnqueteQueue(prev => prev.slice(1))
    router.push(top ? `/enquetes?enquete=${top.id}` : '/enquetes')
  }

  const showPrioNotif = prioQueue.length > 0
  const showAtaNotif = !vendoComo && !showPrioNotif && ataQueue.length > 0
  const showAtaContratanteNotif = !vendoComo && !showPrioNotif && !showAtaNotif && ataContratanteQueue.length > 0 && !pathname.startsWith('/atas-contratantes')
  const showSugestaoNotif = !showPrioNotif && !showAtaNotif && !showAtaContratanteNotif && sugestaoQueue.length > 0
  const showEnqueteNotif = !showPrioNotif && !showAtaNotif && !showAtaContratanteNotif && !showSugestaoNotif && enqueteQueue.length > 0
  const showLembrete = !showPrioNotif && !showAtaNotif && !showAtaContratanteNotif && !showSugestaoNotif && !showEnqueteNotif && showLembreteNotif

  const bannerAta = !vendoComo && pathname !== '/atas' && unreadAtas.length > 0 ? unreadAtas[0] : null
  const bannerPdiConversa = isColabOrTrainee && pdiConversaBanner && !pathname.startsWith('/pdi') ? pdiConversaBanner : null
  const bannerPdiNotif = isColabOrTrainee && pdiNotifBanner && !pdiCriadoNotif && !pathname.startsWith('/pdi') ? pdiNotifBanner : null

  const dtPdi = bannerPdiConversa ? new Date(bannerPdiConversa.dataConversa) : null
  const dataPdi = dtPdi?.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const horaPdi = dtPdi?.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

  return (
    <>
      {isBirthdayToday && (
        <style>{`@keyframes gt3-bday-shimmer { 0% { background-position: 0% 0; } 100% { background-position: 300% 0; } }`}</style>
      )}
      <div ref={containerRef} style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
        {splitActive && split.side === 'left' && (
          <PinnedPane
            path={split.path!}
            label={splitModules.find(m => m.path === split.path)?.label ?? split.path!}
            color={splitModules.find(m => m.path === split.path)?.color ?? '#1E3A6E'}
            width={`${split.ratio * 100}%`}
            onClose={() => setSplit(prev => ({ ...prev, open: false }))}
            onSwapSide={() => setSplit(prev => ({ ...prev, side: 'right' }))}
          />
        )}
        {splitActive && split.side === 'left' && <SplitDivider onMouseDown={startDrag} />}
        <div style={{
          position: 'relative', display: 'flex', flexDirection: 'column',
          flex: splitActive ? undefined : 1,
          width: splitActive ? `${(1 - split.ratio) * 100}%` : undefined,
          minWidth: 0, overflow: 'hidden',
        }}>
          <header className="gt3-header" style={{
            backgroundColor: '#fff', borderBottom: isBirthdayToday ? 'none' : '1px solid #E2E8F0',
            padding: '10px 24px', display: 'flex', alignItems: 'center',
            justifyContent: 'space-between', flexShrink: 0, gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                onClick={() => router.back()}
                className="gt3-voltar"
                title="Voltar"
                style={{
                  background: 'none', border: 'none', cursor: 'pointer',
                  color: '#A0AEC0', fontSize: 13, lineHeight: 1,
                  padding: '6px 10px', borderRadius: 6,
                  display: 'flex', alignItems: 'center', gap: 6,
                  transition: 'color 0.12s',
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = '#1E3A6E' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = '#A0AEC0' }}
              >
                <span style={{ fontSize: 16, lineHeight: 1 }}>←</span>
                <span>{breadcrumb}</span>
              </button>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {splitModules.length > 0 && (
                <SplitViewButton split={split} modules={splitModules} onChange={setSplit} />
              )}
              <VerComoPerfil />
              <HeaderSearch />
              <UserMenu name={isBirthdayToday ? `${fullName} 🎂` : fullName} onSignOut={signOut} onAlterarSenha={() => router.push('/perfil')} />
            </div>
          </header>

          <DecoracaoTopo dashboard={pathname === '/'} />

          {isBirthdayToday && (
            <div style={{
              height: 3, flexShrink: 0,
              background: 'linear-gradient(90deg, #D1AE6E, #E8A9C0, #2A4F96, #D1AE6E)',
              backgroundSize: '300% 100%',
              animation: 'gt3-bday-shimmer 6s linear infinite',
            }} />
          )}

          {bannerPdiNotif && (
            <div style={{
              backgroundColor: '#F0FFF4', borderBottom: '1px solid #6EE7B7',
              padding: '10px 24px', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', flexShrink: 0, gap: 12,
            }}>
              <span style={{ fontSize: 13, color: '#065F46' }}>
                📝 Seu PDI foi atualizado pelo gestor — verifique as notas e ações
                {bannerPdiNotif.dataAcao && (
                  <span style={{ marginLeft: 6, color: '#047857', fontWeight: 600 }}>
                    · adicionado em {new Date(bannerPdiNotif.dataAcao).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })}
                  </span>
                )}
              </span>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button onClick={handleVerPdiNotif} style={{
                  padding: '4px 14px', borderRadius: 6, border: 'none',
                  background: '#059669', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                }}>Ver PDI</button>
              </div>
            </div>
          )}

          {bannerPdiConversa && (
            <div style={{
              backgroundColor: '#FEF2F2', borderBottom: '2px solid #FCA5A5',
              padding: '10px 24px', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', flexShrink: 0, gap: 12,
            }}>
              <span style={{ fontSize: 13, color: '#7F1D1D', fontWeight: 500 }}>
                🔴 Conversa de PDI agendada para <strong>{dataPdi} às {horaPdi}</strong>
                {' — '}preencha sua autoavaliação antes da conversa
              </span>
              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                <button onClick={handleVerPdi} style={{
                  padding: '4px 14px', borderRadius: 6, border: 'none',
                  background: '#DC2626', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                }}>Ver PDI</button>
              </div>
            </div>
          )}

          {bannerAta && (
            <div style={{
              backgroundColor: '#FFFBEB', borderBottom: '2px solid #F59E0B',
              padding: '10px 24px', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', flexShrink: 0, gap: 12,
            }}>
              <span style={{ fontSize: 13, color: '#92400E', fontWeight: 500 }}>
                📋 Leitura pendente:{' '}
                <strong>{bannerAta.titulo?.trim() || `Ata de ${bannerAta.data}`}</strong>
                <span style={{ fontWeight: 400, marginLeft: 6 }}>— confirme a leitura para dispensar este aviso</span>
              </span>
              <button
                onClick={() => router.push(`/atas?ata=${bannerAta.id}`)}
                style={{
                  padding: '4px 14px', borderRadius: 6, border: 'none',
                  background: '#D97706', color: '#fff', fontSize: 12,
                  fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                }}
              >
                Ler agora
              </button>
            </div>
          )}

          {pathname !== '/legislacoes' && legislacoesPendentes > 0 && (
            <div style={{
              backgroundColor: '#FEF3C7', borderBottom: '2px solid #F59E0B',
              padding: '10px 24px', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', flexShrink: 0, gap: 12,
            }}>
              <span style={{ fontSize: 13, color: '#92400E', fontWeight: 500 }}>
                📜 {legislacoesPendentes === 1
                  ? '1 legislação aguarda confirmação de leitura'
                  : `${legislacoesPendentes} legislações aguardam confirmação de leitura`}
                <span style={{ fontWeight: 400, marginLeft: 6 }}>— confirme para dispensar este aviso</span>
              </span>
              <button
                onClick={() => router.push('/legislacoes')}
                style={{
                  padding: '4px 14px', borderRadius: 6, border: 'none',
                  background: '#D97706', color: '#fff', fontSize: 12,
                  fontWeight: 600, cursor: 'pointer', flexShrink: 0,
                }}
              >
                Ver agora
              </button>
            </div>
          )}

          {/* Campanhas: uma barra por campanha pendente, na cor escolhida — só some ao abrir o link. */}
          {campanhasPendentes.map(c => {
            const fg = corTextoSobre(c.cor || '#B45309')
            return (
              <div key={c.id} style={{
                backgroundColor: c.cor || '#B45309', color: fg,
                padding: '10px 24px', display: 'flex', alignItems: 'center',
                justifyContent: 'space-between', flexShrink: 0, gap: 12,
              }}>
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  📣 {c.titulo}
                  <span style={{ fontWeight: 400, marginLeft: 6, opacity: .9 }}>— abra a divulgação para dispensar este aviso</span>
                </span>
                <button
                  onClick={() => abrirCampanha(c)}
                  style={{
                    padding: '4px 14px', borderRadius: 6, border: 'none',
                    background: fg, color: c.cor || '#B45309', fontSize: 12,
                    fontWeight: 700, cursor: 'pointer', flexShrink: 0,
                  }}
                >
                  Abrir divulgação ↗
                </button>
              </div>
            )
          })}

          <Tabbar />

          <TabContentCache
            pathname={pathname}
            content={children}
            mainStyle={{ flex: 1, overflow: 'auto', backgroundColor: '#F4F6FA', padding: 24, paddingBottom: 80 }}
            componentMap={MODULE_COMPONENT_MAP}
          />

          {/* Cronômetro do Custo de Servir: continua rodando fora do módulo */}
          <CsTimerFloat />
          {/* Custo de Servir: aviso da amostragem do trabalho (camada 3), só em amostragem ativa */}
          <CsAmostraAviso />
          {/* PDI: pop-ups de acompanhamento configurados pela gestão no PDI da pessoa */}
          <PdiPopupAviso />
          {/* Assistente GT3: botão flutuante "Perguntar ao sistema" (bot de regras, sem IA) */}
          {(ASSISTENTE_PARA_TODOS || profile?.papel === 'admin') && <Assistente />}

          {pathname === '/' && (
            <div data-assistente-evitar style={{
              position: 'absolute', bottom: 0,
              left: 0, right: 0, zIndex: 100,
            }}>
              <QuoteBanner />
            </div>
          )}

          {/* Hover-mode sidebar overlay — ancorado a esta coluna (não à viewport),
              para acompanhar o app principal quando ele fica do lado direito na tela dividida. */}
          <div style={{
            position: 'absolute',
            left: 0, top: 0,
            height: '100%',
            width: 220,
            zIndex: 200,
            pointerEvents: 'none',
          }}>
            {/* Trigger pill — visible when sidebar is hidden */}
            <div
              onMouseEnter={() => setHoverVisible(true)}
              className="gt3-pill"
              style={{
                position: 'absolute',
                left: 0,
                top: pathname === '/' ? '50%' : 'auto',
                bottom: pathname === '/' ? 'auto' : '24px',
                transform: pathname === '/' ? 'translateY(-50%)' : 'none',
                transition: 'opacity 0.2s, top 0.25s ease, transform 0.25s ease',
                pointerEvents: hoverVisible ? 'none' : 'auto',
                opacity: hoverVisible ? 0 : 1,
                cursor: 'pointer',
                background: isBirthdayToday
                  ? 'linear-gradient(135deg, #1E3A6E, #6A3B6E)'
                  : '#1E3A6E',
                borderRadius: '0 20px 20px 0',
                padding: '10px 12px 10px 8px',
                boxShadow: isBirthdayToday ? '2px 0 10px rgba(209,174,110,0.45)' : '2px 0 10px rgba(0,0,0,0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
            >
              <span style={{
                color: '#fff',
                fontWeight: 700,
                fontSize: 14,
                letterSpacing: 1,
                lineHeight: 1,
              }}>GT3</span>
              {isBirthdayToday && <span style={{ fontSize: 13, lineHeight: 1 }}>🎂</span>}
              <Gorro className="gt3-pill-gorro" size={26} />
            </div>

            {/* Sidebar overlay — slides in on hover */}
            <div
              onMouseLeave={() => setHoverVisible(false)}
              style={{
                position: 'absolute',
                left: 0, top: 0,
                height: '100%',
                width: '100%',
                transform: hoverVisible ? 'translateX(0)' : 'translateX(-100%)',
                transition: 'transform 0.25s ease',
                pointerEvents: hoverVisible ? 'auto' : 'none',
                boxShadow: hoverVisible ? '4px 0 20px rgba(0,0,0,0.3)' : 'none',
              }}
            >
              <Sidebar
                collapsed={false}
                onToggle={() => {}}
                mode="hover"
              />
            </div>
          </div>
        </div>
        {splitActive && split.side === 'right' && <SplitDivider onMouseDown={startDrag} />}
        {splitActive && split.side === 'right' && (
          <PinnedPane
            path={split.path!}
            label={splitModules.find(m => m.path === split.path)?.label ?? split.path!}
            color={splitModules.find(m => m.path === split.path)?.color ?? '#1E3A6E'}
            width={`${split.ratio * 100}%`}
            onClose={() => setSplit(prev => ({ ...prev, open: false }))}
            onSwapSide={() => setSplit(prev => ({ ...prev, side: 'left' }))}
          />
        )}
      </div>

      {showPrioNotif && (
        <PrioridadeNotificacao empresa={prioQueue[0].empresa} onOk={dismissTopPrio} />
      )}
      {showAtaNotif && (
        <AtaNotificacao
          ataId={ataQueue[0].id}
          data={ataQueue[0].data}
          titulo={ataQueue[0].titulo}
          onLerAgora={handleLerAgora}
          onVerDepois={dismissTopAta}
        />
      )}
      {showAtaContratanteNotif && (
        <AtaNotificacao
          ataId={ataContratanteQueue[0].id}
          data={ataContratanteQueue[0].data.split('-').reverse().join('/')}
          titulo={ataContratanteQueue[0].titulo}
          rotulo="Nova Ata de Contratante Validada"
          detalhe={ataContratanteQueue[0].cliente}
          onLerAgora={handleLerAtaContratante}
          onVerDepois={dismissTopAtaContratante}
        />
      )}
      {showSugestaoNotif && (
        <SugestaoNotificacao
          onVerSugestao={handleVerSugestao}
          onVerDepois={dismissTopSugestao}
        />
      )}
      {showEnqueteNotif && (
        <EnqueteNotificacao
          titulo={enqueteQueue[0].titulo}
          onResponderAgora={handleResponderAgora}
          onVerDepois={dismissTopEnquete}
        />
      )}
      {showLembrete && profile && (
        <LembreteNotificacao
          count={lembreteCount}
          onVerAgora={() => {
            setShowLembreteNotif(false)
            snoozeLembreteNotifStorage(profile.id, new Date().toISOString().split('T')[0])
            router.push('/lembretes')
          }}
          onAdiar={ateIso => {
            setShowLembreteNotif(false)
            snoozeLembreteNotifStorage(profile.id, ateIso)
            if (lembretesVencidos.length === 0) return
            void createClient().from('lembretes_adiamentos').upsert(
              lembretesVencidos.map(v => ({ lembrete_id: v.id, usuario_id: profile.id, mostrar_a_partir_de: ateIso, adiado: true, data_original: v.original })),
              { onConflict: 'lembrete_id,usuario_id' },
            ).then(({ error }) => { if (error) console.error('Erro ao adiar lembretes:', error.message) })
          }}
          onDescartar={() => {
            setShowLembreteNotif(false)
            snoozeLembreteNotifStorage(profile.id, new Date().toISOString().split('T')[0])
          }}
        />
      )}

      {pdiCriadoNotif && (
        <PdiCriadoNotificacao onVerAgora={handleVerPdiCriado} />
      )}
    </>
  )
}

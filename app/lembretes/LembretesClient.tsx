'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useUser } from '../components/UserContext'
import { createClient } from '../lib/supabase'
import { PERIODS, type Period, dataConfirmada, fimDoMes, findMonthOccurrences, isLembreteOverdue, mesReferenciaDe, ocorrenciaVigente } from '../lib/lembretes'

// ─── Types ────────────────────────────────────────────────────────────────────

const PERIOD_LABEL: Record<Period, string> = {
  unico: 'Único', diario: 'Diário', semanal: 'Semanal', mensal: 'Mensal',
  trimestral: 'Trimestral', semestral: 'Semestral', anual: 'Anual',
  mensal_dia_semana: 'Mensal (dia da semana)',
}
const ORDINAL_LABEL: Record<number, string> = { 1: '1ª', 2: '2ª', 3: '3ª', 4: '4ª', [-1]: 'Última' }
const ORDINAL_OPTIONS = [1, 2, 3, 4, -1]

const MONTHS = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
const WEEKDAYS = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb']
const WEEKDAY_FULL = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado']

type Visibilidade = 'todos' | 'proprio' | 'selecionados'

type Lembrete = {
  id: string
  titulo: string
  descricao: string | null
  periodo: Period
  data_inicio: string
  hora_inicio: string | null
  dia_semana: number | null
  semana_ordinal: number | null
  concluido: boolean
  criado_por: string | null
  created_at: string
  visibilidade: Visibilidade
  destinatarios: string[] | null
  /** Dias de antecedência do aviso no Dashboard: 0 = só no dia; null = padrão antigo (3) */
  dias_aviso?: number | null
  /** Ocorrências (YYYY-MM-DD) já finalizadas com OK */
  confirmadas: string[]
}

type UserOption = { id: string; nome: string | null; usuario: string | null; papel: string | null }

type HistoricoRow = {
  id: string
  lembrete_id: string
  lembrete_titulo: string
  usuario_id: string
  usuario_nome: string
  usuario_login: string
  mes_referencia: string
  data_ocorrencia: string | null
  created_at: string
}

// ─── Date helpers ─────────────────────────────────────────────────────────────

function todayLocal(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function parseDate(s: string): Date {
  return new Date(s + 'T00:00:00')
}

function fmtDateStr(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function fmtBR(s: string): string {
  const [y, m, d] = s.split('-')
  return `${d}/${m}/${y}`
}

function mesReferenciaAtual(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`
}

function formatDatetime(iso: string): string {
  const dt = new Date(iso)
  const date = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
  const time = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${date} às ${time}`
}

// ─── Component ────────────────────────────────────────────────────────────────

const emptyForm = {
  titulo: '', descricao: '', periodo: 'unico' as Period, data_inicio: fmtDateStr(new Date()), hora_inicio: '',
  dia_semana: 1 as number, semana_ordinal: 1 as number,
  visibilidade: 'proprio' as Visibilidade, destinatarios: [] as string[],
  avisoModo: 'custom' as 'dia' | 'custom', avisoDias: '3',
}

export default function LembretesClient() {
  const { profile } = useUser()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [lembretes, setLembretes] = useState<Lembrete[]>([])
  const [historico, setHistorico] = useState<HistoricoRow[]>([])
  const [loading, setLoading] = useState(true)
  const [ativosExpanded, setAtivosExpanded] = useState(true)
  const [finalizadosExpanded, setFinalizadosExpanded] = useState(false)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  // Data do calendário em que o lembrete foi clicado — o OK do modal finaliza essa ocorrência.
  const [editingOcc, setEditingOcc] = useState<string | null>(null)
  const [dragOverDs, setDragOverDs] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [calYear, setCalYear] = useState(new Date().getFullYear())
  const [calMonth, setCalMonth] = useState(new Date().getMonth())
  const [confirmandoIds, setConfirmandoIds] = useState<Set<string>>(new Set())
  const [histExpanded, setHistExpanded] = useState(false)
  const [calHistorico, setCalHistorico] = useState<HistoricoRow[]>([])
  const [calHistoricoLoading, setCalHistoricoLoading] = useState(false)
  const [users, setUsers] = useState<UserOption[]>([])
  // Data para a qual o usuário adiou cada lembrete (Adiar no Dashboard ou no pop-up) — o lembrete
  // aparece nessa data no calendário e nas listas, em vez da ocorrência original.
  const [adiadosMap, setAdiadosMap] = useState<Record<string, string>>({})
  const [userSearch, setUserSearch] = useState('')

  // ── Lembretes de outros (gestor/admin) ─────────────────────────────────────
  const papel = profile?.papel ?? ''
  const isGestorOrAdmin = papel === 'gestor' || papel === 'admin'

  const [outrosOpen, setOutrosOpen] = useState(false)
  const [outrosUserId, setOutrosUserId] = useState<string | null>(null)
  const [outrosData, setOutrosData] = useState<{ lembretes: Lembrete[]; historico: { lembrete_id: string; created_at: string }[] } | null>(null)
  const [outrosLoading, setOutrosLoading] = useState(false)
  const [outrosUserSearch, setOutrosUserSearch] = useState('')
  // IDs de colaboradores com lembrete próprio ainda pendente neste mês — bolinha na lista.
  const [equipeAtivos, setEquipeAtivos] = useState<Set<string>>(new Set())

  // ── Confirmados neste mês (por qualquer usuário) ───────────────────────────

  const confirmedIds = useMemo(() => {
    return new Set(historico.map(h => h.lembrete_id))
  }, [historico])

  // Ocorrência que representa o lembrete agora, já com o adiamento aplicado.
  function vigenteDe(r: Lembrete) {
    return ocorrenciaVigente(r, new Set(r.confirmadas), new Date(), adiadosMap[r.id])
  }

  // Ativo = tem ocorrência vencida ou ainda neste mês. Ao dar OK, a recorrência continua ativa
  // só se a próxima ocorrência cair neste mês.
  function isAtivo(r: Lembrete) {
    const v = vigenteDe(r)
    return !!v && v.data <= fimDoMes()
  }

  function isDone(r: Lembrete) { return !isAtivo(r) && confirmedIds.has(r.id) }

  function isOverdue(r: Lembrete) {
    return isLembreteOverdue(r, new Set(r.confirmadas), new Date(), adiadosMap[r.id])
  }

  function ocorrenciaAtual(r: Lembrete): Date | null {
    const v = vigenteDe(r)
    return v ? parseDate(v.data) : null
  }

  function isToday(r: Lembrete) {
    return !isDone(r) && vigenteDe(r)?.data === fmtDateStr(todayLocal())
  }

  // ── Load ───────────────────────────────────────────────────────────────────

  const load = useCallback(async () => {
    try {
      const supabase = createClient()
      const mesRef = mesReferenciaAtual()
      const baseQuery = supabase
        .from('lembretes_historico')
        .select('id, lembrete_id, lembrete_titulo, usuario_id, usuario_nome, usuario_login, mes_referencia, data_ocorrencia, created_at')
        // Inclui o OK dado neste mês numa ocorrência vencida de um mês anterior.
        .or(`mes_referencia.eq.${mesRef},created_at.gte.${mesRef}`)
        .order('created_at', { ascending: false })
      const histQuery = !isGestorOrAdmin && profile?.id ? baseQuery.eq('usuario_id', profile.id) : baseQuery
      const [lembretesRes, { data: histData }, adiRes] = await Promise.all([
        fetch('/api/lembretes'),
        histQuery,
        profile?.id
          ? supabase.from('lembretes_adiamentos').select('lembrete_id, mostrar_a_partir_de').eq('usuario_id', profile.id).eq('adiado', true)
          : Promise.resolve({ data: null }),
      ])
      const adiMap: Record<string, string> = {}
      for (const row of (adiRes.data ?? []) as { lembrete_id: string; mostrar_a_partir_de: string }[]) adiMap[row.lembrete_id] = row.mostrar_a_partir_de
      setAdiadosMap(adiMap)
      if (lembretesRes.ok) setLembretes(await lembretesRes.json())
      const hist = histData ?? []
      setHistorico(hist)
      setCalHistorico(hist)
    } catch { /* noop */ } finally {
      setLoading(false)
    }
  }, [isGestorOrAdmin, profile?.id])

  // O módulo fica montado (escondido) quando se troca de aba — sem recarregar ao voltar, um OK dado
  // no dashboard não aparecia aqui. Por isso recarrega também quando a rota muda (ao voltar para
  // /lembretes) e, no efeito seguinte, quando alguém confirma/edita/exclui.
  const pathname = usePathname()
  useEffect(() => { void load() }, [load, pathname])
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (pathname === '/lembretes') setAtivosExpanded(true) }, [pathname])

  useEffect(() => {
    const supabase = createClient()
    // Evento com a aba escondida é ignorado: o onFocus abaixo recarrega uma vez ao voltar.
    const seVisivel = () => { if (document.visibilityState === 'visible') void load() }
    const ch = supabase
      .channel(`lembretes-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lembretes_historico' }, seVisivel)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lembretes' }, seVisivel)
      .subscribe()
    const onFocus = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onFocus)
      void supabase.removeChannel(ch)
    }
  }, [load])

  // Abre direto para edição quando vem de um link do dashboard (?edit=<id>).
  useEffect(() => {
    if (loading) return
    const editId = searchParams.get('edit')
    if (!editId) return
    const r = lembretes.find(x => x.id === editId)
    if (r) openEdit(r)
    router.replace('/lembretes')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, lembretes, searchParams])

  // "+ Novo" do Dashboard (?novo=1): abre direto a tela de novo lembrete.
  useEffect(() => {
    if (loading || searchParams.get('novo') !== '1') return
    openNew()
    router.replace('/lembretes')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, searchParams])

  // Vem do widget "Lembretes" do Dashboard (?highlight=<id>) — não abre popup,
  // só expande "Lembretes ativos", rola até o card e destaca ele por um instante.
  function highlightLembrete(id: string) {
    setAtivosExpanded(true)
    setHighlightId(id)
  }
  useEffect(() => {
    if (loading) return
    const id = searchParams.get('highlight')
    if (!id) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    highlightLembrete(id)
    router.replace('/lembretes')
    const timer = setTimeout(() => {
      document.getElementById(`lembrete-card-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 150)
    const clearTimer = setTimeout(() => setHighlightId(null), 2600)
    return () => { clearTimeout(timer); clearTimeout(clearTimer) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, searchParams])

  // Abre direto no modal "outros" para um colaborador quando vem do widget de
  // equipe no dashboard (?outros=<userId>).
  useEffect(() => {
    if (loading || !isGestorOrAdmin) return
    const outrosId = searchParams.get('outros')
    if (!outrosId) return
    void (async () => {
      await openOutros()
      await loadOutros(outrosId)
    })()
    router.replace('/lembretes')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, isGestorOrAdmin, searchParams])

  useEffect(() => {
    const today = new Date()
    if (calYear === today.getFullYear() && calMonth === today.getMonth()) {
      setCalHistorico(historico)
      return
    }
    setCalHistoricoLoading(true)
    const mesRef = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-01`
    const supabase = createClient()
    const baseQuery = supabase
      .from('lembretes_historico')
      .select('id, lembrete_id, lembrete_titulo, usuario_id, usuario_nome, usuario_login, mes_referencia, data_ocorrencia, created_at')
      .eq('mes_referencia', mesRef)
      .order('created_at', { ascending: false })
    const calQuery = !isGestorOrAdmin && profile?.id ? baseQuery.eq('usuario_id', profile.id) : baseQuery
    calQuery.then(({ data }) => {
      setCalHistorico(data ?? [])
      setCalHistoricoLoading(false)
    })
  }, [calYear, calMonth, historico, isGestorOrAdmin, profile?.id])

  // ── Mês atual ──────────────────────────────────────────────────────────────

  const now = useMemo(() => new Date(), [])

  const currentMonthLembretes = useMemo(() =>
    lembretes.filter(r => isAtivo(r) || confirmedIds.has(r.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lembretes, adiadosMap, confirmedIds]
  )

  // ── Stats ──────────────────────────────────────────────────────────────────

  const total      = currentMonthLembretes.length
  const atrasados  = currentMonthLembretes.filter(r => isOverdue(r)).length
  const hoje       = currentMonthLembretes.filter(r => isToday(r)).length
  const concluidos = currentMonthLembretes.filter(r => isDone(r)).length

  // ── Ativos / Finalizados (gavetas) ──────────────────────────────────────────

  function matchesSearch(r: Lembrete): boolean {
    if (!search) return true
    const q = search.toLowerCase()
    return r.titulo.toLowerCase().includes(q) || (r.descricao ?? '').toLowerCase().includes(q)
  }

  const ativosList = currentMonthLembretes
    .filter(r => !isDone(r))
    .filter(matchesSearch)
    .sort((a, b) => {
      const ao = isOverdue(a), bo = isOverdue(b)
      const at = isToday(a),   bt = isToday(b)
      if (ao && !bo) return -1; if (!ao && bo) return 1
      if (at && !bt) return -1; if (!at && bt) return 1
      const aOcc = ocorrenciaAtual(a)
      const bOcc = ocorrenciaAtual(b)
      return (aOcc?.getTime() ?? 0) - (bOcc?.getTime() ?? 0)
    })

  const finalizadosList = currentMonthLembretes
    .filter(r => isDone(r))
    .filter(matchesSearch)
    .sort((a, b) => {
      const ah = historico.find(h => h.lembrete_id === a.id)
      const bh = historico.find(h => h.lembrete_id === b.id)
      return (bh ? new Date(bh.created_at).getTime() : 0) - (ah ? new Date(ah.created_at).getTime() : 0)
    })

  // ── CRUD ───────────────────────────────────────────────────────────────────

  async function handleSave() {
    if (!form.titulo.trim()) return
    setSaving(true)
    try {
      if (editingId) {
        const res = await fetch(`/api/lembretes/${editingId}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            titulo: form.titulo, descricao: form.descricao, periodo: form.periodo, data_inicio: form.data_inicio, hora_inicio: form.hora_inicio || null,
            dia_semana: form.periodo === 'mensal_dia_semana' ? form.dia_semana : null,
            semana_ordinal: form.periodo === 'mensal_dia_semana' ? form.semana_ordinal : null,
            visibilidade: form.visibilidade, destinatarios: form.visibilidade === 'selecionados' ? form.destinatarios : null,
            dias_aviso: diasAvisoDoForm(),
          }),
        })
        if (res.ok) {
          const updated: Omit<Lembrete, 'confirmadas'> = await res.json()
          setLembretes(prev => prev.map(r => r.id === editingId ? { ...r, ...updated } : r))
          // Reagendar apaga os adiamentos da data antiga: relê para sair de "Atrasados" na hora.
          void load()
        }
      } else {
        const res = await fetch('/api/lembretes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            titulo: form.titulo, descricao: form.descricao, periodo: form.periodo, data_inicio: form.data_inicio, hora_inicio: form.hora_inicio || null,
            dia_semana: form.periodo === 'mensal_dia_semana' ? form.dia_semana : null,
            semana_ordinal: form.periodo === 'mensal_dia_semana' ? form.semana_ordinal : null,
            visibilidade: form.visibilidade, destinatarios: form.visibilidade === 'selecionados' ? form.destinatarios : null,
            dias_aviso: diasAvisoDoForm(),
          }),
        })
        if (res.ok) {
          const created: Lembrete = await res.json()
          setLembretes(prev => [...prev, created])
        }
      }
      setModalOpen(false)
    } finally {
      setSaving(false)
    }
  }

  // ── Confirmar (OK) ─────────────────────────────────────────────────────────

  /** Ocorrência da série que corresponde a uma data do calendário (a vigente pode estar adiada). */
  function serieDaData(r: Lembrete, ds: string): string {
    const v = vigenteDe(r)
    return v && ds === v.data ? v.serie : ds
  }

  async function handleConfirm(r: Lembrete, serieAlvo?: string): Promise<boolean> {
    if (!profile) return false
    if (confirmandoIds.has(r.id)) return false
    const vigente = vigenteDe(r)
    const serie = serieAlvo ?? vigente?.serie
    if (!serie) return false
    setConfirmandoIds(prev => new Set([...prev, r.id]))
    try {
      const supabase = createClient()
      const mesRef = mesReferenciaDe(serie)
      const { error } = await supabase
        .from('lembretes_historico')
        .insert({
          lembrete_id: r.id,
          lembrete_titulo: r.titulo,
          usuario_id: profile.id,
          usuario_nome: profile.nome ?? profile.usuario ?? 'Usuário',
          usuario_login: profile.usuario ?? profile.email ?? profile.nome ?? 'Usuário',
          mes_referencia: mesRef,
          data_ocorrencia: serie,
        })

      if (error) {
        // Já confirmada (ex.: pelo dashboard) mas a tela estava desatualizada: só sincroniza.
        if (error.code === '23505') {
          await load()
          setFinalizadosExpanded(true)
          setHistExpanded(true)
        }
        return false
      }

      const novaEntrada: HistoricoRow = {
        id: crypto.randomUUID(),
        lembrete_id: r.id,
        lembrete_titulo: r.titulo,
        usuario_id: profile.id,
        usuario_nome: profile.nome ?? profile.usuario ?? 'Usuário',
        usuario_login: profile.usuario ?? profile.email ?? 'Usuário',
        mes_referencia: mesRef,
        data_ocorrencia: serie,
        created_at: new Date().toISOString(),
      }
      // O adiamento era desta ocorrência: não pode valer para a próxima.
      if (serie === vigente?.serie) {
        await supabase.from('lembretes_adiamentos').delete().eq('lembrete_id', r.id).eq('usuario_id', profile.id)
        setAdiadosMap(prev => { const n = { ...prev }; delete n[r.id]; return n })
      }
      setLembretes(prev => prev.map(x => x.id === r.id ? { ...x, confirmadas: [...x.confirmadas, serie] } : x))
      setHistorico(prev => [novaEntrada, ...prev])
      setCalHistorico(prev => [novaEntrada, ...prev])
      setFinalizadosExpanded(true)
      setHistExpanded(true)
      return true
    } finally {
      setConfirmandoIds(prev => { const n = new Set(prev); n.delete(r.id); return n })
    }
  }

  async function handleDelete(id: string): Promise<boolean> {
    if (!confirm('Excluir este lembrete?')) return false
    const res = await fetch(`/api/lembretes/${id}`, { method: 'DELETE' })
    if (res.ok) setLembretes(prev => prev.filter(r => r.id !== id))
    return res.ok
  }

  // ── Arrastar no calendário: muda a data e mantém o horário ─────────────────

  function podeArrastar(r: Lembrete, ds: string): boolean {
    return !calConfirmadas.has(`${r.id}|${ds}`)
  }

  function addDias(ds: string, n: number): string {
    const d = parseDate(ds)
    d.setDate(d.getDate() + n)
    return fmtDateStr(d)
  }

  async function moverLembrete(id: string, de: string, para: string) {
    const r = lembretes.find(x => x.id === id)
    if (!r || de === para) return
    const delta = Math.round((parseDate(para).getTime() - parseDate(de).getTime()) / 86400000)
    let body: Record<string, unknown>
    if (r.periodo === 'unico' || r.periodo === 'diario') {
      body = { periodo: r.periodo, data_inicio: para }
    } else {
      if (!confirm(`"${r.titulo}" é recorrente. Mover toda a série para ${fmtBR(para)}? O horário é mantido.`)) return
      if (r.periodo === 'mensal_dia_semana') {
        const alvo = parseDate(para)
        const ord = Math.ceil(alvo.getDate() / 7)
        body = {
          periodo: r.periodo,
          data_inicio: para < r.data_inicio ? para : r.data_inicio,
          dia_semana: alvo.getDay(),
          semana_ordinal: ord > 4 ? -1 : ord,
        }
      } else {
        body = { periodo: r.periodo, data_inicio: addDias(r.data_inicio, delta) }
      }
    }
    const res = await fetch(`/api/lembretes/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    if (res.ok) {
      const updated: Omit<Lembrete, 'confirmadas'> = await res.json()
      setLembretes(prev => prev.map(x => x.id === id ? { ...x, ...updated } : x))
      // Mudar a data apaga adiamentos da data antiga: relê.
      void load()
    } else alert('Não foi possível mover o lembrete.')
  }

  async function loadUsers() {
    if (users.length > 0) return
    try {
      const res = await fetch('/api/lembretes/usuarios')
      if (res.ok) setUsers(await res.json())
    } catch { /* noop */ }
  }

  function openNew() {
    setEditingId(null)
    setEditingOcc(null)
    setForm({ ...emptyForm, data_inicio: fmtDateStr(new Date()) })
    setUserSearch('')
    setModalOpen(true)
    void loadUsers()
  }

  function openNewOnDate(dataIso: string) {
    setEditingId(null)
    setEditingOcc(null)
    setForm({ ...emptyForm, data_inicio: dataIso })
    setUserSearch('')
    setModalOpen(true)
    void loadUsers()
  }

  /** Máximo de dias de antecedência: de hoje (dia do cadastro/edição) até a data do lembrete. */
  const maxDiasAviso = (() => {
    const h = new Date(); h.setHours(0, 0, 0, 0)
    return Math.max(0, Math.round((parseDate(form.data_inicio).getTime() - h.getTime()) / 86400000))
  })()
  function diasAvisoDoForm(): number {
    if (form.avisoModo === 'dia') return 0
    const n = Math.floor(Number(form.avisoDias))
    return Math.min(maxDiasAviso, Number.isFinite(n) && n > 0 ? n : 0)
  }

  function openEdit(r: Lembrete, occ?: string) {
    setEditingId(r.id)
    setEditingOcc(occ ?? null)
    setForm({
      titulo: r.titulo, descricao: r.descricao ?? '', periodo: r.periodo, data_inicio: r.data_inicio, hora_inicio: r.hora_inicio ?? '',
      dia_semana: r.dia_semana ?? 1, semana_ordinal: r.semana_ordinal ?? 1,
      visibilidade: r.visibilidade ?? 'todos', destinatarios: r.destinatarios ?? [],
      avisoModo: r.dias_aviso === 0 ? 'dia' : 'custom', avisoDias: String(r.dias_aviso ?? 3),
    })
    setUserSearch('')
    setModalOpen(true)
    void loadUsers()
  }

  // ── Outros: carregar ao selecionar usuário ─────────────────────────────────

  async function loadOutros(userId: string) {
    setOutrosUserId(userId)
    setOutrosData(null)
    setOutrosLoading(true)
    try {
      const res = await fetch(`/api/lembretes/outros?userId=${userId}`)
      if (res.ok) setOutrosData(await res.json())
    } finally {
      setOutrosLoading(false)
    }
  }

  async function openOutros() {
    setOutrosOpen(true)
    setOutrosUserId(null)
    setOutrosData(null)
    setOutrosUserSearch('')
    if (users.length === 0) {
      try {
        const res = await fetch('/api/lembretes/usuarios')
        if (res.ok) setUsers(await res.json())
      } catch { /* noop */ }
    }
    try {
      const res = await fetch('/api/lembretes/equipe-ativos')
      if (res.ok) setEquipeAtivos(new Set(await res.json() as string[]))
    } catch { /* noop */ }
  }

  // ── Calendar ───────────────────────────────────────────────────────────────

  const calDayMap = useMemo(() => {
    const map = new Map<string, Lembrete[]>()
    for (const r of lembretes) {
      for (const ds of findMonthOccurrences(r, calYear, calMonth, vigenteDe(r))) {
        const arr = map.get(ds) ?? []
        arr.push(r)
        map.set(ds, arr)
      }
    }
    return map
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lembretes, calYear, calMonth, adiadosMap])

  // Ocorrências confirmadas no mês do calendário, como "lembrete|data": a recorrência finalizada
  // num dia continua pendente nas datas seguintes.
  const calConfirmadas = useMemo(() => {
    const keys = new Set<string>()
    if (calHistoricoLoading) return keys
    for (const h of calHistorico) {
      const r = lembretes.find(x => x.id === h.lembrete_id)
      const ds = r ? dataConfirmada(r, h) : null
      if (ds) keys.add(`${h.lembrete_id}|${ds}`)
    }
    return keys
  }, [calHistorico, calHistoricoLoading, lembretes])

  const calFirstDay  = new Date(calYear, calMonth, 1).getDay()
  const calTotalDays = new Date(calYear, calMonth + 1, 0).getDate()
  const todayStr     = fmtDateStr(todayLocal())

  function calDateStr(d: number): string {
    return `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  // ── Colors ─────────────────────────────────────────────────────────────────

  const INK      = '#2A4F96'
  const WARN     = '#B85C1A'
  const GOLD     = '#D1AE6E'
  const OK_GREEN = '#22C55E'
  const OK_TEXT  = '#15803D'
  const BORDER   = '#E0DDD6'
  const TEXT     = '#1C1B18'
  const TEXT_MID   = '#5C5A54'
  const TEXT_FAINT = '#A8A59D'
  const SURFACE2   = '#EFEFEB'

  function cardBorderColor(r: Lembrete): string {
    if (isDone(r)) return OK_GREEN
    if (isOverdue(r)) return WARN
    if (isToday(r)) return GOLD
    return INK
  }

  function renderLembreteCard(r: Lembrete) {
    const done     = isDone(r)
    const overdue  = isOverdue(r)
    const todayFlag = isToday(r)
    const occDate  = ocorrenciaAtual(r)
    const occStr   = occDate ? fmtDateStr(occDate) : r.data_inicio
    const confirmando = confirmandoIds.has(r.id)

    // Quem confirmou (o primeiro registro do histórico para este lembrete)
    const cnf = historico.find(h => h.lembrete_id === r.id)
    const highlighted = highlightId === r.id

    return (
      <div key={r.id} id={`lembrete-card-${r.id}`} style={{
        background: highlighted ? '#FFF3D9' : done ? '#F0FDF4' : '#fff',
        border: `1px solid ${highlighted ? GOLD : done ? '#86EFAC' : BORDER}`,
        borderLeft: `3px solid ${cardBorderColor(r)}`,
        borderRadius: 10,
        padding: '14px 16px',
        display: 'flex', alignItems: 'flex-start', gap: 14,
        boxShadow: highlighted ? '0 0 0 3px rgba(209,174,110,0.45)' : 'none',
        transition: 'background 0.6s, border-color 0.6s, box-shadow 0.6s',
      }}>
        {/* Body */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: done ? 2 : 4 }}>
            {done && <span style={{ fontSize: 16, lineHeight: 1 }}>✅</span>}
            <span style={{ fontSize: 15, fontWeight: 600, color: TEXT, lineHeight: 1.3 }}>
              {r.titulo}
            </span>
          </div>

          {done && cnf && (
            <div style={{ fontSize: 11, color: '#4B7C5A', marginBottom: 6, lineHeight: 1.4 }}>
              Confirmado por <strong>{cnf.usuario_login}</strong> em {formatDatetime(cnf.created_at)}
            </div>
          )}

          {r.descricao && (
            <div style={{ fontSize: 13, color: TEXT_MID, lineHeight: 1.5, marginBottom: 8 }}>
              {r.descricao}
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ padding: '2px 9px', borderRadius: 100, background: '#EBF0FA', color: '#1A3266', fontSize: 11, fontWeight: 500 }}>
              {PERIOD_LABEL[r.periodo]}
            </span>
            {(r.visibilidade === 'proprio') && (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: '#F5F0FF', color: '#5B21B6', fontSize: 11, fontWeight: 500 }}>
                Só para mim
              </span>
            )}
            {(r.visibilidade === 'selecionados') && (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: '#F0F9FF', color: '#0369A1', fontSize: 11, fontWeight: 500 }}>
                Grupo selecionado
              </span>
            )}
            {done ? (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: '#DCFCE7', color: '#166534', fontSize: 11, fontWeight: 500 }}>
                Confirmado
              </span>
            ) : overdue ? (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: '#FBF0E8', color: '#7A3A0E', fontSize: 11, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 4 }}>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
                Atrasado · {fmtBR(occStr)}{r.hora_inicio ? ` às ${r.hora_inicio}` : ''}
              </span>
            ) : todayFlag ? (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: '#FAF4E8', color: '#7A5A1E', fontSize: 11, fontWeight: 500 }}>
                {r.hora_inicio ? `Hoje às ${r.hora_inicio}` : 'Hoje'}
              </span>
            ) : (
              <span style={{ padding: '2px 9px', borderRadius: 100, background: SURFACE2, color: TEXT_MID, fontSize: 11, fontWeight: 500 }}>
                {fmtBR(occStr)}{r.hora_inicio ? ` às ${r.hora_inicio}` : ''}
              </span>
            )}
          </div>
        </div>

        {/* Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end', flexShrink: 0 }}>
          {!done ? (
            <button
              onClick={() => void handleConfirm(r)}
              disabled={confirmando}
              style={{
                padding: '4px 14px', borderRadius: 6,
                border: `1.5px solid ${OK_GREEN}`,
                background: '#F0FDF4', color: OK_TEXT,
                fontSize: 12, fontWeight: 700,
                cursor: confirmando ? 'default' : 'pointer',
                opacity: confirmando ? 0.6 : 1,
                minWidth: 46,
              }}
            >
              {confirmando ? '…' : 'OK'}
            </button>
          ) : (
            <span style={{ fontSize: 11, fontWeight: 700, color: OK_TEXT, padding: '4px 2px', whiteSpace: 'nowrap' }}>
              Concluído ✓
            </span>
          )}
          <IconBtn onClick={() => openEdit(r)} title="Editar" danger={false}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/>
              <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
            </svg>
          </IconBtn>
          <IconBtn onClick={() => void handleDelete(r.id)} title="Excluir" danger>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
              <path d="M10 11v6M14 11v6M9 6V4h6v2"/>
            </svg>
          </IconBtn>
        </div>
      </div>
    )
  }

  const editingLembrete = editingId ? lembretes.find(x => x.id === editingId) ?? null : null

  // ── Render ─────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ maxWidth: 960, margin: '0 auto', paddingTop: 48, textAlign: 'center', color: TEXT_FAINT, fontSize: 14 }}>
        Carregando lembretes...
      </div>
    )
  }

  return (
    <div style={{ height: '100%', overflowY: 'auto' }}>
    <div style={{ maxWidth: 960, margin: '0 auto', paddingBottom: 48 }}>

      {/* ── Header ── */}
      <div style={{
        display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between',
        paddingBottom: 20, borderBottom: `1.5px solid ${BORDER}`, marginBottom: 24,
      }}>
        <div>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: INK }}>
            GT3 Consultoria
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: TEXT, letterSpacing: -0.5, lineHeight: 1, marginTop: 4 }}>
            Lembretes
          </div>
          <div style={{ fontSize: 12, color: TEXT_FAINT, marginTop: 4 }}>
            {MONTHS[now.getMonth()]} {now.getFullYear()}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {isGestorOrAdmin && (
            <button
              onClick={openOutros}
              style={{
                display: 'flex', alignItems: 'center', gap: 8,
                background: '#fff', color: INK, border: `1.5px solid ${INK}`, borderRadius: 6,
                padding: '10px 18px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
              }}
              onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#EBF0FA' }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = '#fff' }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="9" cy="7" r="4"/><path d="M3 21v-2a4 4 0 014-4h4a4 4 0 014 4v2"/>
                <path d="M16 3.13a4 4 0 010 7.75"/><path d="M21 21v-2a4 4 0 00-3-3.87"/>
              </svg>
              Lembretes demais colaboradores
            </button>
          )}
          <button
            onClick={openNew}
            style={{
              display: 'flex', alignItems: 'center', gap: 8,
              background: INK, color: '#fff', border: 'none', borderRadius: 6,
              padding: '10px 18px', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = '#4A6DB5' }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = INK }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M12 5v14M5 12h14"/>
            </svg>
            Novo lembrete
          </button>
        </div>
      </div>

      {/* ── Stats ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 20 }}>
        {[
          { label: 'Este mês',   value: total,      highlight: false },
          { label: 'Atrasados',  value: atrasados,  highlight: atrasados > 0 },
          { label: 'Hoje',       value: hoje,        highlight: false },
          { label: 'Confirmados',value: concluidos,  highlight: false },
        ].map(s => (
          <div key={s.label} style={{
            background: s.highlight ? '#FBF0E8' : '#fff',
            border: `1px solid ${s.highlight ? WARN : BORDER}`,
            borderRadius: 10, padding: '12px 16px',
          }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em', color: s.highlight ? WARN : TEXT_FAINT }}>
              {s.label}
            </div>
            <div style={{ fontSize: 26, fontWeight: 700, color: s.highlight ? '#7A3A0E' : TEXT, lineHeight: 1, marginTop: 4 }}>
              {s.value}
            </div>
          </div>
        ))}
      </div>

      {/* ── Busca ── */}
      <div style={{ position: 'relative', marginBottom: 20 }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={TEXT_FAINT} strokeWidth="2" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
          <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
        </svg>
        <input
          type="text"
          placeholder="Buscar lembrete..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          style={{
            padding: '8px 12px 8px 32px', border: `1px solid ${BORDER}`, borderRadius: 100,
            fontSize: 13, background: '#fff', color: TEXT, outline: 'none', width: '100%', maxWidth: 320,
            boxSizing: 'border-box',
          }}
          onFocus={e => { (e.target as HTMLInputElement).style.borderColor = INK }}
          onBlur={e => { (e.target as HTMLInputElement).style.borderColor = BORDER }}
        />
      </div>

      {/* ── Gaveta: Lembretes ativos ── */}
      <div style={{ marginBottom: 20 }}>
        <button
          onClick={() => setAtivosExpanded(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            marginBottom: ativosExpanded ? 12 : 0, width: '100%', transform: 'none', boxShadow: 'none',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2">
            <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
            <rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>
          </svg>
          <span style={{ fontSize: 15, fontWeight: 700, color: TEXT }}>Lembretes ativos</span>
          <span style={{
            minWidth: 22, height: 22, padding: '0 7px', borderRadius: 100,
            background: atrasados > 0 ? '#FBF0E8' : '#EBF0FA',
            color: atrasados > 0 ? '#7A3A0E' : INK,
            fontSize: 12, fontWeight: 800,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {ativosList.length}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 14, color: TEXT_FAINT }}>
            {ativosExpanded ? '▲' : '▼'}
          </span>
        </button>

        {ativosExpanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ativosList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '3rem 1rem', color: TEXT_FAINT, fontSize: 14 }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#C8C5BC" strokeWidth="1.5" style={{ display: 'block', margin: '0 auto 12px' }}>
                  <path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2"/>
                  <rect x="9" y="3" width="6" height="4" rx="1"/><path d="M9 12h6M9 16h4"/>
                </svg>
                {search
                  ? 'Nenhum lembrete ativo corresponde à busca.'
                  : concluidos > 0
                    ? `Todos os ${concluidos} lembrete${concluidos !== 1 ? 's' : ''} deste mês já foram confirmados. ✓`
                    : lembretes.length > 0
                      ? 'Nenhum lembrete programado para este mês.'
                      : 'Nenhum lembrete encontrado.'}
              </div>
            ) : ativosList.map(renderLembreteCard)}
          </div>
        )}
      </div>

      {/* ── Gaveta: Lembretes finalizados ── */}
      <div style={{ marginBottom: 32 }}>
        <button
          onClick={() => setFinalizadosExpanded(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            marginBottom: finalizadosExpanded ? 12 : 0, width: '100%', transform: 'none', boxShadow: 'none',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={OK_TEXT} strokeWidth="2">
            <path d="M20 6L9 17l-5-5"/>
          </svg>
          <span style={{ fontSize: 15, fontWeight: 700, color: TEXT }}>Lembretes finalizados</span>
          <span style={{
            minWidth: 22, height: 22, padding: '0 7px', borderRadius: 100,
            background: '#DCFCE7', color: '#166534',
            fontSize: 12, fontWeight: 800,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {finalizadosList.length}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 14, color: TEXT_FAINT }}>
            {finalizadosExpanded ? '▲' : '▼'}
          </span>
        </button>

        {finalizadosExpanded && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {finalizadosList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '2rem 1rem', color: TEXT_FAINT, fontSize: 13 }}>
                {search ? 'Nenhum lembrete finalizado corresponde à busca.' : 'Nenhum lembrete confirmado ainda este mês.'}
              </div>
            ) : finalizadosList.map(renderLembreteCard)}
          </div>
        )}
      </div>

      {/* ── Histórico deste mês ── */}
      <hr style={{ border: 'none', borderTop: `1px solid ${BORDER}`, marginBottom: 24 }} />

      <div style={{ marginBottom: 32 }}>
        {/* cabeçalho colapsável */}
        <button
          onClick={() => setHistExpanded(v => !v)}
          style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            marginBottom: histExpanded ? 16 : 0, width: '100%', transform: 'none', boxShadow: 'none',
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={INK} strokeWidth="2">
            <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
          </svg>
          <span style={{ fontSize: 15, fontWeight: 700, color: TEXT }}>
            Histórico — {MONTHS[calMonth]} {calYear}
          </span>
          <span style={{ fontSize: 12, color: TEXT_FAINT, marginLeft: 4 }}>
            ({calHistorico.length} confirmação{calHistorico.length !== 1 ? 'ões' : ''})
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 14, color: TEXT_FAINT }}>
            {histExpanded ? '▲' : '▼'}
          </span>
        </button>

        {histExpanded && (
          calHistoricoLoading ? (
            <div style={{ textAlign: 'center', padding: '2rem 1rem', color: TEXT_FAINT, fontSize: 13 }}>
              Carregando histórico...
            </div>
          ) : calHistorico.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '2rem 1rem', color: TEXT_FAINT, fontSize: 13 }}>
              Nenhuma confirmação registrada em {MONTHS[calMonth]} {calYear}.
            </div>
          ) : (
            <div style={{ border: `1px solid ${BORDER}`, borderRadius: 10, overflow: 'hidden' }}>
              <div style={{
                display: 'grid', gridTemplateColumns: '1fr 160px 180px',
                background: SURFACE2, padding: '8px 16px',
                fontSize: 10, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: '0.08em', color: TEXT_FAINT,
              }}>
                <span>Lembrete</span>
                <span>Usuário (login)</span>
                <span>Data / hora</span>
              </div>

              {calHistorico.map((h, i) => (
                <div key={h.id} style={{
                  display: 'grid', gridTemplateColumns: '1fr 160px 180px',
                  padding: '10px 16px', alignItems: 'center',
                  background: i % 2 === 0 ? '#fff' : '#FAFAF8',
                  borderTop: `1px solid ${BORDER}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 14 }}>✅</span>
                    <span style={{ fontSize: 13, fontWeight: 500, color: TEXT }}>
                      {h.lembrete_titulo}
                    </span>
                  </div>
                  <div style={{ fontSize: 13, color: INK, fontWeight: 600 }}>
                    {h.usuario_login}
                  </div>
                  <div style={{ fontSize: 12, color: TEXT_MID }}>
                    {formatDatetime(h.created_at)}
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </div>

      {/* ── Calendar ── */}
      <hr style={{ border: 'none', borderTop: `1px solid ${BORDER}`, marginBottom: 28 }} />
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <button onClick={() => { if (calMonth === 0) { setCalMonth(11); setCalYear(y => y - 1) } else setCalMonth(m => m - 1) }}
            style={{ width: 30, height: 30, borderRadius: 6, border: `1px solid ${BORDER}`, background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: TEXT_MID }}>
            ←
          </button>
          <span style={{ fontWeight: 700, fontSize: 16, color: TEXT, minWidth: 180 }}>
            {MONTHS[calMonth]} {calYear}
          </span>
          <button onClick={() => { if (calMonth === 11) { setCalMonth(0); setCalYear(y => y + 1) } else setCalMonth(m => m + 1) }}
            style={{ width: 30, height: 30, borderRadius: 6, border: `1px solid ${BORDER}`, background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, color: TEXT_MID }}>
            →
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, marginBottom: 4 }}>
          {WEEKDAYS.map(d => (
            <div key={d} style={{ textAlign: 'center', fontSize: 10, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', color: TEXT_FAINT, padding: '6px 0' }}>
              {d}
            </div>
          ))}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
          {Array.from({ length: calFirstDay }).map((_, i) => (
            <div key={`e${i}`} style={{ minHeight: 72, minWidth: 0 }} />
          ))}
          {Array.from({ length: calTotalDays }, (_, i) => i + 1).map(d => {
            const ds   = calDateStr(d)
            const isT  = ds === todayStr
            const hits = calDayMap.get(ds) ?? []
            return (
              <div
                key={d}
                onClick={() => openNewOnDate(ds)}
                title="Clique para criar um lembrete nesta data"
                onDragOver={e => { if (e.dataTransfer.types.includes('application/x-lembrete')) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dragOverDs !== ds) setDragOverDs(ds) } }}
                onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOverDs(d => d === ds ? null : d) }}
                onDrop={e => {
                  e.preventDefault()
                  setDragOverDs(null)
                  const [id, de] = (e.dataTransfer.getData('application/x-lembrete') || '').split('|')
                  if (id && de) void moverLembrete(id, de, ds)
                }}
                style={{
                  outline: dragOverDs === ds ? `2px dashed ${INK}` : 'none', outlineOffset: -3,
                  minHeight: 72, minWidth: 0, overflow: 'hidden', boxSizing: 'border-box',
                  background: isT ? '#FFF8EA' : hits.length > 0 ? '#F5F8FF' : '#fff',
                  border: `${isT ? 2 : 1.5}px solid ${isT ? GOLD : hits.length > 0 ? '#4A6DB5' : '#C8C5BC'}`,
                  borderRadius: 6, padding: 6, fontSize: 12, cursor: 'pointer',
                  transition: 'background 0.15s',
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = isT ? '#FFF3D9' : hits.length > 0 ? '#EBF0FA' : '#FAFAF8' }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = isT ? '#FFF8EA' : hits.length > 0 ? '#F5F8FF' : '#fff' }}
              >
                <div style={{ fontWeight: 700, fontSize: 12, color: isT ? '#7A5A1E' : TEXT_MID, marginBottom: 3 }}>
                  {d}
                </div>
                {hits.slice(0, 5).map((r, idx) => {
                  const confirmed = calConfirmadas.has(`${r.id}|${ds}`)
                  const over = parseDate(ds) < todayLocal() && !confirmed
                  return (
                    <div key={idx}
                      title={podeArrastar(r, ds) ? 'Clique para abrir · arraste para mudar a data' : 'Clique para abrir'}
                      draggable={podeArrastar(r, ds)}
                      onDragStart={e => { e.stopPropagation(); e.dataTransfer.setData('application/x-lembrete', `${r.id}|${ds}`); e.dataTransfer.effectAllowed = 'move' }}
                      onDragEnd={() => setDragOverDs(null)}
                      onClick={e => { e.stopPropagation(); openEdit(r, ds) }} style={{
                      fontSize: 10, borderRadius: 3, padding: '1px 4px', marginBottom: 2,
                      background: confirmed ? '#DCFCE7' : over ? '#FBF0E8' : '#EBF0FA',
                      color: confirmed ? '#166534' : over ? '#7A3A0E' : '#1A3266',
                      whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                      cursor: podeArrastar(r, ds) ? 'grab' : 'pointer',
                    }}
                    onMouseEnter={e => { e.stopPropagation(); (e.currentTarget as HTMLElement).style.filter = 'brightness(0.93)' }}
                    onMouseLeave={e => { e.stopPropagation(); (e.currentTarget as HTMLElement).style.filter = 'none' }}>
                      {confirmed ? '✓ ' : ''}{r.titulo}
                    </div>
                  )
                })}
                {hits.length > 5 && (
                  <div style={{ fontSize: 10, color: TEXT_MID, padding: '1px 4px', opacity: 0.7 }}>
                    +{hits.length - 5}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* ── Modal lembretes de outros ── */}
      {outrosOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setOutrosOpen(false) }}
          className="gt3-overlay-fade"
          style={{ position: 'fixed', inset: 0, background: 'rgba(28,27,24,0.55)', zIndex: 300, display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: '2rem 1rem' }}
        >
          <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: 860, display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 16px 60px rgba(0,0,0,0.18)' }}>

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', borderBottom: `1px solid ${BORDER}`, flexShrink: 0 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16, color: TEXT }}>Lembretes demais colaboradores</div>
                <div style={{ fontSize: 12, color: TEXT_FAINT, marginTop: 2 }}>
                  {papel === 'gestor' ? 'Você pode ver lembretes de colaboradores e trainees.' : 'Você pode ver lembretes de todos os usuários.'}
                </div>
              </div>
              <button onClick={() => setOutrosOpen(false)} className="gt3-close-btn" style={{ width: 30, height: 30, borderRadius: 6, border: `1px solid ${BORDER}`, background: 'none', cursor: 'pointer', fontSize: 18, color: TEXT_MID, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>×</button>
            </div>

            {/* Body — dois painéis */}
            <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>

              {/* Lista de usuários */}
              <div style={{ width: 240, flexShrink: 0, borderRight: `1px solid ${BORDER}`, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div style={{ padding: '10px 12px', borderBottom: `1px solid ${BORDER}`, flexShrink: 0 }}>
                  <input
                    type="text"
                    placeholder="Buscar colaborador..."
                    value={outrosUserSearch}
                    onChange={e => setOutrosUserSearch(e.target.value)}
                    style={{ width: '100%', padding: '6px 10px', border: `1px solid ${BORDER}`, borderRadius: 6, fontSize: 13, color: TEXT, outline: 'none', boxSizing: 'border-box', fontFamily: 'inherit', background: '#FAFAF8' }}
                    onFocus={e => { (e.target as HTMLInputElement).style.borderColor = INK }}
                    onBlur={e => { (e.target as HTMLInputElement).style.borderColor = BORDER }}
                  />
                </div>
                <div style={{ flex: 1, overflowY: 'auto' }}>
                  {users
                    .filter(u => u.id !== profile?.id)
                    .filter(u => papel === 'gestor' ? ['colaborador', 'trainee'].includes(u.papel ?? '') : true)
                    .filter(u => {
                      if (!outrosUserSearch) return true
                      const q = outrosUserSearch.toLowerCase()
                      return (u.nome ?? '').toLowerCase().includes(q) || (u.usuario ?? '').toLowerCase().includes(q)
                    })
                    // Organizado por quem tem lembrete próprio ativo neste mês primeiro —
                    // dentro de cada grupo, mantém a ordem alfabética que já vinha da API.
                    .sort((a, b) => Number(equipeAtivos.has(b.id)) - Number(equipeAtivos.has(a.id)))
                    .map(u => {
                      const active = outrosUserId === u.id
                      const temAtivo = equipeAtivos.has(u.id)
                      const displayN = u.nome?.trim() || u.usuario?.trim() || 'Usuário'
                      return (
                        <button
                          key={u.id}
                          onClick={() => void loadOutros(u.id)}
                          style={{
                            width: '100%', textAlign: 'left', padding: '10px 14px',
                            border: 'none', borderBottom: `1px solid ${BORDER}`,
                            background: active ? '#EBF0FA' : '#fff', cursor: 'pointer',
                            borderLeft: `3px solid ${active ? INK : 'transparent'}`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {temAtivo && (
                              <span
                                title="Tem lembrete ativo neste mês"
                                style={{ width: 7, height: 7, borderRadius: '50%', background: WARN, flexShrink: 0 }}
                              />
                            )}
                            <div style={{ fontSize: 13, fontWeight: 600, color: active ? INK : TEXT }}>{displayN}</div>
                          </div>
                          {u.usuario && u.nome?.trim() && (
                            <div style={{ fontSize: 11, color: TEXT_FAINT }}>{u.usuario}</div>
                          )}
                          <div style={{ fontSize: 10, color: TEXT_FAINT, marginTop: 2, textTransform: 'capitalize' }}>{u.papel ?? ''}</div>
                        </button>
                      )
                    })}
                </div>
              </div>

              {/* Lembretes do usuário selecionado */}
              <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
                {!outrosUserId && (
                  <div style={{ textAlign: 'center', paddingTop: 60, color: TEXT_FAINT, fontSize: 14 }}>
                    Selecione um colaborador para ver seus lembretes deste mês.
                  </div>
                )}
                {outrosUserId && outrosLoading && (
                  <div style={{ textAlign: 'center', paddingTop: 60, color: TEXT_FAINT, fontSize: 14 }}>Carregando…</div>
                )}
                {outrosUserId && !outrosLoading && outrosData && (() => {
                  const selectedUser = users.find(u => u.id === outrosUserId)
                  const userName = selectedUser?.nome?.trim() || selectedUser?.usuario?.trim() || 'Usuário'
                  const nowD = new Date()
                  const vigenteOutro = (r: Lembrete) => ocorrenciaVigente(r, new Set(r.confirmadas), nowD)
                  const ativoOutro = (r: Lembrete) => { const v = vigenteOutro(r); return !!v && v.data <= fimDoMes(nowD) }
                  const confirmedSet = new Set(outrosData.historico.map(h => h.lembrete_id))
                  const thisMonthLembretes = outrosData.lembretes.filter(r => ativoOutro(r) || confirmedSet.has(r.id))

                  return (
                    <>
                      <div style={{ fontSize: 13, fontWeight: 700, color: TEXT, marginBottom: 14 }}>
                        {userName} — {MONTHS[nowD.getMonth()]} {nowD.getFullYear()}
                        <span style={{ fontWeight: 400, color: TEXT_FAINT, marginLeft: 8 }}>
                          {thisMonthLembretes.length} lembrete{thisMonthLembretes.length !== 1 ? 's' : ''}
                        </span>
                      </div>

                      {thisMonthLembretes.length === 0 ? (
                        <div style={{ textAlign: 'center', padding: '2rem', color: TEXT_FAINT, fontSize: 13 }}>
                          Nenhum lembrete programado para este mês.
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {thisMonthLembretes
                            .sort((a, b) => {
                              const ad = !ativoOutro(a), bd = !ativoOutro(b)
                              if (!ad && bd) return -1; if (ad && !bd) return 1
                              return (vigenteOutro(a)?.data ?? '').localeCompare(vigenteOutro(b)?.data ?? '')
                            })
                            .map(r => {
                              const done = !ativoOutro(r)
                              const occStr = vigenteOutro(r)?.data ?? r.data_inicio
                              const overdue = !done && isLembreteOverdue(r, new Set(r.confirmadas), nowD)
                              const todayFlag = !done && occStr === fmtDateStr(todayLocal())
                              return (
                                <div key={r.id} style={{
                                  background: done ? '#F0FDF4' : '#fff',
                                  border: `1px solid ${done ? '#86EFAC' : BORDER}`,
                                  borderLeft: `3px solid ${done ? OK_GREEN : overdue ? WARN : todayFlag ? GOLD : INK}`,
                                  borderRadius: 8, padding: '12px 14px',
                                  display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
                                }}>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 14, fontWeight: 600, color: TEXT, marginBottom: 4 }}>
                                      {done && <span style={{ marginRight: 6 }}>✅</span>}{r.titulo}
                                    </div>
                                    {r.descricao && (
                                      <div style={{ fontSize: 12, color: TEXT_MID, marginBottom: 6 }}>{r.descricao}</div>
                                    )}
                                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                      <span style={{ padding: '2px 8px', borderRadius: 100, background: '#EBF0FA', color: '#1A3266', fontSize: 11 }}>
                                        {PERIOD_LABEL[r.periodo]}
                                      </span>
                                      {done ? (
                                        <span style={{ padding: '2px 8px', borderRadius: 100, background: '#DCFCE7', color: '#166534', fontSize: 11, fontWeight: 600 }}>
                                          Confirmado
                                        </span>
                                      ) : overdue ? (
                                        <span style={{ padding: '2px 8px', borderRadius: 100, background: '#FBF0E8', color: '#7A3A0E', fontSize: 11, fontWeight: 600 }}>
                                          Atrasado · {fmtBR(occStr)}
                                        </span>
                                      ) : todayFlag ? (
                                        <span style={{ padding: '2px 8px', borderRadius: 100, background: '#FAF4E8', color: '#7A5A1E', fontSize: 11, fontWeight: 600 }}>
                                          Hoje
                                        </span>
                                      ) : (
                                        <span style={{ padding: '2px 8px', borderRadius: 100, background: SURFACE2, color: TEXT_MID, fontSize: 11 }}>
                                          {fmtBR(occStr)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )
                            })}
                        </div>
                      )}
                    </>
                  )
                })()}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* ── Modal edição ── */}
      {modalOpen && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setModalOpen(false) }}
          className="gt3-overlay-fade"
          style={{ position: 'fixed', inset: 0, background: 'rgba(28,27,24,0.5)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
        >
          <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 14, width: 500, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto', boxShadow: '0 16px 60px rgba(0,0,0,0.15)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 24px 16px', borderBottom: `1px solid ${BORDER}` }}>
              <h2 style={{ fontWeight: 700, fontSize: 18, color: TEXT, letterSpacing: -0.3, margin: 0 }}>
                {editingId ? 'Editar lembrete' : 'Novo lembrete'}
              </h2>
              <button onClick={() => setModalOpen(false)} className="gt3-close-btn" style={{ width: 30, height: 30, borderRadius: 6, border: `1px solid ${BORDER}`, background: 'none', cursor: 'pointer', fontSize: 18, color: TEXT_MID, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                ×
              </button>
            </div>

            <div style={{ padding: '20px 24px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Field label="Título">
                <input
                  type="text" maxLength={100} autoFocus
                  value={form.titulo}
                  onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') void handleSave() }}
                  placeholder="Ex: Verificar vencimento dos contratos"
                  style={inputStyle}
                  onFocus={e => { (e.target as HTMLInputElement).style.borderColor = INK; (e.target as HTMLInputElement).style.boxShadow = `0 0 0 3px #EBF0FA` }}
                  onBlur={e => { (e.target as HTMLInputElement).style.borderColor = BORDER; (e.target as HTMLInputElement).style.boxShadow = 'none' }}
                />
              </Field>

              <Field label="Descrição / Observação">
                <textarea
                  value={form.descricao}
                  onChange={e => setForm(f => ({ ...f, descricao: e.target.value }))}
                  placeholder="Detalhe o que deve ser verificado ou feito..."
                  style={{ ...inputStyle, minHeight: 90, resize: 'vertical', lineHeight: 1.5 }}
                  onFocus={e => { (e.target as HTMLTextAreaElement).style.borderColor = INK; (e.target as HTMLTextAreaElement).style.boxShadow = `0 0 0 3px #EBF0FA` }}
                  onBlur={e => { (e.target as HTMLTextAreaElement).style.borderColor = BORDER; (e.target as HTMLTextAreaElement).style.boxShadow = 'none' }}
                />
              </Field>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                <Field label="Periodicidade">
                  <select
                    value={form.periodo}
                    onChange={e => setForm(f => ({ ...f, periodo: e.target.value as Period }))}
                    style={{ ...inputStyle, backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23A8A59D' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', paddingRight: 32, appearance: 'none' }}
                    onFocus={e => { (e.target as HTMLSelectElement).style.borderColor = INK }}
                    onBlur={e => { (e.target as HTMLSelectElement).style.borderColor = BORDER }}
                  >
                    {PERIODS.map(p => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
                  </select>
                </Field>
                <Field label="Data de início">
                  <input
                    type="date"
                    value={form.data_inicio}
                    onChange={e => setForm(f => ({ ...f, data_inicio: e.target.value }))}
                    style={inputStyle}
                    onFocus={e => { (e.target as HTMLInputElement).style.borderColor = INK }}
                    onBlur={e => { (e.target as HTMLInputElement).style.borderColor = BORDER }}
                  />
                </Field>
                <Field label="Hora (opcional)">
                  <input
                    type="time"
                    value={form.hora_inicio}
                    onChange={e => setForm(f => ({ ...f, hora_inicio: e.target.value }))}
                    style={inputStyle}
                    onFocus={e => { (e.target as HTMLInputElement).style.borderColor = INK }}
                    onBlur={e => { (e.target as HTMLInputElement).style.borderColor = BORDER }}
                  />
                </Field>
              </div>

              {form.periodo === 'mensal_dia_semana' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <Field label="Qual ocorrência">
                    <select
                      value={form.semana_ordinal}
                      onChange={e => setForm(f => ({ ...f, semana_ordinal: Number(e.target.value) }))}
                      style={{ ...inputStyle, backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23A8A59D' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', paddingRight: 32, appearance: 'none' }}
                      onFocus={e => { (e.target as HTMLSelectElement).style.borderColor = INK }}
                      onBlur={e => { (e.target as HTMLSelectElement).style.borderColor = BORDER }}
                    >
                      {ORDINAL_OPTIONS.map(o => <option key={o} value={o}>{ORDINAL_LABEL[o]}</option>)}
                    </select>
                  </Field>
                  <Field label="Dia da semana">
                    <select
                      value={form.dia_semana}
                      onChange={e => setForm(f => ({ ...f, dia_semana: Number(e.target.value) }))}
                      style={{ ...inputStyle, backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23A8A59D' stroke-width='2'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 12px center', paddingRight: 32, appearance: 'none' }}
                      onFocus={e => { (e.target as HTMLSelectElement).style.borderColor = INK }}
                      onBlur={e => { (e.target as HTMLSelectElement).style.borderColor = BORDER }}
                    >
                      {WEEKDAY_FULL.map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </select>
                  </Field>
                </div>
              )}

              <Field label="Avisar no Dashboard">
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                  {([['dia', 'Apenas no dia'], ['custom', 'Personalizado']] as const).map(([m, l]) => (
                    <button key={m} type="button" onClick={() => setForm(f => ({ ...f, avisoModo: m }))}
                      style={{ height: 32, padding: '0 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', borderRadius: 6, border: `1px solid ${form.avisoModo === m ? INK : BORDER}`, background: form.avisoModo === m ? INK : 'transparent', color: form.avisoModo === m ? '#fff' : TEXT_MID }}>
                      {l}
                    </button>
                  ))}
                  {form.avisoModo === 'custom' && (
                    <>
                      <input type="number" min={0} max={maxDiasAviso} value={form.avisoDias}
                        onChange={e => setForm(f => ({ ...f, avisoDias: e.target.value === '' ? '' : String(Math.min(maxDiasAviso, Math.max(0, Math.floor(Number(e.target.value))))) }))}
                        style={{ ...inputStyle, width: 80 }} />
                      <span style={{ fontSize: 12, color: TEXT_MID }}>dia(s) antes (máx. {maxDiasAviso})</span>
                    </>
                  )}
                </div>
              </Field>

              {form.periodo !== 'unico' && (
                <div style={{ background: SURFACE2, borderRadius: 6, padding: 12, fontSize: 13, color: TEXT_MID }}>
                  {form.periodo === 'diario'      && 'O lembrete aparecerá todos os dias a partir da data de início.'}
                  {form.periodo === 'semanal'     && `O lembrete será repetido toda ${WEEKDAY_FULL[parseDate(form.data_inicio).getDay()]}, a partir da data de início.`}
                  {form.periodo === 'mensal'      && 'O lembrete será repetido mensalmente na mesma data de início.'}
                  {form.periodo === 'trimestral'  && 'O lembrete será repetido a cada 3 meses.'}
                  {form.periodo === 'semestral'   && 'O lembrete será repetido a cada 6 meses.'}
                  {form.periodo === 'anual'       && 'O lembrete será repetido anualmente na mesma data de início.'}
                  {form.periodo === 'mensal_dia_semana' && `O lembrete será repetido toda ${ORDINAL_LABEL[form.semana_ordinal].toLowerCase()} ${WEEKDAY_FULL[form.dia_semana]} do mês.`}
                </div>
              )}

              <Field label="Visibilidade">
                <div style={{ display: 'flex', gap: 6 }}>
                  {(['todos', 'proprio', 'selecionados'] as Visibilidade[]).map(v => {
                    const labels: Record<Visibilidade, string> = { todos: 'Para todos', proprio: 'Só para mim', selecionados: 'Grupo selecionado' }
                    const active = form.visibilidade === v
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setForm(f => ({ ...f, visibilidade: v }))}
                        style={{
                          flex: 1, padding: '8px 6px', borderRadius: 6,
                          border: `1.5px solid ${active ? INK : BORDER}`,
                          background: active ? '#EBF0FA' : '#fff',
                          color: active ? INK : TEXT_MID,
                          fontSize: 12, fontWeight: active ? 700 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {labels[v]}
                      </button>
                    )
                  })}
                </div>
                {form.visibilidade === 'proprio' && (
                  <div style={{ fontSize: 12, color: TEXT_MID, marginTop: 4 }}>
                    Somente você verá este lembrete.
                  </div>
                )}
              </Field>

              {form.visibilidade === 'selecionados' && (
                <Field label={`Selecionar logins${form.destinatarios.length > 0 ? ` (${form.destinatarios.length} + você)` : ''}`}>
                  <div style={{ border: `1px solid ${BORDER}`, borderRadius: 6, overflow: 'hidden' }}>
                    <input
                      type="text"
                      placeholder="Filtrar por nome ou login..."
                      value={userSearch}
                      onChange={e => setUserSearch(e.target.value)}
                      style={{
                        width: '100%', padding: '8px 12px',
                        border: 'none', borderBottom: `1px solid ${BORDER}`,
                        fontSize: 13, background: '#FAFAF8', color: TEXT,
                        outline: 'none', boxSizing: 'border-box',
                        fontFamily: 'inherit',
                      }}
                    />
                    <div style={{ maxHeight: 180, overflowY: 'auto' }}>
                      {users
                        .filter(u => u.id !== profile?.id)
                        .filter(u => {
                          if (!userSearch) return true
                          const q = userSearch.toLowerCase()
                          return (u.nome ?? '').toLowerCase().includes(q) || (u.usuario ?? '').toLowerCase().includes(q)
                        })
                        .map(u => {
                          const checked = form.destinatarios.includes(u.id)
                          const displayN = u.nome?.trim() || u.usuario?.trim() || 'Usuário'
                          return (
                            <label key={u.id} style={{
                              display: 'flex', alignItems: 'center', gap: 10,
                              padding: '8px 12px', cursor: 'pointer',
                              background: checked ? '#EBF0FA' : '#fff',
                              borderTop: `1px solid ${BORDER}`,
                            }}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => setForm(f => ({
                                  ...f,
                                  destinatarios: checked
                                    ? f.destinatarios.filter(id => id !== u.id)
                                    : [...f.destinatarios, u.id],
                                }))}
                                style={{ width: 14, height: 14, cursor: 'pointer', accentColor: INK }}
                              />
                              <div>
                                <div style={{ fontSize: 13, fontWeight: 600, color: TEXT }}>{displayN}</div>
                                {u.usuario && u.nome?.trim() && (
                                  <div style={{ fontSize: 11, color: TEXT_FAINT }}>{u.usuario}</div>
                                )}
                              </div>
                            </label>
                          )
                        })}
                      {users.filter(u => u.id !== profile?.id).length === 0 && (
                        <div style={{ padding: '12px 16px', fontSize: 13, color: TEXT_FAINT, textAlign: 'center' }}>
                          Nenhum usuário encontrado.
                        </div>
                      )}
                    </div>
                  </div>
                </Field>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 4, flexWrap: 'wrap' }}>
                {editingLembrete && (() => {
                  const r = editingLembrete
                  const serie = editingOcc ? serieDaData(r, editingOcc) : vigenteDe(r)?.serie ?? null
                  const jaOk = !!serie && (r.confirmadas.includes(serie) || (!!editingOcc && calConfirmadas.has(`${r.id}|${editingOcc}`)))
                  const confirmando = confirmandoIds.has(r.id)
                  return (
                    <div style={{ display: 'flex', gap: 8, marginRight: 'auto', alignItems: 'center' }}>
                      <button
                        onClick={async () => { if (await handleDelete(r.id)) setModalOpen(false) }}
                        style={{ padding: '9px 14px', border: '1px solid #F5C2C2', borderRadius: 6, background: '#FFF5F5', color: '#B42318', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                        Excluir
                      </button>
                      {serie && (jaOk ? (
                        <span style={{ fontSize: 12, fontWeight: 700, color: OK_TEXT }}>Concluído ✓</span>
                      ) : (
                        <button
                          onClick={async () => { if (await handleConfirm(r, serie)) setModalOpen(false) }}
                          disabled={confirmando}
                          title={`Dar OK na ocorrência de ${fmtBR(serie)}`}
                          style={{ padding: '9px 16px', border: `1.5px solid ${OK_GREEN}`, borderRadius: 6, background: '#F0FDF4', color: OK_TEXT, fontSize: 13, fontWeight: 700, cursor: confirmando ? 'default' : 'pointer', opacity: confirmando ? 0.6 : 1 }}>
                          {confirmando ? '…' : 'OK'}
                        </button>
                      ))}
                    </div>
                  )
                })()}
                <button onClick={() => setModalOpen(false)} style={{ padding: '9px 18px', border: `1px solid #C8C5BC`, borderRadius: 6, background: '#fff', color: TEXT_MID, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                  Cancelar
                </button>
                <button onClick={() => void handleSave()} disabled={saving || !form.titulo.trim()} style={{ padding: '9px 22px', border: 'none', borderRadius: 6, background: saving ? '#C8C5BC' : INK, color: '#fff', fontSize: 13, fontWeight: 600, cursor: saving ? 'default' : 'pointer' }}>
                  {saving ? 'Salvando...' : 'Salvar lembrete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  )
}

// ─── Small helpers ────────────────────────────────────────────────────────────

const inputStyle: React.CSSProperties = {
  border: '1px solid #E0DDD6', borderRadius: 6, padding: '10px 12px',
  fontSize: 14, background: '#fff', color: '#1C1B18',
  outline: 'none', width: '100%', boxSizing: 'border-box',
  fontFamily: 'inherit',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.08em', color: '#5C5A54' }}>
        {label}
      </label>
      {children}
    </div>
  )
}

function IconBtn({ onClick, title, danger, children }: { onClick: () => void; title: string; danger: boolean; children: React.ReactNode }) {
  const [hov, setHov] = useState(false)
  const INK  = '#2A4F96'
  const WARN = '#B85C1A'
  return (
    <button
      onClick={onClick}
      title={title}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        width: 28, height: 28, borderRadius: 6, cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${hov ? (danger ? WARN : INK) : '#E0DDD6'}`,
        background: hov ? (danger ? '#FBF0E8' : '#EBF0FA') : '#fff',
        color: hov ? (danger ? WARN : INK) : '#A8A59D',
      }}
    >
      {children}
    </button>
  )
}

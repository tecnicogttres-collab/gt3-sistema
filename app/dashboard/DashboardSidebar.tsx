'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createClient } from '../lib/supabase'
import { VENCIDOS_EXIBIR_DESDE, isLembreteOverdue, mesReferenciaDe, ocorrenciaVigente, ocorrenciasVencidasAnteriores, findMonthOccurrences, type LembreteOcorrencia } from '../lib/lembretes'
import { urgenciaDesig } from '../lib/desig-urgencia'
import { useUser } from '../components/UserContext'
import { criarCalendarioFeriados, hojeBrasil, type DiaSemExpediente } from '../lib/feriados'
import { aniversarioParaHoje } from '../lib/aniversario'
import EnqueteDashboardCard from './EnqueteDashboardCard'
import ReativacoesWidget from '../designacao-reativacoes/ReativacoesWidget'

// ─── Types ────────────────────────────────────────────────────────────────────

type StatusEntry = {
  id: string
  autor: string
  data: number
  texto: string
}

type Prioridade = {
  id: string
  empresa: string
  contratante: string
  responsavel: string
  statusFeed: StatusEntry[]
  createdAt: string
}

type BdayItem = {
  name: string
  day: number
  month0: number
  /** Vazio = é hoje; senão o motivo do adiantamento (ex.: "Sábado", "Natal"). */
  adiantadoDe: string
}

type LembreteItem = {
  /** id + ocorrência — um mesmo lembrete pode ter várias ocorrências vencidas na lista */
  key: string
  /** false = ocorrência antiga, já superada pela recorrência seguinte (só aceita OK) */
  atual: boolean
  id: string
  titulo: string
  daysLeft: number
  dataOcorrencia: string
  /** Data da ocorrência na série — é ela que o OK finaliza */
  dataSerie: string
  vencido: boolean
  /** Data original da ocorrência quando o lembrete está voltando de um adiamento */
  adiadoDesde: string | null
}

type LembreteRaw = LembreteOcorrencia & { id: string; titulo: string; concluido: boolean; confirmadas: string[]; dias_aviso?: number | null }
type Adiamento = { mostrar: string; adiado: boolean; original: string | null }

type TeamLembreteItem = {
  id: string
  titulo: string
  horaInicio: string | null
  colaboradorId: string
  colaboradorNome: string
}

type PdiAgendaEntry = {
  colaborador_nome: string
  data_conversa: string
  numero_ciclo: number
}

type PdiConversaColaborador = {
  cicloId: string
  pdiId: string
  dataConversa: string
  numeroCiclo: number
}

type ObsPendente = {
  id: string
  categoria: string
  subtab?: string
  coluna: string
  motivo: string
  secao?: string | null
  /** 'nova' = criada por colaborador; 'editada' = texto alterado numa observação existente */
  tipo?: 'nova' | 'editada'
  autor: string | null
  quando: string | null
}

type DesigPendente = {
  id: string
  empresa: string
  data_verificacao: string
  /** true = ainda falta a MINHA ciência; false = já dei ciência e o item segue em andamento */
  aguardando_ciencia?: boolean
  setores: string[]
  documentos?: string[]
  motivo?: string
  ligacao_em?: string | null
  ligacao_por_nome?: string | null
}

/** Handler de realtime que só recarrega com a aba visível. Com a aba escondida o evento é
 *  ignorado: a volta para a aba já recarrega tudo uma vez (aoVoltar / onVis), então nada se perde
 *  e uma rajada de eventos em segundo plano não vira uma rajada de consultas. */
function seVisivel(fn: () => void) {
  return () => { if (document.visibilityState === 'visible') fn() }
}

function fmtDateShort(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} às ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fmtConversaLabel(iso: string): { primary: string; urgent: boolean } {
  const d = new Date(iso)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1)
  const dMid = new Date(d); dMid.setHours(0, 0, 0, 0)
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const diffDays = Math.round((dMid.getTime() - today.getTime()) / 86400000)
  if (diffDays === 0) return { primary: `Hoje às ${time}`, urgent: true }
  if (diffDays === 1) return { primary: `Amanhã às ${time}`, urgent: true }
  if (diffDays <= 7) return { primary: `Em ${diffDays} dias · ${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} às ${time}`, urgent: false }
  return { primary: `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} às ${time}`, urgent: false }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function dateToStr(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

function addDaysStr(base: string, days: number): string {
  const d = new Date(base + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return dateToStr(d)
}

function bdayKey(month0: number, day: number) {
  return `${pad2(month0 + 1)}-${pad2(day)}`
}

function fmtTs(ts: number) {
  const d = new Date(ts)
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function prioDateLabel(p: Prioridade): string {
  const latestFeed = p.statusFeed.length > 0
    ? Math.max(...p.statusFeed.map(s => s.data))
    : 0
  const ts = latestFeed || new Date(p.createdAt).getTime()
  const d = new Date(ts); d.setHours(0, 0, 0, 0)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1)
  if (d.getTime() === today.getTime()) return 'Hoje'
  if (d.getTime() === yesterday.getTime()) return 'Ontem'
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DashboardSidebar({ role }: { role?: string }) {
  const isManager = role === 'gestor' || role === 'admin'
  const { profile } = useUser()
  const router = useRouter()
  const [priorities, setPriorities] = useState<Prioridade[]>([])
  const [bsaPerson, setBsaPerson] = useState('')
  const [bdayItems, setBdayItems] = useState<BdayItem[]>([])
  const [lembretesRaw, setLembretesRaw] = useState<LembreteRaw[]>([])
  const [teamLembretes, setTeamLembretes] = useState<TeamLembreteItem[]>([])
  const [lembretes60, setLembretes60] = useState(false)
  const [abaLembretes, setAbaLembretes] = useState<'meus' | 'equipe'>('meus')
  // Data (YYYY-MM-DD) a partir da qual cada lembrete volta a aparecer aqui —
  // preenchido ao "Descartar" ou "Adiar" (não afeta a confirmação nem /lembretes).
  const [adiamentos, setAdiamentos] = useState<Record<string, Adiamento>>({})
  const [lembreteActingId, setLembreteActingId] = useState<string | null>(null)
  const [adiarPopoverId, setAdiarPopoverId] = useState<string | null>(null)
  const [adiarCustomDate, setAdiarCustomDate] = useState('')
  const [modalPrio, setModalPrio] = useState<Prioridade | null>(null)
  const [pdiAgenda, setPdiAgenda] = useState<PdiAgendaEntry[]>([])
  const [pdiConversaColaborador, setPdiConversaColaborador] = useState<PdiConversaColaborador | null>(null)
  const [obsPendentes, setObsPendentes] = useState<ObsPendente[]>([])
  const [desigPendentes, setDesigPendentes] = useState<DesigPendente[]>([])
  const [desigHover, setDesigHover] = useState<string | null>(null)

  async function loadPrioridades() {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('prioridades')
      .select('id, empresa, contratante, responsavel, status_feed, created_at')
      .order('updated_at', { ascending: false })
    if (error) {
      console.error('Erro ao carregar prioridades no dashboard:', error.message, error.code)
      setPriorities([])
    } else {
      setPriorities(
        (data ?? []).map(row => ({
          id: row.id,
          empresa: row.empresa,
          contratante: row.contratante,
          responsavel: row.responsavel,
          statusFeed: row.status_feed ?? [],
          createdAt: row.created_at,
        }))
      )
    }
  }

  function loadData() {
    const today = new Date()
    const todayDay = today.getDate()
    const todayMonth = today.getMonth()
    const todayYear = today.getFullYear()

    // BSA (Controle Revisão) — person assigned for today
    ;(async () => {
      try {
        const supabase = createClient()
        const { data } = await supabase
          .from('controle_revisao_sheets')
          .select('year, month_idx, schedule')
          .eq('is_current', true)
          .maybeSingle()
        if (data && data.year === todayYear && data.month_idx === todayMonth) {
          const row = (data.schedule as { day: number; type: string; person?: string }[])?.find(
            r => r.day === todayDay && r.type === 'normal'
          )
          setBsaPerson(row?.person ?? '')
        } else {
          setBsaPerson('')
        }
      } catch {
        setBsaPerson('')
      }
    })()

    // Aniversários — só no dia; fim de semana/feriado adianta pro último dia útil antes (lib/aniversario).
    // Junta quem tem login (profiles) e quem não tem (tabela aniversarios), via /api/aniversarios.
    ;(async () => {
      try {
        const [res, { data: config }] = await Promise.all([
          fetch('/api/aniversarios'),
          createClient().from('ferias_feriados').select('id, data, descricao, anual'),
        ])
        if (!res.ok) { setBdayItems([]); return }
        type Linha = { nome: string; dia: number; mes: number }
        const json = await res.json() as { vinculados?: Linha[]; livres?: Linha[] }
        const cal = criarCalendarioFeriados((config ?? []) as DiaSemExpediente[])
        const hoje = hojeBrasil()
        const DIAS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
        const items: BdayItem[] = []
        for (const row of [...(json.vinculados ?? []), ...(json.livres ?? [])]) {
          const real = aniversarioParaHoje(row.dia, row.mes, hoje, cal)
          if (!real) continue
          const d = new Date(real + 'T00:00:00')
          items.push({
            name: row.nome,
            day: d.getDate(),
            month0: d.getMonth(),
            adiantadoDe: real === hoje ? '' : (cal.feriado(real)?.nome ?? DIAS[d.getDay()]),
          })
        }
        items.sort((a, b) => a.month0 - b.month0 || a.day - b.day || a.name.localeCompare(b.name))
        setBdayItems(items)
      } catch {
        setBdayItems([])
      }
    })()

    // Conversa PDI agendada (futura) para o próprio usuário
    ;(async () => {
      try {
        const res = await fetch('/api/pdi/proxima-conversa')
        if (!res.ok) { setPdiConversaColaborador(null); return }
        const data = await res.json() as PdiConversaColaborador | null
        setPdiConversaColaborador(data)
      } catch {
        setPdiConversaColaborador(null)
      }
    })()

    // Lembretes vencidos e próximos (até 3 dias) — filtrados por visibilidade e confirmação.
    // Adiamentos vêm junto (a RLS só devolve os do próprio usuário): reagendar um lembrete os apaga.
    ;(async () => {
      try {
        const [res, { data: adiRows }] = await Promise.all([
          fetch('/api/lembretes'),
          createClient().from('lembretes_adiamentos').select('lembrete_id, mostrar_a_partir_de, adiado, data_original'),
        ])
        if (!res.ok) { setLembretesRaw([]); return }
        const data: LembreteRaw[] = await res.json()
        setLembretesRaw(data.filter(r => !(r.concluido && r.periodo === 'unico')))
        if (adiRows) {
          const map: Record<string, Adiamento> = {}
          for (const row of adiRows as { lembrete_id: string; mostrar_a_partir_de: string; adiado: boolean | null; data_original: string | null }[]) {
            map[row.lembrete_id] = { mostrar: row.mostrar_a_partir_de, adiado: !!row.adiado, original: row.data_original }
          }
          setAdiamentos(map)
        }
      } catch {
        setLembretesRaw([])
      }
    })()

    // Lembretes de outros colaboradores para hoje (aba "Equipe", só gestor/admin)
    if (isManager) {
      ;(async () => {
        try {
          const res = await fetch('/api/lembretes/equipe-hoje')
          if (!res.ok) { setTeamLembretes([]); return }
          const data: TeamLembreteItem[] = await res.json()
          setTeamLembretes(Array.isArray(data) ? data : [])
        } catch {
          setTeamLembretes([])
        }
      })()
    } else {
      setTeamLembretes([])
    }
  }

  // Com a aba escondida o ciclo é pulado (ninguém está vendo o painel) — ao voltar, o
  // aoVoltar abaixo recarrega tudo de uma vez.
  useEffect(() => {
    const interval = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void loadPrioridades()
      loadData()
    }, 300_000)
    return () => clearInterval(interval)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Reforço além do realtime: se a aba ficou em segundo plano (o navegador suspende o
  // websocket nesse caso) e volta ao foco, refaz a busca — sem isso um lembrete confirmado
  // ou excluído em outra aba pode continuar aparecendo aqui até a próxima rolagem de 5min.
  // Um handler só para os dois eventos: ao voltar, visibilitychange e focus chegam juntos
  // (antes recarregava 2x, e mais 1x ao sair da aba). focus continua para cobrir a volta de
  // outro programa com o navegador já visível.
  useEffect(() => {
    let ultimoReload = 0
    function aoVoltar() {
      if (document.visibilityState !== 'visible') return
      const agora = Date.now()
      if (agora - ultimoReload < 2000) return
      ultimoReload = agora
      void loadPrioridades()
      loadData()
    }
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('focus', aoVoltar)
    return () => {
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('focus', aoVoltar)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Realtime: atualiza dashboard imediatamente quando a revisão mudar
  useEffect(() => {
    const supabase = createClient()
    const ch = supabase
      .channel(`dashboard-sheets-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'controle_revisao_sheets' }, seVisivel(loadData))
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lembretes_historico' }, seVisivel(loadData))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'lembretes' }, seVisivel(loadData))
      .subscribe()
    return () => { void supabase.removeChannel(ch) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    void loadPrioridades()
    loadData()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role])

  const todayStrLembretes = dateToStr(new Date())
  const diasEntre = (de: string, ate: string) =>
    Math.round((new Date(ate + 'T00:00:00').getTime() - new Date(de + 'T00:00:00').getTime()) / 86400000)

  // Lembretes do dashboard: aparecem a partir de 3 dias antes da data. Vencidos vão para o bloco
  // "Vencidos" e ficam lá até alguém dar OK — inclusive quando a recorrência seguinte já chegou
  // (a ocorrência antiga continua pendente) e mesmo que tenham sido descartados, para não se
  // perder a gestão. Adiado some e volta 3 dias antes da NOVA data, avisando há quantos dias
  // vem sendo adiado. Descartar só esconde um lembrete que ainda não venceu.
  const { lembretesVencidos, visibleLembreteItems } = useMemo(() => {
    const vencidos: LembreteItem[] = []
    const proximos: LembreteItem[] = []
    const agora = new Date()
    for (const r of lembretesRaw) {
      const adi = adiamentos[r.id]
      const confirmadas = new Set(r.confirmadas)
      const adiamento = adi?.adiado ? adi.mostrar : null
      const vigente = ocorrenciaVigente(r, confirmadas, agora, adiamento)
      // Adiado (até o OK, que apaga o adiamento) nunca conta como vencido — nem a ocorrência
      // vigente, nem pendências antigas da recorrência. Só vale o adiamento que de fato empurrou a
      // ocorrência vigente: um que sobrou de uma data anterior (ex.: lembrete reagendado) é ignorado,
      // como em ocorrenciaVigente — senão o lembrete nunca apareceria como vencido aqui.
      const adiado = !!adi?.adiado && !!vigente && vigente.data !== vigente.serie

      if (!adiado) for (const d of ocorrenciasVencidasAnteriores(r, confirmadas, vigente).filter(d => d >= VENCIDOS_EXIBIR_DESDE)) {
        vencidos.push({
          key: `${r.id}|${d}`, atual: false, id: r.id, titulo: r.titulo,
          daysLeft: diasEntre(todayStrLembretes, d), dataOcorrencia: d, dataSerie: d, vencido: true, adiadoDesde: null,
        })
      }

      if (!vigente) continue
      const vencido = !adiado && isLembreteOverdue(r, confirmadas, agora, adiamento)
      if (vencido && vigente.data < VENCIDOS_EXIBIR_DESDE) continue
      if (!vencido && adi && !adi.adiado && adi.mostrar > todayStrLembretes) continue
      const diff = diasEntre(todayStrLembretes, vigente.data)
      if (diff > (r.dias_aviso ?? 3)) continue
      const item: LembreteItem = {
        key: `${r.id}|${vigente.serie}`,
        atual: true,
        id: r.id,
        titulo: r.titulo,
        daysLeft: diff,
        dataOcorrencia: vigente.data,
        dataSerie: vigente.serie,
        vencido,
        adiadoDesde: adi?.adiado && vigente.data === adi.mostrar ? adi.original : null,
      }
      ;(vencido ? vencidos : proximos).push(item)
    }
    return {
      lembretesVencidos: vencidos.sort((a, b) => a.daysLeft - b.daysLeft),
      visibleLembreteItems: proximos.sort((a, b) => a.daysLeft - b.daysLeft),
    }
  }, [lembretesRaw, adiamentos, todayStrLembretes])

  // Visão expandida: tudo o que ocorre nos próximos 60 dias e ainda não está na lista acima.
  const proximos60 = useMemo(() => {
    const out: { key: string; id: string; titulo: string; data: string; daysLeft: number }[] = []
    const agora = new Date()
    for (const r of lembretesRaw) {
      const adi = adiamentos[r.id]
      const confirmadas = new Set(r.confirmadas)
      const vigente = ocorrenciaVigente(r, confirmadas, agora, adi?.adiado ? adi.mostrar : null)
      const datas = new Set<string>()
      if (vigente) datas.add(vigente.data)
      if (r.periodo !== 'diario') {
        for (let i = 0; i <= 2; i++) {
          const m = new Date(agora.getFullYear(), agora.getMonth() + i, 1)
          for (const d of findMonthOccurrences(r, m.getFullYear(), m.getMonth(), vigente)) datas.add(d)
        }
      }
      for (const d of datas) {
        const diff = diasEntre(todayStrLembretes, d)
        if (diff < 0 || diff > 60 || confirmadas.has(d)) continue
        if (visibleLembreteItems.some(v => v.id === r.id && v.dataOcorrencia === d)) continue
        out.push({ key: `${r.id}|${d}`, id: r.id, titulo: r.titulo, data: d, daysLeft: diff })
      }
    }
    return out.sort((a, b) => a.daysLeft - b.daysLeft || a.titulo.localeCompare(b.titulo))
  }, [lembretesRaw, adiamentos, visibleLembreteItems, todayStrLembretes])

  // adiado=true também move o lembrete no calendário do módulo; "Descartar" só some do Dashboard.
  async function persistAdiamento(lembreteId: string, mostrarAPartirDe: string, adiado: boolean, dataOriginal: string | null) {
    if (!profile?.id) return
    setAdiamentos(prev => ({ ...prev, [lembreteId]: { mostrar: mostrarAPartirDe, adiado, original: dataOriginal } }))
    const supabase = createClient()
    const { error } = await supabase
      .from('lembretes_adiamentos')
      .upsert({ lembrete_id: lembreteId, usuario_id: profile.id, mostrar_a_partir_de: mostrarAPartirDe, adiado, data_original: dataOriginal }, { onConflict: 'lembrete_id,usuario_id' })
    if (error) console.error('Erro ao adiar/descartar lembrete:', error.message)
  }

  async function handleConfirmDashboard(item: LembreteItem) {
    if (!profile || lembreteActingId) return
    setLembreteActingId(item.key)
    try {
      const supabase = createClient()
      const { error } = await supabase.from('lembretes_historico').insert({
        lembrete_id: item.id,
        lembrete_titulo: item.titulo,
        usuario_id: profile.id,
        usuario_nome: profile.nome ?? profile.usuario ?? 'Usuário',
        usuario_login: profile.usuario ?? profile.email ?? profile.nome ?? 'Usuário',
        mes_referencia: mesReferenciaDe(item.dataSerie),
        data_ocorrencia: item.dataSerie,
      })
      // 23505 = este usuário já confirmou esta ocorrência — segue como confirmada.
      // Qualquer outro erro: mantém o item na lista em vez de fingir que foi confirmado.
      if (error && error.code !== '23505') {
        console.error('Erro ao confirmar lembrete:', error.message)
        return
      }
      // O adiamento era da ocorrência vigente: não pode valer para a próxima. OK numa ocorrência
      // antiga (já superada) não mexe no adiamento da vigente.
      if (item.atual) {
        await supabase.from('lembretes_adiamentos').delete().eq('lembrete_id', item.id).eq('usuario_id', profile.id)
        setAdiamentos(prev => { const n = { ...prev }; delete n[item.id]; return n })
      }
      setLembretesRaw(prev => prev.map(r => r.id === item.id ? { ...r, confirmadas: [...r.confirmadas, item.dataSerie] } : r))
    } finally {
      setLembreteActingId(null)
    }
  }

  async function handleDescartar(item: LembreteItem) {
    if (lembreteActingId) return
    setLembreteActingId(item.key)
    try {
      // Vencido: a ocorrência já passou, então conta do dia de hoje para sumir até amanhã.
      const base = item.dataOcorrencia > todayStrLembretes ? item.dataOcorrencia : todayStrLembretes
      await persistAdiamento(item.id, addDaysStr(base, 1), false, null)
    } finally {
      setLembreteActingId(null)
    }
  }

  async function handleAdiarPara(item: LembreteItem, dataAlvo: string) {
    if (lembreteActingId) return
    setLembreteActingId(item.key)
    setAdiarPopoverId(null)
    try {
      // Adiar de novo mantém a data original do primeiro adiamento.
      await persistAdiamento(item.id, dataAlvo, true, item.adiadoDesde ?? item.dataOcorrencia)
    } finally {
      setLembreteActingId(null)
    }
  }

  function abrirLembreteNaPagina(item: LembreteItem) {
    router.push(`/lembretes?highlight=${item.id}`)
  }

  /** Linha de um lembrete no dashboard (usada pelo bloco "Vencidos" e pelo de próximos). */
  function renderLembreteRow(item: LembreteItem, i: number, list: LembreteItem[]) {
      const acting = lembreteActingId === item.key
      const popoverOpen = adiarPopoverId === item.key
      const adiadoHa = item.adiadoDesde ? Math.max(0, diasEntre(item.adiadoDesde, todayStrLembretes)) : null
      // Dia do lembrete: destaque simples (faixa lateral, fundo claro, selo "Hoje")
      const ehHoje = !item.vencido && item.daysLeft === 0
      return (
        <div key={item.key} style={{
          padding: ehHoje ? '7px 8px' : '7px 0',
          borderBottom: i < list.length - 1 ? `1px solid ${item.vencido ? '#FBD5D5' : '#FDDFC4'}` : 'none',
          ...(ehHoje ? { background: '#FFF3D9', borderLeft: '3px solid #E8833A', borderRadius: 6, margin: '2px 0' } : {}),
        }}>
          <button
            onClick={() => abrirLembreteNaPagina(item)}
            title="Ver este lembrete em Lembretes ativos"
            style={{
              display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: 0,
              cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1.5,
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {ehHoje && (
                <span style={{ flex: 'none', background: '#E8833A', color: '#fff', borderRadius: 99, padding: '0 7px', fontSize: 10, fontWeight: 800, letterSpacing: 0.3 }}>HOJE</span>
              )}
              <span style={{ fontWeight: ehHoje ? 700 : 500, fontSize: 13, color: '#1E293B', display: 'block', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {item.titulo}
              </span>
            </span>
            <span style={{ color: item.vencido ? '#D64545' : item.daysLeft === 0 ? '#B85C1A' : '#6B7280', fontSize: 11, fontWeight: item.vencido ? 700 : 400 }}>
              {item.vencido
                ? (item.daysLeft === 0 ? 'Vencido hoje' : `Vencido há ${-item.daysLeft} dia${item.daysLeft === -1 ? '' : 's'}`) + ` · ${item.dataOcorrencia.split('-').reverse().join('/')}`
                : item.daysLeft < 0 ? `Adiado para ${item.dataOcorrencia.split('-').reverse().join('/')} (há ${-item.daysLeft} dia${item.daysLeft === -1 ? '' : 's'})`
                : item.daysLeft === 0 ? 'Hoje' : item.daysLeft === 1 ? 'Amanhã' : `Em ${item.daysLeft} dias`}
            </span>
            {adiadoHa !== null && (
              <span style={{ display: 'block', color: '#B45309', fontSize: 10.5, fontWeight: 600, fontStyle: 'italic' }}>
                {adiadoHa === 0 ? '↻ Adiado hoje' : `↻ Vem sendo adiado há ${adiadoHa} dia${adiadoHa === 1 ? '' : 's'}`}
              </span>
            )}
          </button>

          <div style={{ display: 'flex', gap: 6, marginTop: 6, position: 'relative' }}>
            <button
              onClick={() => void handleConfirmDashboard(item)}
              disabled={acting}
              style={{ padding: '3px 10px', borderRadius: 6, border: '1px solid #16A34A', background: '#F0FDF4', color: '#15803D', fontSize: 11, fontWeight: 700, cursor: acting ? 'default' : 'pointer', opacity: acting ? 0.5 : 1, fontFamily: 'inherit' }}
            >
              OK
            </button>
            {/* Vencido não pode ser descartado: só sai do dashboard com OK (ou adiando a data) */}
            {!item.vencido && (
            <button
              onClick={() => void handleDescartar(item)}
              disabled={acting}
              style={{ padding: '3px 10px', borderRadius: 6, border: '1px solid #D1D5DB', background: '#fff', color: '#6B7280', fontSize: 11, fontWeight: 600, cursor: acting ? 'default' : 'pointer', opacity: acting ? 0.5 : 1, fontFamily: 'inherit' }}
            >
              Descartar
            </button>
            )}
            {/* Ocorrência antiga (a recorrência seguinte já chegou) só aceita OK — adiar mexeria na vigente */}
            {item.atual && (
            <button
              onClick={() => { setAdiarPopoverId(popoverOpen ? null : item.key); setAdiarCustomDate('') }}
              disabled={acting}
              style={{ padding: '3px 10px', borderRadius: 6, border: `1px solid ${popoverOpen ? '#B85C1A' : '#D1D5DB'}`, background: popoverOpen ? '#FFF3D9' : '#fff', color: '#7A3A0E', fontSize: 11, fontWeight: 600, cursor: acting ? 'default' : 'pointer', opacity: acting ? 0.5 : 1, fontFamily: 'inherit' }}
            >
              Adiar
            </button>
            )}

            {popoverOpen && item.atual && (
              <div style={{
                position: 'absolute', top: '100%', left: 0, marginTop: 4, zIndex: 50,
                background: '#fff', border: '1px solid #E2E8F0', borderRadius: 8,
                boxShadow: '0 6px 20px rgba(0,0,0,0.12)', padding: 10, width: 200,
              }}>
                <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                  {[{ lbl: '+1 dia', d: 1 }, { lbl: '+3 dias', d: 3 }, { lbl: '+7 dias', d: 7 }].map(opt => (
                    <button
                      key={opt.d}
                      onClick={() => void handleAdiarPara(item, addDaysStr(todayStrLembretes, opt.d))}
                      style={{ flex: 1, padding: '4px 0', borderRadius: 5, border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#374151', fontSize: 10.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
                    >
                      {opt.lbl}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input
                    type="date"
                    value={adiarCustomDate}
                    onChange={e => setAdiarCustomDate(e.target.value)}
                    min={todayStrLembretes}
                    style={{ flex: 1, padding: '3px 6px', border: '1px solid #E2E8F0', borderRadius: 5, fontSize: 11, fontFamily: 'inherit', color: '#1E293B' }}
                  />
                  <button
                    onClick={() => { if (adiarCustomDate) void handleAdiarPara(item, adiarCustomDate) }}
                    disabled={!adiarCustomDate}
                    style={{ padding: '3px 10px', borderRadius: 5, border: 'none', background: '#B85C1A', color: '#fff', fontSize: 11, fontWeight: 600, cursor: adiarCustomDate ? 'pointer' : 'default', opacity: adiarCustomDate ? 1 : 0.5, fontFamily: 'inherit' }}
                  >
                    OK
                  </button>
                </div>
                <button
                  onClick={() => setAdiarPopoverId(null)}
                  style={{ marginTop: 6, width: '100%', padding: '3px 0', borderRadius: 5, border: 'none', background: 'none', color: '#9CA3AF', fontSize: 10.5, cursor: 'pointer', fontFamily: 'inherit' }}
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      )
  }

  // Real-time: atualiza conversa PDI do colaborador imediatamente quando gestor agendar
  useEffect(() => {
    let cancelled = false
    let cleanup = () => {}
    const supabase = createClient()

    supabase.auth.getSession().then(({ data: { session } }) => {
      const user = session?.user ?? null
      if (!user || cancelled) return
      const ch = supabase
        .channel(`pdi-conversa-rt-${Math.random().toString(36).slice(2)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pdi_ciclos', filter: `colaborador_id=eq.${user.id}` },
          () => {
            if (cancelled) return
            fetch('/api/pdi/proxima-conversa')
              .then(r => r.ok ? r.json() : null)
              .then((data: PdiConversaColaborador | null) => { if (!cancelled) setPdiConversaColaborador(data) })
              .catch(() => {})
          }
        )
        .subscribe()
      cleanup = () => { void supabase.removeChannel(ch) }
    })

    return () => { cancelled = true; cleanup() }
  }, [])

  useEffect(() => {
    if (!role || !['gestor', 'admin'].includes(role)) return
    async function loadPdiAgenda() {
      try {
        const res = await fetch('/api/pdi/agenda')
        if (!res.ok) return
        const items = await res.json() as PdiAgendaEntry[]
        const now = Date.now()
        const in30 = now + 30 * 86400000
        setPdiAgenda(
          items
            .filter(i => {
              const t = new Date(i.data_conversa).getTime()
              return t >= now && t <= in30
            })
            .slice(0, 15)
        )
      } catch { /* noop */ }
    }
    void loadPdiAgenda()
  }, [role])

  // Observações aguardando validação (gestor/admin) — aparece ao criar/editar, some ao validar.
  useEffect(() => {
    if (!role || !['gestor', 'admin'].includes(role)) { setObsPendentes([]); return }
    let cancelled = false
    const load = () => {
      fetch('/api/observacoes/pendentes')
        .then(r => r.ok ? r.json() : [])
        .then((d: ObsPendente[]) => { if (!cancelled) setObsPendentes(Array.isArray(d) ? d : []) })
        .catch(() => {})
    }
    load()
    const supabase = createClient()
    const ch = supabase
      .channel(`dashboard-obs-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'observacoes' }, seVisivel(load))
      .subscribe()
    // Rede de segurança caso o realtime da tabela não esteja ligado: reconfere a cada 5 min
    // (só com a aba visível) e assim que a pessoa volta para a aba.
    const poll = setInterval(() => { if (document.visibilityState === 'visible') load() }, 300_000)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(ch)
    }
  }, [role])

  // Designação de Reprovados — itens aguardando MINHA ciência. Some daqui na hora que
  // eu dou ciência (ação local otimista) e também reage a mudanças feitas em outra aba/
  // dispositivo via realtime na tabela designacoes.
  useEffect(() => {
    let cancelled = false
    const load = () => {
      fetch('/api/designacao-reprovados/pendentes')
        .then(r => r.ok ? r.json() : [])
        .then((d: DesigPendente[]) => { if (!cancelled) setDesigPendentes(Array.isArray(d) ? d : []) })
        .catch(() => {})
    }
    load()
    const supabase = createClient()
    const ch = supabase
      .channel(`dashboard-desig-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'designacoes' }, seVisivel(load))
      .subscribe()
    // Rede de segurança caso o realtime falhe: revalida ao voltar para a aba e a cada 3 min.
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    const poll = setInterval(() => { if (document.visibilityState === 'visible') load() }, 180_000)
    return () => {
      cancelled = true
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVis)
      void supabase.removeChannel(ch)
    }
  }, [])

  async function darCienciaGrupoDesig(ids: string[]) {
    // "Ciente e e-mail enviado": a empresa sai do dashboard.
    setDesigPendentes(prev => prev.filter(d => !ids.includes(d.id)))
    await Promise.all(ids.map(id => fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ciencia' }),
    })))
  }

  const sidebarWidth = Math.max(
    priorities.length <= 4 ? 380 : priorities.length <= 8 ? 440 : priorities.length <= 14 ? 500 : 560,
    pdiAgenda.length <= 5 ? 380 : pdiAgenda.length <= 10 ? 440 : 500
  )

  return (
    <>
      {/* ── Right panel ────────────────────────────────────────────────────── */}
      <div
        style={{
          flex: `1 1 ${sidebarWidth}px`,
          maxWidth: sidebarWidth,
          minWidth: 0,
          position: 'sticky',
          top: 0,
          maxHeight: 'calc(100vh - 120px)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
          padding: 16,
          background: '#F4F6FA',
          borderLeft: '1px solid #E5E7EB',
          borderRadius: 8,
        }}
      >
        {/* ── Block 1: Prioridades ──────────────────────────────────────── */}
        {priorities.length > 0 && (
        <div style={{
          background: '#fff',
          borderRadius: 8,
          borderLeft: '4px solid #D1AE6E',
          padding: '12px 14px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#2A4F96', marginBottom: 10 }}>
            ⚡ Prioridades
          </div>
          {priorities.length === 0 ? (
            <div style={{ fontSize: 13, color: '#9CA3AF', fontStyle: 'italic' }}>
              Nenhuma prioridade no momento
            </div>
          ) : (() => {
            const groupOrder = Array.from(new Set(priorities.map(prioDateLabel)))
            const groups = priorities.reduce<Record<string, Prioridade[]>>((acc, p) => {
              const label = prioDateLabel(p)
              if (!acc[label]) acc[label] = []
              acc[label].push(p)
              return acc
            }, {})
            return (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {groupOrder.map((label, gi) => {
                  const group = groups[label]
                  const maxLen = Math.max(...group.map(p => p.empresa.length))
                  const minCellW = maxLen <= 6 ? 62 : maxLen <= 10 ? 82 : maxLen <= 16 ? 106 : 138
                  return (
                    <div key={label}>
                      <div style={{
                        fontSize: 10, fontWeight: 700, color: '#9CA3AF',
                        textTransform: 'uppercase', letterSpacing: '0.07em',
                        marginBottom: 5, marginTop: gi > 0 ? 2 : 0,
                      }}>
                        {label}
                      </div>
                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(auto-fill, minmax(${minCellW}px, 1fr))`,
                        gap: 5,
                      }}>
                        {group.map(p => (
                          <div
                            key={p.id}
                            onDoubleClick={() => setModalPrio(p)}
                            title={`${p.empresa}\n${p.contratante}${p.responsavel ? ' · ' + p.responsavel : ''}\n\nDuplo clique para detalhes`}
                            style={{
                              fontSize: 12, fontWeight: 500, color: '#1E253D',
                              background: '#FFFBF0',
                              border: '1px solid rgba(209,174,110,0.45)',
                              borderRadius: 6, padding: '5px 8px',
                              cursor: 'default', userSelect: 'none',
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            }}
                          >
                            {p.empresa}
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>
        )}

        {/* ── Enquete pendente — respondida aqui mesmo (some ao enviar) ── */}
        <EnqueteDashboardCard />

        {/* ── Block 1b: Observações a validar (gestor/admin) ────────────── */}
        {role && ['gestor', 'admin'].includes(role) && obsPendentes.length > 0 && (
          <div style={{
            background: '#fff',
            borderRadius: 8,
            borderLeft: '4px solid #7C3AED',
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#6D28D9', marginBottom: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span>📝 Observações a validar</span>
              <span key={obsPendentes.length} className="gt3-pop-in" style={{ background: '#7C3AED', color: '#fff', borderRadius: 9, padding: '0 7px', fontSize: 11 }}>{obsPendentes.length}</span>
            </div>
            {obsPendentes.map((o, i) => (
              <Link
                key={o.id}
                href={`/observacoes?cat=${encodeURIComponent(o.categoria)}${o.subtab ? `&subtab=${encodeURIComponent(o.subtab)}` : ''}&obs=${encodeURIComponent(o.id)}`}
                title={`${o.tipo === 'nova' ? 'Nova observação' : 'Observação editada'} · ${o.categoria} · ${o.coluna}${o.secao ? ` › ${o.secao}` : ''}${o.autor ? ` · ${o.autor}` : ''}`}
                style={{
                  display: 'block', textDecoration: 'none',
                  padding: '5px 0',
                  borderBottom: i < obsPendentes.length - 1 ? '1px solid #EDE9FE' : 'none',
                  lineHeight: 1.5,
                }}
              >
                <span style={{ fontSize: 13, color: '#1E293B', fontWeight: 500, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {o.motivo?.trim() || o.coluna}
                </span>
                <span style={{ fontSize: 11, color: '#6B7280', display: 'block' }}>
                  <span style={{
                    display: 'inline-block', marginRight: 6, padding: '0 6px', borderRadius: 4, fontSize: 10, fontWeight: 700,
                    background: o.tipo === 'nova' ? '#DCFCE7' : '#EDE9FE', color: o.tipo === 'nova' ? '#15803D' : '#6D28D9',
                  }}>{o.tipo === 'nova' ? 'NOVA' : 'EDITADA'}</span>
                  {o.categoria} · {o.coluna}{o.secao ? ` › ${o.secao}` : ''}{o.autor ? ` · ${o.autor}` : ''}
                </span>
              </Link>
            ))}
          </div>
        )}

        {/* ── Block 2: Revisão BSA ────────────────────────────────── */}
        <div style={{
          background: '#fff',
          borderRadius: 8,
          padding: '8px 14px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: 11, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
            📋 Hoje · Revisão BSA
          </span>
          {bsaPerson ? (
            isManager ? (
              <Link href="/controle-revisao" style={{ fontSize: 13, color: '#2A4F96', fontWeight: 600, textDecoration: 'none' }}>
                {bsaPerson}
              </Link>
            ) : (
              <span style={{ fontSize: 13, color: '#1E293B', fontWeight: 600 }}>{bsaPerson}</span>
            )
          ) : (
            <span style={{ fontSize: 13, color: '#9CA3AF' }}>—</span>
          )}
        </div>

        {/* ── Block 3: Próximas Conversas PDI (conditional, gestor/admin) ── */}
        {pdiAgenda.length > 0 && (
          <div style={{
            background: '#EFF6FF',
            borderRadius: 8,
            borderLeft: '4px solid #2A4F96',
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#2A4F96', marginBottom: 10 }}>
              📅 Próximas Conversas PDI
            </div>
            {pdiAgenda.map((item, i) => (
              <div
                key={i}
                style={{
                  fontSize: 13, color: '#1E293B',
                  padding: '5px 0',
                  borderBottom: i < pdiAgenda.length - 1 ? '1px solid #DBEAFE' : 'none',
                  lineHeight: 1.5,
                }}
              >
                <span style={{ fontWeight: 500, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.colaborador_nome}
                </span>
                <span style={{ color: '#6B7280', fontSize: 11 }}>{fmtDateShort(item.data_conversa)}</span>
              </div>
            ))}
            <Link href="/pdi?agenda=1" style={{ fontSize: 12, color: '#2A4F96', marginTop: 8, display: 'block', textDecoration: 'none', fontWeight: 500 }}>
              Ver agenda completa →
            </Link>
          </div>
        )}

        {/* ── Block 3b: Conversa PDI agendada do próprio usuário ──────── */}
        {pdiConversaColaborador && (() => {
          const { primary, urgent } = fmtConversaLabel(pdiConversaColaborador.dataConversa)
          return (
            <div style={{
              background: urgent ? '#FFF9EB' : '#EFF6FF',
              borderRadius: 8,
              borderLeft: `4px solid ${urgent ? '#D97706' : '#2A4F96'}`,
              padding: '12px 14px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: urgent ? '#92400E' : '#2A4F96', marginBottom: 8 }}>
                📅 Conversa PDI agendada
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: urgent ? '#78350F' : '#1E3A6E', lineHeight: 1.4 }}>
                {primary}
              </div>
              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 3 }}>
                Ciclo {pdiConversaColaborador.numeroCiclo}
              </div>
              <Link
                href={`/pdi/${pdiConversaColaborador.pdiId}`}
                style={{
                  fontSize: 12, color: urgent ? '#D97706' : '#2A4F96',
                  marginTop: 10, display: 'inline-block', textDecoration: 'none', fontWeight: 600,
                }}
              >
                Ver meu PDI →
              </Link>
            </div>
          )
        })()}

        {/* ── Block 3b: Lembretes vencidos — ficam até alguém dar OK ──── */}
        {lembretesVencidos.length > 0 && (
          <div style={{
            background: '#FEF2F2',
            borderRadius: 8,
            border: '1px solid #FCA5A5',
            borderLeft: '4px solid #D64545',
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(214,69,69,0.12)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#991B1B' }}>⚠️ Lembretes vencidos</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {!(visibleLembreteItems.length > 0 || (isManager && teamLembretes.length > 0)) && (
                  <button onClick={() => router.push('/lembretes?novo=1')} title="Criar um novo lembrete"
                    style={{ border: '1px solid #FCA5A5', background: '#fff', color: '#991B1B', borderRadius: 99, padding: '1px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                    + Novo
                  </button>
                )}
                <span style={{ background: '#D64545', color: '#fff', borderRadius: 99, padding: '1px 8px', fontSize: 11, fontWeight: 700 }}>{lembretesVencidos.length}</span>
              </div>
            </div>
            <div style={{ fontSize: 11, color: '#B91C1C', marginBottom: 4 }}>Permanecem aqui até alguém dar OK.</div>
            {lembretesVencidos.map((item, i) => renderLembreteRow(item, i, lembretesVencidos))}
          </div>
        )}

        {/* ── Block 4: Lembretes próximos (conditional) ────────────────── */}
        {(visibleLembreteItems.length > 0 || proximos60.length > 0 || (isManager && teamLembretes.length > 0)) && (
          <div style={{
            background: '#FFF8F0',
            borderRadius: 8,
            borderLeft: '4px solid #B85C1A',
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#7A3A0E' }}>📌 Lembretes</div>
                <button onClick={() => router.push('/lembretes?novo=1')} title="Criar um novo lembrete"
                  style={{ border: '1px solid #FDDFC4', background: '#fff', color: '#7A3A0E', borderRadius: 99, padding: '1px 9px', fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                  + Novo
                </button>
              </div>
              {isManager && (
                <div style={{ display: 'flex', gap: 4 }}>
                  {(['meus', 'equipe'] as const).map(aba => {
                    const on = abaLembretes === aba
                    return (
                      <button
                        key={aba}
                        onClick={() => setAbaLembretes(aba)}
                        style={{
                          position: 'relative', border: `1px solid ${on ? '#B85C1A' : '#FDDFC4'}`,
                          background: on ? '#B85C1A' : '#fff', color: on ? '#fff' : '#7A3A0E',
                          borderRadius: 99, padding: '2px 10px', fontSize: 11, fontWeight: 600,
                          cursor: 'pointer', fontFamily: 'inherit',
                        }}
                      >
                        {aba === 'meus' ? 'Meus' : 'Equipe'}
                        {aba === 'equipe' && teamLembretes.length > 0 && (
                          <span style={{
                            position: 'absolute', top: -3, right: -3, width: 8, height: 8,
                            borderRadius: '50%', background: '#D64545', border: '1.5px solid #fff',
                          }} />
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {(!isManager || abaLembretes === 'meus') ? (
              visibleLembreteItems.length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#9CA3AF', fontStyle: 'italic' }}>Nenhum lembrete seu para os próximos dias.</div>
              ) : visibleLembreteItems.map((item, i) => renderLembreteRow(item, i, visibleLembreteItems))
            ) : null}
            {(!isManager || abaLembretes === 'meus') && proximos60.length > 0 && (
              <div style={{ marginTop: 8 }}>
                <button onClick={() => setLembretes60(v => !v)}
                  style={{ border: 'none', background: 'none', color: '#B85C1A', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>
                  {lembretes60 ? '▾ Ocultar próximos 60 dias' : `▸ Ver próximos 60 dias (${proximos60.length})`}
                </button>
                {lembretes60 && (
                  <div style={{ marginTop: 6, maxHeight: 260, overflowY: 'auto' }}>
                    {proximos60.map((it, i) => (
                      <button key={it.key} onClick={() => router.push(`/lembretes?highlight=${it.id}`)}
                        style={{ display: 'flex', width: '100%', gap: 8, alignItems: 'baseline', textAlign: 'left', background: 'none', border: 'none', borderBottom: i < proximos60.length - 1 ? '1px solid #FDDFC4' : 'none', padding: '5px 0', cursor: 'pointer', fontFamily: 'inherit' }}>
                        <span style={{ flex: 'none', width: 44, fontSize: 11, fontWeight: 700, color: '#B85C1A' }}>{it.data.slice(8)}/{it.data.slice(5, 7)}</span>
                        <span style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: '#1E293B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.titulo}</span>
                        <span style={{ flex: 'none', fontSize: 10.5, color: '#6B7280' }}>{it.daysLeft === 0 ? 'Hoje' : it.daysLeft === 1 ? 'Amanhã' : `em ${it.daysLeft} dias`}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {(!isManager || abaLembretes === 'meus') ? null : (
              teamLembretes.length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#9CA3AF', fontStyle: 'italic' }}>Nenhum lembrete de outros colaboradores hoje.</div>
              ) : teamLembretes.map((item, i) => (
                <Link
                  key={item.id}
                  href={`/lembretes?outros=${item.colaboradorId}`}
                  title="Ver lembretes deste colaborador"
                  style={{
                    fontSize: 13, color: '#1E293B', textDecoration: 'none',
                    padding: '5px 0', display: 'block',
                    borderBottom: i < teamLembretes.length - 1 ? '1px solid #FDDFC4' : 'none',
                    lineHeight: 1.5,
                  }}
                >
                  <span style={{ fontWeight: 500, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.titulo}
                  </span>
                  <span style={{ color: '#6B7280', fontSize: 11 }}>
                    {item.colaboradorNome}{item.horaInicio ? ` · ${item.horaInicio.slice(0, 5)}` : ''}
                  </span>
                </Link>
              ))
            )}
          </div>
        )}

        {/* ── Block 5: Aniversários (conditional) ─────────────────────── */}
        {bdayItems.length > 0 && (
          <div style={{
            background: '#FFF5F5',
            borderRadius: 8,
            borderLeft: '4px solid #F87171',
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#991B1B', marginBottom: 10 }}>
              🎂 Aniversários
            </div>
            {bdayItems.map((item, i) => (
              <div
                key={i}
                style={{
                  fontSize: 13,
                  color: '#1E293B',
                  padding: '5px 0',
                  borderBottom: i < bdayItems.length - 1 ? '1px solid #FEE2E2' : 'none',
                  lineHeight: 1.5,
                }}
              >
                <span style={{ fontWeight: 500 }}>{item.name}</span>
                <span style={{ color: '#6B7280', marginLeft: 6 }}>
                  🎂 {pad2(item.day)}/{pad2(item.month0 + 1)}
                </span>
                <span style={{ color: '#991B1B', fontSize: 11, marginLeft: 6 }}>
                  {item.adiantadoDe ? `Cai em: ${item.adiantadoDe}` : 'Hoje!'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
      {/* ── Designações (reativações e reprovados): uma área só — quem estiver sozinha ocupa tudo, sem nenhuma ela some ── */}
      <div className="dash-desig"><ReativacoesWidget />
      {desigPendentes.length > 0 && (
        <div style={{ minWidth: 0 }}>
          <div style={{
            background: '#fff',
            borderRadius: 8,
            borderLeft: `4px solid ${urgenciaDesig(desigPendentes.reduce((min, d) => d.data_verificacao < min ? d.data_verificacao : min, desigPendentes[0].data_verificacao)).fg}`,
            padding: '12px 14px',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#2A4F96' }}>
                📋 Designação de Reprovados
              </div>
              <span key={desigPendentes.length} className="gt3-pop-in" style={{ flex: 'none', alignSelf: 'flex-start', minWidth: 18, textAlign: 'center', background: '#2A4F96', color: '#fff', borderRadius: 9, padding: '0 6px', fontSize: 11, lineHeight: '18px' }}>{desigPendentes.length}</span>
            </div>
            {(() => {
              const ordenados = [...desigPendentes].sort((a, b) =>
                b.data_verificacao.localeCompare(a.data_verificacao) || a.empresa.localeCompare(b.empresa, 'pt-BR'))
              type Grupo = { key: string; empresa: string; data: string; itens: DesigPendente[] }
              const grupos: Grupo[] = []
              const map = new Map<string, Grupo>()
              for (const d of ordenados) {
                const key = d.data_verificacao + '|' + d.empresa.trim().toLowerCase()
                let g = map.get(key)
                if (!g) { g = { key, empresa: d.empresa, data: d.data_verificacao, itens: [] }; map.set(key, g); grupos.push(g) }
                g.itens.push(d)
              }
              return grupos.map((g, i) => {
                const [y, m, dd] = g.data.split('-')
                const setoresUnicos = [...new Set(g.itens.flatMap(x => x.setores))]
                // Cor da linha conforme os dias desde a designação: azul (até o 1º dia), laranja fraco (2º), vermelho (3º em diante).
                const urg = urgenciaDesig(g.data)
                const aberto = desigHover === g.key
                return (
                  <div key={g.key}
                    onMouseEnter={() => setDesigHover(g.key)}
                    onMouseLeave={() => setDesigHover(h => h === g.key ? null : h)}
                    style={{
                      marginTop: i === 0 ? 0 : 6, padding: '7px 9px',
                      background: urg.bg, border: `1px solid ${urg.border}`, borderLeft: `4px solid ${urg.fg}`, borderRadius: 6,
                    }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                      <Link href="/designacao-reprovados?caixa=1" style={{ textDecoration: 'none', minWidth: 0, flex: '1 1 100%' }}>
                        <span style={{ fontWeight: 600, color: urg.fg, display: 'block', overflowWrap: 'anywhere', whiteSpace: 'normal', fontSize: 13 }}>
                          {g.empresa}
                        </span>
                        <span style={{ color: '#6B7280', fontSize: 11 }}>
                          {dd}/{m}/{y.slice(2)} · {setoresUnicos.join(', ')}
                        </span>
                        <span style={{ display: 'block', color: urg.fg, fontSize: 10.5, fontWeight: 700 }}>
                          ⏳ Aguardando ciência · {urg.label} · {g.itens.length} item(ns)
                        </span>
                      </Link>
                      <button
                        onClick={() => void darCienciaGrupoDesig(g.itens.map(x => x.id))}
                        title="Ciente e e-mail enviado — a empresa sai do dashboard"
                        style={{
                          flexShrink: 0, maxWidth: '100%', textAlign: 'left', fontSize: 11, fontWeight: 600, color: '#2A4F96', background: '#fff',
                          border: '1px solid #C7D2E8', borderRadius: 6, padding: '4px 9px', cursor: 'pointer',
                        }}
                      >
                        ✓ Ciente e e-mail enviado
                      </button>
                    </div>
                    {aberto && (
                      <div className="gt3-slide-down" style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${urg.border}`, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {g.itens.map(x => (
                          <div key={x.id} style={{ fontSize: 11.5, color: '#374151', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 5, padding: '5px 8px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                              <b>{(x.documentos ?? []).join(' · ') || '—'}</b>
                              {x.ligacao_em && (
                                <span title={`Ligação ou WhatsApp feito por ${x.ligacao_por_nome ?? 'Usuário'} em ${fmtDateShort(x.ligacao_em)}`} style={{ flexShrink: 0, width: 10, height: 10, borderRadius: '50%', background: '#16A34A', marginTop: 3 }} />
                              )}
                            </div>
                            {x.motivo && <div style={{ color: '#6B7280', marginTop: 2, whiteSpace: 'pre-wrap' }}>📝 {x.motivo}</div>}
                            {x.ligacao_em && <div style={{ color: '#16A34A', marginTop: 2, fontSize: 10.5 }}>📞 {x.ligacao_por_nome ?? 'Usuário'} · {fmtDateShort(x.ligacao_em)}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })
            })()}
          </div>
        </div>
      )}
      </div>

      {/* ── Modal: detalhes da prioridade ──────────────────────────────────── */}
      {modalPrio && (
        <div
          onClick={e => { if (e.target === e.currentTarget) setModalPrio(null) }}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
            zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: 24,
          }}
        >
          <div style={{
            background: '#fff', borderRadius: 10, width: '100%', maxWidth: 520,
            maxHeight: '80vh', overflow: 'hidden', display: 'flex', flexDirection: 'column',
            boxShadow: '0 8px 32px rgba(0,0,0,0.15)',
          }}>
            {/* Header */}
            <div style={{
              padding: '16px 20px', borderBottom: '1px solid #E2E8F0', flexShrink: 0,
              display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
            }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600, color: '#1E293B' }}>
                  {modalPrio.empresa}
                </div>
                <div style={{ fontSize: 12, color: '#6B7A99', marginTop: 2 }}>
                  Contratante: {modalPrio.contratante}
                  {modalPrio.responsavel && ` · Responsável: ${modalPrio.responsavel}`}
                </div>
              </div>
              <button
                onClick={() => setModalPrio(null)}
                style={{
                  background: 'transparent', border: 'none', fontSize: 22,
                  cursor: 'pointer', color: '#9CA3AF', lineHeight: 1,
                  padding: '0 2px', marginLeft: 12, flexShrink: 0,
                }}
              >×</button>
            </div>
            {/* Body */}
            <div style={{ padding: 20, overflowY: 'auto', flex: 1 }}>
              {modalPrio.statusFeed.length === 0 ? (
                <p style={{ fontSize: 13, color: '#9CA3AF', margin: 0 }}>
                  Sem entradas de status.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[...modalPrio.statusFeed].reverse().map(s => (
                    <div
                      key={s.id}
                      style={{
                        borderLeft: '3px solid #2A4F96',
                        background: '#FAFBFC',
                        padding: '10px 12px',
                        borderRadius: '0 6px 6px 0',
                      }}
                    >
                      <div style={{ fontSize: 11, color: '#6B7A99', marginBottom: 6 }}>
                        <strong style={{ color: '#1E293B' }}>{s.autor}</strong>
                        {' · '}
                        {fmtTs(s.data)}
                      </div>
                      <div style={{
                        fontSize: 13, color: '#1E293B',
                        whiteSpace: 'pre-wrap', lineHeight: 1.6,
                      }}>
                        {s.texto}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}

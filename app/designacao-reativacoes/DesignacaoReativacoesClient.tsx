'use client'

// Designação de Reativações — módulo irmão da Designação de Reprovados (base de empresas compartilhada).

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useUser } from '../components/UserContext'
import { createClient } from '../lib/supabase'
import {
  AREAS, AREA_KEYS, ST, ausenciaEm, dataDeEnvio, ehGestorAdmin, estaAtiva, filaDaFrente, fmtData, norm, pct, rotuloAtividade, ymd,
  type AjusteTipo, type Ausencia, type Area, type Empresa, type Frente, type Pertinencia, type Pessoa, type Reativacao,
} from '../lib/reativacoes'
import { ReaContext, useRea, Avatar, Barra, Modal, Vazio, ListaPorDia, type Ctx } from './comum'
import VisaoGeral, { VG_INICIAL, FILTROS_VAZIOS, type EstadoVG } from './VisaoGeral'
import Configuracoes, { ModalEmpresa } from './Configuracoes'
import './reativacoes.css'

const API = '/api/designacao-reativacoes'
/** Quem abre o módulo na Visão geral; todos os demais abrem na Minha Caixa. */
const ABREM_VISAO_GERAL = ['gt3.mariane', 'gt3.alexandra', 'gt3.ana', 'gt3.marcio', 'gt3.jose', 'gt3.valmir']

type Dados = { reativacoes: Reativacao[]; tipos: AjusteTipo[]; pertinencia: Pertinencia[]; usuarios: Pessoa[]; ausencias: Ausencia[] }
type Form = {
  editId: string | null; empQ: string; empId: string | null; data: string
  empresa: string | null; pessoas: string | null; obs: string; count: number
  alterou: boolean | null
  travadas: Partial<Record<Area, Frente>>
}
const novoForm = (): Form => ({ editId: null, empQ: '', empId: null, data: ymd(new Date()), empresa: null, pessoas: null, obs: '', count: 0, alterou: null, travadas: {} })

/* ---------------- formulário ---------------- */
function Formulario({ form, setForm, fechar, salvo }: {
  form: Form; setForm: (f: Form) => void; fechar: () => void; salvo: (id: string, continuar: boolean) => void
}) {
  const { rea, usuarios, ausencias, empresas, empresa, nome, pert, chamar, toast, abrirModal } = useRea()
  const [sugAberta, setSugAberta] = useState(false)
  const [salvando, setSalvando] = useState(false)
  const set = (p: Partial<Form>) => setForm({ ...form, ...p })
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (!form.editId) inputRef.current?.focus() }, [form.editId, form.count])

  const emp = form.empId ? empresa(form.empId) : undefined
  const q = norm(form.empQ)
  const sugestoes = sugAberta && q.length >= 2 && !emp ? empresas.filter(e => norm(e.nome).includes(q)).slice(0, 8) : []
  const escolher = (e: Empresa) => { set({ empId: e.id, empQ: e.nome }); setSugAberta(false) }
  const cadastrar = () => { setSugAberta(false); abrirModal(<ModalEmpresa nomeInicial={form.empQ.trim()} onSalva={escolher} />) }

  const envio = dataDeEnvio(form.data, ymd(new Date()))
  const fila = (a: Area) => filaDaFrente(a, usuarios.filter(u => u.ativo && pert(u.id)?.[a]), rea)
  const proximo = (a: Area) => fila(a).find(u => !ausenciaEm(ausencias, u.id, envio))?.id ?? ''
  /** Escolha que vale: a manual; sem escolha, o próximo da fila (só em reativação nova). */
  const escolha = (a: Area): string => {
    const v = form[a]
    if (form.editId) return v ?? ''
    if (v === null) return proximo(a)
    return v && v !== 'na' && ausenciaEm(ausencias, v, envio) ? '' : v
  }

  const duplicadas = form.empId
    ? rea.filter(r => r.empresa_id === form.empId && r.id !== form.editId && (estaAtiva(r) || r.data_reativacao === form.data))
    : []
  const falta = [
    !form.empId && 'empresa cadastrada',
    !form.data && 'data',
    form.alterou === null && 'alterou ou não a atividade',
    ...AREA_KEYS.map(a => !escolha(a) && !form.travadas[a] && `${AREAS[a].curto.toLowerCase()} (responsável ou N/A)`),
  ].filter(Boolean) as string[]

  async function salvar(continuar: boolean) {
    if (falta.length) return
    setSalvando(true)
    const corpo = { empresa_id: form.empId, data_reativacao: form.data, obs: form.obs, alterou_atividade: form.alterou, empresa: escolha('empresa'), pessoas: escolha('pessoas'), auto: { empresa: form.empresa === null, pessoas: form.pessoas === null } }
    const { erro, data } = await chamar(form.editId ? `${API}/${form.editId}` : API, form.editId ? 'PATCH' : 'POST', corpo)
    setSalvando(false)
    if (erro) { toast(erro); return }
    const designados = [...new Set(AREA_KEYS.map(a => corpo[a]).filter(v => !!v && v !== 'na'))].map(nome)
    toast(form.editId ? 'Alterações salvas'
      : `${emp?.nome} designada${designados.length ? ` · ${designados.join(' e ')} notificado(s)` : ''}`)
    salvo(form.editId ?? (data as { id: string }).id, continuar)
  }

  const quem = (a: Area) => form.travadas[a] ? '🔒 mantida' : escolha(a) === 'na' ? 'N/A' : nome(escolha(a))

  return (
    <section className="pnl form">
      <div className="fh">
        <h2>{form.editId ? '✏️ Editar reativação' : '➕ Nova reativação'}</h2>
        {form.count > 0 && <span className="tag">{form.count} incluída(s) nesta sessão</span>}
        <button className="x" onClick={fechar} aria-label="Fechar">✕</button>
      </div>
      <div className="fgrid">
        <div>
          <label className="fl">1. Empresa reativada *</label>
          <div className="ac" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setSugAberta(false) }}>
            <input ref={inputRef} className="in" value={form.empQ} autoComplete="off" placeholder="Digite ao menos 2 letras"
              onChange={e => {
                const v = e.target.value
                set({ empQ: v, empId: empresas.find(x => norm(x.nome) === norm(v))?.id ?? null })
                setSugAberta(true)
              }} />
            {sugestoes.length > 0 && (
              <div className="sug">
                {sugestoes.map(e => (
                  <div key={e.id} className="si" tabIndex={0} onMouseDown={ev => ev.preventDefault()} onClick={() => escolher(e)}
                    onKeyDown={ev => { if (ev.key === 'Enter') escolher(e) }}>
                    <span>{e.nome}</span><small>{e.contratante}</small>
                  </div>
                ))}
              </div>
            )}
          </div>
          {emp ? <div className="einfo">✔ <b>{emp.contratante || 'sem contratante'}</b> · {emp.email || 'sem e-mail cadastrado'}</div>
            : q.length >= 2 && (
              <div className="einfo warn">Empresa não selecionada. <button className="btn2 sm" onClick={cadastrar}>+ Cadastrar “{form.empQ.trim()}”</button></div>
            )}
        </div>
        <div>
          <label className="fl">2. Data da reativação</label>
          <input className="in" type="date" value={form.data} onChange={e => set({ data: e.target.value })} />
        </div>
        <div style={{ gridColumn: '1/-1' }}>
          <label className="fl">3. Atividade da empresa *</label>
          <div className="ativ-op" role="radiogroup" aria-label="Atividade da empresa">
            {[true, false].map(v => (
              <label key={String(v)} className="ckl">
                <input type="radio" name="alterou" checked={form.alterou === v} onChange={() => set({ alterou: v })} />
                {rotuloAtividade(v)}
              </label>
            ))}
          </div>
        </div>
        <div className="fr2">
          {AREA_KEYS.map((a, i) => {
            const travada = form.travadas[a]
            const pool = fila(a)
            const vez = form.editId ? '' : proximo(a)
            const sel = escolha(a)
            return (
              <div key={a} className="fbox">
                <h4>{i + 4}. {AREAS[a].ic} {AREAS[a].nome} *<small>Em ordem de fila · já vem marcado o próximo disponível</small></h4>
                {travada ? (
                  <div className="lockd">🔒 Já finalizada por {nome(travada.finalizado_por)} ({ST[travada.status].n.toLowerCase()}). Reabra a frente no card para trocar o responsável.</div>
                ) : (
                  <>
                    <div className="chips">
                      {pool.map((u, ordem) => {
                        const fora = ausenciaEm(ausencias, u.id, envio)
                        return (
                          <button key={u.id} className={`chip${sel === u.id ? ' on' : ''}`} disabled={!!fora && sel !== u.id}
                            title={fora ? `${fora.tipo === 'folga' ? 'Folga' : 'Férias'} de ${fmtData(fora.inicio)} a ${fmtData(fora.fim)}` : `${ordem + 1}º da fila`}
                            onClick={() => set({ [a]: sel === u.id ? '' : u.id })}>
                            <Avatar id={u.id} /> {ordem + 1}. {u.nome}
                            {fora ? <small> · 🏖 {fora.tipo === 'folga' ? 'folga' : 'férias'}</small> : u.id === vez && <small> · próximo</small>}
                          </button>
                        )
                      })}
                      <button className={`chip na${sel === 'na' ? ' on' : ''}`} onClick={() => set({ [a]: sel === 'na' ? '' : 'na' })}>🚫 Não aplicável</button>
                    </div>
                    {pool.length === 0 && <div className="hint">Ninguém neste setor — ajuste a matriz de pertinência na Designação de Reprovados.</div>}
                    {sel === 'na' && <div className="hint">Ao salvar, esta frente já fica finalizada como <b>nada feito</b> (N/A).</div>}
                  </>
                )}
              </div>
            )
          })}
        </div>
        {duplicadas.length > 0 && (
          <div className="dup">
            ⚠️ <b>Esta empresa já tem reativação {duplicadas.some(estaAtiva) ? 'ativa' : 'na mesma data'}:</b>
            <ul>
              {duplicadas.map(r => (
                <li key={r.id}>
                  {fmtData(r.data_reativacao)} · por {nome(r.criado_por)} — {AREA_KEYS.map(a => {
                    const f = r.frentes[a]
                    return `${AREAS[a].ic} ${f.nao_aplicavel ? 'N/A' : `${nome(f.responsavel_id).split(' ')[0]}: ${ST[f.status].n.toLowerCase()}`}`
                  }).join(' · ')}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div style={{ gridColumn: '1/-1' }}>
          <label className="fl">6. Observação <small>(opcional — aparece no card para os responsáveis)</small></label>
          <textarea className="in" maxLength={2000} value={form.obs} onChange={e => set({ obs: e.target.value })} placeholder="Ex.: reativada para obra de março; contratante pediu prioridade" />
        </div>
      </div>
      <div className="ff">
        <div className="msg">
          {falta.length ? <>Falta: <b>{falta.join(', ')}</b></> : (
            <>
              Vai salvar: <b>{emp?.nome}</b> · {fmtData(form.data)} · {rotuloAtividade(!!form.alterou)} · 🏢 {quem('empresa')} · 👷 {quem('pessoas')}
              {escolha('empresa') === 'na' && escolha('pessoas') === 'na' && <b style={{ color: '#B45309' }}> — as duas frentes N/A: já nasce finalizada</b>}
            </>
          )}
        </div>
        <button className="btn2" onClick={fechar}>Cancelar</button>
        {!form.editId && <button className="btn2" disabled={!!falta.length || salvando} onClick={() => void salvar(true)}>Salvar e incluir +</button>}
        <button className="btn" disabled={!!falta.length || salvando} onClick={() => void salvar(false)}>{form.editId ? 'Salvar alterações' : 'Salvar e fechar'}</button>
      </div>
    </section>
  )
}

/* ---------------- Minha Caixa ---------------- */
function MinhaCaixa({ dir, setDir, view, setView, designando }: {
  designando: boolean
  dir: 'para' | 'por'; setDir: (d: 'para' | 'por') => void; view: 'ativas' | 'hist'; setView: (v: 'ativas' | 'hist') => void
}) {
  const { rea, me } = useRea()
  const para = rea.filter(r => AREA_KEYS.some(a => r.frentes[a].responsavel_id === me))
  const por = rea.filter(r => r.criado_por === me)
  const minhaPendente = (r: Reativacao) => AREA_KEYS.some(a => r.frentes[a].responsavel_id === me && r.frentes[a].status === 'pendente')
  const ehAtiva = dir === 'para' ? minhaPendente : estaAtiva
  const base = dir === 'para' ? para : por
  const ativas = base.filter(ehAtiva)
  const historico = base.filter(r => !ehAtiva(r))
  const lista = view === 'ativas' ? ativas : historico
  const nPend = para.reduce((n, r) => n + AREA_KEYS.filter(a => r.frentes[a].responsavel_id === me && r.frentes[a].status === 'pendente').length, 0)

  // "para mim" conta só as minhas frentes; "por mim", todas das que criei
  const fin = historico.flatMap(r => AREA_KEYS.map(a => r.frentes[a])).filter(f => f.status !== 'pendente' && (dir === 'por' || f.responsavel_id === me))
  const feito = fin.filter(f => f.status === 'feito').length
  const na = fin.filter(f => f.nao_aplicavel).length
  const nada = fin.length - feito - na

  return (
    <div style={{ maxWidth: 960 }}>
      {nPend > 0 && (
        <div className="pnl" style={{ background: '#FEF2F2', borderColor: '#FCA5A5', color: '#9B1C1C', marginBottom: 12 }}>
          ⚠️ <b>{nPend}</b> frente(s) aguardando sua revisão. Marque <b>Fiz ajustes</b> ou <b>Nada a ser feito</b> em cada uma.
        </div>
      )}
      <div className="row" style={{ marginBottom: 6 }}>
        <div className="seg">
          <button className={dir === 'para' ? 'on' : ''} onClick={() => setDir('para')}>📥 Designadas para mim</button>
          <button className={dir === 'por' ? 'on' : ''} onClick={() => setDir('por')}>📤 Designadas por mim</button>
        </div>
        <span className="sp1" />
        <div className="seg">
          <button className={view === 'ativas' ? 'on' : ''} onClick={() => setView('ativas')}>Ativas ({ativas.length})</button>
          <button className={view === 'hist' ? 'on' : ''} onClick={() => setView('hist')}>🕘 Histórico ({historico.length})</button>
        </div>
      </div>
      {!designando && view === 'hist' && fin.length > 0 && (
        <div className="pnl" style={{ margin: '12px 0' }}>
          <div className="row">
            <b className="mut" style={{ fontSize: 13 }}>DESFECHO DO HISTÓRICO</b><span className="sp1" />
            <span className="mut" style={{ fontSize: 13 }}>{fin.length} frente(s) finalizada(s)</span>
          </div>
          <div style={{ margin: '10px 0 8px' }}><Barra total={fin.length} partes={[[feito, ST.feito.c], [nada, ST.nada.c], [na, ST.na.c]]} /></div>
          <div className="kl">
            <span><i className="lg" style={{ background: ST.feito.c }} />Fez ajustes: {feito} ({pct(feito, fin.length)})</span>
            <span><i className="lg" style={{ background: ST.nada.c }} />Nada a ser feito: {nada} ({pct(nada, fin.length)})</span>
            {na > 0 && <span><i className="lg" style={{ background: ST.na.c }} />Não aplicável: {na} ({pct(na, fin.length)})</span>}
          </div>
        </div>
      )}
      {lista.length ? <ListaPorDia lista={lista} /> : (
        <Vazio>{view === 'hist' ? 'Nada no histórico' : dir === 'para' ? 'Nenhuma revisão pendente para você' : 'Nenhuma reativação ativa designada por você'}</Vazio>
      )}
    </div>
  )
}

/* ---------------- módulo ---------------- */
export default function DesignacaoReativacoesClient() {
  const { profile } = useUser()
  const me = profile?.id ?? ''
  const gestao = ehGestorAdmin(profile?.papel)

  const [dados, setDados] = useState<Dados | null>(null)
  const [empresas, setEmpresas] = useState<Empresa[]>([])
  const [falha, setFalha] = useState('')
  const [tabEscolhida, setTab] = useState<'vg' | 'cx' | 'cfg' | null>(null)
  const [dirEscolhida, setDir] = useState<'para' | 'por' | null>(null)
  const [cxView, setCxView] = useState<'ativas' | 'hist'>('ativas')
  const [vg, setVg] = useState<EstadoVG>(VG_INICIAL)
  const [form, setForm] = useState<Form | null>(null)
  const [rascunho, setRascunho] = useState<Form | null>(null)
  const [modal, setModal] = useState<React.ReactNode>(null)
  const [flashId, setFlashId] = useState<string | null>(null)
  const [timeline, setTimeline] = useState<Set<string>>(new Set())
  const [aviso, setAviso] = useState({ msg: '', on: false })
  const avisoTimer = useRef<number | undefined>(undefined)

  const toast = useCallback((msg: string) => {
    window.clearTimeout(avisoTimer.current)
    setAviso({ msg, on: true })
    avisoTimer.current = window.setTimeout(() => setAviso(a => ({ ...a, on: false })), 3000)
  }, [])
  const fecharModal = useCallback(() => setModal(null), [])

  const carregar = useCallback(async () => {
    const [r, e] = await Promise.all([
      fetch(API, { cache: 'no-store' }),
      fetch('/api/designacao-reprovados/empresas', { cache: 'no-store' }),
    ])
    if (e.ok) setEmpresas(await e.json())
    const j = await r.json().catch(() => ({}))
    if (r.ok) { setDados(j as Dados); setFalha('') }
    else setFalha((j as { error?: string }).error ?? 'Não foi possível carregar o módulo.')
  }, [])

  // Carga inicial + tempo real + volta para a aba do navegador
  useEffect(() => {
    let timer: number | undefined
    const agendar = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void carregar(), 200) }
    const supabase = createClient()
    const canal = supabase.channel(`reativacoes-rt-${Math.random().toString(36).slice(2)}`)
    for (const table of ['reativacoes', 'reativacoes_frentes', 'reativacoes_ajuste_tipos', 'reativacoes_pertinencia']) {
      canal.on('postgres_changes', { event: '*', schema: 'public', table }, agendar)
    }
    canal.subscribe()
    const visivel = () => { if (document.visibilityState === 'visible') agendar() }
    document.addEventListener('visibilitychange', visivel)
    agendar()
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visivel)
      void supabase.removeChannel(canal)
    }
  }, [carregar])

  const chamar = useCallback<Ctx['chamar']>(async (url, method, body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    const data = r.status === 204 ? null : await r.json().catch(() => null)
    if (r.status === 409) await carregar() // a fila andou: atualiza o nome marcado
    if (!r.ok) return { erro: (data as { error?: string } | null)?.error ?? 'Não foi possível salvar.', data }
    await carregar()
    return { erro: null, data }
  }, [carregar])

  const destacar = useCallback((id: string) => {
    setFlashId(id)
    window.setTimeout(() => setFlashId(null), 3500)
  }, [])

  // Links diretos: ?caixa=1 abre a Minha Caixa; ?r=<id> abre o card na lista
  const params = useSearchParams()
  const linkR = params.get('r')
  const linkCaixa = params.get('caixa') === '1'
  useEffect(() => {
    if (!dados || (!linkR && !linkCaixa)) return
    const t = window.setTimeout(() => {
      const alvo = dados.reativacoes.find(r => r.id === linkR)
      if (linkR && alvo && AREA_KEYS.some(a => alvo.frentes[a].responsavel_id === me && alvo.frentes[a].status === 'pendente')) {
        setTab('cx'); setDir('para'); setCxView('ativas')
        destacar(linkR)
      } else if (linkR) {
        setTab('vg')
        setVg(v => ({ ...v, f: FILTROS_VAZIOS, view: 'lista', lista: 'todas', sel: null }))
        destacar(linkR)
      } else setTab('cx')
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }, 0)
    return () => window.clearTimeout(t)
  }, [dados, linkR, linkCaixa, destacar, me])

  const rea = dados?.reativacoes ?? []
  const pertinencia = dados?.pertinencia ?? []
  const usuarios = dados?.usuarios ?? []
  const pert = (id: string) => pertinencia.find(p => p.usuario_id === id)
  const meuPert = pert(me)
  const minhasPendentes = rea.reduce((n, r) => n + AREA_KEYS.filter(a => r.frentes[a].responsavel_id === me && r.frentes[a].status === 'pendente').length, 0)
  const login = (profile?.usuario || profile?.email?.split('@')[0] || '').trim().toLowerCase()
  const tab = tabEscolhida ?? (ABREM_VISAO_GERAL.includes(login) ? 'vg' : 'cx')
  const dir = dirEscolhida ?? ((meuPert?.empresa || meuPert?.pessoas) ? 'para' : 'por')

  function mudarTab(t: 'vg' | 'cx' | 'cfg') {
    if (form && !form.editId && (form.empQ || form.empresa || form.pessoas || form.obs || form.alterou !== null)) {
      setRascunho(form)
      toast('Formulário guardado como rascunho')
    }
    setForm(null)
    setTab(t)
    setVg(v => ({ ...v, sel: null }))
  }
  function nova() {
    if (form && !form.editId) return
    if (!rascunho) { setForm(novoForm()); return }
    setModal(
      <Modal titulo="Descartar rascunho?" okLabel="Descartar e começar nova" danger onOk={() => { setRascunho(null); setForm(novoForm()) }}>
        <p>Há uma designação em andamento para <b>{rascunho.empQ || 'empresa não informada'}</b>. Começar uma nova descarta o rascunho.</p>
      </Modal>,
    )
  }
  function editar(r: Reativacao) {
    const travadas: Form['travadas'] = {}
    for (const a of AREA_KEYS) if (!r.frentes[a].nao_aplicavel && r.frentes[a].status !== 'pendente') travadas[a] = r.frentes[a]
    const valor = (a: Area) => (r.frentes[a].nao_aplicavel ? 'na' : r.frentes[a].responsavel_id)
    setForm({
      editId: r.id, empId: r.empresa_id, empQ: empresas.find(e => e.id === r.empresa_id)?.nome ?? '', data: r.data_reativacao,
      empresa: valor('empresa'), pessoas: valor('pessoas'), obs: r.obs ?? '', count: 0, alterou: r.alterou_atividade, travadas,
    })
    window.setTimeout(() => document.querySelector('.rea .form')?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  const ctx: Ctx = {
    rea, tipos: dados?.tipos ?? [], ausencias: dados?.ausencias ?? [], pertinencia, usuarios, empresas, me, gestao, pert,
    nome: id => (id ? usuarios.find(u => u.id === id)?.nome ?? 'Usuário' : 'Usuário excluído'),
    empresa: id => empresas.find(e => e.id === id),
    toast, chamar, abrirModal: setModal, fecharModal, editar, flashId, timeline,
    alternarTimeline: id => setTimeline(s => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n }),
  }

  return (
    <ReaContext.Provider value={ctx}>
      <div className="rea">
        <div className="wrap">
          <div className="top">
            <div>
              <h1>🔄 Designação de Reativações</h1>
              <p>Revisão dos documentos de empresas reativadas · duas frentes: empresa e pessoas + PGR/PCMSO/LTCAT</p>
            </div>
            {dados && (
              <div className="row">
                {rascunho && !form && <button className="btn2" onClick={() => { setForm(rascunho); setRascunho(null) }}>↩ Retomar — {rascunho.empQ || 'rascunho'}</button>}
                <button className="btn gold" onClick={nova}>+ Nova reativação</button>
              </div>
            )}
          </div>

          {falha ? <div className="pnl" style={{ marginTop: 18, borderColor: '#D1AE6E', background: '#FFF8EC' }}>{falha}</div>
            : !dados || !profile ? <div className="empty">Carregando...</div> : (
              <>
                <nav className="tabs">
                  <button className={`tab${tab === 'vg' ? ' on' : ''}`} onClick={() => mudarTab('vg')}>🌐 Visão geral</button>
                  <button className={`tab${tab === 'cx' ? ' on' : ''}`} onClick={() => mudarTab('cx')}>
                    📥 Minha Caixa{minhasPendentes > 0 && <span className="cnt">{minhasPendentes}</span>}
                  </button>
                  <button className={`tab${tab === 'cfg' ? ' on' : ''}`} onClick={() => mudarTab('cfg')}>⚙️ Configurações</button>
                </nav>
                {form && (
                  <Formulario form={form} setForm={setForm} fechar={() => setForm(null)} salvo={(id, continuar) => {
                    setRascunho(null)
                    if (continuar) setForm({ ...novoForm(), data: form.data, count: form.count + 1 })
                    else { setForm(null); destacar(id) }
                  }} />
                )}
                {tab === 'cx' ? <MinhaCaixa dir={dir} setDir={setDir} view={cxView} setView={setCxView} designando={!!form} />
                  : tab === 'vg' ? (!form && <VisaoGeral vg={vg} setVg={setVg} />)
                    : <Configuracoes />}
              </>
            )}
        </div>
        {modal && <div>{modal}</div>}
        <div className={`toast${aviso.on ? ' on' : ''}`}>{aviso.msg}</div>
      </div>
    </ReaContext.Provider>
  )
}

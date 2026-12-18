'use client'

// Peças compartilhadas da Designação de Reativações: contexto, avatar, modal, card e lista por dia.

import { createContext, useContext, useEffect, useRef, useState, Fragment } from 'react'
import { urgenciaDesig } from '../lib/desig-urgencia'
import {
  AREAS, AREA_KEYS, ST, chaveStatus, estaAtiva, fmtData, fmtDataHora, norm, rotuloAtividade,
  type AjusteTipo, type Area, type Ausencia, type Empresa, type Pertinencia, type Pessoa, type Reativacao,
} from '../lib/reativacoes'

export type AcaoFrente = 'feito' | 'nada' | 'ajustes' | 'obs' | 'reabrir'

export type Ctx = {
  rea: Reativacao[]
  tipos: AjusteTipo[]
  ausencias: Ausencia[]
  pertinencia: Pertinencia[]
  usuarios: Pessoa[]
  empresas: Empresa[]
  me: string
  gestao: boolean
  nome: (id: string | null) => string
  empresa: (id: string) => Empresa | undefined
  pert: (id: string) => Pertinencia | undefined
  toast: (msg: string) => void
  /** Chama a API, recarrega os dados e devolve o erro (ou null). */
  chamar: (url: string, method: string, body?: unknown) => Promise<{ erro: string | null; data: unknown }>
  abrirModal: (m: React.ReactNode) => void
  fecharModal: () => void
  editar: (r: Reativacao) => void
  flashId: string | null
  timeline: Set<string>
  alternarTimeline: (id: string) => void
}

export const ReaContext = createContext<Ctx | null>(null)
export const useRea = () => useContext(ReaContext) as Ctx

const AVC = ['#2A4F96', '#0A7A5E', '#B45309', '#7C3AED', '#0E7490', '#BE185D', '#4D7C0F', '#9A3412']
const iniciais = (n: string) => n.split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?'

export function Avatar({ id }: { id: string | null }) {
  const { nome } = useRea()
  if (!id) return null
  const cor = AVC[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % AVC.length]
  return <span className="av" style={{ background: cor }}>{iniciais(nome(id))}</span>
}

export function Barra({ partes, total }: { partes: [number, string][]; total: number }) {
  return (
    <div className="bar">
      {partes.map(([n, c], i) => {
        if (!n || !total) return null
        const p = (n / total) * 100
        return <i key={i} style={{ width: `${p}%`, background: c }} title={`${n} (${p.toFixed(1).replace('.', ',')}%)`}>{p >= 12 ? `${Math.round(p)}%` : ''}</i>
      })}
    </div>
  )
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return <div className="empty"><div>✅</div>{children}</div>
}

/** onOk devolve uma mensagem de erro para manter o modal aberto. */
export function Modal({ titulo, okLabel, onOk, danger, wide, children }: {
  titulo: React.ReactNode; okLabel: string; onOk: () => Promise<string | null | void> | string | null | void
  danger?: boolean; wide?: boolean; children: React.ReactNode
}) {
  const { fecharModal } = useRea()
  const [msg, setMsg] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fecharModal() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [fecharModal])
  async function ok() {
    setOcupado(true)
    const erro = await onOk()
    setOcupado(false)
    if (erro) setMsg(erro)
    else fecharModal()
  }
  return (
    <>
      <div className="mbk" onClick={fecharModal} />
      <div className={`mbox${wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <h3>{titulo}</h3>
        {children}
        {msg && <div className="merr">{msg}</div>}
        <div className="mft">
          <button className="btn2" onClick={fecharModal}>Cancelar</button>
          <button className={`btn${danger ? ' dng' : ''}`} disabled={ocupado} onClick={ok}>{okLabel}</button>
        </div>
      </div>
    </>
  )
}

/* ---------------- modais das frentes ---------------- */
const urlFrente = (id: string) => `/api/designacao-reativacoes/${id}/frente`

function ModalAjustes({ r, area, editando }: { r: Reativacao; area: Area; editando: boolean }) {
  const { tipos, empresa, chamar, toast } = useRea()
  const f = r.frentes[area]
  const [sel, setSel] = useState<string[]>(editando ? f.ajustes : [])
  const [novas, setNovas] = useState<string[]>([])
  const [novo, setNovo] = useState('')
  const [aviso, setAviso] = useState('')
  const [obs, setObs] = useState(editando ? f.obs ?? '' : '')
  const lista = tipos.filter(t => t.area === area && (t.ativo || sel.includes(t.id)))

  async function incluir() {
    const igual = tipos.find(t => t.area === area && t.ativo && norm(t.nome) === norm(novo))
    if (igual) { setSel(s => [...new Set([...s, igual.id])]); setNovo(''); setAviso(''); return }
    const { erro, data } = await chamar('/api/designacao-reativacoes/tipos', 'POST', { area, nome: novo })
    if (erro) { setAviso(erro); return }
    const t = data as AjusteTipo
    setSel(s => [...new Set([...s, t.id])]); setNovas(n => [...n, t.id]); setNovo(''); setAviso('')
    toast(`Opção “${t.nome}” incluída para todos`)
  }

  return (
    <Modal wide titulo={`✔ Fiz ajustes — ${AREAS[area].ic} ${AREAS[area].curto}`} okLabel={editando ? 'Salvar' : 'Confirmar'}
      onOk={async () => {
        if (!sel.length) return 'Marque pelo menos um ajuste (ou inclua um novo).'
        const { erro, data } = await chamar(urlFrente(r.id), 'PATCH', { area, acao: editando ? 'ajustes' : 'feito', ajustes: sel, obs })
        void data
        if (erro) return erro
        const ultima = AREA_KEYS.every(a => a === area || r.frentes[a].status !== 'pendente')
        toast(editando ? 'Ajustes atualizados' : ultima ? 'Reativação finalizada · foi para o Histórico' : `${AREAS[area].curto}: fez ajustes`)
      }}>
      <p className="meta" style={{ margin: 0 }}>{empresa(r.empresa_id)?.nome} · reativada em {fmtData(r.data_reativacao)}</p>
      <label>O que você fez? <small className="mut">(marque um ou mais)</small></label>
      <div id="mAcs">
        {lista.map(t => (
          <label key={t.id} className="ckl">
            <input type="checkbox" checked={sel.includes(t.id)} onChange={() => setSel(s => s.includes(t.id) ? s.filter(x => x !== t.id) : [...s, t.id])} />
            {t.nome}
            {novas.includes(t.id) ? <small>nova</small> : !t.ativo && <small>inativa</small>}
          </label>
        ))}
      </div>
      <div className="addr">
        <input className="in" maxLength={80} value={novo} placeholder="Não está na lista? Escreva aqui e inclua"
          onChange={e => setNovo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void incluir() } }} />
        <button className="btn2 sm" onClick={() => void incluir()}>+ Incluir opção</button>
      </div>
      {aviso && <div className="merr">{aviso}</div>}
      <label>Observação <small className="mut">(opcional)</small></label>
      <textarea className="in" maxLength={2000} value={obs} onChange={e => setObs(e.target.value)} placeholder="Detalhe, se quiser" />
    </Modal>
  )
}

function ModalTexto({ r, area, acao }: { r: Reativacao; area: Area; acao: 'nada' | 'obs' }) {
  const { empresa, chamar, toast } = useRea()
  const [obs, setObs] = useState(acao === 'obs' ? r.frentes[area].obs ?? '' : '')
  return (
    <Modal titulo={acao === 'nada' ? `∅ Nada a ser feito — ${AREAS[area].curto}` : '📝 Observação final'} okLabel={acao === 'nada' ? 'Confirmar' : 'Salvar'}
      onOk={async () => {
        const { erro } = await chamar(urlFrente(r.id), 'PATCH', { area, acao, obs })
        if (erro) return erro
        const ultima = AREA_KEYS.every(a => a === area || r.frentes[a].status !== 'pendente')
        toast(acao === 'obs' ? 'Observação salva' : ultima ? 'Reativação finalizada · foi para o Histórico' : `${AREAS[area].curto}: nada a ser feito`)
      }}>
      <p className="mut" style={{ margin: 0 }}>{empresa(r.empresa_id)?.nome} · reativada em {fmtData(r.data_reativacao)}</p>
      <label>Observação <small className="mut">(opcional)</small></label>
      <textarea className="in" autoFocus maxLength={2000} value={obs} onChange={e => setObs(e.target.value)} placeholder="Ex.: documentos já estavam válidos" />
    </Modal>
  )
}

/* ---------------- card ---------------- */
function LinhaFrente({ r, area }: { r: Reativacao; area: Area }) {
  const { me, nome, tipos, abrirModal, chamar, toast } = useRea()
  const f = r.frentes[area]
  const s = ST[chaveStatus(f)]
  const A = AREAS[area]
  const minha = f.responsavel_id === me
  // só o responsável da frente age nela: ninguém (nem gestor/admin) mexe na frente do outro
  const trata = minha && !f.nao_aplicavel
  return (
    <div className={`fr${minha ? ' mine' : ''}`}>
      <div className="fa">{A.ic} {A.nome}<small>{minha ? 'Sua frente' : A.sub}</small></div>
      <div>
        {f.nao_aplicavel ? <span className="mut">— ninguém designado</span>
          : <span className="who"><Avatar id={f.responsavel_id} /> {nome(f.responsavel_id)}</span>}
      </div>
      <div>
        <span className="pill" style={{ background: s.c }}>{s.ic} {s.n}</span>
        {f.nao_aplicavel ? <div className="fdet">Marcado por {nome(f.finalizado_por)} na designação · conta como nada feito</div>
          : f.status !== 'pendente' && (
            <>
              {f.status === 'feito' && f.ajustes.length > 0 && (
                <div className="acs">{f.ajustes.map(id => <span key={id}>✓ {tipos.find(t => t.id === id)?.nome ?? '(opção removida)'}</span>)}</div>
              )}
              <div className="fdet">{nome(f.finalizado_por)} · {fmtDataHora(f.finalizado_em)}{f.obs && <q>“{f.obs}”</q>}</div>
            </>
          )}
      </div>
      <div className="fb">
        {trata && f.status === 'pendente' && (
          <>
            <button className="btn sm bok" onClick={() => abrirModal(<ModalAjustes r={r} area={area} editando={false} />)}>✔ Fiz ajustes</button>
            <button className="btn sm bnd" onClick={() => abrirModal(<ModalTexto r={r} area={area} acao="nada" />)}>∅ Nada a ser feito</button>
          </>
        )}
        {!trata && !f.nao_aplicavel && f.status === 'pendente' && (
          <>
            <button className="btn sm bok" disabled title="Esta frente é de outra pessoa">✔ Fiz ajustes</button>
            <button className="btn sm bnd" disabled title="Esta frente é de outra pessoa">∅ Nada a ser feito</button>
          </>
        )}
        {trata && f.status !== 'pendente' && (
          <>
            {f.status === 'feito'
              ? <button className="btn2 sm" onClick={() => abrirModal(<ModalAjustes r={r} area={area} editando />)}>✏️ Editar ajustes</button>
              : <button className="btn2 sm" onClick={() => abrirModal(<ModalTexto r={r} area={area} acao="obs" />)}>📝 {f.obs ? 'Editar' : 'Adicionar'} obs.</button>}
            <button className="btn2 sm" onClick={() => abrirModal(
              <Modal titulo="↺ Reabrir frente" okLabel="Reabrir" onOk={async () => {
                const { erro } = await chamar(urlFrente(r.id), 'PATCH', { area, acao: 'reabrir' })
                if (erro) return erro
                toast('Frente reaberta')
              }}>
                <p>A frente <b>{A.nome}</b> volta para “Aguardando revisão”. A observação final e os ajustes marcados são apagados.</p>
              </Modal>)}>↺ Reabrir</button>
          </>
        )}
      </div>
    </div>
  )
}

export function Card({ r }: { r: Reativacao }) {
  const ctx = useRea()
  const { me, gestao, nome, empresa, toast } = ctx
  const e = empresa(r.empresa_id)
  const ativa = estaAtiva(r)
  const urg = ativa ? urgenciaDesig(r.data_reativacao) : null
  const podeEditar = r.criado_por === me || gestao
  // a observação do designador some assim que o responsável marca "Fiz ajustes" / "Nada a ser feito" na(s) sua(s) frente(s)
  const minhas = AREA_KEYS.filter(a => r.frentes[a].responsavel_id === me)
  const obsVisivel = ativa && (minhas.length ? minhas.some(a => r.frentes[a].status === 'pendente') : true)
  const ref = useRef<HTMLElement>(null)
  const destaque = ctx.flashId === r.id
  useEffect(() => { if (destaque) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }) }, [destaque])
  const copiar = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Copiado'), () => toast('Não foi possível copiar'))

  return (
    <article ref={ref} className={`card${ativa ? '' : ' done'}${destaque ? ' flash' : ''}`}>
      <div className="ch">
        <button type="button" className="nm" title="Clique para copiar" onClick={() => e?.nome && copiar(e.nome)}>🏢 {e?.nome ?? '(empresa)'}</button>
        {e?.contratante && <span className="ct">{e.contratante}</span>}
        <span className="meta">📅 reativada em {fmtData(r.data_reativacao)}</span>
        {urg ? <span className={`urg u${Math.min(urg.dia, 3)}`}>⏱ {urg.label}</span> : <span className="okb">✔ Finalizada</span>}
        <span className="sp1" />
        <button className="icob" title="Linha do tempo" onClick={() => ctx.alternarTimeline(r.id)}>🕘</button>
        {podeEditar && (
          <>
            <button className="icob" title="Editar" onClick={() => ctx.editar(r)}>✏️</button>
            <button className="icob" title="Excluir" onClick={() => ctx.abrirModal(
              <Modal titulo="🗑 Excluir reativação" okLabel="Excluir" danger onOk={async () => {
                const { erro } = await ctx.chamar(`/api/designacao-reativacoes/${r.id}`, 'DELETE')
                if (erro) return erro
                toast('Reativação excluída')
              }}>
                <p>Excluir a reativação de <b>{e?.nome}</b> ({fmtData(r.data_reativacao)})? As duas frentes e o histórico somem. Não dá para desfazer.</p>
              </Modal>)}>🗑</button>
          </>
        )}
      </div>
      <div className="meta">
        por {nome(r.criado_por)} em {fmtDataHora(r.created_at)}
        {r.criado_por === me && !AREA_KEYS.some(a => r.frentes[a].responsavel_id === me) && ' · 📤 designado por você'}
      </div>
      <div className="mail" title="Clique para copiar" onClick={() => e?.email && copiar(e.email)}>
        ✉️ {e?.email || <span className="mut">sem e-mail no cadastro da empresa</span>}
      </div>
      {r.alterou_atividade !== null && (
        <div className={r.alterou_atividade ? 'ativ sim' : 'ativ'}>{rotuloAtividade(r.alterou_atividade)}</div>
      )}
      {r.obs && obsVisivel && (
        <div className="obs" title="Clique para copiar" onClick={() => copiar(r.obs as string)}>
          <b>📝 OBSERVAÇÃO DO DESIGNADOR</b>{r.obs}
        </div>
      )}
      <div className="frs">{AREA_KEYS.map(a => <LinhaFrente key={a} r={r} area={a} />)}</div>
      {ctx.timeline.has(r.id) && (
        <div className="tl">
          {r.historico.map((h, i) => <div key={i}><span>{fmtDataHora(h.created_at)} · {nome(h.por)}</span> — {h.acao}</div>)}
        </div>
      )}
    </article>
  )
}

export function ListaPorDia({ lista }: { lista: Reativacao[] }) {
  const ordenada = [...lista].sort((a, b) => b.data_reativacao.localeCompare(a.data_reativacao) || b.created_at.localeCompare(a.created_at))
  return (
    <>
      {ordenada.map((r, i) => (
        <Fragment key={r.id}>
          {r.data_reativacao !== ordenada[i - 1]?.data_reativacao && (
            <div className="dday">📅 {fmtData(r.data_reativacao)} · {ordenada.filter(x => x.data_reativacao === r.data_reativacao).length} empresa(s)</div>
          )}
          <Card r={r} />
        </Fragment>
      ))}
    </>
  )
}

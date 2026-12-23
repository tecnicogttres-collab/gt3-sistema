'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'
import { DESTINOS, TIPOS, atasAteVoltar, alternarTodos, dataBr, nomes, resumo, todosMarcados, hojeIso, situacao, type Registro } from '../lib/atas-segmentadas'
import ChipAutor from './ChipAutor'
import MultiEscolha from './MultiEscolha'
import { lerHistoricoFixos, lerRegistrosDaAta, type Base } from './segmentadoDados'

const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', border: '1px solid #CBD5E0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', background: '#fff', color: '#1A2340' }
const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, fontWeight: 700, color: '#64748B' }
const btn: React.CSSProperties = { padding: '6px 12px', borderRadius: 8, border: '1px solid #CBD5E0', background: '#fff', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
const btnPri: React.CSSProperties = { ...btn, border: 'none', background: '#2A4F96', color: '#fff' }
const h3: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#2A4F96', textTransform: 'uppercase', letterSpacing: '.08em', margin: '0 0 10px' }
const card: React.CSSProperties = { background: '#fff', borderRadius: 14, border: '1px solid rgba(42,79,150,0.10)', padding: '18px 20px', marginBottom: 16 }

const VAZIO = { texto: '', tipos: [] as Registro['tipos'], quem: [] as string[], contratantes: [] as string[], responsaveis: [] as string[], prazo: '', destino: 'Resolvemos' as NonNullable<Registro['destino']> }

type Form = typeof VAZIO

const EH_CONTRATANTES = /^contratantes?$/i

/** Colunas gravadas a partir do que foi preenchido (responsável e prazo só valem em ação). */
function camposDe(v: Form) {
  const acao = v.tipos.includes('Ação')
  return {
    // nenhum tipo marcado vale como Informe; a ordem segue a da lista
    tipos: v.tipos.length ? TIPOS.filter(t => v.tipos.includes(t)) : ['Informe'],
    texto: v.texto.trim(),
    quem_trouxe_ids: v.quem,
    contratante_ids: v.contratantes,
    responsavel_ids: acao ? v.responsaveis : [],
    prazo: acao ? v.prazo || null : null,
    destino: acao ? v.destino : null,
  }
}

export default function AtaRegistros({ ataId, status, base, userId, papel, onGerirTopicos }: {
  ataId: string
  status: string
  base: Base
  userId: string
  papel: string
  onGerirTopicos: () => void
}) {
  const [registros, setRegistros] = useState<Registro[]>([])
  const [erro, setErro] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [form, setForm] = useState(VAZIO)
  const [editando, setEditando] = useState<string | null>(null)
  // o que está sendo preenchido em cada tópico fixo
  const [updates, setUpdates] = useState<Record<string, Form>>({})

  const [historico, setHistorico] = useState<Awaited<ReturnType<typeof lerHistoricoFixos>> | null>(null)
  const [incluidos, setIncluidos] = useState<string[]>([])

  const gestor = papel === 'admin' || papel === 'gestor'
  const validada = status === 'Validada'
  const podeIncluir = !validada && (gestor || (papel === 'colaborador' && status === 'Rascunho'))
  // em rascunho todos editam; excluir, só o próprio (ou gestor/admin)
  const podeExcluir = (r: Registro) => podeIncluir && (gestor || r.autor_id === userId)

  const carregar = useCallback(async () => {
    try { setRegistros(await lerRegistrosDaAta(ataId)); setErro('') }
    catch (e) { setErro(e instanceof Error ? e.message : 'Erro ao ler os registros') }
  }, [ataId])

  useEffect(() => { void carregar() }, [carregar])
  // em rascunho várias pessoas preenchem juntas: busca o que os outros lançaram
  useEffect(() => {
    if (validada) return
    const id = setInterval(() => { if (!document.hidden) void carregar() }, 15000)
    return () => clearInterval(id)
  }, [validada, carregar])
  useEffect(() => { lerHistoricoFixos().then(setHistorico).catch(e => setErro(e.message)) }, [ataId])

  const nome = (lista: { id: string; nome: string }[], id: string | null) => lista.find(i => i.id === id)?.nome ?? ''
  const categorias = base.categorias.filter(c => c.ativo)
  const catAtual = categorias.find(c => c.id === categoriaId) ?? categorias[0]

  // no tópico "Contratantes" é obrigatório dizer qual
  const pedeContratante = EH_CONTRATANTES.test((editando ? base.categorias.find(c => c.id === categoriaId) : catAtual)?.nome.trim() ?? '')
  const faltaContratante = pedeContratante && !form.contratantes.length

  /** Executa a gravação e recarrega; devolve true se deu certo. */
  async function gravar(op: PromiseLike<{ error: { message: string } | null; data: unknown[] | null }>) {
    const { error, data } = await op
    if (error) {
      setErro(/_ids|tipos/.test(error.message) ? 'As múltiplas escolhas precisam do SQL sql/atas-multiplas.sql no banco.' : error.message)
      return false
    }
    if (!data?.length) { setErro('Sem permissão para essa alteração.'); return false }
    await carregar()
    return true
  }

  const tabela = () => createClient().from('ata_registros')

  async function salvarRegistro() {
    if (!catAtual || !form.texto.trim() || faltaContratante) return
    const campos = {
      // ao editar, a categoria só muda se a pessoa escolher outra
      categoria_id: editando ? categoriaId : catAtual.id,
      ...camposDe(form),
    }
    const ok = await gravar(editando
      ? tabela().update(campos).eq('id', editando).select('id')
      : tabela().insert({ ...campos, ata_id: ataId, autor_id: userId }).select('id'))
    if (ok) { setForm(VAZIO); setEditando(null) }
  }

  function editar(r: Registro) {
    setEditando(r.id)
    setTimeout(() => document.getElementById('ata-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50)
    setCategoriaId(r.categoria_id)
    // ids de quem já não existe ficam de fora ao regravar
    const existem = (ids: string[], lista: { id: string }[]) => ids.filter(id => lista.some(o => o.id === id))
    setForm({
      texto: r.texto, tipos: r.tipos, prazo: r.prazo ?? '', destino: r.destino ?? 'Resolvemos',
      quem: existem(r.quem_trouxe_ids, base.pessoas),
      contratantes: existem(r.contratante_ids, base.contratantes),
      responsaveis: existem(r.responsavel_ids, base.pessoas),
    })
  }

  async function excluir(r: Registro) {
    if (!confirm('Excluir este registro?')) return
    await gravar(tabela().delete().eq('id', r.id).select('id'))
  }

  const rascunho = (fixoId: string) => updates[fixoId] ?? VAZIO
  const mudarRascunho = (fixoId: string, p: Partial<Form>) => setUpdates(u => ({ ...u, [fixoId]: { ...(u[fixoId] ?? VAZIO), ...p } }))
  const faltaNoFixo = (f: Base['fixos'][number]) =>
    EH_CONTRATANTES.test(base.categorias.find(c => c.id === f.categoria_id)?.nome.trim() ?? '') && !rascunho(f.id).contratantes.length

  async function lancarFixo(f: Base['fixos'][number], semNovidade: boolean) {
    const v = semNovidade ? { ...VAZIO, texto: 'Sem novidade' } : rascunho(f.id)
    if (!v.texto.trim() || (!semNovidade && faltaNoFixo(f))) return
    const antigo = registros.find(r => r.topico_fixo_id === f.id && r.sem_novidade)
    if (antigo && semNovidade) return
    const campos = camposDe(v)
    // uma atualização de verdade substitui o "Sem novidade" (mesmo lançado por outra pessoa)
    const ok = await gravar(antigo
      ? tabela().update({ ...campos, sem_novidade: false }).eq('id', antigo.id).select('id')
      : tabela().insert({
        ...campos, ata_id: ataId, categoria_id: f.categoria_id, topico_fixo_id: f.id, nome_fixo: f.nome,
        autor_id: userId, sem_novidade: semNovidade,
      }).select('id'))
    if (ok && !semNovidade) setUpdates(u => ({ ...u, [f.id]: VAZIO }))
  }

  const linha = (r: Registro) => {
    const sit = situacao(r, hojeIso())
    const ehAcao = r.tipos.includes('Ação')
    const podeConcluir = ehAcao && (podeIncluir || gestor || (validada && r.responsavel_ids.includes(userId)))
    return (
      <div key={r.id} style={{ borderLeft: `3px solid ${sit === 'Atrasada' ? '#EF4444' : '#2A4F96'}`, background: sit === 'Atrasada' ? '#FEF2F2' : '#F8FAFC', borderRadius: 8, padding: '8px 12px', marginBottom: 6, fontSize: 13.5 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
          <div style={{ flex: 1, whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: r.sem_novidade ? '#94A3B8' : '#1a1f2e' }}>{r.texto}</div>
          {podeIncluir && !r.sem_novidade && <button style={{ ...btn, padding: '1px 8px' }} onClick={() => editar(r)}>Editar</button>}
          {podeExcluir(r) && <button style={{ ...btn, padding: '1px 8px' }} title="Excluir" onClick={() => void excluir(r)}>×</button>}
        </div>
        <div style={{ fontSize: 11.5, color: '#64748B', marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <ChipAutor id={r.autor_id} pessoas={base.pessoas} />
          {r.editado_em && (
            <span style={{ fontStyle: 'italic' }}>
              editado{r.editado_por ? ` por ${nome(base.pessoas, r.editado_por)}` : ''} em {new Date(r.editado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          {!r.sem_novidade && (
            <>
            <b>{r.tipos.join(' · ')}</b>
            {r.contratante_ids.length > 0 && <span title={nomes(base.contratantes, r.contratante_ids)}>{resumo(base.contratantes, r.contratante_ids)}</span>}
            {r.quem_trouxe_ids.length > 0 && <span title={nomes(base.pessoas, r.quem_trouxe_ids)}>Trouxe: {resumo(base.pessoas, r.quem_trouxe_ids)}</span>}
            {ehAcao && (
              <>
                <span>{resumo(base.pessoas, r.responsavel_ids) || 'sem responsável'} · {r.prazo ? dataBr(r.prazo) : 'sem prazo'} · {r.destino}</span>
                <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={r.concluida} disabled={!podeConcluir}
                    onChange={e => void gravar(tabela().update({ concluida: e.target.checked }).eq('id', r.id).select('id'))} />
                  concluída
                </label>
              </>
            )}
            </>
          )}
        </div>
      </div>
    )
  }

  // tópicos fixos ativos aparecem sozinhos; os removidos só onde já têm registro
  const faltam = (f: Base['fixos'][number]) => historico
    ? atasAteVoltar(historico.atas, historico.porTopico.get(f.id) ?? new Set(), ataId, f.a_cada ?? 1) : 0
  const temRegistro = (id: string) => registros.some(r => r.topico_fixo_id === id)
  const fixos = base.fixos.filter(f => temRegistro(f.id)
    || (!validada && f.ativo && !!historico && (faltam(f) === 0 || incluidos.includes(f.id))))
  const foraDestaAta = podeIncluir
    ? base.fixos.filter(f => f.ativo && !temRegistro(f.id) && !incluidos.includes(f.id) && faltam(f) > 0) : []
  const livres = registros.filter(r => !r.topico_fixo_id)
  // campos usados tanto no formulário geral quanto em cada tópico fixo
  const grade: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }
  const pessoasPara = (marcadas: string[]) => base.pessoas.filter(p => p.ativo !== false || marcadas.includes(p.id))
  const camposTipo = (v: Form, mudar: (p: Partial<Form>) => void, contratante: string | null) => (
    <div style={{ ...grade, marginBottom: 8 }}>
      <MultiEscolha rotulo="Tipo" vazio="Informe" opcoes={TIPOS.map(t => ({ id: t, nome: t }))} valor={v.tipos}
        onChange={t => mudar({ tipos: t as Registro['tipos'] })} />
      <MultiEscolha comTodos rotulo="Quem trouxe" vazio="Não informado" opcoes={pessoasPara(v.quem)} valor={v.quem} onChange={quem => mudar({ quem })} />
      {contratante !== null && <MultiEscolha comTodos rotulo="Contratante" vazio={contratante} opcoes={base.contratantes} valor={v.contratantes} onChange={c => mudar({ contratantes: c })} />}
    </div>
  )
  const camposAcao = (v: Form, mudar: (p: Partial<Form>) => void) => v.tipos.includes('Ação') && (
    <div style={{ ...grade, marginTop: 8 }}>
      <MultiEscolha rotulo="Responsável" vazio="Não informado" opcoes={pessoasPara(v.responsaveis)} valor={v.responsaveis} onChange={r => mudar({ responsaveis: r })} />
      <label style={lbl}>Prazo<input type="date" value={v.prazo} onChange={e => mudar({ prazo: e.target.value })} style={inp} /></label>
      <label style={lbl}>Está na nossa mão?
        <select value={v.destino} onChange={e => mudar({ destino: e.target.value as NonNullable<Registro['destino']> })} style={inp}>
          {DESTINOS.map(d => <option key={d}>{d}</option>)}
        </select>
      </label>
    </div>
  )
  const mudarForm = (p: Partial<Form>) => setForm(f => ({ ...f, ...p }))

  return (
    <div style={{ maxWidth: 880, margin: '0 auto' }}>
      {erro && <div style={{ ...card, color: '#DC2626', background: '#FEF2F2', fontSize: 13 }}>{erro}</div>}

      {(fixos.length > 0 || foraDestaAta.length > 0) && (
        <div style={card}>
          <h3 style={h3}>Tópicos fixos</h3>
          {fixos.map(f => (
            <div key={f.id} style={{ marginBottom: 14 }}>
              <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1A2340', marginBottom: 6 }}>{f.nome}</div>
              {registros.filter(r => r.topico_fixo_id === f.id).map(linha)}
              {podeIncluir && f.ativo && (
                <>
                  {camposTipo(rascunho(f.id), p => mudarRascunho(f.id, p), faltaNoFixo(f) ? 'Qual contratante?' : 'Nenhum')}
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input style={inp} placeholder="Atualização desta reunião" value={rascunho(f.id).texto}
                      onChange={e => mudarRascunho(f.id, { texto: e.target.value })}
                      onKeyDown={e => { if (e.key === 'Enter') void lancarFixo(f, false) }} />
                    <button style={{ ...btnPri, opacity: faltaNoFixo(f) ? 0.6 : 1 }} disabled={faltaNoFixo(f)} onClick={() => void lancarFixo(f, false)}>Registrar</button>
                    <button style={{ ...btn, whiteSpace: 'nowrap' }} onClick={() => void lancarFixo(f, true)}>Sem novidade</button>
                  </div>
                  {camposAcao(rascunho(f.id), p => mudarRascunho(f.id, p))}
                </>
              )}
            </div>
          ))}
          {foraDestaAta.length > 0 && (
            <div style={{ fontSize: 12, color: '#64748B', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              Não entram nesta ata:
              {foraDestaAta.map(f => (
                <button key={f.id} style={{ ...btn, borderRadius: 999, fontWeight: 400 }} title="Incluir mesmo assim" onClick={() => setIncluidos(v => [...v, f.id])}>
                  + {f.nome} (volta em {faltam(f)})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {(podeIncluir || livres.length > 0) && (
        <div style={card}>
          <h3 style={h3}>Registros por tópico</h3>
          {base.categorias.map(c => {
            const itens = livres.filter(r => r.categoria_id === c.id)
            if (!itens.length) return null
            return (
              <div key={c.id} style={{ marginBottom: 12 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1A2340', marginBottom: 6 }}>{c.nome}</div>
                {itens.map(linha)}
              </div>
            )
          })}

          {podeIncluir && (
            <div id="ata-form" style={{ borderTop: livres.length ? '1px solid #F0F4FA' : 'none', paddingTop: livres.length ? 12 : 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                {categorias.map(c => (
                  <button key={c.id} onClick={() => setCategoriaId(c.id)}
                    style={{ ...btn, borderRadius: 999, ...(c.id === catAtual?.id ? { background: '#2A4F96', color: '#fff', border: '1px solid #2A4F96' } : {}) }}>
                    {c.nome}
                  </button>
                ))}
                {gestor && <button style={{ ...btn, borderRadius: 999, borderStyle: 'dashed' }} onClick={onGerirTopicos}>+ Novo tópico</button>}
              </div>
              {pedeContratante && (
                <div style={{ border: '1.5px solid #C3CEE3', borderRadius: 10, padding: '10px 12px', marginBottom: 10, background: '#F8FAFC' }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5, color: '#2A4F96', marginBottom: 8 }}>Qual contratante? <span style={{ fontWeight: 400, color: '#64748B' }}>(pode marcar mais de um)</span></div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                    {base.contratantes.length > 1 && (
                      <label style={{ ...btn, fontWeight: 700, display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input type="checkbox" checked={todosMarcados(base.contratantes, form.contratantes)}
                          onChange={() => mudarForm({ contratantes: alternarTodos(base.contratantes, form.contratantes) })} />
                        Todos
                      </label>
                    )}
                    {base.contratantes.map(c => {
                      const marcado = form.contratantes.includes(c.id)
                      return (
                        <label key={c.id} style={{ ...btn, fontWeight: 500, display: 'flex', gap: 6, alignItems: 'center', ...(marcado ? { border: '1px solid #2A4F96', background: '#EEF2FB' } : {}) }}>
                          <input type="checkbox" checked={marcado}
                            onChange={() => mudarForm({ contratantes: marcado ? form.contratantes.filter(id => id !== c.id) : [...form.contratantes, c.id] })} />
                          {c.nome}
                        </label>
                      )
                    })}
                  </div>
                </div>
              )}
              {camposTipo(form, mudarForm, pedeContratante ? null : 'Nenhum')}
              <label style={lbl}>{catAtual?.nome === 'Reconhecimento' ? 'Quem elogiou, o quê e para quem' : 'O que foi dito'}
                <textarea rows={3} value={form.texto} onChange={e => setForm(f => ({ ...f, texto: e.target.value }))} style={{ ...inp, resize: 'vertical', fontWeight: 400 }} />
              </label>
              {camposAcao(form, mudarForm)}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <button style={{ ...btnPri, padding: '8px 16px', opacity: form.texto.trim() && !faltaContratante ? 1 : 0.6 }} disabled={!form.texto.trim() || faltaContratante} onClick={() => void salvarRegistro()}>
                  {editando ? 'Salvar alteração' : 'Adicionar à ata'}
                </button>
                {editando && <button style={btn} onClick={() => { setEditando(null); setForm(VAZIO) }}>Cancelar</button>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

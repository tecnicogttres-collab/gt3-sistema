'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'
import { DESTINOS, TIPOS, atasAteVoltar, dataBr, paraEscolha, hojeIso, situacao, type Registro } from '../lib/atas-segmentadas'
import ChipAutor from './ChipAutor'
import { lerHistoricoFixos, lerRegistrosDaAta, type Base } from './segmentadoDados'

const inp: React.CSSProperties = { width: '100%', padding: '7px 10px', border: '1px solid #CBD5E0', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', background: '#fff', color: '#1A2340' }
const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, fontWeight: 700, color: '#64748B' }
const btn: React.CSSProperties = { padding: '6px 12px', borderRadius: 8, border: '1px solid #CBD5E0', background: '#fff', color: '#475569', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
const btnPri: React.CSSProperties = { ...btn, border: 'none', background: '#2A4F96', color: '#fff' }
const h3: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#2A4F96', textTransform: 'uppercase', letterSpacing: '.08em', margin: '0 0 10px' }
const card: React.CSSProperties = { background: '#fff', borderRadius: 14, border: '1px solid rgba(42,79,150,0.10)', padding: '18px 20px', marginBottom: 16 }

const VAZIO = { texto: '', tipo: 'Informe' as Registro['tipo'], quem: '', contratante: '', responsavel: '', prazo: '', destino: 'Resolvemos' as NonNullable<Registro['destino']> }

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
  const [updates, setUpdates] = useState<Record<string, string>>({})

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
  const pedeContratante = /^contratantes?$/i.test((editando ? base.categorias.find(c => c.id === categoriaId) : catAtual)?.nome.trim() ?? '')
  const faltaContratante = pedeContratante && !form.contratante

  /** Executa a gravação e recarrega; devolve true se deu certo. */
  async function gravar(op: PromiseLike<{ error: { message: string } | null; data: unknown[] | null }>) {
    const { error, data } = await op
    if (error) { setErro(error.message); return false }
    if (!data?.length) { setErro('Sem permissão para essa alteração.'); return false }
    await carregar()
    return true
  }

  const tabela = () => createClient().from('ata_registros')

  async function salvarRegistro() {
    if (!catAtual || !form.texto.trim() || faltaContratante) return
    const acao = form.tipo === 'Ação'
    const campos = {
      // ao editar, a categoria só muda se a pessoa escolher outra
      categoria_id: editando ? categoriaId : catAtual.id,
      tipo: form.tipo,
      texto: form.texto.trim(),
      quem_trouxe_id: form.quem || null,
      contratante_id: form.contratante || null,
      responsavel_id: acao ? form.responsavel || null : null,
      prazo: acao ? form.prazo || null : null,
      destino: acao ? form.destino : null,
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
    setForm({ texto: r.texto, tipo: r.tipo, quem: r.quem_trouxe_id ?? '', contratante: r.contratante_id ?? '', responsavel: r.responsavel_id ?? '', prazo: r.prazo ?? '', destino: r.destino ?? 'Resolvemos' })
  }

  async function excluir(r: Registro) {
    if (!confirm('Excluir este registro?')) return
    await gravar(tabela().delete().eq('id', r.id).select('id'))
  }

  async function lancarFixo(fixoId: string, categoria: string, nomeFixo: string, semNovidade: boolean) {
    const texto = semNovidade ? 'Sem novidade' : (updates[fixoId] ?? '').trim()
    if (!texto) return
    const antigo = registros.find(r => r.topico_fixo_id === fixoId && r.sem_novidade)
    if (antigo && semNovidade) return
    // uma atualização de verdade substitui o "Sem novidade" (mesmo lançado por outra pessoa)
    const ok = await gravar(antigo
      ? tabela().update({ texto, sem_novidade: false }).eq('id', antigo.id).select('id')
      : tabela().insert({
        ata_id: ataId, categoria_id: categoria, topico_fixo_id: fixoId, nome_fixo: nomeFixo,
        autor_id: userId, texto, sem_novidade: semNovidade,
      }).select('id'))
    if (ok) setUpdates(u => ({ ...u, [fixoId]: '' }))
  }

  const linha = (r: Registro) => {
    const sit = situacao(r, hojeIso())
    const podeConcluir = r.tipo === 'Ação' && (podeIncluir || gestor || (validada && r.responsavel_id === userId))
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
            {!r.topico_fixo_id && <b>{r.tipo}</b>}
            {r.contratante_id && <span>{nome(base.contratantes, r.contratante_id)}</span>}
            {r.quem_trouxe_id && <span>Trouxe: {nome(base.pessoas, r.quem_trouxe_id)}</span>}
            {r.tipo === 'Ação' && (
              <>
                <span>{nome(base.pessoas, r.responsavel_id) || 'sem responsável'} · {r.prazo ? dataBr(r.prazo) : 'sem prazo'} · {r.destino}</span>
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
  const select = (valor: string, onChange: (v: string) => void, vazio: string, lista: { id: string; nome: string }[]) => (
    <select value={valor} onChange={e => onChange(e.target.value)} style={inp}>
      <option value="">{vazio}</option>
      {lista.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
    </select>
  )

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
                <div style={{ display: 'flex', gap: 6 }}>
                  <input style={inp} placeholder="Atualização desta reunião" value={updates[f.id] ?? ''}
                    onChange={e => setUpdates(u => ({ ...u, [f.id]: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter') void lancarFixo(f.id, f.categoria_id, f.nome, false) }} />
                  <button style={btnPri} onClick={() => void lancarFixo(f.id, f.categoria_id, f.nome, false)}>Registrar</button>
                  <button style={{ ...btn, whiteSpace: 'nowrap' }} onClick={() => void lancarFixo(f.id, f.categoria_id, f.nome, true)}>Sem novidade</button>
                </div>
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
                  {form.contratante ? (
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 13.5 }}>
                      <span>Contratante: <b>{nome(base.contratantes, form.contratante)}</b></span>
                      <button style={{ ...btn, padding: '2px 10px' }} onClick={() => setForm(f => ({ ...f, contratante: '' }))}>Trocar</button>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: '#2A4F96', marginBottom: 8 }}>Qual contratante?</div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 180, overflowY: 'auto' }}>
                        {base.contratantes.map(c => (
                          <button key={c.id} style={{ ...btn, fontWeight: 500 }} onClick={() => setForm(f => ({ ...f, contratante: c.id }))}>{c.nome}</button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginBottom: 8 }}>
                <label style={lbl}>Tipo
                  <select value={form.tipo} onChange={e => setForm(f => ({ ...f, tipo: e.target.value as Registro['tipo'] }))} style={inp}>
                    {TIPOS.map(t => <option key={t}>{t}</option>)}
                  </select>
                </label>
                <label style={lbl}>Quem trouxe{select(form.quem, v => setForm(f => ({ ...f, quem: v })), 'Não informado', paraEscolha(base.pessoas, form.quem))}</label>
                {!pedeContratante && <label style={lbl}>Contratante{select(form.contratante, v => setForm(f => ({ ...f, contratante: v })), 'Nenhum', base.contratantes)}</label>}
              </div>
              <label style={lbl}>{catAtual?.nome === 'Reconhecimento' ? 'Quem elogiou, o quê e para quem' : 'O que foi dito'}
                <textarea rows={3} value={form.texto} onChange={e => setForm(f => ({ ...f, texto: e.target.value }))} style={{ ...inp, resize: 'vertical', fontWeight: 400 }} />
              </label>
              {form.tipo === 'Ação' && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8, marginTop: 8 }}>
                  <label style={lbl}>Responsável{select(form.responsavel, v => setForm(f => ({ ...f, responsavel: v })), 'Não informado', paraEscolha(base.pessoas, form.responsavel))}</label>
                  <label style={lbl}>Prazo<input type="date" value={form.prazo} onChange={e => setForm(f => ({ ...f, prazo: e.target.value }))} style={inp} /></label>
                  <label style={lbl}>Está na nossa mão?
                    <select value={form.destino} onChange={e => setForm(f => ({ ...f, destino: e.target.value as NonNullable<Registro['destino']> }))} style={inp}>
                      {DESTINOS.map(d => <option key={d}>{d}</option>)}
                    </select>
                  </label>
                </div>
              )}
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

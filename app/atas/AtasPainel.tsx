'use client'

import { useEffect, useState } from 'react'
import { TIPOS, celulaCsv, contaveis, dataBr, hojeIso, idsLevados, nomes, resumo, paraEscolha, situacao } from '../lib/atas-segmentadas'
import ChipAutor from './ChipAutor'
import { lerTodosRegistros, type Base, type RegistroComAta } from './segmentadoDados'

const inp: React.CSSProperties = { width: '100%', padding: '7px 9px', border: '1px solid #CBD5E0', borderRadius: 8, fontSize: 13, boxSizing: 'border-box', background: '#fff' }
const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, fontWeight: 700, color: '#64748B' }
const card: React.CSSProperties = { background: '#fff', borderRadius: 12, border: '1px solid #E2E8F0', padding: '14px 16px' }
const btn: React.CSSProperties = { padding: '7px 14px', borderRadius: 8, border: '1px solid #CBD5E0', background: '#fff', color: '#475569', fontSize: 13, fontWeight: 600, cursor: 'pointer' }

const FILTROS = { de: '', ate: '', categoria: '', quem: '', autor: '', tipo: '', contratante: '', situacao: '', texto: '' }

export default function AtasPainel({ base, onAbrirAta }: { base: Base; onAbrirAta: (id: string) => void }) {
  const [todos, setTodos] = useState<RegistroComAta[] | null>(null)
  const [erro, setErro] = useState('')
  const [f, setF] = useState(FILTROS)
  const [limite, setLimite] = useState(50)

  useEffect(() => {
    lerTodosRegistros().then(setTodos).catch(e => { setErro(e.message); setTodos([]) })
  }, [])

  const nome = (lista: { id: string; nome: string }[], id: string | null) => lista.find(i => i.id === id)?.nome ?? ''
  const hoje = hojeIso()
  const levados = idsLevados(todos ?? [])
  const busca = f.texto.trim().toLowerCase()

  const filtrados = (todos ?? []).filter(r => {
    const data = r.ata?.data ?? ''
    const sit = situacao(r, hoje)
    return (!f.de || data >= f.de) && (!f.ate || data <= f.ate)
      && (!f.categoria || r.categoria_id === f.categoria)
      && (!f.quem || r.quem_trouxe_ids.includes(f.quem))
      && (!f.autor || r.autor_id === f.autor)
      && (!f.tipo || r.tipos.some(t => t === f.tipo))
      && (!f.contratante || r.contratante_ids.includes(f.contratante))
      // "Aberta" inclui as atrasadas; ação que seguiu para outra ata não está mais aberta aqui
      && (!f.situacao || (!levados.has(r.id) && (sit === f.situacao || (f.situacao === 'Aberta' && sit === 'Atrasada'))))
      && (!busca || r.texto.toLowerCase().includes(busca))
  }).sort((a, b) => (b.ata?.data ?? '').localeCompare(a.ata?.data ?? ''))

  const contam = contaveis(filtrados, levados)
  const reconhecimento = base.categorias.find(c => c.nome === 'Reconhecimento')?.id
  const abertas = contam.filter(r => ['Aberta', 'Atrasada'].includes(situacao(r, hoje)))
  const kpis: [string, number][] = [
    ['Registros', contam.length],
    ['Reconhecimentos', contam.filter(r => r.categoria_id === reconhecimento).length],
    ['Decisões', contam.filter(r => r.tipos.includes('Decisão')).length],
    ['Ações abertas', abertas.length],
    ['Ações atrasadas', abertas.filter(r => situacao(r, hoje) === 'Atrasada').length],
    ['Sem responsável', abertas.filter(r => !r.responsavel_ids.length).length],
  ]

  const barras = (chave: 'categoria_id' | 'contratante_ids', lista: { id: string; nome: string }[]) => {
    const soma = new Map<string, number>()
    // registro com várias escolhas conta uma vez para cada uma
    for (const r of contam) for (const id of [r[chave]].flat()) soma.set(id, (soma.get(id) ?? 0) + 1)
    const itens = [...soma].sort((a, b) => b[1] - a[1])
    if (!itens.length) return <p style={{ fontSize: 13, color: '#94A3B8', margin: 0 }}>Sem registros</p>
    return itens.map(([id, n]) => (
      <div key={id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 5 }}>
        <span style={{ width: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nome(lista, id)}</span>
        <span style={{ height: 10, width: (n / itens[0][1]) * 140, background: '#D1AE6E', borderRadius: 5 }} />
        <b>{n}</b>
      </div>
    ))
  }

  function exportar() {
    const linhas = [
      'data;topico;topico_fixo;tipo;quem_trouxe;autor;editado_por;contratante;texto;responsavel;prazo;destino;situacao',
      ...filtrados.map(r => [
        r.ata ? dataBr(r.ata.data) : '', nome(base.categorias, r.categoria_id), r.nome_fixo, r.tipos.join(', '),
        nomes(base.pessoas, r.quem_trouxe_ids), nome(base.pessoas, r.autor_id), nome(base.pessoas, r.editado_por ?? null), nomes(base.contratantes, r.contratante_ids),
        r.texto, nomes(base.pessoas, r.responsavel_ids), r.prazo ? dataBr(r.prazo) : '', r.destino, situacao(r, hoje),
      ].map(celulaCsv).join(';')),
    ]
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
    a.download = `atas-gt3-${hoje}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const muda = (chave: keyof typeof FILTROS) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF(v => ({ ...v, [chave]: e.target.value })); setLimite(50)
  }
  const opcoes = (rotulo: string, chave: keyof typeof FILTROS, lista: { id: string; nome: string }[]) => (
    <label style={lbl}>{rotulo}
      <select value={f[chave]} onChange={muda(chave)} style={inp}>
        <option value="">Todos</option>
        {lista.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
      </select>
    </label>
  )
  const comoOpcao = (l: readonly string[]) => l.map(v => ({ id: v, nome: v }))

  return (
    <div style={{ height: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14, paddingBottom: 24 }}>
      <div style={card}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
          <label style={lbl}>De<input type="date" value={f.de} onChange={muda('de')} style={inp} /></label>
          <label style={lbl}>Até<input type="date" value={f.ate} onChange={muda('ate')} style={inp} /></label>
          {opcoes('Categoria', 'categoria', base.categorias)}
          {opcoes('Quem trouxe', 'quem', paraEscolha(base.pessoas))}
          {opcoes('Autor', 'autor', paraEscolha(base.pessoas))}
          {opcoes('Tipo', 'tipo', comoOpcao(TIPOS))}
          {opcoes('Contratante', 'contratante', base.contratantes)}
          {opcoes('Situação da ação', 'situacao', comoOpcao(['Aberta', 'Atrasada', 'Concluída']))}
          <label style={lbl}>Buscar texto<input value={f.texto} onChange={muda('texto')} style={inp} /></label>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button style={btn} onClick={() => setF(FILTROS)}>Limpar filtros</button>
          <button style={{ ...btn, color: '#2A4F96' }} onClick={exportar} disabled={!filtrados.length}>Exportar CSV do filtro</button>
        </div>
      </div>

      {erro && <div style={{ ...card, color: '#DC2626' }}>{erro}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, flexShrink: 0 }}>
        {kpis.map(([rotulo, valor]) => (
          <div key={rotulo} style={card}>
            <div style={{ fontSize: 26, fontWeight: 700, color: '#2A4F96' }}>{valor}</div>
            <div style={{ fontSize: 12.5, color: '#64748B' }}>{rotulo}</div>
          </div>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 10, flexShrink: 0 }}>
        <div style={card}><h3 style={{ fontSize: 13, color: '#2A4F96', margin: '0 0 10px' }}>Por categoria</h3>{barras('categoria_id', base.categorias)}</div>
        <div style={card}><h3 style={{ fontSize: 13, color: '#2A4F96', margin: '0 0 10px' }}>Por contratante</h3>{barras('contratante_ids', base.contratantes)}</div>
      </div>

      <div style={{ ...card, flexShrink: 0 }}>
        {todos === null && <p style={{ fontSize: 13, color: '#94A3B8' }}>Carregando…</p>}
        {todos !== null && !filtrados.length && <p style={{ fontSize: 13, color: '#94A3B8', margin: 0 }}>Nenhum registro com esse filtro.</p>}
        {filtrados.slice(0, limite).map(r => {
          const sit = levados.has(r.id) ? '' : situacao(r, hoje)
          return (
            <button key={r.id} onClick={() => onAbrirAta(r.ata_id)} title="Abrir a ata"
              style={{ display: 'block', width: '100%', textAlign: 'left', border: 'none', borderLeft: `3px solid ${sit === 'Atrasada' ? '#EF4444' : '#2A4F96'}`, background: sit === 'Atrasada' ? '#FEF2F2' : '#F8FAFC', borderRadius: 8, padding: '8px 12px', marginBottom: 6, cursor: 'pointer' }}>
              <div style={{ fontSize: 11.5, color: '#64748B', marginBottom: 3 }}>
                {[r.ata && dataBr(r.ata.data), r.nome_fixo ?? nome(base.categorias, r.categoria_id), r.tipos.join(', '), resumo(base.contratantes, r.contratante_ids), sit].filter(Boolean).join(' · ')} <ChipAutor id={r.autor_id} pessoas={base.pessoas} />
              </div>
              <div style={{ fontSize: 13.5, color: '#1a1f2e', whiteSpace: 'pre-wrap' }}>{r.texto}</div>
            </button>
          )
        })}
        {filtrados.length > limite && <button style={btn} onClick={() => setLimite(l => l + 50)}>Mostrar mais 50</button>}
      </div>
    </div>
  )
}

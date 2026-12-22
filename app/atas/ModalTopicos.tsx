'use client'

import { useState } from 'react'
import { createClient } from '../lib/supabase'
import { criarTopico, type Base } from './segmentadoDados'

export default function ModalTopicos({ base, onChange, onClose }: {
  base: Base
  onChange: () => Promise<void>
  onClose: () => void
}) {
  const [nome, setNome] = useState('')
  const [fixo, setFixo] = useState(false)
  const [erro, setErro] = useState('')
  const [salvando, setSalvando] = useState(false)

  async function criar() {
    if (!nome.trim()) return
    setSalvando(true); setErro('')
    try {
      await criarTopico(nome.trim(), fixo, base.categorias)
      setNome(''); setFixo(false)
      await onChange()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao criar')
    } finally {
      setSalvando(false)
    }
  }

  type Tabela = 'ata_categorias' | 'ata_topicos_fixos'

  async function alterar(tabela: Tabela, id: string, campos: Record<string, unknown>) {
    setErro('')
    const { data, error } = await createClient().from(tabela).update(campos).eq('id', id).select('id')
    if (error) setErro(error.code === '23505' ? 'Já existe um item com esse nome.'
      : error.message.includes('a_cada') ? 'A frequência precisa do SQL sql/atas-ajustes.sql no banco.' : error.message)
    else if (!data?.length) setErro('Sem permissão para essa alteração.')
    await onChange()
  }

  async function mover(tabela: Tabela, lista: { id: string; ordem: number }[], i: number, dir: -1 | 1) {
    const nova = [...lista]
    ;[nova[i], nova[i + dir]] = [nova[i + dir], nova[i]]
    const db = createClient()
    const res = await Promise.all(nova.map((item, n) => item.ordem === n + 1 ? null
      : db.from(tabela).update({ ordem: n + 1 }).eq('id', item.id)))
    setErro(res.find(r => r?.error)?.error?.message ?? '')
    await onChange()
  }

  const campo: React.CSSProperties = { padding: '6px 9px', border: '1px solid #CBD5E0', borderRadius: 8, fontSize: 13, background: '#fff' }
  const icone: React.CSSProperties = { border: '1px solid #CBD5E0', background: '#fff', borderRadius: 6, cursor: 'pointer', color: '#475569', padding: '3px 8px', fontSize: 12 }
  const titulo: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: '#2A4F96', textTransform: 'uppercase', letterSpacing: '.08em', margin: '18px 0 8px' }
  const linha = (ativo: boolean): React.CSSProperties => ({ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6, opacity: ativo ? 1 : 0.55 })

  // ativos primeiro, na ordem; removidos no fim, para poder reativar
  const ordenar = <T extends { ativo: boolean; ordem: number }>(l: T[]) => [...l].sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.ordem - b.ordem)
  const fixos = ordenar(base.fixos)
  const categorias = ordenar(base.categorias)

  const controles = (tabela: Tabela, lista: { id: string; ordem: number; ativo: boolean }[], i: number) => {
    const item = lista[i]
    return (
      <>
        <button style={icone} title="Subir" disabled={!item.ativo || i === 0} onClick={() => void mover(tabela, lista.filter(x => x.ativo), i, -1)}>↑</button>
        <button style={icone} title="Descer" disabled={!item.ativo || !lista[i + 1]?.ativo} onClick={() => void mover(tabela, lista.filter(x => x.ativo), i, 1)}>↓</button>
        <button style={{ ...icone, width: 74 }} onClick={() => void alterar(tabela, item.id, { ativo: !item.ativo })}>{item.ativo ? 'Remover' : 'Reativar'}</button>
      </>
    )
  }

  // grava ao sair do campo (ou Enter); vazio volta ao nome anterior
  const nomeEditavel = (tabela: Tabela, id: string, atual: string) => (
    <input key={id + atual} defaultValue={atual} aria-label="Nome" style={{ ...campo, flex: '1 1 180px' }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
      onBlur={e => {
        const v = e.target.value.trim()
        if (!v) e.target.value = atual
        else if (v !== atual) void alterar(tabela, id, { nome: v })
      }} />
  )

  return (
    <div onClick={e => { if (e.target === e.currentTarget) onClose() }} className="gt3-overlay-fade"
      style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 16 }}>
      <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 720, maxHeight: '90vh', overflowY: 'auto', padding: '20px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 17, color: '#1A2340' }}>⚙ Tópicos das atas</h2>
          <button onClick={onClose} style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#94A3B8', fontSize: 22, padding: 0 }}>×</button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input autoFocus value={nome} onChange={e => setNome(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void criar() }}
            placeholder="Nome do novo tópico" style={{ ...campo, flex: '1 1 200px', fontSize: 14 }} />
          <label style={{ fontSize: 13, color: '#475569', display: 'flex', gap: 5, alignItems: 'center' }}>
            <input type="checkbox" checked={fixo} onChange={e => setFixo(e.target.checked)} /> fixo na ata
          </label>
          <button onClick={() => void criar()} disabled={salvando || !nome.trim()}
            style={{ padding: '8px 16px', borderRadius: 8, border: 'none', background: '#2A4F96', color: '#fff', fontWeight: 600, cursor: 'pointer', opacity: salvando || !nome.trim() ? 0.6 : 1 }}>
            Criar
          </button>
        </div>
        {erro && <p style={{ color: '#DC2626', fontSize: 13 }}>{erro}</p>}

        <div style={titulo}>Tópicos fixos</div>
        {fixos.map((f, i) => (
          <div key={f.id} style={linha(f.ativo)}>
            {nomeEditavel('ata_topicos_fixos', f.id, f.nome)}
            <select value={f.categoria_id} aria-label="Categoria" style={{ ...campo, width: 160 }}
              onChange={e => void alterar('ata_topicos_fixos', f.id, { categoria_id: e.target.value })}>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
            <select value={f.a_cada ?? 1} aria-label="Frequência" style={{ ...campo, width: 130 }}
              onChange={e => void alterar('ata_topicos_fixos', f.id, { a_cada: Number(e.target.value) })}>
              {[...new Set([1, 2, 3, 4, 5, 6, 8, 10, 12, f.a_cada ?? 1])].sort((a, b) => a - b)
                .map(n => <option key={n} value={n}>{n === 1 ? 'em toda ata' : `a cada ${n} atas`}</option>)}
            </select>
            {controles('ata_topicos_fixos', fixos, i)}
          </div>
        ))}

        <div style={titulo}>Categorias</div>
        {categorias.map((c, i) => (
          <div key={c.id} style={linha(c.ativo)}>
            {nomeEditavel('ata_categorias', c.id, c.nome)}
            {controles('ata_categorias', categorias, i)}
          </div>
        ))}
      </div>
    </div>
  )
}

'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'
import { dataBr, hojeIso, nomes, resumo, secoesDoTexto, situacao, type Registro } from '../lib/atas-segmentadas'
import ChipAutor from './ChipAutor'
import { lerRegistrosDaAta, type Base } from './segmentadoDados'

const AZUL = '#2A4F96'
const OURO = '#D1AE6E'
const BORDA = '#C3CEE3'

function Secao({ titulo, total, destaque, children }: { titulo: string; total: number; destaque?: boolean; children: React.ReactNode }) {
  return (
    <section style={{ border: `1.5px solid ${destaque ? OURO : BORDA}`, borderRadius: 12, overflow: 'hidden', background: '#fff', marginBottom: 16, boxShadow: '0 2px 8px rgba(42,79,150,0.06)' }}>
      {titulo && (
        <header style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 18px', background: destaque ? '#FBF5E9' : '#EEF2FB', borderBottom: `1.5px solid ${destaque ? OURO : BORDA}` }}>
          <span style={{ width: 4, height: 18, borderRadius: 2, background: destaque ? OURO : AZUL }} />
          <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: destaque ? '#8A6A2F' : AZUL, flex: 1 }}>{titulo}</h3>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#64748B' }}>{total} {total === 1 ? 'item' : 'itens'}</span>
        </header>
      )}
      <div>{children}</div>
    </section>
  )
}

function Item({ destaque, texto, apagado, children }: { destaque?: string; texto: string; apagado?: boolean; children?: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', gap: 12, padding: '12px 18px', borderBottom: '1px solid #E6EBF5' }}>
      <span style={{ width: 7, height: 7, borderRadius: 2, background: apagado ? '#CBD5E1' : AZUL, marginTop: 8, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, lineHeight: 1.65, color: apagado ? '#94A3B8' : '#1a1f2e', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {destaque && <strong style={{ color: '#1A2340' }}>{destaque} — </strong>}{texto}
        </div>
        {children}
      </div>
    </div>
  )
}

export function TextoSegmentado({ texto }: { texto: string }) {
  return (
    <div style={{ maxWidth: 880, margin: '0 auto' }}>
      {secoesDoTexto(texto).map((s, i) => (
        <Secao key={i} titulo={s.titulo} total={s.itens.length}>
          {s.itens.map((it, n) => <Item key={n} destaque={it.destaque} texto={it.texto} />)}
        </Secao>
      ))}
    </div>
  )
}

export default function AtaLeitura({ ataId, base, userId, papel, validada }: {
  ataId: string
  base: Base
  userId: string
  papel: string
  validada: boolean
}) {
  const [registros, setRegistros] = useState<Registro[] | null>(null)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try { setRegistros(await lerRegistrosDaAta(ataId)); setErro('') }
    catch (e) { setErro(e instanceof Error ? e.message : 'Erro ao ler os registros'); setRegistros([]) }
  }, [ataId])

  useEffect(() => { lerRegistrosDaAta(ataId).then(setRegistros).catch(e => { setErro(e.message); setRegistros([]) }) }, [ataId])

  const nome = (lista: { id: string; nome: string }[], id: string | null) => lista.find(i => i.id === id)?.nome ?? ''
  const gestor = papel === 'admin' || papel === 'gestor'

  async function concluir(r: Registro, concluida: boolean) {
    const { data, error } = await createClient().from('ata_registros').update({ concluida }).eq('id', r.id).select('id')
    if (error || !data?.length) { setErro(error?.message ?? 'Sem permissão para essa alteração.'); return }
    await carregar()
  }

  const item = (r: Registro) => {
    const sit = situacao(r, hojeIso())
    const cor = sit === 'Atrasada' ? '#B91C1C' : sit === 'Concluída' ? '#15803D' : '#B45309'
    return (
      <Item key={r.id} apagado={r.sem_novidade} texto={r.texto}
        destaque={[resumo(base.contratantes, r.contratante_ids), ...r.tipos.filter(t => t === 'Decisão' || t === 'Caso')].filter(Boolean).join(' · ')}>
        {r.tipos.includes('Ação') && (
          <div style={{ marginTop: 8, display: 'inline-flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', padding: '6px 12px', borderRadius: 8, border: `1px solid ${cor}55`, background: `${cor}0D`, fontSize: 12.5, color: '#334155' }}>
            <b style={{ color: cor }}>Ação {sit.toLowerCase()}</b>
            <span>Responsável: {nomes(base.pessoas, r.responsavel_ids) || 'não informado'}</span>
            <span>Prazo: {r.prazo ? dataBr(r.prazo) : 'sem prazo'}</span>
            {r.destino && <span>{r.destino}</span>}
            {(gestor || (validada && r.responsavel_ids.includes(userId))) && (
              <label style={{ display: 'flex', gap: 4, alignItems: 'center', cursor: 'pointer' }}>
                <input type="checkbox" checked={r.concluida} onChange={e => void concluir(r, e.target.checked)} /> concluída
              </label>
            )}
          </div>
        )}
        <div style={{ marginTop: 6, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 11.5, color: '#64748B' }}>
          <ChipAutor id={r.autor_id} pessoas={base.pessoas} />
          {r.quem_trouxe_ids.length > 0 && <span title={nomes(base.pessoas, r.quem_trouxe_ids)}>Trouxe: {resumo(base.pessoas, r.quem_trouxe_ids)}</span>}
          {r.editado_em && <span style={{ fontStyle: 'italic' }}>editado{r.editado_por ? ` por ${nome(base.pessoas, r.editado_por)}` : ''}</span>}
        </div>
      </Item>
    )
  }

  if (registros === null) return <p style={{ textAlign: 'center', color: '#94A3B8', fontSize: 14 }}>Carregando…</p>

  return (
    <div style={{ maxWidth: 880, margin: '0 auto' }}>
      {erro && <p style={{ color: '#DC2626', fontSize: 13 }}>{erro}</p>}
      {base.categorias.map(c => {
        const daCategoria = registros.filter(r => r.categoria_id === c.id)
        if (!daCategoria.length) return null
        // tópicos fixos primeiro, cada um com o seu subtítulo; depois os registros soltos
        const fixos = base.fixos.filter(f => daCategoria.some(r => r.topico_fixo_id === f.id))
        const soltos = daCategoria.filter(r => !r.topico_fixo_id)
        const sub = (t: string) => <div style={{ padding: '8px 18px', background: '#F8FAFC', borderBottom: '1px solid #E6EBF5', fontSize: 12.5, fontWeight: 700, color: '#475569' }}>{t}</div>
        return (
          <Secao key={c.id} titulo={c.nome} total={daCategoria.length} destaque={c.nome === 'Reconhecimento'}>
            {fixos.map(f => (
              <div key={f.id}>
                {f.nome !== c.nome && sub(f.nome)}
                {daCategoria.filter(r => r.topico_fixo_id === f.id).map(item)}
              </div>
            ))}
            {soltos.length > 0 && fixos.length > 0 && sub('Outros assuntos')}
            {soltos.map(item)}
          </Secao>
        )
      })}
    </div>
  )
}

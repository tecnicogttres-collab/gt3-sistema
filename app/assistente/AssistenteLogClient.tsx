'use client'

/* Página do admin: o que o Assistente não entendeu, respondeu por busca ou recusou por perfil.
   Serve para ampliar o catálogo de perguntas e revisar a matriz de permissões. */
import { useEffect, useMemo, useState } from 'react'

type Item = { id: number; user_id: string; nome: string; pergunta: string; normalizada: string | null; rota: string | null; entendeu: boolean; via_busca: boolean; correcoes: [string, string][] | null; created_at: string }
type Aba = 'nao' | 'busca' | 'recusa' | 'todas'

const C = { primary: '#2A4F96', soft: '#E8EEF9', accent: '#D1AE6E', surf: '#FFFFFF', border: '#E2E8F0', text: '#1F2937', muted: '#6B7280', red: '#C53030' }
const fmt = (s: string) => new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })

export default function AssistenteLogClient() {
  const [itens, setItens] = useState<Item[] | null>(null)
  const [semTabela, setSemTabela] = useState(false)
  const [erro, setErro] = useState('')
  const [aba, setAba] = useState<Aba>('nao')

  useEffect(() => {
    fetch('/api/assistente/log').then(r => r.json()).then(j => {
      if (j.semTabela) setSemTabela(true)
      else if (j.error) setErro(j.error)
      setItens(j.itens ?? [])
    }).catch(() => { setErro('Não consegui carregar o log.'); setItens([]) })
  }, [])

  const filtrados = useMemo(() => (itens ?? []).filter(i =>
    aba === 'nao' ? !i.entendeu : aba === 'busca' ? i.via_busca : aba === 'recusa' ? i.rota === 'sem_acesso' : true), [itens, aba])
  const top = useMemo(() => {
    const acc = new Map<string, { n: number; ex: string }>()
    filtrados.forEach(i => { const k = (i.normalizada || i.pergunta).trim(); const v = acc.get(k); acc.set(k, { n: (v?.n ?? 0) + 1, ex: v?.ex ?? i.pergunta }) })
    return [...acc.values()].sort((a, b) => b.n - a.n).slice(0, 20)
  }, [filtrados])
  const total = itens?.length ?? 0
  const cont = (f: (i: Item) => boolean) => (itens ?? []).filter(f).length

  const card: React.CSSProperties = { background: C.surf, border: `1px solid ${C.border}`, borderRadius: 12, padding: 16 }
  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', color: C.text }}>
      <h1 style={{ fontSize: 22, margin: '0 0 4px', color: C.primary }}>Assistente</h1>
      <p style={{ margin: '0 0 16px', color: C.muted, fontSize: 14 }}>Perguntas feitas ao botão “Perguntar ao sistema”. Use as não entendidas para ampliar o catálogo e as recusadas para revisar a matriz de permissões.</p>

      {semTabela && <div style={{ ...card, borderColor: C.accent, background: '#FFF8EC', marginBottom: 16 }}>A tabela <b>assistente_log</b> ainda não existe. Rode o SQL do assistente no SQL Editor do Supabase; até lá o assistente funciona, só não registra as perguntas.</div>}
      {erro && <div style={{ ...card, borderColor: C.red, marginBottom: 16 }}>{erro}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 16 }}>
        {[['Perguntas', total], ['Não entendidas', cont(i => !i.entendeu)], ['Respondidas por busca', cont(i => i.via_busca)], ['Recusadas por perfil', cont(i => i.rota === 'sem_acesso')]].map(([k, v]) => (
          <div key={k as string} style={card}><div style={{ fontSize: 12, color: C.muted }}>{k}</div><div style={{ fontSize: 26, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{(v as number).toLocaleString('pt-BR')}</div></div>
        ))}
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 6, marginBottom: 12, flexWrap: 'wrap' }}>
        {([['nao', 'Não entendidas'], ['busca', 'Por busca'], ['recusa', 'Recusadas por perfil'], ['todas', 'Todas']] as [Aba, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)} style={{ border: `1px solid ${aba === k ? C.primary : C.border}`, background: aba === k ? C.soft : C.surf, color: aba === k ? C.primary : C.text, borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer', minHeight: 36 }}>{l}</button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.6fr)', gap: 16 }}>
        <div style={card}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>20 mais frequentes</div>
          {top.length === 0 ? <div style={{ color: C.muted, fontSize: 13 }}>{itens === null ? 'Carregando…' : 'Nada por aqui.'}</div> : (
            <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13 }}>
              {top.map((t, i) => <li key={i} style={{ padding: '4px 0' }}>{t.ex} <span style={{ color: C.muted }}>· {t.n}×</span></li>)}
            </ol>
          )}
        </div>
        <div style={card}>
          <div style={{ fontWeight: 600, marginBottom: 8 }}>Últimas ({filtrados.length.toLocaleString('pt-BR')})</div>
          <div style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr style={{ textAlign: 'left', color: C.muted }}><th style={{ padding: '6px 4px' }}>Quando</th><th style={{ padding: '6px 4px' }}>Quem</th><th style={{ padding: '6px 4px' }}>Pergunta</th><th style={{ padding: '6px 4px' }}>Rota</th></tr></thead>
              <tbody>
                {filtrados.slice(0, 300).map(i => (
                  <tr key={i.id} style={{ borderTop: `1px solid ${C.border}` }}>
                    <td style={{ padding: '6px 4px', whiteSpace: 'nowrap', color: C.muted }}>{fmt(i.created_at)}</td>
                    <td style={{ padding: '6px 4px', whiteSpace: 'nowrap' }}>{i.nome.split(' ')[0]}</td>
                    <td style={{ padding: '6px 4px' }}>{i.pergunta}{i.correcoes?.length ? <div style={{ color: C.muted, fontSize: 12 }}>corrigiu: {i.correcoes.map(([a, b]) => `${a}→${b}`).join(', ')}</div> : null}</td>
                    <td style={{ padding: '6px 4px', color: i.rota === 'sem_acesso' || !i.entendeu ? C.red : C.muted, whiteSpace: 'nowrap' }}>{i.rota ?? 'não entendida'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}

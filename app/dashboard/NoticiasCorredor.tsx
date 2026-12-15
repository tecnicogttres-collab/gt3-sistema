'use client'

// "Notícias do dia" no Dashboard: barra ao lado da saudação, com um chip por categoria. O mouse parado
// num chip abre a lista de manchetes; a manchete sob o mouse "dá zoom" e mostra o detalhe (uma de cada vez).
// Somente leitura: as tarefas agendadas gravam em public.noticias_diarias; aqui só se consulta.
// Todo texto vem da internet — renderizado sempre como texto puro (nunca HTML).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '../lib/supabase'
import { hojeBrasil } from '../lib/feriados'

type Categoria = 'ia' | 'contabil' | 'nrs'

type Item = { titulo?: unknown; resumo?: unknown; impacto?: unknown; fonte_nome?: unknown; fonte_url?: unknown }

type Linha = {
  categoria: Categoria
  data_ref: string
  titulo: string
  itens: unknown
  observacao: string | null
  atualizado_em: string | null
}

const BLOCOS: { cat: Categoria; rotulo: string; icone: string; cor: string; fundo: string; borda: string }[] = [
  { cat: 'ia', rotulo: 'IA', icone: '🤖', cor: '#2A4F96', fundo: '#EEF3FB', borda: '#C7D5EE' },
  { cat: 'contabil', rotulo: 'Contábil', icone: '📒', cor: '#A8812F', fundo: '#FBF6EA', borda: '#E6D3A6' },
  { cat: 'nrs', rotulo: 'NRs / eSocial SST', icone: '🦺', cor: '#3F7F86', fundo: '#EDF6F6', borda: '#BCDADC' },
]

const MAX_ITENS = 3 // só as 3 primeiras de cada categoria vêm para o sistema
const INK = '#2A4F96'
const CHAVE_VISTAS = 'gt3-noticias-vistas'

const txt = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const urlSegura = (v: unknown): string | null => {
  const s = txt(v)
  return /^https?:\/\//i.test(s) ? s : null
}

/** Último dia útil (seg–sex) até hoje, em YYYY-MM-DD. Feriados não entram na conta. */
function ultimoDiaUtil(hoje: string): string {
  const d = new Date(hoje + 'T12:00:00')
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const fmtDia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

function lerVistas(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(CHAVE_VISTAS) ?? '{}') as Record<string, string> } catch { return {} }
}

export default function NoticiasCorredor() {
  const [linhas, setLinhas] = useState<Linha[] | null>(null)
  const [vistas, setVistas] = useState<Record<string, string>>({})
  const [perfil, setPerfil] = useState<{ sst: boolean; empresas: boolean }>({ sst: false, empresas: false })
  const [aberta, setAberta] = useState<Categoria | null>(null) // categoria com a lista de manchetes aberta
  const [destaque, setDestaque] = useState<number | null>(null) // manchete em zoom
  const [novosSnap, setNovosSnap] = useState<Set<Categoria>>(new Set())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const agendar = (cat: Categoria | null, ms: number) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => { setAberta(cat); setDestaque(null) }, ms)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); if (dTimer.current) clearTimeout(dTimer.current) }, [])
  useEffect(() => { setVistas(lerVistas()) }, [])

  // Prioridade dinâmica: quem está em Pessoas/PGR recebe SST primeiro; em Empresas, Contábil; nos dois, IA.
  useEffect(() => {
    let vivo = true
    fetch('/api/noticias/perfil').then(r => r.ok ? r.json() : null)
      .then((d: { sst: boolean; empresas: boolean } | null) => { if (vivo && d) setPerfil(d) })
      .catch(() => {})
    return () => { vivo = false }
  }, [])

  // Busca ao abrir o Dashboard e de novo ao voltar para a aba / a cada 5 min (as tarefas gravam todas no mesmo horário).
  useEffect(() => {
    let vivo = true
    const carregar = () => {
      if (document.visibilityState !== 'visible') return
      createClient()
        .from('noticias_diarias')
        .select('categoria, data_ref, titulo, itens, observacao, atualizado_em')
        .then(({ data, error }) => {
          if (!vivo) return
          if (error) { console.error('Erro ao carregar notícias do dia:', error.message); setLinhas(prev => prev ?? []); return }
          setLinhas((data ?? []) as Linha[])
        })
    }
    carregar()
    const poll = setInterval(carregar, 300_000)
    document.addEventListener('visibilitychange', carregar)
    return () => { vivo = false; clearInterval(poll); document.removeEventListener('visibilitychange', carregar) }
  }, [])

  const limite = useMemo(() => ultimoDiaUtil(hojeBrasil()), [])
  const primeira: Categoria | null = perfil.sst && perfil.empresas ? 'ia' : perfil.sst ? 'nrs' : perfil.empresas ? 'contabil' : null
  const blocos = BLOCOS.map(b => ({ ...b, linha: linhas?.find(l => l.categoria === b.cat) })).filter(b => b.linha)
    .sort((a, b) => (a.cat === primeira ? -1 : 0) - (b.cat === primeira ? -1 : 0))

  // "Novo" = a tarefa gravou depois da última vez que a pessoa abriu qualquer categoria.
  const ehNovo = useCallback((cat: Categoria) => {
    const at = linhas?.find(l => l.categoria === cat)?.atualizado_em
    return !!at && at > (vistas[cat] ?? '')
  }, [linhas, vistas])

  // Ao abrir qualquer chip: marca TUDO como visto na hora (a animação do jornal para) e guarda o que era
  // novo só para os selos "NOVO" dentro da lista, até fechar.
  useEffect(() => {
    if (aberta) {
      setNovosSnap(prev => prev.size ? prev : new Set(BLOCOS.map(b => b.cat).filter(ehNovo)))
      setVistas(prev => {
        const n = { ...prev }
        for (const l of linhas ?? []) if (l.atualizado_em) n[l.categoria] = l.atualizado_em
        try { localStorage.setItem(CHAVE_VISTAS, JSON.stringify(n)) } catch { /* sem storage */ }
        return n
      })
    } else {
      setNovosSnap(new Set())
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta])

  if (!blocos.length) return null
  const algumNovo = blocos.some(b => ehNovo(b.cat))
  const atual = blocos.find(b => b.cat === aberta)

  return (
    <div
      onMouseEnter={() => { if (timer.current) clearTimeout(timer.current) }}
      onMouseLeave={() => agendar(null, 280)}
      onKeyDown={e => { if (e.key === 'Escape') agendar(null, 0) }}
      style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#fff', border: '1px solid #E8EDF5', borderRadius: 12, padding: '6px 10px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}
    >
      <span className={algumNovo ? 'dash-jornal-novo' : undefined} title={algumNovo ? 'Notícias novas!' : 'Notícias do dia'} style={{ fontSize: 18, position: 'relative', marginRight: algumNovo ? 26 : 0 }}>
        📰
        {algumNovo && <span className="dash-jornal-selo">NOVO</span>}
      </span>
      <span style={{ fontSize: 11, fontWeight: 800, color: INK, letterSpacing: '0.03em' }}>NOTÍCIAS DO DIA</span>
      {blocos.map(b => {
        const on = aberta === b.cat
        return (
          <button
            key={b.cat}
            onMouseEnter={() => agendar(b.cat, 70)}
            onFocus={() => agendar(b.cat, 0)}
            onClick={() => { if (timer.current) clearTimeout(timer.current); setAberta(on ? null : b.cat); setDestaque(null) }}
            aria-expanded={on}
            style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 99, border: `1px solid ${on ? b.cor : b.borda}`, background: on ? b.cor : b.fundo, color: on ? '#fff' : b.cor, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', transition: 'background .12s, color .12s' }}
          >
            <span>{b.icone}</span>{b.rotulo.split(' ')[0]}
            {ehNovo(b.cat) && <span className="dash-noticias-ponto" style={{ background: b.cor, top: -2, right: -2 }} />}
          </button>
        )
      })}

      {atual && (() => {
        const l = atual.linha!
        const itens: Item[] = (Array.isArray(l.itens) ? (l.itens as Item[]) : []).slice(0, MAX_ITENS).filter(it => txt(it.titulo) || txt(it.resumo))
        const antigo = l.data_ref < limite
        const obs = txt(l.observacao)
        return (
          <div style={{ position: 'absolute', top: '100%', left: 0, paddingTop: 12, zIndex: 60, width: 'min(420px, 92vw)' }}>
          <div className="dash-noticias-pop" style={{ background: '#fff', borderRadius: 10, borderLeft: `4px solid ${atual.cor}`, boxShadow: '0 10px 30px rgba(30,37,61,0.18)', padding: '10px 14px 14px 10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 4px 8px' }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: atual.cor, flex: 1 }}>{atual.icone} {atual.rotulo}</span>
              {novosSnap.has(atual.cat) && <span style={{ background: atual.cor, color: '#fff', borderRadius: 99, padding: '0 6px', fontSize: 9, fontWeight: 800 }}>NOVO</span>}
              <span style={{ fontSize: 10.5, color: antigo ? '#B45309' : '#9CA3AF', fontWeight: antigo ? 700 : 500 }}>{antigo ? `de ${fmtDia(l.data_ref)}` : fmtDia(l.data_ref)}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {itens.map((it, i) => {
                const titulo = txt(it.titulo), resumo = txt(it.resumo), impacto = txt(it.impacto)
                const nome = txt(it.fonte_nome), href = urlSegura(it.fonte_url)
                const zoom = destaque === i
                return (
                  <article
                    key={i}
                    onMouseEnter={() => { if (dTimer.current) clearTimeout(dTimer.current); dTimer.current = setTimeout(() => setDestaque(i), destaque === null ? 0 : 130) }}
                    onMouseLeave={() => { if (dTimer.current) clearTimeout(dTimer.current) }}
                    onClick={() => setDestaque(zoom ? null : i)}
                    style={{
                      cursor: 'pointer', overflowWrap: 'anywhere', borderRadius: 8, padding: zoom ? '10px 11px' : '7px 9px',
                      background: zoom ? atual.fundo : '#FAFBFD', border: `1px solid ${zoom ? atual.borda : '#EEF1F7'}`,
                      boxShadow: zoom ? '0 6px 18px rgba(30,37,61,0.14)' : 'none',
                      transform: zoom ? 'scale(1.03)' : 'none', transformOrigin: '50% 0', transition: 'transform .14s ease, box-shadow .14s ease, background .14s ease',
                    }}
                  >
                    <div style={{ fontSize: zoom ? 13.5 : 12.5, fontWeight: 700, color: '#1E253D', lineHeight: 1.35 }}>{titulo || resumo}</div>
                    {zoom && (
                      <div className="dash-noticia-zoom" style={{ marginTop: 5 }}>
                        {titulo && resumo && <div style={{ fontSize: 12.5, color: '#374151', lineHeight: 1.5 }}>{resumo}</div>}
                        {impacto && <div style={{ fontSize: 12, color: '#374151', background: '#fff', border: `1px solid ${atual.borda}`, borderRadius: 5, padding: '4px 8px', marginTop: 6, lineHeight: 1.45 }}><b>Impacto:</b> {impacto}</div>}
                        {href && <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 6, fontSize: 11.5, fontWeight: 700, color: atual.cor, textDecoration: 'none' }}>{nome || 'Fonte'} ↗</a>}
                        {!href && nome && <div style={{ marginTop: 6, fontSize: 11, color: '#6B7280' }}>{nome}</div>}
                      </div>
                    )}
                  </article>
                )
              })}
              {!itens.length && <div style={{ fontSize: 12, color: '#9CA3AF', fontStyle: 'italic', padding: '0 4px' }}>Nada relevante hoje.</div>}
              {obs && <div style={{ fontSize: 11.5, color: '#6B7280', fontStyle: 'italic', overflowWrap: 'anywhere', padding: '2px 4px 0' }}>{obs}</div>}
            </div>
          </div>
          </div>
        )
      })()}
    </div>
  )
}

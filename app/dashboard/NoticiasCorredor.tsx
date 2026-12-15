'use client'

// "Notícias do dia" no Dashboard: gaveta à esquerda. Fechada = tira com um ícone por categoria;
// o mouse parado em cima abre (num ícone, já na seção dele). Somente leitura: as tarefas agendadas
// gravam em public.noticias_diarias; aqui só se consulta.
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
  const [fechados, setFechados] = useState<Record<string, boolean>>({})
  const [vistas, setVistas] = useState<Record<string, string>>({})
  const [perfil, setPerfil] = useState<{ sst: boolean; empresas: boolean }>({ sst: false, empresas: false })
  // Gaveta: fechada (só uma tira com ícones); abre quando o mouse para em cima e fecha ao sair.
  const [gaveta, setGaveta] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const asideRef = useRef<HTMLElement>(null)
  const secoes = useRef<Partial<Record<Categoria, HTMLElement | null>>>({})
  const focoRef = useRef<Categoria | null>(null)
  const [novosSnap, setNovosSnap] = useState<Set<Categoria>>(new Set())

  const agendar = (abrir: boolean, ms: number, foco: Categoria | null = null) => {
    if (timer.current) clearTimeout(timer.current)
    focoRef.current = foco
    timer.current = setTimeout(() => setGaveta(abrir), ms)
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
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

  // "Novo" = a tarefa gravou depois da última vez que a pessoa abriu esta categoria.
  const ehNovo = useCallback((cat: Categoria) => {
    const at = linhas?.find(l => l.categoria === cat)?.atualizado_em
    return !!at && at > (vistas[cat] ?? '')
  }, [linhas, vistas])

  // Ao abrir: marca TUDO como visto na hora (a animação do jornal para) e guarda o que era novo só para
  // os chips "NOVO" dentro da gaveta. Num ícone, abre já na seção dele (expandida e rolada até ela).
  useEffect(() => {
    if (gaveta) {
      setNovosSnap(new Set(BLOCOS.map(b => b.cat).filter(ehNovo)))
      setVistas(prev => {
        const n = { ...prev }
        for (const l of linhas ?? []) if (l.atualizado_em) n[l.categoria] = l.atualizado_em
        try { localStorage.setItem(CHAVE_VISTAS, JSON.stringify(n)) } catch { /* sem storage */ }
        return n
      })
      const foco = focoRef.current
      if (!foco) return
      setFechados(f => ({ ...f, [foco]: false }))
      requestAnimationFrame(() => {
        const aside = asideRef.current, sec = secoes.current[foco]
        if (aside && sec) aside.scrollTo({ top: Math.max(0, sec.getBoundingClientRect().top - aside.getBoundingClientRect().top + aside.scrollTop - 8), behavior: "smooth" })
      })
    } else {
      setNovosSnap(new Set())
      asideRef.current?.scrollTo({ top: 0 })
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gaveta])
  if (!blocos.length) return null
  const algumNovo = blocos.some(b => ehNovo(b.cat))

  return (
    <div
      className={`dash-noticias-col${gaveta ? ' aberto' : ''}`}
      onMouseEnter={() => agendar(true, 70)}
      onMouseLeave={() => agendar(false, 140)}
      onFocus={() => { if (!gaveta) agendar(true, 0, focoRef.current) }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) agendar(false, 140) }}
    >
      <div className="dash-noticias-tira">
        <span className={algumNovo ? 'dash-jornal-novo' : undefined} title={algumNovo ? 'Notícias novas!' : 'Notícias do dia'} style={{ fontSize: 18, position: 'relative' }}>
          📰
          {algumNovo && <span className="dash-jornal-selo">NOVO</span>}
        </span>
        {blocos.map(b => (
          <button
            key={b.cat}
            title={`${b.rotulo}${ehNovo(b.cat) ? ' — novo' : ''}`}
            aria-label={`Abrir notícias: ${b.rotulo}`}
            onMouseEnter={() => agendar(true, 70, b.cat)}
            onClick={() => agendar(true, 0, b.cat)}
            onFocus={() => { focoRef.current = b.cat }}
            style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, width: 52, padding: '6px 0', borderRadius: 8, background: b.fundo, border: 'none', borderLeft: `3px solid ${b.cor}`, fontSize: 16, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {b.icone}
            <span style={{ fontSize: 9, fontWeight: 800, color: b.cor }}>{b.rotulo.split(' ')[0]}</span>
            {ehNovo(b.cat) && <span className="dash-noticias-ponto" style={{ background: b.cor }} />}
          </button>
        ))}
        <span className="dash-noticias-vert">Notícias do dia</span>
      </div>
      <aside className="dash-noticias" aria-label="Notícias do dia" ref={asideRef}>
        <div style={{ fontSize: 13, fontWeight: 800, color: INK, letterSpacing: '0.02em', padding: '2px 2px 0' }}>📰 Notícias do dia</div>
        {blocos.map(({ cat, rotulo, icone, cor, fundo, borda, linha }) => {
          const l = linha!
          const itens: Item[] = Array.isArray(l.itens) ? (l.itens as Item[]).slice(0, MAX_ITENS) : []
          const antigo = l.data_ref < limite
          const aberto = !fechados[cat]
          const obs = txt(l.observacao)
          return (
            <section key={cat} ref={el => { secoes.current[cat] = el }} style={{ flex: 'none', background: '#fff', borderRadius: 8, borderLeft: `4px solid ${cor}`, boxShadow: '0 1px 3px rgba(0,0,0,0.06)', overflow: 'hidden' }}>
              <button
                onClick={() => setFechados(f => ({ ...f, [cat]: aberto }))}
                aria-expanded={aberto}
                style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '9px 12px', background: aberto ? fundo : '#fff', border: 'none', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left' }}
              >
                <span style={{ fontSize: 13, fontWeight: 700, color: cor, flex: 1, minWidth: 0 }}>{icone} {rotulo}</span>
                {novosSnap.has(cat) && <span style={{ background: cor, color: '#fff', borderRadius: 99, padding: '0 6px', fontSize: 9, fontWeight: 800 }}>NOVO</span>}
                <span style={{ fontSize: 10.5, color: antigo ? '#B45309' : '#9CA3AF', fontWeight: antigo ? 700 : 500 }}>
                  {antigo ? `de ${fmtDia(l.data_ref)}` : fmtDia(l.data_ref)}
                </span>
                <span style={{ fontSize: 11, color: '#9CA3AF' }}>{aberto ? '▾' : '▸'}</span>
              </button>
              {aberto && (
                <div style={{ padding: '0 12px 10px', display: 'flex', flexDirection: 'column', gap: 9 }}>
                  {itens.map((it, i) => {
                    const titulo = txt(it.titulo), resumo = txt(it.resumo), impacto = txt(it.impacto)
                    const nome = txt(it.fonte_nome), href = urlSegura(it.fonte_url)
                    if (!titulo && !resumo) return null
                    return (
                      <article key={i} style={{ paddingTop: i === 0 ? 0 : 9, borderTop: i === 0 ? 'none' : '1px solid #E8EDF5', overflowWrap: 'anywhere' }}>
                        {titulo && <div style={{ fontSize: 12.5, fontWeight: 700, color: '#1E253D', lineHeight: 1.35 }}>{titulo}</div>}
                        {resumo && <div style={{ fontSize: 12, color: '#374151', lineHeight: 1.45, marginTop: 2 }}>{resumo}</div>}
                        {impacto && <div style={{ fontSize: 11.5, color: '#374151', background: fundo, border: `1px solid ${borda}`, borderRadius: 5, padding: '3px 7px', marginTop: 4, lineHeight: 1.4 }}><b>Impacto:</b> {impacto}</div>}
                        {href && (
                          <a href={href} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-block', marginTop: 4, fontSize: 11, fontWeight: 600, color: cor, textDecoration: 'none' }}>
                            {nome || 'Fonte'} ↗
                          </a>
                        )}
                        {!href && nome && <div style={{ marginTop: 4, fontSize: 11, color: '#6B7280' }}>{nome}</div>}
                      </article>
                    )
                  })}
                  {obs && <div style={{ fontSize: 11.5, color: '#6B7280', fontStyle: 'italic', overflowWrap: 'anywhere' }}>{obs}</div>}
                  {!itens.length && !obs && <div style={{ fontSize: 11.5, color: '#9CA3AF', fontStyle: 'italic' }}>Nada relevante hoje.</div>}
                </div>
              )}
            </section>
          )
        })}
      </aside>
    </div>
  )
}

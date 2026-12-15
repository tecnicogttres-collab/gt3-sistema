'use client'

/* Assistente GT3: botão flutuante + painel de chat. Bot de regras no servidor (/api/assistente), sem IA.
   A resposta chega como JSON e é renderizada aqui (nunca HTML vindo do servidor). */
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useUser } from '../UserContext'
import type { Contexto, Linha, Resposta, Secao } from '../../lib/assistente/tipos'
import Mascote, { type Clima } from './Mascote'
import { useTemaSazonal } from '../tema/TemaSazonal'
import { useEhMeuAniversario } from '../useEhMeuAniversario'
import './assistente.css'

type Msg = { id: number; de: 'eu' | 'bot'; texto?: string; resposta?: Resposta; erro?: string }

const CHIPS_GESTAO = ['O que está atrasado?', 'Designações vencidas', 'Quem está de home office hoje?', 'Resumo do dia']
const CHIPS_EQUIPE = ['O que tenho pra hoje?', 'Designações pra mim', 'Designações vencidas', 'O que falta eu dar ciência?']

function Lista({ linhas, onNavegar }: { linhas: Linha[]; onNavegar: () => void }) {
  return (
    <ul className="gt3a-list">
      {linhas.map((l, i) => (
        <li key={i} className={l.atrasado ? 'atrasado' : undefined}>
          {l.link ? <Link href={l.link} className="gt3a-link" onClick={onNavegar} title="Abrir no sistema">{l.titulo} <span aria-hidden="true">›</span></Link> : <span>{l.titulo}</span>}{l.direita ? <b>{l.direita}</b> : <b />}
          {l.detalhe ? <small>{l.detalhe}</small> : null}
        </li>
      ))}
    </ul>
  )
}

/** Bloco de outro módulo dentro da mesma resposta. */
function Bloco({ s, onNavegar }: { s: Secao; onNavegar: () => void }) {
  const [todas, setTodas] = useState(false)
  return (
    <div className="gt3a-secao">
      <div className="gt3a-sec-tit">{s.titulo}</div>
      <Lista linhas={todas ? s.linhas : s.linhas.slice(0, 6)} onNavegar={onNavegar} />
      {s.linhas.length > 6 ? <button type="button" className="gt3a-mais" onClick={() => setTodas(v => !v)}>{todas ? 'Mostrar menos' : `Ver todos (mais ${s.linhas.length - 6})`}</button> : null}
      {s.acao ? <Link href={s.acao.link} className="gt3a-acao" onClick={onNavegar}>{s.acao.rotulo} <span aria-hidden="true">→</span></Link> : null}
    </div>
  )
}

/** **negrito** → <b> (texto do motor; sem HTML). */
function Negrito({ texto }: { texto: string }) {
  const partes = texto.split(/(\*\*[^*]+\*\*)/g)
  return <>{partes.map((p, i) => p.startsWith('**') && p.endsWith('**') ? <b key={i}>{p.slice(2, -2)}</b> : <span key={i}>{p}</span>)}</>
}

function RespostaView({ r, onChip, onNavegar }: { r: Resposta; onChip: (q: string) => void; onNavegar: () => void }) {
  const [todas, setTodas] = useState(false)
  const lim = r.limite ?? 8
  const linhas = r.linhas ?? []
  const vis = todas ? linhas : linhas.slice(0, lim)
  const max = Math.max(1, ...(r.barras ?? []).map(b => b.valor))
  return (
    <>
      {r.correcoes?.length ? <div className="gt3a-cont">Entendi {r.correcoes.map(([a, b]) => `“${a}” como “${b}”`).join(', ')}.</div> : null}
      {r.continuando ? <div className="gt3a-cont">Continuando a pergunta anterior</div> : null}
      {r.antes?.map(s => <Bloco key={s.titulo} s={s} onNavegar={onNavegar} />)}
      {r.secao ? <div className="gt3a-sec-tit principal">{r.secao}</div> : null}
      {r.lead ? <p className="gt3a-lead"><Negrito texto={r.lead} /></p> : null}
      {r.aviso ? <div className="gt3a-aviso">{r.aviso}</div> : null}
      {r.titulo ? <div className="gt3a-tit">{r.titulo}</div> : null}
      {r.valor ? <div className="gt3a-big">{r.valor}</div> : null}
      {r.sub ? <p className="gt3a-sub">{r.sub}</p> : null}
      {r.texto ? <p className="gt3a-txt"><Negrito texto={r.texto} /></p> : null}
      {r.barras?.length ? (
        <div className="gt3a-bars">
          {r.barras.map((b, i) => (
            <div className="gt3a-bar" key={i}><span title={b.rotulo}>{b.rotulo}</span><i style={{ width: `${Math.max(3, (b.valor / max) * 100)}%` }} /><b>{b.texto}</b></div>
          ))}
        </div>
      ) : null}
      {vis.length ? <Lista linhas={vis} onNavegar={onNavegar} /> : null}
      {linhas.length > lim ? (
        <button type="button" className="gt3a-mais" onClick={() => setTodas(v => !v)}>
          {todas ? 'Mostrar menos' : `Ver todos (mais ${linhas.length - lim})`}
        </button>
      ) : null}
      {r.acao ? <Link href={r.acao.link} className="gt3a-acao" onClick={onNavegar}>{r.acao.rotulo} <span aria-hidden="true">→</span></Link> : null}
      {r.depois?.map(s => <Bloco key={s.titulo} s={s} onNavegar={onNavegar} />)}
      {r.periodo || r.fonte ? <div className="gt3a-src">{[r.periodo ? `Período: ${r.periodo}` : '', r.fonte ? `Fonte: ${r.fonte}` : ''].filter(Boolean).join(' · ')}</div> : null}
      {r.chips?.length ? <div className="gt3a-chips">{r.chips.map(c => <button type="button" key={c} className="gt3a-chip" onClick={() => onChip(c)}>{c}</button>)}</div> : null}
    </>
  )
}

/** Bracinho fino de traço (estilo meme) que aparece quando o botão é arrastado: linha ondulada com mãozinha na ponta. */
function Mao({ className, espelho }: { className: string; espelho?: boolean }) {
  return (
    <svg className={`gt3a-mao ${className}`} viewBox="0 0 34 40" focusable="false">
      <g transform={espelho ? 'translate(34 0) scale(-1 1)' : undefined} fill="none" stroke="#1E253D" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M33 35 C24 36, 20 31, 19 26 C18 21, 12 21, 11 15" />
        <circle cx="11" cy="13" r="2.6" fill="#1E253D" stroke="none" />
        <path d="M8.4 10.8 L6 6.6 M11 10.2 L10.6 5.2 M13.6 10.8 L15.6 6.4" strokeWidth="1.7" />
      </g>
    </svg>
  )
}

export default function Assistente() {
  const { profile } = useUser()
  const tema = useTemaSazonal()
  const aniversario = useEhMeuAniversario()
  // aniversário de quem está logado vale mais que o tema da época
  const clima: Clima = aniversario ? 'aniversario' : tema ?? 'normal'
  const gestao = profile?.papel === 'gestor' || profile?.papel === 'admin'
  const [aberto, setAberto] = useState(false)
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [texto, setTexto] = useState('')
  const [carregando, setCarregando] = useState(false)
  const [contexto, setContexto] = useState<Contexto>(null)
  const [historico, setHistorico] = useState<string[]>([])
  const [hIdx, setHIdx] = useState(-1)
  const [some, setSome] = useState(false)
  const [baseFab, setBaseFab] = useState(20)
  // Posição escolhida arrastando o botão (distância das bordas direita/inferior). null = canto padrão.
  const [pos, setPos] = useState<{ right: number; bottom: number } | null>(null)
  const [arrastando, setArrastando] = useState(false)
  const arrasto = useRef<{ x: number; y: number; right: number; bottom: number; moveu: boolean } | null>(null)
  const foiArrasto = useRef(false)
  const listaRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const fabRef = useRef<HTMLButtonElement>(null)
  const seq = useRef(0)
  const ultimaPergunta = useRef<number | null>(null)

  // Não cobrir o cronômetro do Custo de Operação nem a frase do Dashboard: sobe o botão quando eles estão na tela.
  useEffect(() => {
    const medir = () => {
      let b = 20
      document.querySelectorAll<HTMLElement>('.cs-float, [data-assistente-evitar]').forEach(el => {
        const r = el.getBoundingClientRect()
        if (r.height && r.right > window.innerWidth - 90) b = Math.max(b, window.innerHeight - r.top + 12)
      })
      setBaseFab(b)
    }
    medir()
    const id = window.setInterval(medir, 1500)
    window.addEventListener('resize', medir)
    return () => { window.clearInterval(id); window.removeEventListener('resize', medir) }
  }, [])

  // Celular: o botão some ao rolar e volta 700 ms depois de parar.
  useEffect(() => {
    let t: number | undefined
    const rolou = () => {
      if (window.innerWidth > 640) return
      setSome(true)
      window.clearTimeout(t)
      t = window.setTimeout(() => setSome(false), 700)
    }
    window.addEventListener('scroll', rolou, true)
    return () => { window.removeEventListener('scroll', rolou, true); window.clearTimeout(t) }
  }, [])

  useEffect(() => { if (aberto) window.setTimeout(() => inputRef.current?.focus(), 50) }, [aberto])

  // Posição do botão: lembra onde a pessoa deixou e mantém dentro da tela.
  useEffect(() => {
    try { const p = JSON.parse(localStorage.getItem('gt3a-pos') ?? 'null'); if (p && typeof p.right === 'number' && typeof p.bottom === 'number') setPos(p) } catch { /* sem storage */ }
    const caber = () => setPos(p => p ? { right: Math.min(Math.max(6, p.right), Math.max(6, window.innerWidth - 64)), bottom: Math.min(Math.max(6, p.bottom), Math.max(6, window.innerHeight - 64)) } : p)
    window.addEventListener('resize', caber)
    return () => window.removeEventListener('resize', caber)
  }, [])

  function aoApertar(e: React.PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0) return
    const r = e.currentTarget.getBoundingClientRect()
    arrasto.current = { x: e.clientX, y: e.clientY, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom, moveu: false }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function aoMover(e: React.PointerEvent<HTMLButtonElement>) {
    const a = arrasto.current
    if (!a) return
    const dx = e.clientX - a.x, dy = e.clientY - a.y
    if (!a.moveu && Math.hypot(dx, dy) < 6) return
    if (!a.moveu) { a.moveu = true; setArrastando(true) }
    const w = e.currentTarget.offsetWidth, h = e.currentTarget.offsetHeight
    setPos({
      right: Math.min(Math.max(6, a.right - dx), window.innerWidth - w - 6),
      bottom: Math.min(Math.max(6, a.bottom - dy), window.innerHeight - h - 6),
    })
  }
  function aoSoltar(e: React.PointerEvent<HTMLButtonElement>) {
    const a = arrasto.current
    arrasto.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (!a?.moveu) return
    foiArrasto.current = true // o clique que vem logo após o arrasto não abre o chat
    window.setTimeout(() => { foiArrasto.current = false }, 0)
    window.setTimeout(() => setArrastando(false), 450) // as mãozinhas se despedem
    setPos(p => { if (p) { try { localStorage.setItem('gt3a-pos', JSON.stringify(p)) } catch { /* sem storage */ } } return p })
  }

  // Ao chegar a resposta, rola até a pergunta (a resposta fica logo abaixo dela).
  useEffect(() => {
    if (ultimaPergunta.current == null) return
    const el = listaRef.current?.querySelector<HTMLElement>(`[data-msg="${ultimaPergunta.current}"]`)
    el?.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [msgs])

  const fechar = useCallback(() => { setAberto(false); window.setTimeout(() => fabRef.current?.focus(), 50) }, [])

  async function enviar(pergunta: string) {
    const q = pergunta.trim()
    if (!q || carregando) return
    const idEu = ++seq.current
    ultimaPergunta.current = idEu
    setMsgs(m => [...m, { id: idEu, de: 'eu', texto: q }])
    setTexto(''); setHIdx(-1); setHistorico(h => [q, ...h.filter(x => x !== q)].slice(0, 30))
    setCarregando(true)
    try {
      const res = await fetch('/api/assistente', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pergunta: q.slice(0, 500), contexto }) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.resposta) {
        setMsgs(m => [...m, { id: ++seq.current, de: 'bot', erro: json.error || 'Não consegui consultar agora. Tente de novo.' }])
      } else {
        const r = json.resposta as Resposta
        setContexto(r.contexto ?? null)
        setMsgs(m => [...m, { id: ++seq.current, de: 'bot', resposta: r }])
      }
    } catch {
      setMsgs(m => [...m, { id: ++seq.current, de: 'bot', erro: 'Sem conexão com o sistema. Tente de novo.' }])
    } finally {
      setCarregando(false)
      inputRef.current?.focus()
    }
  }

  function teclas(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowUp' && historico.length) { e.preventDefault(); const i = Math.min(historico.length - 1, hIdx + 1); setHIdx(i); setTexto(historico[i]) }
    else if (e.key === 'ArrowDown' && hIdx >= 0) { e.preventDefault(); const i = hIdx - 1; setHIdx(i); setTexto(i >= 0 ? historico[i] : '') }
  }

  if (!profile) return null
  const nome = (profile.nome || '').split(' ')[0]

  return (
    <div className="gt3a" data-clima={clima} onKeyDown={e => { if (e.key === 'Escape' && aberto) fechar() }}>
      <button
        ref={fabRef} type="button" className={`gt3a-fab${aberto ? ' aberto' : ''}${some ? ' some' : ''}${arrastando ? ' arrastando' : ''}`}
        style={pos ? { right: pos.right, bottom: pos.bottom } : { bottom: baseFab }}
        onPointerDown={aoApertar} onPointerMove={aoMover} onPointerUp={aoSoltar} onPointerCancel={aoSoltar}
        aria-label="Perguntar ao sistema" aria-expanded={aberto} aria-controls="gt3a-painel" onClick={() => { if (!foiArrasto.current) setAberto(true) }}
      >
        <Mascote clima={clima} />
        <span className="gt3a-maos" aria-hidden="true">
          <Mao className="esq" /><Mao className="dir" espelho />
        </span>
        <span className="gt3a-dica">Perguntar ao sistema</span>
      </button>

      <section id="gt3a-painel" className={`gt3a-chat${aberto ? ' aberto' : ''}`} role="dialog" aria-modal="false" aria-label="Assistente GT3" aria-hidden={!aberto}>
        <header className="gt3a-cab">
          <div className="gt3a-av" aria-hidden="true"><Mascote clima={clima} /></div>
          <div><strong>Assistente GT3</strong><small>Consulta o GT3 Sistema · sem internet</small></div>
          <button type="button" className="gt3a-fechar" onClick={fechar} aria-label="Fechar assistente" tabIndex={aberto ? 0 : -1}>×</button>
        </header>

        <div className="gt3a-msgs" ref={listaRef} aria-live="polite">
          {msgs.length === 0 && (
            <div className="gt3a-bot">
              <p className="gt3a-lead">Olá{nome ? `, ${nome}` : ''}! Tudo bem? Em que posso ajudar?</p>
              <div className="gt3a-chips">
                {(gestao ? CHIPS_GESTAO : CHIPS_EQUIPE).concat('O que você sabe responder?').map(c => (
                  <button type="button" key={c} className="gt3a-chip" onClick={() => enviar(c)} tabIndex={aberto ? 0 : -1}>{c}</button>
                ))}
              </div>
            </div>
          )}
          {msgs.map(m => m.de === 'eu'
            ? <div key={m.id} data-msg={m.id} className="gt3a-eu">{m.texto}</div>
            : <div key={m.id} className={`gt3a-bot${m.erro || (m.resposta && !m.resposta.entendeu) ? ' nao' : ''}${m.resposta?.negado ? ' negado' : ''}`}>
                {m.erro ? <p className="gt3a-txt">{m.erro}</p> : <RespostaView r={m.resposta!} onChip={enviar} onNavegar={() => { if (window.innerWidth <= 640) fechar() }} />}
              </div>)}
          {carregando && <div className="gt3a-pensando">Consultando…</div>}
        </div>

        <form className="gt3a-form" onSubmit={e => { e.preventDefault(); void enviar(texto) }}>
          <input
            ref={inputRef} className="gt3a-input" value={texto} onChange={e => setTexto(e.target.value)} onKeyDown={teclas}
            placeholder="Ex.: quais designações estão vencidas?" maxLength={500} aria-label="Sua pergunta" tabIndex={aberto ? 0 : -1}
          />
          <button type="submit" className="gt3a-enviar" disabled={!texto.trim() || carregando} aria-label="Enviar pergunta" tabIndex={aberto ? 0 : -1}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z" /></svg>
          </button>
        </form>
        <div className="gt3a-rodape">Toda resposta mostra período e fonte. Respeita o que o seu perfil pode ver.</div>
      </section>
    </div>
  )
}

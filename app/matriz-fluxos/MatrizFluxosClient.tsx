'use client'

// Matriz de Fluxos — guia de decisão para o avaliador em dúvida.
// Área > Grupo (opcional) > Fluxo > Passos (árvore binária). Consulta: todos. Edição: admin e gestor.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createClient } from '../lib/supabase'
import { CATALOGO_DOCS } from '../lib/matriz-fluxos-docs'
import {
  TONS, achar, contarNos, filhos, norm, novoNo, pendencias, percorrer, textoDoFluxo,
  type Area, type Dados, type Fluxo, type Grupo, type No, type Ramo, type Tom,
} from '../lib/matriz-fluxos'
import './matriz-fluxos.css'

type Etapa = { id: string; ans?: Ramo }
type Modal =
  | { t: 'area'; area?: Area }
  | { t: 'grupo'; grupo?: Grupo; areaId?: string }
  | { t: 'fluxo'; areaId?: string; grupoId?: string | null }
  | { t: 'confirm'; titulo: string; corpo: string; ok: string; fn: () => void }
  | { t: 'delArea'; area: Area }
type Snap = { titulo: string; descricao: string; docs: string[]; raiz: No | null }

const CORES = ['#2A4F96', '#1F9D6B', '#C98A0B', '#7B4FB0', '#0E8FA3', '#B04F82', '#5B6B8C', '#8A6D3B']
const NW = 250, PW = 200, HG = 36, VG = 70, PAD = 40
const clone = <T,>(x: T): T => structuredClone(x)
const plural = (n: number, s: string, p: string) => `${n} ${n === 1 ? s : p}`

async function api(method: string, body?: unknown, qs = ''): Promise<{ ok: boolean; erro?: string; data?: unknown }> {
  try {
    const r = await fetch('/api/matriz-fluxos' + qs, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
    const j = await r.json().catch(() => ({}))
    return r.ok ? { ok: true, data: j } : { ok: false, erro: (j as { error?: string }).error ?? 'Não foi possível concluir.' }
  } catch { return { ok: false, erro: 'Sem conexão com o servidor.' } }
}

/* ---------- layout do fluxograma ---------- */
type Item = { key: string; n: No | null; ph: { pid: string; key: string } | null; depth: number; kids: { key: Ramo; it: Item }[]; w: number; cx: number; top: number }
function arvore(f: Fluxo): Item {
  const rec = (n: No | null, depth: number, ph: Item['ph']): Item => {
    const it: Item = { key: n ? n.id : `ph:${ph!.pid}:${ph!.key}`, n, ph: n ? null : ph, depth, kids: [], w: 0, cx: 0, top: 0 }
    if (n) {
      if (n.tipo === 'pergunta') {
        it.kids.push({ key: 'sim', it: rec(n.sim, depth + 1, n.sim ? null : { pid: n.id, key: 'sim' }) })
        it.kids.push({ key: 'nao', it: rec(n.nao, depth + 1, n.nao ? null : { pid: n.id, key: 'nao' }) })
      } else if (n.prox) it.kids.push({ key: 'prox', it: rec(n.prox, depth + 1, null) })
    }
    return it
  }
  return f.raiz ? rec(f.raiz, 0, null) : rec(null, 0, { pid: 'root', key: 'root' })
}
function largura(it: Item): number {
  const own = it.n ? NW : PW
  if (!it.kids.length) return (it.w = own)
  const soma = it.kids.reduce((s, k) => s + largura(k.it), 0) + HG * (it.kids.length - 1)
  return (it.w = Math.max(own, soma))
}
function posicionar(it: Item, x0: number, out: Item[]) {
  out.push(it)
  if (!it.kids.length) { it.cx = x0 + it.w / 2; return }
  const soma = it.kids.reduce((s, k) => s + k.it.w, 0) + HG * (it.kids.length - 1)
  let x = x0 + (it.w - soma) / 2
  for (const k of it.kids) { posicionar(k.it, x, out); x += k.it.w + HG }
  it.cx = it.kids.length === 1 ? it.kids[0].it.cx : (it.kids[0].it.cx + it.kids[it.kids.length - 1].it.cx) / 2
}
function caminhoAte(n: No | null, id: string, acc: Etapa[] = []): Etapa[] | null {
  if (!n) return null
  if (n.id === id) return [...acc, { id: n.id }]
  for (const [k, c] of filhos(n)) { const r = caminhoAte(c, id, [...acc, { id: n.id, ans: k }]); if (r) return r }
  return null
}

/* ---------- componentes pequenos ---------- */
function Janela({ titulo, children, acoes, onClose }: { titulo: string; children: ReactNode; acoes: ReactNode; onClose: () => void }) {
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h) }, [onClose])
  return (
    <div className="mdb" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="md" role="dialog" aria-modal="true" aria-label={titulo}><h3>{titulo}</h3>{children}<div className="mact">{acoes}</div></div>
    </div>
  )
}

function Cartao({ it, w, modo, caminho, sel, onClick, onAdd }: {
  it: Item; w: number; modo: 'consultar' | 'editar'; caminho: Etapa[]; sel: string | null
  onClick: (id: string) => void; onAdd: (pid: string, key: string, tipo: 'pergunta' | 'acao') => void
}) {
  const ed = modo === 'editar'
  if (!it.n) {
    const ph = it.ph!
    const rot = ph.key === 'root' ? 'Comece pela primeira pergunta' : ph.key === 'sim' ? 'Se SIM: ainda não definido' : 'Se NÃO: ainda não definido'
    return (
      <div className="fc ph" style={{ width: PW }}><div className="k">⚑ A definir</div><div className="tx">{rot}</div>
        {ed && <div className="adds"><button className="mini" onClick={() => onAdd(ph.pid, ph.key, 'pergunta')}>＋ Pergunta</button><button className="mini" onClick={() => onAdd(ph.pid, ph.key, 'acao')}>＋ Ação</button></div>}
      </div>
    )
  }
  const n = it.n, q = n.tipo === 'pergunta', t = TONS[n.tom]
  const ids = caminho.map(c => c.id), i = ids.indexOf(n.id)
  const cls = ['fc', q ? 'q' : 'a']
  if (ed && sel === n.id) cls.push('sel')
  if (!ed && caminho.length) { if (i === ids.length - 1) cls.push('cur'); else if (i >= 0) cls.push('on'); else if (ids.length > 1) cls.push('dim') }
  const fim = !q && !n.prox
  return (
    <div className={cls.join(' ')} style={{ width: w, ['--t' as string]: t.color }} onClick={() => onClick(n.id)}>
      <div className="k">{q ? '? Pergunta' : t.label}</div>
      <div className={`tx${n.texto ? '' : ' ph'}`}>{n.texto || (q ? 'Pergunta sem texto' : 'Ação sem texto')}</div>
      {n.detalhe && <div className="dt">{n.detalhe}</div>}
      {fim && !ed && <span className="end">FIM</span>}
      {fim && ed && <div className="addnext"><button className="mini" onClick={e => { e.stopPropagation(); onAdd(n.id, 'prox', 'pergunta') }}>＋ Pergunta</button><button className="mini" onClick={e => { e.stopPropagation(); onAdd(n.id, 'prox', 'acao') }}>＋ Ação</button></div>}
    </div>
  )
}

function Fluxograma({ f, modo, caminho, sel, onClick, onAdd }: {
  f: Fluxo; modo: 'consultar' | 'editar'; caminho: Etapa[]; sel: string | null
  onClick: (id: string) => void; onAdd: (pid: string, key: string, tipo: 'pergunta' | 'acao') => void
}) {
  const [alt, setAlt] = useState<Record<string, number>>({})
  const [zoom, setZoom] = useState(1)
  const caixa = useRef<HTMLDivElement>(null)
  const cartoes = useRef<HTMLDivElement>(null)
  const ajustado = useRef('')
  const { itens, raiz } = useMemo(() => { const r = arvore(f); largura(r); const out: Item[] = []; posicionar(r, PAD, out); return { itens: out, raiz: r } }, [f])

  useLayoutEffect(() => {
    const el = cartoes.current; if (!el) return
    const novo: Record<string, number> = {}
    el.querySelectorAll<HTMLElement>('[data-k]').forEach(c => { novo[c.dataset.k!] = c.offsetHeight })
    setAlt(a => { const ks = Object.keys(novo); return ks.length === Object.keys(a).length && ks.every(k => a[k] === novo[k]) ? a : novo })
  }, [itens])

  const linhaH: number[] = []
  for (const it of itens) linhaH[it.depth] = Math.max(linhaH[it.depth] ?? 0, alt[it.key] ?? 90)
  const linhaTop: number[] = []
  let y = PAD
  linhaH.forEach((h, d) => { linhaTop[d] = y; y += h + VG })
  const topo = (it: Item) => linhaTop[it.depth]
  const W = raiz.w + PAD * 2, H = y - VG + PAD + 40

  useEffect(() => {
    const c = caixa.current; if (!c || ajustado.current === f.id) return
    ajustado.current = f.id
    setZoom(Math.max(0.35, Math.min((c.clientWidth - 20) / W, (c.clientHeight - 70) / H, 1)))
  }, [f.id, W, H])

  const andando = modo !== 'editar' && caminho.length > 1
  const naAresta = (pid: string, k: string) => modo !== 'editar' && caminho.some(p => p.id === pid && p.ans === k)
  const tracos: ReactNode[] = [], pilulas: ReactNode[] = []
  for (const it of itens) {
    if (!it.kids.length || !it.n) continue
    const pb = topo(it) + (alt[it.key] ?? 90), id = it.n.id
    if (it.kids.length === 2) {
      const kt = Math.min(...it.kids.map(k => topo(k.it))), mid = pb + Math.min(26, (kt - pb) / 2)
      const algum = it.kids.some(k => naAresta(id, k.key))
      tracos.push(<path key={id + 'r'} className={`lnk${algum ? ' on' : andando ? ' dim' : ''}`} d={`M${it.cx},${pb} V${mid}`} />)
      for (const k of it.kids) {
        const on = naAresta(id, k.key), dim = andando && !on, c = k.it.cx, t = topo(k.it) - 3
        tracos.push(<path key={id + k.key} className={`lnk ${k.key}${on ? ' on' : ''}${dim ? ' dim' : ''}`} d={`M${it.cx},${mid} H${c} V${t}`} markerEnd={`url(#mfx-${on ? 'on' : k.key})`} />)
        pilulas.push(<span key={id + k.key} className={`pl ${k.key}${on ? ' on' : ''}${dim ? ' dim' : ''}`} style={{ left: c, top: (mid + t) / 2 + 4 }}>{k.key === 'sim' ? 'SIM' : 'NÃO'}</span>)
      }
    } else {
      const k = it.kids[0], on = naAresta(id, 'prox'), dim = andando && !on, t = topo(k.it) - 3, c = k.it.cx
      const d = Math.abs(c - it.cx) < 1 ? `M${it.cx},${pb} V${t}` : `M${it.cx},${pb} V${pb + (t - pb) / 2} H${c} V${t}`
      tracos.push(<path key={id + 'p'} className={`lnk${on ? ' on' : ''}${dim ? ' dim' : ''}`} d={d} markerEnd={`url(#mfx-${on ? 'on' : 'g'})`} />)
    }
  }
  const cor = { g: '#B6C0D2', sim: '#1F9D6B', nao: '#D64545', on: '#D1AE6E' }
  return (
    <section className="stage">
      <div className="cs" ref={caixa}>
        <div className="ci" style={{ width: W * zoom, height: H * zoom }}>
          <div className="cz" style={{ width: W, height: H, transform: `scale(${zoom})` }}>
            <svg width={W} height={H}>
              <defs>{(Object.keys(cor) as (keyof typeof cor)[]).map(k => <marker key={k} id={`mfx-${k}`} viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1.5L9 5L1 8.5z" fill={cor[k]} /></marker>)}</defs>
              {tracos}
            </svg>
            <div ref={cartoes}>
              {itens.map(it => { const w = it.n ? NW : PW; return (
                <div key={it.key} data-k={it.key} style={{ position: 'absolute', left: Math.round(it.cx - w / 2), top: topo(it), width: w }}>
                  <Cartao it={it} w={w} modo={modo} caminho={caminho} sel={sel} onClick={onClick} onAdd={onAdd} />
                </div>) })}
            </div>
            {pilulas}
          </div>
        </div>
      </div>
      <div className="zoom">
        <button onClick={() => setZoom(z => Math.max(0.3, +(z - 0.1).toFixed(2)))} aria-label="Diminuir">−</button>
        <button onClick={() => setZoom(1)} aria-label="Tamanho real">{Math.round(zoom * 100)}%</button>
        <button onClick={() => setZoom(z => Math.min(2, +(z + 0.1).toFixed(2)))} aria-label="Aumentar">＋</button>
        <button onClick={() => { ajustado.current = ''; setZoom(z => z + 0.0001) }} aria-label="Ajustar à tela">⤢</button>
      </div>
      <div className="legend">{Object.values(TONS).map(t => <span key={t.label} style={{ ['--t' as string]: t.color }}><i />{t.label}</span>)}<span style={{ ['--t' as string]: '#D1AE6E' }}><i style={{ borderRadius: '50%' }} />Pergunta</span></div>
    </section>
  )
}

/* ---------- módulo ---------- */
export default function MatrizFluxosClient() {
  const [dados, setDados] = useState<Dados | null>(null)
  const [falha, setFalha] = useState('')
  const [semTabela, setSemTabela] = useState(false)
  const [view, setView] = useState<'geral' | 'fluxo'>('geral')
  const [modo, setModo] = useState<'consultar' | 'editar'>('consultar')
  const [cur, setCur] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [ovBusca, setOvBusca] = useState('')
  const [listaOff, setListaOff] = useState(false)
  const [fechadas, setFechadas] = useState<Set<string>>(new Set())
  const [caminhos, setCaminhos] = useState<Record<string, Etapa[]>>({})
  const [sel, setSel] = useState<string | null>(null)
  const [salvo, setSalvo] = useState<'ok' | 'sujo' | 'salvando' | 'erro'>('ok')
  const [modal, setModal] = useState<Modal | null>(null)
  const [aviso, setAviso] = useState('')
  const [hc, setHc] = useState({ fid: '', p: 0, f: 0 })

  const hist = useRef<{ fid: string | null; passado: Snap[]; futuro: Snap[] }>({ fid: null, passado: [], futuro: [] })
  const sujos = useRef<Set<string>>(new Set())
  const ultimoEdit = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const dadosRef = useRef<Dados | null>(null)
  useEffect(() => { dadosRef.current = dados })

  const msg = useCallback((t: string) => { setAviso(t); window.setTimeout(() => setAviso(a => (a === t ? '' : a)), 3500) }, [])

  const carregar = useCallback(async () => {
    const r = await api('GET')
    if (!r.ok) {
      setFalha(r.erro ?? 'Não foi possível carregar.')
      setSemTabela(/Rode sql\/matriz-fluxos/.test(r.erro ?? ''))
      return
    }
    setFalha(''); setSemTabela(false)
    // não atropela o que está sendo digitado e ainda não foi salvo
    setDados(r.data as Dados)
  }, [])

  const salvarPendentes = useCallback(async () => {
    const d = dadosRef.current
    if (!d || !sujos.current.size) return
    setSalvo('salvando')
    const ids = [...sujos.current]; sujos.current.clear()
    let erro = ''
    for (const id of ids) {
      const f = d.fluxos.find(x => x.id === id); if (!f) continue
      const r = await api('PATCH', { entidade: 'fluxo', id, titulo: f.titulo || 'Fluxo sem título', descricao: f.descricao, documentos_aplicaveis: f.documentos_aplicaveis, raiz: f.raiz })
      if (!r.ok) { erro = r.erro ?? 'erro'; sujos.current.add(id) }
    }
    if (erro) { setSalvo('erro'); msg('Não consegui salvar: ' + erro) } else setSalvo(sujos.current.size ? 'sujo' : 'ok')
  }, [msg])

  useEffect(() => {
    const ini = window.setTimeout(() => void carregar(), 0)
    let t: number | undefined
    const rec = () => { window.clearTimeout(t); t = window.setTimeout(() => { if (!sujos.current.size && !timer.current) void carregar() }, 500) }
    const sb = createClient()
    const canal = sb.channel(`matriz-fluxos-rt-${Math.random().toString(36).slice(2)}`)
    for (const tb of ['fluxo_areas', 'fluxo_grupos', 'fluxos', 'fluxo_passos']) canal.on('postgres_changes', { event: '*', schema: 'public', table: tb }, rec)
    canal.subscribe()
    const vis = () => { if (document.visibilityState === 'visible') rec() }
    document.addEventListener('visibilitychange', vis)
    const antes = (e: BeforeUnloadEvent) => { if (sujos.current.size) { e.preventDefault(); void salvarPendentes() } }
    window.addEventListener('beforeunload', antes)
    return () => { window.clearTimeout(ini); window.clearTimeout(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('beforeunload', antes); void sb.removeChannel(canal) }
  }, [carregar, salvarPendentes])

  const areaDe = (f: Fluxo) => dados?.areas.find(a => a.id === f.area_id)
  const grupoDe = (f: Fluxo) => (f.grupo_id ? dados?.grupos.find(g => g.id === f.grupo_id) ?? null : null)
  const F = dados?.fluxos.find(f => f.id === cur) ?? null
  const podeEditar = !!dados?.podeEditar
  const ed = modo === 'editar' && podeEditar

  /* edição de um fluxo: histórico + salvamento incremental */
  const editar = useCallback((fn: (f: Fluxo) => void, semHist = false) => {
    const atual = dadosRef.current?.fluxos.find(x => x.id === cur)
    if (!atual) return
    if (!semHist) {
      const h = hist.current
      if (h.fid !== cur) { h.fid = cur; h.passado = []; h.futuro = [] }
      // digitação seguida vira um só passo de desfazer
      const agora = Date.now(), junta = agora - ultimoEdit.current < 900 && h.passado.length > 0
      ultimoEdit.current = agora
      if (!junta) {
        h.passado.push({ titulo: atual.titulo, descricao: atual.descricao, docs: atual.documentos_aplicaveis, raiz: clone(atual.raiz) })
        if (h.passado.length > 80) h.passado.shift()
      }
      h.futuro = []
    }
    setDados(d => {
      if (!d) return d
      const i = d.fluxos.findIndex(x => x.id === cur); if (i < 0) return d
      const f = clone(d.fluxos[i]); fn(f)
      const fl = d.fluxos.slice(); fl[i] = f
      return { ...d, fluxos: fl }
    })
    sujos.current.add(cur!)
    setSalvo('sujo'); setHc({ fid: cur!, p: hist.current.passado.length, f: hist.current.futuro.length })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { timer.current = undefined; void salvarPendentes() }, 700)
  }, [cur, salvarPendentes])

  const snapDe = (f: Fluxo): Snap => ({ titulo: f.titulo, descricao: f.descricao, docs: f.documentos_aplicaveis, raiz: clone(f.raiz) })
  const desfazer = () => {
    const h = hist.current, f = F; if (!f || h.fid !== f.id || !h.passado.length) return
    const s = h.passado.pop()!; h.futuro.push(snapDe(f))
    editar(x => { x.titulo = s.titulo; x.descricao = s.descricao; x.documentos_aplicaveis = s.docs; x.raiz = s.raiz }, true)
  }
  const refazer = () => {
    const h = hist.current, f = F; if (!f || h.fid !== f.id || !h.futuro.length) return
    const s = h.futuro.pop()!; h.passado.push(snapDe(f))
    editar(x => { x.titulo = s.titulo; x.descricao = s.descricao; x.documentos_aplicaveis = s.docs; x.raiz = s.raiz }, true)
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!ed || !(e.ctrlKey || e.metaKey)) return
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return // desfazer do próprio campo
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); desfazer() }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); refazer() }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })

  /* estrutura (áreas, grupos, fluxos) */
  const chamar = async (method: string, body?: unknown, qs = '') => {
    const r = await api(method, body, qs)
    if (!r.ok) { msg(r.erro ?? 'Erro'); return null }
    await carregar(); return r.data
  }
  const abrir = (id: string, m: 'consultar' | 'editar' = 'consultar') => { setCur(id); setView('fluxo'); setModo(m); setSel(null); hist.current = { fid: id, passado: [], futuro: [] } }
  const irModo = (m: 'consultar' | 'editar') => { if (m === 'editar' && !podeEditar) return; void salvarPendentes(); setModo(m); setSel(null) }
  const excluir = (titulo: string, corpo: string, qs: string) => setModal({ t: 'confirm', titulo, corpo, ok: 'Excluir', fn: async () => { await chamar('DELETE', undefined, qs); if (qs.includes('entidade=fluxo') && qs.includes(cur ?? '#')) setCur(null); msg('Excluído') } })

  /* passos */
  const adicionar = (pid: string, key: string, tipo: 'pergunta' | 'acao') => {
    const n = novoNo(tipo); setSel(n.id)
    editar(f => {
      if (pid === 'root') { f.raiz = n; return }
      const pai = achar(f.raiz, pid); if (pai) pai[key as Ramo] = n
    })
  }
  const trocarTipo = (id: string, tipo: 'pergunta' | 'acao') => {
    const f = F; const n = f && achar(f.raiz, id); if (!n || n.tipo === tipo) return
    const aplicar = () => editar(x => {
      const m = achar(x.raiz, id); if (!m) return
      if (tipo === 'acao') { m.prox = m.sim; m.sim = null; m.nao = null; m.tipo = 'acao' }
      else { m.sim = m.prox; m.prox = null; m.nao = null; m.tipo = 'pergunta'; m.tom = 'neutro' }
    })
    if (n.tipo === 'pergunta' && n.nao) setModal({ t: 'confirm', titulo: 'Transformar em ação?', corpo: 'O ramo NÃO e tudo o que estiver abaixo dele será descartado. Dá para desfazer (Ctrl+Z).', ok: 'Transformar', fn: aplicar })
    else aplicar()
  }
  const removerNo = (id: string) => {
    const f = F; const n = f && achar(f.raiz, id); if (!n) return
    const aplicar = () => editar(x => {
      if (x.raiz?.id === id) { x.raiz = null; return }
      percorrer(x.raiz, m => { for (const [k, c] of filhos(m)) if (c?.id === id) m[k] = null })
    })
    if (contarNos(n) > 1) setModal({ t: 'confirm', titulo: 'Excluir passo?', corpo: `Este passo e os ${contarNos(n) - 1} abaixo dele serão removidos. Dá para desfazer (Ctrl+Z).`, ok: 'Excluir', fn: aplicar })
    else aplicar()
  }
  const alterarNo = (id: string, p: Partial<Pick<No, 'texto' | 'detalhe' | 'tom'>>) => editar(x => { const m = achar(x.raiz, id); if (m) Object.assign(m, p) })

  const cliqueCartao = (id: string) => {
    if (!F) return
    if (ed) { setSel(id); document.getElementById('mfx-n-' + id)?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return }
    const c = caminhoAte(F.raiz, id); if (c) setCaminhos(m => ({ ...m, [F.id]: c }))
  }

  /* ---------- telas ---------- */
  if (falha && !dados) {
    return <div className="mfx" style={{ display: 'block' }}><div className="ban"><b>{semTabela ? 'Falta criar as tabelas' : 'Não foi possível carregar'}</b><p>{falha}</p><button className="btn-pri" onClick={() => void carregar()}>Tentar de novo</button></div></div>
  }
  if (!dados) return <div className="mfx" style={{ display: 'block' }}><div className="ban">Carregando…</div></div>

  const q = norm(busca)
  const casa = (f: Fluxo) => !q || textoDoFluxo(f, areaDe(f), grupoDe(f)).includes(q)
  const nomeCompleto = (f: Fluxo) => `${areaDe(f)?.nome ?? ''}${grupoDe(f) ? ' › ' + grupoDe(f)!.nome : ''}`

  const itemFluxo = (f: Fluxo) => {
    const n = contarNos(f.raiz), ap = f.documentos_aplicaveis
    return (
      <div className="fiw" key={f.id}>
        <button className={`fi${f.id === cur && view === 'fluxo' ? ' on' : ''}`} onClick={() => abrir(f.id, ed ? 'editar' : 'consultar')}>
          <b>{f.titulo}</b>
          <small>{ap.length ? ap.slice(0, 2).join(' · ') + (ap.length > 2 ? ` +${ap.length - 2}` : '') : 'Todos os documentos'}</small>
          <span className="n">{plural(n, 'passo', 'passos')}</span>
        </button>
        {ed && <button className="fdel" title="Excluir este fluxo" onClick={() => excluir(`Excluir o fluxo “${f.titulo}”?`, 'Os passos dele também serão excluídos.', `?entidade=fluxo&id=${f.id}`)}>🗑</button>}
      </div>
    )
  }

  const lista = dados.areas.map(a => ({ a, fl: dados.fluxos.filter(f => f.area_id === a.id && casa(f)) })).filter(x => !q || x.fl.length).map(({ a, fl }) => {
    const aberta = !!q || !fechadas.has(a.id)
    const grupos = dados.grupos.filter(g => g.area_id === a.id && (!q || fl.some(f => f.grupo_id === g.id)))
    const soltos = fl.filter(f => !f.grupo_id)
    const alterna = (id: string) => setFechadas(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
    return (
      <section key={a.id} className={aberta ? 'open' : ''}>
        <div className="mh">
          <button className="mtog" onClick={() => alterna(a.id)}><span className="cv">›</span><b>{a.nome}</b><span className="cnt">{dados.fluxos.filter(f => f.area_id === a.id).length}</span></button>
          {podeEditar && <><button className="mbt" title="Novo fluxo nesta área" onClick={() => setModal({ t: 'fluxo', areaId: a.id })}>＋</button>
            <button className="mbt" title="Novo grupo nesta área" onClick={() => setModal({ t: 'grupo', areaId: a.id })}>📁</button>
            <button className="mbt" title="Renomear, mover ou excluir esta área" onClick={() => setModal({ t: 'area', area: a })}>⋯</button></>}
        </div>
        {aberta && (
          <div className="mfl">
            {soltos.map(itemFluxo)}
            {grupos.map(g => {
              const ab = !!q || !fechadas.has(g.id), fg = fl.filter(f => f.grupo_id === g.id)
              return (
                <div key={g.id} className={ab ? 'open' : ''}>
                  <div className="mh sm">
                    <button className="mtog" onClick={() => alterna(g.id)}><span className="cv">›</span><b>{g.nome}</b><span className="cnt">{dados.fluxos.filter(f => f.grupo_id === g.id).length}</span></button>
                    {podeEditar && <><button className="mbt" title="Novo fluxo neste grupo" onClick={() => setModal({ t: 'fluxo', areaId: a.id, grupoId: g.id })}>＋</button>
                      <button className="mbt" title="Renomear, mover ou excluir este grupo" onClick={() => setModal({ t: 'grupo', grupo: g })}>⋯</button></>}
                  </div>
                  {ab && <div className="sfl">{fg.length ? fg.map(itemFluxo) : <div className="empty sm">Nenhum fluxo neste grupo ainda.</div>}</div>}
                </div>
              )
            })}
            {!soltos.length && !grupos.length && <div className="empty sm">Nenhum fluxo nesta área ainda.</div>}
          </div>
        )}
      </section>
    )
  })

  const caminho = F ? (caminhos[F.id] ?? (F.raiz ? [{ id: F.raiz.id }] : [])) : []
  const tituloTopo = view === 'geral' ? 'Visão geral' : F ? F.titulo : 'Nenhum fluxo aberto'
  const kicker = view === 'geral'
    ? `Matriz de decisões · ${plural(dados.areas.length, 'área', 'áreas')} · ${plural(dados.grupos.length, 'grupo', 'grupos')} · ${plural(dados.fluxos.length, 'fluxo', 'fluxos')}`
    : F ? nomeCompleto(F) : 'Matriz de decisões · GT3'
  const podeDesf = ed && !!F && hc.fid === F.id && hc.p > 0
  const podeRef = ed && !!F && hc.fid === F.id && hc.f > 0

  return (
    <div className="mfx">
      <aside className={`lst${view === 'geral' || listaOff ? ' off' : ''}`}>
        <div className="lh"><small>Na dúvida, procure aqui</small><h2>Matriz de decisões</h2>
          <label className="srch">🔍<input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Situação ou documento (ex.: ASO)…" autoComplete="off" /></label></div>
        <div className="lb">{lista.length ? lista : <div className="empty">{dados.fluxos.length ? 'Nenhum fluxo encontrado.' : 'Nenhum fluxo cadastrado ainda.'}</div>}</div>
        {podeEditar && <div className="lf">
          <button className="addbtn l1" onClick={() => setModal({ t: 'area' })}>＋ Nova área</button>
          <button className="addbtn l2" onClick={() => setModal({ t: 'grupo' })}>📁 Novo grupo</button>
          <button className="addbtn l3" onClick={() => setModal({ t: 'fluxo' })}>＋ Novo fluxo</button>
        </div>}
      </aside>

      <div className="mn">
        <header className="tp">
          <div className="seg">
            <button className={view === 'geral' ? 'on' : ''} onClick={() => { void salvarPendentes(); setView('geral') }}>Visão geral</button>
            <button className={view === 'fluxo' ? 'on' : ''} onClick={() => { setView('fluxo'); if (!cur && dados.fluxos[0]) abrir(dados.fluxos[0].id) }}>Fluxograma</button>
          </div>
          <div className="tt"><small>{kicker}</small><b>{tituloTopo}</b></div>
          {view === 'fluxo' && <button className="tbtn" onClick={() => setListaOff(v => !v)}>{listaOff ? 'Mostrar lista' : 'Ocultar lista'}</button>}
          {podeEditar && view === 'fluxo' && <div className="seg">
            <button className={modo === 'consultar' ? 'on' : ''} onClick={() => irModo('consultar')}>👁 Consultar</button>
            <button className={modo === 'editar' ? 'on' : ''} onClick={() => irModo('editar')}>✎ Editar</button>
          </div>}
          {podeEditar && view === 'geral' && <div className="seg"><button className={modo === 'consultar' ? 'on' : ''} onClick={() => irModo('consultar')}>👁 Consultar</button><button className={modo === 'editar' ? 'on' : ''} onClick={() => irModo('editar')}>✎ Editar</button></div>}
          {ed && view === 'fluxo' && <><button className="tbtn" disabled={!podeDesf} onClick={desfazer} title="Desfazer (Ctrl+Z)">↶</button><button className="tbtn" disabled={!podeRef} onClick={refazer} title="Refazer (Ctrl+Y)">↷</button></>}
          {ed && <span className={`status${salvo === 'sujo' || salvo === 'salvando' ? ' dirty' : salvo === 'erro' ? ' err' : ''}`}><i />{salvo === 'ok' ? 'Salvo' : salvo === 'erro' ? 'Erro ao salvar' : 'Salvando…'}</span>}
          <button className="tbtn" onClick={() => window.print()} title="Imprimir ou salvar em PDF (paisagem)">🖨 Imprimir</button>
        </header>

        {view === 'geral' ? (
          <Geral dados={dados} ed={ed} podeEditar={podeEditar} busca={ovBusca} setBusca={setOvBusca}
            abrir={id => abrir(id)} setModal={setModal} excluir={excluir}
            importar={async () => { const r = await api('POST', {}, '/importar'); msg(r.ok ? 'Dados iniciais importados' : r.erro ?? 'Erro'); await carregar() }} />
        ) : !F ? (
          <div className="bd"><div className="ban"><b>Nenhum fluxo aberto.</b><p>Escolha um na lista{podeEditar ? ' ou cadastre um novo' : ''}.</p>{podeEditar && <button className="btn-pri" onClick={() => setModal({ t: 'fluxo' })}>＋ Novo fluxo</button>}</div></div>
        ) : ed ? (
          <div className="bd ed">
            <Editor f={F} sel={sel} setSel={setSel} editar={editar} adicionar={adicionar} trocarTipo={trocarTipo} removerNo={removerNo} alterarNo={alterarNo}
              onTitulo={t => editar(f => { f.titulo = t })} />
            <Fluxograma f={F} modo="editar" caminho={[]} sel={sel} onClick={cliqueCartao} onAdd={adicionar} />
          </div>
        ) : (
          <div className="bd co">
            <Fluxograma f={F} modo="consultar" caminho={caminho} sel={null} onClick={cliqueCartao} onAdd={adicionar} />
            <Guia f={F} caminho={caminho} setCaminho={c => setCaminhos(m => ({ ...m, [F.id]: c }))} />
          </div>
        )}
      </div>

      <datalist id="mfx-docs">{CATALOGO_DOCS.map(([c, n, t], i) => <option key={`${i}-${c}-${t}`} value={`${c} – ${n}`} />)}</datalist>
      {aviso && <div className="toast">{aviso}<button onClick={() => setAviso('')}>OK</button></div>}
      {modal && <Modais modal={modal} dados={dados} fechar={() => setModal(null)} setModal={setModal} excluir={excluir} chamar={chamar} abrir={abrir} aviso={msg} cur={cur} limparCur={() => setCur(null)} />}
    </div>
  )
}

/* ---------- consulta: uma pergunta por vez ---------- */
function Guia({ f, caminho, setCaminho }: { f: Fluxo; caminho: Etapa[]; setCaminho: (c: Etapa[]) => void }) {
  if (!f.raiz) return <aside className="gd"><div className="gq"><div className="tx">Este fluxo ainda não tem passos.</div></div></aside>
  const atual = achar(f.raiz, caminho[caminho.length - 1]?.id ?? f.raiz.id)
  const anteriores = caminho.slice(0, -1).map(e => ({ e, n: achar(f.raiz, e.id) })).filter((x): x is { e: Etapa; n: No } => !!x.n)
  const responder = (r: Ramo) => {
    if (!atual) return
    const prox = atual[r]; if (!prox) return
    setCaminho([...caminho.slice(0, -1), { id: atual.id, ans: r }, { id: prox.id }])
  }
  const t = atual ? TONS[atual.tom] : TONS.neutro
  return (
    <aside className="gd">
      {f.descricao && <div className="desc">{f.descricao}</div>}
      {f.documentos_aplicaveis.length > 0 && <div className="desc"><b>Vale para:</b> {f.documentos_aplicaveis.join(' · ')}</div>}
      <h3>Passo atual</h3>
      {atual && (
        <div className={`gq ${atual.tipo === 'acao' ? 'a' : ''}`} style={{ ['--t' as string]: t.color }}>
          <div className="k">{atual.tipo === 'pergunta' ? 'Pergunta' : t.label}</div>
          <div className="tx">{atual.texto || '(passo sem texto — a definir)'}</div>
          {atual.detalhe && <div className="dt">{atual.detalhe}</div>}
          {atual.tipo === 'pergunta' && (
            <div className="yn">
              <button className="s" disabled={!atual.sim} onClick={() => responder('sim')}>SIM</button>
              <button className="n" disabled={!atual.nao} onClick={() => responder('nao')}>NÃO</button>
            </div>
          )}
          {atual.tipo === 'pergunta' && (!atual.sim || !atual.nao) && <p className="desc">Um dos caminhos ainda está a definir.</p>}
          {atual.tipo === 'acao' && atual.prox && <div className="yn" style={{ gridTemplateColumns: '1fr' }}><button className="s" style={{ background: 'var(--primary)' }} onClick={() => setCaminho([...caminho.slice(0, -1), { id: atual.id, ans: 'prox' }, { id: atual.prox!.id }])}>Continuar →</button></div>}
        </div>
      )}
      {atual && atual.tipo === 'acao' && !atual.prox && <div className="fim">FIM do caminho</div>}
      {anteriores.length > 0 && <>
        <h3>Suas respostas</h3>
        <div className="hs">{anteriores.map(({ e, n }, i) => (
          <button key={n.id} onClick={() => setCaminho(caminho.slice(0, i + 1).map((x, j) => (j === i ? { id: x.id } : x)))}>
            <span className={`r ${e.ans === 'sim' ? 'sim' : e.ans === 'nao' ? 'nao' : 'pr'}`}>{e.ans === 'sim' ? 'SIM' : e.ans === 'nao' ? 'NÃO' : 'PASSO'}</span>{n.texto || '(sem texto)'}
          </button>))}</div>
      </>}
      <button className="btn-sec" onClick={() => setCaminho([{ id: f.raiz!.id }])}>↺ Recomeçar</button>
    </aside>
  )
}

/* ---------- edição: lista de passos ---------- */
function Editor({ f, sel, setSel, editar, adicionar, trocarTipo, removerNo, alterarNo, onTitulo }: {
  f: Fluxo; sel: string | null; setSel: (id: string) => void; editar: (fn: (f: Fluxo) => void) => void
  adicionar: (pid: string, key: string, tipo: 'pergunta' | 'acao') => void; trocarTipo: (id: string, t: 'pergunta' | 'acao') => void
  removerNo: (id: string) => void; alterarNo: (id: string, p: Partial<Pick<No, 'texto' | 'detalhe' | 'tom'>>) => void; onTitulo: (t: string) => void
}) {
  const [doc, setDoc] = useState('')
  const addDoc = () => { const v = doc.trim(); if (!v) return; if (!f.documentos_aplicaveis.includes(v)) editar(x => { x.documentos_aplicaveis = [...x.documentos_aplicaveis, v] }); setDoc('') }
  const bloco = (n: No | null, pid: string, key: string, rotulo: string, cor: string): ReactNode => (
    <div className="br" style={{ ['--c' as string]: cor }}>
      <div className="bl">{rotulo}</div>
      {n ? no(n) : <div className="adds" style={{ justifyContent: 'flex-start' }}><button className="mini" onClick={() => adicionar(pid, key, 'pergunta')}>＋ Pergunta</button><button className="mini" onClick={() => adicionar(pid, key, 'acao')}>＋ Ação</button></div>}
    </div>
  )
  const no = (n: No): ReactNode => (
    <div key={n.id} id={'mfx-n-' + n.id}>
      <div className={`nd ${n.tipo === 'pergunta' ? 'q' : ''}${sel === n.id ? ' sel' : ''}`} onClick={() => setSel(n.id)}>
        <div className="nh">
          <span className="tag">{n.tipo === 'pergunta' ? 'Pergunta' : 'Ação'}</span>
          <div className="seg"><button className={n.tipo === 'pergunta' ? 'on' : ''} onClick={() => trocarTipo(n.id, 'pergunta')}>Pergunta</button><button className={n.tipo === 'acao' ? 'on' : ''} onClick={() => trocarTipo(n.id, 'acao')}>Ação</button></div>
          <button className="fdel" title="Excluir este passo" onClick={() => removerNo(n.id)}>🗑</button>
        </div>
        {n.tipo === 'acao' && <select className="inp" value={n.tom} onChange={e => alterarNo(n.id, { tom: e.target.value as Tom })}>{(Object.keys(TONS) as Tom[]).map(k => <option key={k} value={k}>{TONS[k].label}</option>)}</select>}
        <textarea className="inp" rows={2} value={n.texto} placeholder={n.tipo === 'pergunta' ? 'Pergunta (ex.: É cabível prazo?)' : 'O que fazer'} onChange={e => alterarNo(n.id, { texto: e.target.value })} />
        <textarea className="inp" rows={2} value={n.detalhe} placeholder="Orientação de como proceder (opcional)" onChange={e => alterarNo(n.id, { detalhe: e.target.value })} />
      </div>
      {n.tipo === 'pergunta'
        ? <>{bloco(n.sim, n.id, 'sim', 'SE SIM', '#1F9D6B')}{bloco(n.nao, n.id, 'nao', 'SE NÃO', '#D64545')}</>
        : bloco(n.prox, n.id, 'prox', 'DEPOIS', '#B6C0D2')}
    </div>
  )
  return (
    <section className="edp">
      <label className="fld"><span>Situação (título do fluxo)</span><input className="inp big" value={f.titulo} onChange={e => onTitulo(e.target.value)} /></label>
      <label className="fld"><span>Quando usar</span><textarea className="inp" rows={2} value={f.descricao} onChange={e => editar(x => { x.descricao = e.target.value })} /></label>
      <div className="fld"><span>Documentos aplicáveis (vazio = todos)</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="inp" list="mfx-docs" value={doc} placeholder="Busque no catálogo ou digite “código – nome”" onChange={e => setDoc(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addDoc() } }} />
          <button className="btn-sec" onClick={addDoc}>Incluir</button>
        </div>
        <div className="chips">{f.documentos_aplicaveis.map(d => <span key={d} className="chip">{d}<button aria-label="Remover" onClick={() => editar(x => { x.documentos_aplicaveis = x.documentos_aplicaveis.filter(y => y !== d) })}>✕</button></span>)}</div>
      </div>
      <h3 style={{ margin: 0, fontSize: 12, letterSpacing: '.8px', textTransform: 'uppercase', color: 'var(--muted)' }}>Passos</h3>
      {f.raiz ? no(f.raiz) : <div className="adds" style={{ justifyContent: 'flex-start' }}><button className="mini" onClick={() => adicionar('root', 'root', 'pergunta')}>＋ Pergunta</button><button className="mini" onClick={() => adicionar('root', 'root', 'acao')}>＋ Ação</button></div>}
    </section>
  )
}

/* ---------- visão geral (organograma com consulta inline) ---------- */
function Passeio({ f, caminho, setCaminho, abrirFluxograma }: { f: Fluxo; caminho: Etapa[]; setCaminho: (c: Etapa[]) => void; abrirFluxograma: () => void }) {
  if (!f.raiz) return <div className="pas"><p className="desc">Este fluxo ainda não tem passos.</p></div>
  const atual = achar(f.raiz, caminho[caminho.length - 1]?.id ?? f.raiz.id)
  const antes = caminho.slice(0, -1).map(e => ({ e, n: achar(f.raiz, e.id) })).filter((x): x is { e: Etapa; n: No } => !!x.n)
  const t = atual ? TONS[atual.tom] : TONS.neutro
  const ir = (r: Ramo) => { if (!atual) return; const p = atual[r]; if (p) setCaminho([...caminho.slice(0, -1), { id: atual.id, ans: r }, { id: p.id }]) }
  return (
    <div className="pas">
      {f.descricao && <p className="desc">{f.descricao}</p>}
      {antes.map(({ e, n }, i) => (
        <div key={n.id} className="pst"><span className="nn">{i + 1}</span><span className="tt2">{n.texto || '(sem texto)'}</span>{e.ans && <span className={`r ${e.ans === 'sim' ? 'sim' : e.ans === 'nao' ? 'nao' : 'pr'}`}>{e.ans === 'sim' ? 'SIM' : e.ans === 'nao' ? 'NÃO' : 'OK'}</span>}</div>
      ))}
      {atual?.tipo === 'pergunta' && (
        <div className="pq"><div className="pst"><span className="nn">{antes.length + 1}</span><span className="tt2">{atual.texto || '(pergunta sem texto)'}</span></div>
          {atual.detalhe && <p className="desc">{atual.detalhe}</p>}
          <div className="yn"><button className="s" disabled={!atual.sim} onClick={() => ir('sim')}>SIM</button><button className="n" disabled={!atual.nao} onClick={() => ir('nao')}>NÃO</button></div>
          {(!atual.sim || !atual.nao) && <p className="desc">Um dos caminhos ainda está a definir.</p>}</div>
      )}
      {atual?.tipo === 'acao' && (
        <div className="res" style={{ ['--t' as string]: t.color }}>
          <div className="k">⚑ Resultado · {t.label}</div>
          <div className="tx">{atual.texto || '(passo sem texto — a definir)'}</div>
          {atual.detalhe && <div className="dt">{atual.detalhe}</div>}
          {atual.prox
            ? <button className="btn-pri" onClick={() => setCaminho([...caminho.slice(0, -1), { id: atual.id, ans: 'prox' }, { id: atual.prox!.id }])}>Continuar →</button>
            : <div className="fim">⚑ Fim do fluxo. Siga a orientação acima.</div>}
        </div>
      )}
      <div className="pact"><button className="lnkbtn" onClick={() => setCaminho([{ id: f.raiz!.id }])}>↺ Recomeçar</button><button className="lnkbtn" onClick={abrirFluxograma}>Ver fluxograma completo</button></div>
    </div>
  )
}

function Geral({ dados, ed, podeEditar, busca, setBusca, abrir, setModal, excluir, importar }: {
  dados: Dados; ed: boolean; podeEditar: boolean; busca: string; setBusca: (s: string) => void; abrir: (id: string) => void
  setModal: (m: Modal) => void; excluir: (t: string, c: string, qs: string) => void; importar: () => void
}) {
  const [abertasA, setAbertasA] = useState<Set<string>>(new Set())
  const [abertosF, setAbertosF] = useState<Set<string>>(new Set())
  const grupoFiltro = ''
  const [soPend, setSoPend] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [cam, setCam] = useState<Record<string, Etapa[]>>({})
  const q = norm(busca)
  const alterna = (set: Set<string>, id: string) => { const n = new Set(set); if (n.has(id)) n.delete(id); else n.add(id); return n }
  const casa = (f: Fluxo) => (!q || textoDoFluxo(f, dados.areas.find(a => a.id === f.area_id), dados.grupos.find(g => g.id === f.grupo_id)).includes(q)) && (!soPend || pendencias(f) > 0) && (!grupoFiltro || f.grupo_id === grupoFiltro)
  const nPend = dados.fluxos.filter(f => pendencias(f) > 0).length
  const todasAreas = new Set(dados.areas.map(a => a.id)), todosFluxos = new Set(dados.fluxos.map(f => f.id))

  const linha = (f: Fluxo) => {
    const aberto = abertosF.has(f.id) || (!!q && true), p = pendencias(f), ap = f.documentos_aplicaveis
    return (
      <div key={f.id} className={`ovfx${aberto ? ' open' : ''}`}>
        <div className="ovrow">
          <button className="ovf" onClick={() => setAbertosF(s => alterna(s, f.id))} aria-expanded={aberto}>
            <span className="cv">›</span>
            <span className="ovt"><b>{f.titulo}</b><small>{plural(contarNos(f.raiz), 'passo', 'passos')} · {ap.length ? ap.slice(0, 2).join(', ') + (ap.length > 2 ? ` +${ap.length - 2}` : '') : 'todos os docs'}{p > 0 && <em> · a definir</em>}</small></span>
          </button>
          <button className="mbt" title="Abrir o fluxograma deste fluxo" onClick={() => abrir(f.id)}>⛓</button>
          {ed && <button className="mbt dng" title="Excluir fluxo" onClick={() => excluir(`Excluir o fluxo “${f.titulo}”?`, 'Os passos dele também serão excluídos.', `?entidade=fluxo&id=${f.id}`)}>🗑</button>}
        </div>
        {aberto && <Passeio f={f} caminho={cam[f.id] ?? (f.raiz ? [{ id: f.raiz.id }] : [])} setCaminho={c => setCam(m => ({ ...m, [f.id]: c }))} abrirFluxograma={() => abrir(f.id)} />}
      </div>
    )
  }

  return (
    <div className="bd ge">
      <div className="ovtb">
        <label className="srch">🔍<input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Procurar situação, documento ou passo" /></label>
        <span style={{ flex: 1 }} />
        <button className={`tbtn${soPend ? ' on' : ''}`} onClick={() => setSoPend(v => !v)} title="Mostrar só os fluxos incompletos">⚠ {nPend} a definir</button>
        <button className="tbtn" onClick={() => { setAbertasA(todasAreas); setAbertosF(todosFluxos) }}>⤢ Abrir</button>
        <button className="tbtn" onClick={() => { setAbertasA(new Set()); setAbertosF(new Set()) }}>⤡ Recolher</button>
        <span className="tbtn zm"><button onClick={() => setZoom(z => Math.max(0.5, +(z - 0.1).toFixed(1)))} aria-label="Diminuir">−</button>{Math.round(zoom * 100)}%<button onClick={() => setZoom(z => Math.min(1.5, +(z + 0.1).toFixed(1)))} aria-label="Aumentar">＋</button></span>
        {ed && <button className="btn-pri" onClick={() => setModal({ t: 'area' })}>＋ Nova área</button>}
      </div>
      <div className="ovzoom" style={{ zoom }}>
        <div className="ovroot"><small>GT3 CONSULTORIA</small><b>Matriz de decisões</b><span>Clique em um fluxo e responda SIM ou NÃO aqui mesmo</span></div>
        <div className="ovstem" />
        {!dados.areas.length && <div className="ban"><b>A Matriz ainda está vazia.</b><p>{podeEditar ? 'Crie a primeira área ou importe os dados iniciais (só admin, uma vez).' : 'Peça à gestão para cadastrar os fluxos.'}</p>
          {podeEditar && <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}><button className="btn-pri" onClick={() => setModal({ t: 'area' })}>＋ Nova área</button><button className="btn-sec" onClick={importar}>Importar dados iniciais</button></div>}</div>}
        {dados.areas.map((a, i) => {
          const fa = dados.fluxos.filter(f => f.area_id === a.id && casa(f))
          const nGr = dados.grupos.filter(g => g.area_id === a.id).length, nFx = dados.fluxos.filter(f => f.area_id === a.id).length
          if ((q || soPend || grupoFiltro) && !fa.length) return null
          const aberta = abertasA.has(a.id) || !!q || soPend
          const gr = dados.grupos.filter(g => g.area_id === a.id && (!grupoFiltro || g.id === grupoFiltro))
          const soltos = fa.filter(f => !f.grupo_id)
          return (
            <section key={a.id} className="ovarea" style={{ ['--ac' as string]: CORES[i % CORES.length] }}>
              <div className="ovbar">
                <button className="ovbtn" onClick={() => setAbertasA(s => alterna(s, a.id))} aria-expanded={aberta}><span className={`cv${aberta ? ' o' : ''}`}>›</span><span><b>{a.nome.toUpperCase()}</b><small>{plural(nGr, 'grupo', 'grupos')} · {plural(nFx, 'fluxo', 'fluxos')}</small></span></button>
                {ed && <><button className="mbt w" title="Novo grupo" onClick={() => setModal({ t: 'grupo', areaId: a.id })}>📁</button><button className="mbt w" title="Novo fluxo" onClick={() => setModal({ t: 'fluxo', areaId: a.id })}>＋</button><button className="mbt w" title="Renomear ou mover" onClick={() => setModal({ t: 'area', area: a })}>⋯</button><button className="mbt w" title="Excluir área" onClick={() => setModal({ t: 'delArea', area: a })}>🗑</button></>}
              </div>
              {aberta && (
                <div className="ovgrid">
                  {soltos.length > 0 && <div className="ovg"><h4>Sem grupo<span className="cnt">{soltos.length}</span></h4>{soltos.map(linha)}</div>}
                  {gr.map(g => {
                    const fg = fa.filter(f => f.grupo_id === g.id)
                    if ((q || soPend) && !fg.length) return null
                    return (
                      <div key={g.id} className="ovg">
                        <h4>📁 {g.nome}<span className="cnt">{dados.fluxos.filter(f => f.grupo_id === g.id).length}</span>
                          {ed && <><button className="mbt" title="Novo fluxo no grupo" onClick={() => setModal({ t: 'fluxo', areaId: a.id, grupoId: g.id })}>＋</button><button className="mbt" title="Renomear ou mover" onClick={() => setModal({ t: 'grupo', grupo: g })}>⋯</button><button className="mbt dng" title="Excluir grupo" onClick={() => excluir(`Excluir o grupo “${g.nome}”?`, 'Os fluxos dele não serão apagados: ficam soltos na área.', `?entidade=grupo&id=${g.id}`)}>🗑</button></>}</h4>
                        {fg.length ? fg.map(linha) : <div className="empty sm">Nenhum fluxo.</div>}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}

/* ---------- janelas (modais) ---------- */
function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) { return <label className="fld"><span>{rotulo}</span>{children}</label> }

function Modais({ modal, dados, fechar, chamar, abrir, aviso, cur, limparCur, setModal, excluir }: {
  modal: Modal; dados: Dados; fechar: () => void; setModal: (m: Modal) => void; excluir: (t: string, c: string, qs: string) => void; chamar: (m: string, b?: unknown, qs?: string) => Promise<unknown>
  abrir: (id: string, m?: 'consultar' | 'editar') => void; aviso: (t: string) => void; cur: string | null; limparCur: () => void
}) {
  const area = modal.t === 'area' ? modal.area : undefined
  const grupo = modal.t === 'grupo' ? modal.grupo : undefined
  const [nome, setNome] = useState(area?.nome ?? grupo?.nome ?? '')
  const [areaId, setAreaId] = useState((modal.t === 'grupo' ? (grupo?.area_id ?? modal.areaId) : modal.t === 'fluxo' ? modal.areaId : undefined) ?? dados.areas[0]?.id ?? '')
  const [grupoId, setGrupoId] = useState((modal.t === 'fluxo' ? modal.grupoId : null) ?? '')
  const [destino, setDestino] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const ok = nome.trim().length > 0
  // aberto pelo "+" de uma área ou grupo: o destino já está definido, não pergunta de novo
  const contextoFixo = (modal.t === 'fluxo' || (modal.t === 'grupo' && !modal.grupo)) && !!modal.areaId

  const seletorArea = <Campo rotulo="Em qual área?"><select className="inp" value={areaId} onChange={e => { setAreaId(e.target.value); setGrupoId('') }}>{dados.areas.map(a => <option key={a.id} value={a.id}>{a.nome}</option>)}</select></Campo>
  const Cancelar = <button key="c" className="btn-sec" onClick={fechar}>Cancelar</button>

  if (modal.t === 'confirm') {
    return <Janela titulo={modal.titulo} onClose={fechar} acoes={<>{Cancelar}<button className="btn-dng" onClick={() => { modal.fn(); fechar() }}>{modal.ok}</button></>}><p>{modal.corpo}</p></Janela>
  }
  if (modal.t === 'delArea') {
    const a = modal.area, n = dados.fluxos.filter(f => f.area_id === a.id).length, outras = dados.areas.filter(x => x.id !== a.id)
    const semDestino = n > 0 && !destino
    return (
      <Janela titulo={`Excluir a área “${a.nome}”?`} onClose={fechar} acoes={<>{Cancelar}<button className="btn-dng" disabled={ocupado || semDestino || (n > 0 && !outras.length)} onClick={async () => {
        setOcupado(true); await chamar('DELETE', undefined, `?entidade=area&id=${a.id}${n ? `&destino=${destino}` : ''}`)
        if (cur && dados.fluxos.find(f => f.id === cur)?.area_id === a.id && !n) limparCur(); aviso('Área excluída'); fechar()
      }}>{n ? 'Mover e excluir' : 'Excluir'}</button></>}>
        {n ? <><p>Ela tem <b>{plural(n, 'fluxo', 'fluxos')}</b>. Nada será apagado: eles vão para outra área e os grupos desta área deixam de existir.</p>
          <Campo rotulo="Mover os fluxos para"><select className="inp" value={destino} onChange={e => setDestino(e.target.value)}><option value="">Escolha…</option>{outras.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}</select></Campo>
          {!outras.length && <div className="merr">Crie outra área antes de excluir esta.</div>}</>
          : <p>Ela está vazia.</p>}
      </Janela>
    )
  }

  const titulo = modal.t === 'area' ? (area ? 'Editar área' : 'Nova área') : modal.t === 'grupo' ? (grupo ? 'Editar grupo' : 'Novo grupo') : 'Novo fluxo'
  const salvar = async () => {
    if (!ok || ocupado) return
    setOcupado(true)
    const nm = nome.trim()
    if (modal.t === 'area') { await chamar(area ? 'PATCH' : 'POST', area ? { entidade: 'area', id: area.id, nome: nm } : { entidade: 'area', nome: nm }) }
    else if (modal.t === 'grupo') { await chamar(grupo ? 'PATCH' : 'POST', grupo ? { entidade: 'grupo', id: grupo.id, nome: nm, ...(areaId !== grupo.area_id ? { area_id: areaId } : {}) } : { entidade: 'grupo', nome: nm, area_id: areaId }) }
    else {
      const r = await chamar('POST', { entidade: 'fluxo', titulo: nm, area_id: areaId, grupo_id: grupoId || null }) as { id?: string } | null
      if (r?.id) abrir(r.id, 'editar')
    }
    fechar()
  }
  const mover = async (dir: 'up' | 'down') => { await chamar('PATCH', { entidade: modal.t === 'area' ? 'area' : 'grupo', id: (area ?? grupo)!.id, mover: dir }) }
  const gruposDaArea = dados.grupos.filter(g => g.area_id === areaId)
  return (
    <Janela titulo={titulo} onClose={fechar} acoes={<>
      {area && <button className="btn-dng" style={{ marginRight: "auto" }} onClick={() => setModal({ t: "delArea", area })}>Excluir área</button>}
      {Cancelar}<button className="btn-pri" disabled={!ok || ocupado} onClick={() => void salvar()}>{area || grupo ? 'Salvar' : 'Criar'}</button></>}>
      <Campo rotulo={modal.t === 'fluxo' ? 'Situação (título do fluxo)' : modal.t === 'grupo' ? 'Nome do grupo' : 'Nome da área'}>
        <input className="inp big" autoFocus value={nome} onChange={e => setNome(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void salvar() }} placeholder={modal.t === 'fluxo' ? 'Ex.: Empresa não tem o documento' : modal.t === 'grupo' ? 'Ex.: Documentos de origem do contratante' : 'Ex.: Documentos'} /></Campo>
      {contextoFixo
        ? <p className="ctx">Será criado em: <b>{dados.areas.find(x => x.id === areaId)?.nome}{grupoId ? ' › ' + dados.grupos.find(g => g.id === grupoId)?.nome : ''}</b></p>
        : <>
          {(modal.t === 'fluxo' || (modal.t === 'grupo' && !grupo && dados.areas.length > 1) || (grupo && dados.areas.length > 1)) && seletorArea}
          {modal.t === 'fluxo' && <Campo rotulo="Grupo (opcional)"><select className="inp" value={grupoId} onChange={e => setGrupoId(e.target.value)}><option value="">Solto na área</option>{gruposDaArea.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}</select></Campo>}
        </>}
      {(area || grupo) && <div className="chips"><button className="mini" onClick={() => void mover('up')}>↑ Subir</button><button className="mini" onClick={() => void mover('down')}>↓ Descer</button>
        {grupo && <button className="mini" onClick={() => excluir(`Excluir o grupo “${grupo.nome}”?`, "Os fluxos dele não serão apagados: ficam soltos na área.", `?entidade=grupo&id=${grupo.id}`)}>🗑 Excluir grupo</button>}</div>}
    </Janela>
  )
}

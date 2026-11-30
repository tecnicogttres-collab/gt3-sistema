'use client'

// Visão unificada dos testes de perfil (Eneagrama, quatro animais e MBTI) de todos os PDIs.
// Só gestão (gestor/admin). Os dados vêm da própria lista de PDIs (estáticos + banco):
// nada novo é buscado. Clicar numa barra de distribuição filtra a tabela.

import { useMemo, useState } from 'react'
import Link from 'next/link'

export type TesteLinha = {
  id: string
  nome: string
  funcao: string
  arquivado: boolean
  eneagrama: { tipo: string; pontuacao: string }[]
  animais: { animal: string; emoji: string; percentual?: number }[]
  mbti: string | null
}

const COR_ANIMAL: Record<string, string> = { Lobo: '#2A4F96', Tubarão: '#D9730D', Gato: '#0F9F8F', Águia: '#9B5DE5' }
const EMOJI_ANIMAL: Record<string, string> = { Lobo: '🐺', Tubarão: '🦈', Gato: '🐱', Águia: '🦅' }
const ANIMAIS = ['Lobo', 'Tubarão', 'Gato', 'Águia']
const ENEA_NOMES: Record<number, string> = {
  1: 'Reformador', 2: 'Ajudante', 3: 'Realizador', 4: 'Individualista', 5: 'Observador',
  6: 'Lealista', 7: 'Entusiasta', 8: 'Confrontador', 9: 'Pacifista',
}
const MBTI_EIXOS: [string, string, string, string][] = [
  ['E', 'Extroversão', 'I', 'Introversão'],
  ['S', 'Sensação', 'N', 'Intuição'],
  ['T', 'Pensamento', 'F', 'Sentimento'],
  ['J', 'Julgamento', 'P', 'Percepção'],
]

const TX = '#1E293B', MU = '#6B7A99', LINE = '#E2E8F0', NAVY = '#1E3A6E', BLUE = '#2A4F96', GOLD = '#D1AE6E'

// Grade clássica dos 16 tipos; cor pelo temperamento (Keirsey)
const MBTI_GRADE = [
  ['ISTJ', 'ISFJ', 'INFJ', 'INTJ'],
  ['ISTP', 'ISFP', 'INFP', 'INTP'],
  ['ESTP', 'ESFP', 'ENFP', 'ENTP'],
  ['ESTJ', 'ESFJ', 'ENFJ', 'ENTJ'],
]
const TEMPERAMENTOS: Record<string, { nome: string; cor: string; bg: string }> = {
  SJ: { nome: 'Guardiões', cor: '#2A4F96', bg: '#EEF3FC' },
  SP: { nome: 'Artesãos', cor: '#C2620A', bg: '#FDF3E8' },
  NF: { nome: 'Idealistas', cor: '#0F8F80', bg: '#E9F7F5' },
  NT: { nome: 'Racionais', cor: '#7C4BC9', bg: '#F3EEFC' },
}
function temperamento(t: string): string {
  return t[1] === 'N' ? `N${t[2]}` : `S${t[3]}`
}
const letrasIguais = (a: string, b: string) => [0, 1, 2, 3].filter(i => a[i] === b[i]).length

type Foco = { tipo: 'animal'; animal: string } | { tipo: 'enea'; n: number } | { tipo: 'mbti'; mbti: string }

function numTipo(tipo: string): number | null {
  const m = tipo.match(/(\d)/)
  return m ? Number(m[1]) : null
}
function pts(p: string): number | null {
  const n = parseInt(p, 10)
  return Number.isFinite(n) ? n : null
}
function animaisOrdenados(l: TesteLinha) {
  return [...l.animais].sort((a, b) => (b.percentual ?? 0) - (a.percentual ?? 0))
}
function dominante(l: TesteLinha): string | null {
  return animaisOrdenados(l)[0]?.animal ?? null
}

type Ordem = 'nome' | 'eneagrama' | 'animal' | 'mbti'
type Filtros = {
  busca: string
  enea: number | null
  animal: string | null
  letras: Record<number, string | null>
  arquivados: boolean
  soCompletos: boolean
}
const FILTROS_INIT: Filtros = { busca: '', enea: null, animal: null, letras: { 0: null, 1: null, 2: null, 3: null }, arquivados: false, soCompletos: false }

function Kpi({ rotulo, valor, sub }: { rotulo: string; valor: string | number; sub?: string }) {
  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, padding: '14px 16px' }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: MU, textTransform: 'uppercase', letterSpacing: '.06em' }}>{rotulo}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: TX, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{valor}</div>
      {sub && <div style={{ fontSize: 12, color: MU, marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

function Painel({ titulo, acao, children }: { titulo: string; acao?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: TX }}>{titulo}</div>
        {acao}
      </div>
      {children}
    </div>
  )
}

function Chip({ ativo, onClick, children }: { ativo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      style={{
        fontSize: 12, padding: '4px 10px', borderRadius: 20, cursor: 'pointer', fontFamily: 'inherit',
        border: `1px solid ${ativo ? BLUE : LINE}`, background: ativo ? BLUE : '#fff', color: ativo ? '#fff' : '#475569', fontWeight: ativo ? 600 : 500,
      }}>
      {children}
    </button>
  )
}

/** Linha do ranking do painel de foco. */
function LinhaRanking({ pos, l, valor, max, rotulo, cor, selo, apagado }: {
  pos: number | null; l: TesteLinha; valor: number; max: number; rotulo: string; cor: string; selo?: React.ReactNode; apagado?: boolean
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '26px minmax(150px, 1.2fr) 2fr 70px', gap: 10, alignItems: 'center', padding: '6px 4px', borderBottom: '1px solid #F1F5F9', opacity: apagado ? 0.5 : 1 }}>
      <span style={{ fontSize: 12, fontWeight: 700, color: pos && pos <= 3 ? cor : MU, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{pos ? `${pos}º` : '—'}</span>
      <span style={{ minWidth: 0 }}>
        <Link href={`/pdi/${l.id}`} style={{ fontSize: 13, fontWeight: 600, color: TX, textDecoration: 'none' }}>{l.nome}</Link>
        {selo}
        <span style={{ display: 'block', fontSize: 11, color: MU, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.funcao || '—'}</span>
      </span>
      <span style={{ height: 10, background: '#F1F5F9', borderRadius: 5, overflow: 'hidden' }}>
        <span style={{ display: 'block', height: '100%', width: max ? `${(valor / max) * 100}%` : 0, background: cor, borderRadius: 5, transition: 'width .35s' }} />
      </span>
      <span style={{ fontSize: 13, fontWeight: 700, color: TX, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{rotulo}</span>
    </div>
  )
}

function Selo({ children, cor }: { children: React.ReactNode; cor: string }) {
  return <span style={{ fontSize: 10, fontWeight: 700, color: cor, border: `1px solid ${cor}55`, background: `${cor}12`, borderRadius: 10, padding: '1px 7px', marginLeft: 6, verticalAlign: 1 }}>{children}</span>
}

function MiniStat({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div style={{ minWidth: 90 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: MU, textTransform: 'uppercase', letterSpacing: '.05em' }}>{rotulo}</div>
      <div style={{ fontSize: 18, fontWeight: 800, color: TX, fontVariantNumeric: 'tabular-nums' }}>{valor}</div>
    </div>
  )
}

/** Painel aberto ao clicar numa figurinha/tipo: todo mundo ranqueado naquele traço. */
function PainelFoco({ foco, linhas, onFechar }: { foco: Foco; linhas: TesteLinha[]; onFechar: () => void }) {
  let titulo: React.ReactNode, cor: string, corpo: React.ReactNode, stats: React.ReactNode

  if (foco.tipo === 'animal') {
    const a = foco.animal
    cor = COR_ANIMAL[a]
    const com = linhas
      .map(l => ({ l, v: l.animais.find(x => x.animal === a)?.percentual }))
      .filter((x): x is { l: TesteLinha; v: number } => x.v != null)
      .sort((x, y) => y.v - x.v || x.l.nome.localeCompare(y.l.nome, 'pt-BR'))
    const sem = linhas.filter(l => !l.animais.length)
    const vals = com.map(x => x.v)
    const dom = com.filter(x => dominante(x.l) === a).length
    titulo = <><span style={{ fontSize: 22 }}>{EMOJI_ANIMAL[a]}</span> {a} — percentual de cada pessoa</>
    stats = vals.length ? <>
      <MiniStat rotulo="Média" valor={`${Math.round(vals.reduce((s, v) => s + v, 0) / vals.length)}%`} />
      <MiniStat rotulo="Maior" valor={`${Math.max(...vals)}%`} />
      <MiniStat rotulo="Menor" valor={`${Math.min(...vals)}%`} />
      <MiniStat rotulo="Dominante em" valor={`${dom} de ${com.length}`} />
    </> : null
    corpo = <>
      {com.map((x, i) => (
        <LinhaRanking key={x.l.id} pos={i + 1} l={x.l} valor={x.v} max={100} rotulo={`${x.v}%`} cor={cor}
          selo={dominante(x.l) === a ? <Selo cor={cor}>dominante</Selo> : undefined} />
      ))}
      {sem.length > 0 && <div style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 8 }}>Sem o teste dos animais: {sem.map(l => l.nome).join(', ')}</div>}
    </>
  } else if (foco.tipo === 'enea') {
    const n = foco.n
    cor = BLUE
    const com: { l: TesteLinha; pos: number; p: number }[] = []
    const fora: TesteLinha[] = []
    for (const l of linhas) {
      if (!l.eneagrama.length) continue
      const i = l.eneagrama.findIndex(e => numTipo(e.tipo) === n)
      if (i < 0) fora.push(l)
      else com.push({ l, pos: i + 1, p: pts(l.eneagrama[i].pontuacao) ?? 0 })
    }
    com.sort((x, y) => y.p - x.p || x.pos - y.pos || x.l.nome.localeCompare(y.l.nome, 'pt-BR'))
    const sem = linhas.filter(l => !l.eneagrama.length)
    const vals = com.map(x => x.p)
    titulo = <><span style={{ display: 'inline-flex', width: 28, height: 28, borderRadius: '50%', background: NAVY, color: GOLD, alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 14 }}>{n}</span> Tipo {n} · {ENEA_NOMES[n]} — pontuação de cada pessoa</>
    stats = <>
      <MiniStat rotulo="Dominante em" valor={String(com.filter(x => x.pos === 1).length)} />
      <MiniStat rotulo="No top 3 de" valor={`${com.length} de ${com.length + fora.length}`} />
      {vals.length > 0 && <MiniStat rotulo="Média" valor={`${(vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1)}/25`} />}
      {vals.length > 0 && <MiniStat rotulo="Maior" valor={`${Math.max(...vals)}/25`} />}
    </>
    corpo = <>
      {com.map((x, i) => (
        <LinhaRanking key={x.l.id} pos={i + 1} l={x.l} valor={x.p} max={25} rotulo={`${x.p}/25`} cor={cor}
          selo={<Selo cor={x.pos === 1 ? BLUE : MU}>{x.pos}º no perfil</Selo>} />
      ))}
      {fora.map(l => (
        <LinhaRanking key={l.id} pos={null} l={l} valor={0} max={25} rotulo="fora do top 3" cor={cor} apagado
          selo={<Selo cor={MU}>T{numTipo(l.eneagrama[0].tipo)} dominante</Selo>} />
      ))}
      {sem.length > 0 && <div style={{ fontSize: 11.5, color: '#94A3B8', marginTop: 8 }}>Sem Eneagrama: {sem.map(l => l.nome).join(', ')}</div>}
    </>
  } else {
    const t = foco.mbti
    const temp = TEMPERAMENTOS[temperamento(t)]
    cor = temp.cor
    const comMbti = linhas.filter(l => l.mbti)
    const iguais = comMbti.filter(l => l.mbti === t)
    const parecidos = comMbti.filter(l => l.mbti !== t && letrasIguais(l.mbti!, t) === 3)
    titulo = <><span style={{ fontSize: 13, fontWeight: 800, padding: '3px 10px', borderRadius: 20, background: temp.cor, color: '#fff', letterSpacing: '.08em' }}>{t}</span> {temp.nome}</>
    stats = <>
      <MiniStat rotulo="Deste tipo" valor={`${iguais.length} de ${comMbti.length}`} />
      <MiniStat rotulo="Parecidos (3 letras)" valor={String(parecidos.length)} />
      <MiniStat rotulo={temp.nome} valor={String(comMbti.filter(l => temperamento(l.mbti!) === temperamento(t)).length)} />
    </>
    const pessoa = (l: TesteLinha, destaque: boolean) => (
      <Link key={l.id} href={`/pdi/${l.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 12px', borderRadius: 10, textDecoration: 'none', border: `1px solid ${destaque ? temp.cor : LINE}`, background: destaque ? temp.bg : '#fff', minWidth: 160 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: TX }}>{l.nome}</span>
        <span style={{ fontSize: 11, color: MU }}>{l.funcao || '—'}{!destaque && <> · <b style={{ letterSpacing: '.06em', color: TEMPERAMENTOS[temperamento(l.mbti!)].cor }}>{l.mbti}</b></>}</span>
      </Link>
    )
    corpo = <>
      {iguais.length
        ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{iguais.map(l => pessoa(l, true))}</div>
        : <div style={{ fontSize: 12.5, color: '#94A3B8', fontStyle: 'italic' }}>Ninguém com este tipo.</div>}
      {parecidos.length > 0 && <>
        <div style={{ fontSize: 11, fontWeight: 700, color: MU, textTransform: 'uppercase', letterSpacing: '.05em', margin: '14px 0 6px' }}>Parecidos — diferem em uma letra</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{parecidos.map(l => pessoa(l, false))}</div>
      </>}
    </>
  }

  return (
    <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderTop: `3px solid ${cor}`, borderRadius: 12, padding: '14px 18px', marginBottom: 14, animation: 'gt3-foco-in .25s ease-out' }}>
      <style>{`@keyframes gt3-foco-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }`}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: TX, display: 'flex', alignItems: 'center', gap: 8 }}>{titulo}</div>
        <button type="button" onClick={onFechar} title="Fechar"
          style={{ marginLeft: 'auto', width: 28, height: 28, borderRadius: 8, border: `1px solid ${LINE}`, background: '#fff', color: MU, cursor: 'pointer', fontSize: 14 }}>✕</button>
      </div>
      {stats && <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', padding: '10px 12px', background: '#F8FAFC', borderRadius: 10, marginBottom: 12 }}>{stats}</div>}
      {corpo}
    </div>
  )
}

function exportarCsv(linhas: TesteLinha[]) {
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`
  const cab = ['Nome', 'Função', 'Status', 'Eneagrama 1º', 'Pontos 1º', 'Eneagrama 2º', 'Pontos 2º', 'Eneagrama 3º', 'Pontos 3º',
    ...ANIMAIS.map(a => `${a} %`), 'Animal dominante', 'MBTI']
  const corpo = linhas.map(l => {
    const e = [0, 1, 2].flatMap(i => [l.eneagrama[i]?.tipo ?? '', l.eneagrama[i]?.pontuacao ?? ''])
    const an = ANIMAIS.map(a => { const x = l.animais.find(y => y.animal === a); return x?.percentual != null ? String(x.percentual) : '' })
    return [l.nome, l.funcao, l.arquivado ? 'Arquivado' : 'Ativo', ...e, ...an, dominante(l) ?? '', l.mbti ?? ''].map(esc).join(';')
  })
  const blob = new Blob(['﻿' + [cab.map(esc).join(';'), ...corpo].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `pdi-testes-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function PdiTestesView({ linhas }: { linhas: TesteLinha[] }) {
  const [f, setF] = useState<Filtros>(FILTROS_INIT)
  const [eneaModo, setEneaModo] = useState<'dominante' | 'top3'>('dominante')
  const [ordem, setOrdem] = useState<Ordem>('nome')
  const [foco, setFoco] = useState<Foco | null>(null)
  const alternarFoco = (novo: Foco) => setFoco(atual => JSON.stringify(atual) === JSON.stringify(novo) ? null : novo)

  // Base = respeita só "arquivados" e "só completos"; os demais filtros são aplicados por cima.
  const base = useMemo(() => linhas.filter(l =>
    (f.arquivados || !l.arquivado) &&
    (!f.soCompletos || (l.eneagrama.length > 0 && l.animais.length > 0 && !!l.mbti))
  ), [linhas, f.arquivados, f.soCompletos])

  // O ranking do painel de foco mostra todo mundo da base (só a busca por nome restringe)
  const baseFoco = useMemo(() => {
    const q = f.busca.trim().toLowerCase()
    return q ? base.filter(l => `${l.nome} ${l.funcao}`.toLowerCase().includes(q)) : base
  }, [base, f.busca])

  const eneaTipos = (l: TesteLinha) =>
    (eneaModo === 'dominante' ? l.eneagrama.slice(0, 1) : l.eneagrama.slice(0, 3)).map(e => numTipo(e.tipo)).filter((n): n is number => n !== null)

  const filtradas = useMemo(() => {
    const q = f.busca.trim().toLowerCase()
    const r = base.filter(l => {
      if (q && !`${l.nome} ${l.funcao}`.toLowerCase().includes(q)) return false
      if (f.enea !== null && !eneaTipos(l).includes(f.enea)) return false
      if (f.animal && dominante(l) !== f.animal) return false
      for (let i = 0; i < 4; i++) {
        const letra = f.letras[i]
        if (letra && l.mbti?.[i] !== letra) return false
      }
      return true
    })
    const cmpNome = (a: TesteLinha, b: TesteLinha) => a.nome.localeCompare(b.nome, 'pt-BR')
    const semFim = (v: string | number | null) => v === null ? '￿' : String(v)
    return r.sort((a, b) => {
      if (ordem === 'eneagrama') return semFim(numTipo(a.eneagrama[0]?.tipo ?? '')).localeCompare(semFim(numTipo(b.eneagrama[0]?.tipo ?? ''))) || cmpNome(a, b)
      if (ordem === 'animal') {
        const idx = (l: TesteLinha) => { const i = ANIMAIS.indexOf(dominante(l) ?? ''); return i < 0 ? 99 : i }
        return idx(a) - idx(b) || cmpNome(a, b)
      }
      if (ordem === 'mbti') return semFim(a.mbti).localeCompare(semFim(b.mbti)) || cmpNome(a, b)
      return cmpNome(a, b)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, f, ordem, eneaModo])

  // Estatísticas sobre o recorte filtrado
  const st = useMemo(() => {
    const comEnea = filtradas.filter(l => l.eneagrama.length)
    const comAnimais = filtradas.filter(l => l.animais.length)
    const comMbti = filtradas.filter(l => l.mbti)
    const enea: Record<number, number> = {}
    for (let t = 1; t <= 9; t++) enea[t] = 0
    for (const l of comEnea) for (const t of eneaTipos(l)) enea[t] = (enea[t] ?? 0) + 1
    const animalDom: Record<string, number> = Object.fromEntries(ANIMAIS.map(a => [a, 0]))
    const animalMedia: Record<string, number> = {}
    for (const a of ANIMAIS) {
      const vals = comAnimais.map(l => l.animais.find(x => x.animal === a)?.percentual).filter((v): v is number => v != null)
      animalMedia[a] = vals.length ? Math.round(vals.reduce((s, v) => s + v, 0) / vals.length) : 0
    }
    for (const l of comAnimais) { const d = dominante(l); if (d) animalDom[d] = (animalDom[d] ?? 0) + 1 }
    const mbtiTipos: Record<string, number> = {}
    for (const l of comMbti) mbtiTipos[l.mbti!] = (mbtiTipos[l.mbti!] ?? 0) + 1
    const eixos = MBTI_EIXOS.map((_, i) => {
      const a = comMbti.filter(l => l.mbti![i] === MBTI_EIXOS[i][0]).length
      return { a, b: comMbti.length - a }
    })
    const completos = filtradas.filter(l => l.eneagrama.length && l.animais.length && l.mbti).length
    const eneaTop = Object.entries(enea).sort((a, b) => b[1] - a[1])[0]
    const animalTop = Object.entries(animalDom).sort((a, b) => b[1] - a[1])[0]
    const mbtiTop = Object.entries(mbtiTipos).sort((a, b) => b[1] - a[1])[0]
    return { comEnea: comEnea.length, comAnimais: comAnimais.length, comMbti: comMbti.length, enea, animalDom, animalMedia, mbtiTipos, eixos, completos, eneaTop, animalTop, mbtiTop }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtradas, eneaModo])

  const temFiltro = !!(f.busca || f.enea !== null || f.animal || Object.values(f.letras).some(Boolean))
  const total = filtradas.length

  const thStyle: React.CSSProperties = { padding: '9px 12px', textAlign: 'left', color: MU, fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: '.08em', whiteSpace: 'nowrap', borderBottom: `2px solid ${LINE}`, background: '#F8FAFC' }
  const thOrd = (o: Ordem, rotulo: string) => (
    <th style={{ ...thStyle, cursor: 'pointer', color: ordem === o ? BLUE : MU }} onClick={() => setOrdem(o)} title="Ordenar">
      {rotulo}{ordem === o ? ' ▾' : ''}
    </th>
  )

  return (
    <div style={{ marginBottom: 28 }}>
      {/* Filtros */}
      <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, padding: '12px 16px', marginBottom: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <input value={f.busca} onChange={e => setF({ ...f, busca: e.target.value })} placeholder="Buscar nome ou função…"
          style={{ padding: '7px 11px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 13, minWidth: 200, fontFamily: 'inherit', outline: 'none' }} />
        <select value={f.enea ?? ''} onChange={e => setF({ ...f, enea: e.target.value ? Number(e.target.value) : null })}
          style={{ padding: '7px 10px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 13, fontFamily: 'inherit', background: '#fff' }}>
          <option value="">Eneagrama: todos</option>
          {Object.entries(ENEA_NOMES).map(([n, nome]) => <option key={n} value={n}>Tipo {n} · {nome}</option>)}
        </select>
        <select value={f.animal ?? ''} onChange={e => setF({ ...f, animal: e.target.value || null })}
          style={{ padding: '7px 10px', border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 13, fontFamily: 'inherit', background: '#fff' }}>
          <option value="">Animal dominante: todos</option>
          {ANIMAIS.map(a => <option key={a} value={a}>{EMOJI_ANIMAL[a]} {a}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: MU, marginRight: 2 }}>MBTI</span>
          {MBTI_EIXOS.map(([a, la, b, lb], i) => (
            <span key={i} style={{ display: 'inline-flex', border: `1px solid ${LINE}`, borderRadius: 8, overflow: 'hidden' }}>
              {[[a, la], [b, lb]].map(([letra, nome]) => {
                const on = f.letras[i] === letra
                return (
                  <button key={letra} type="button" title={nome}
                    onClick={() => setF({ ...f, letras: { ...f.letras, [i]: on ? null : letra } })}
                    style={{ width: 26, padding: '5px 0', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', background: on ? NAVY : '#fff', color: on ? GOLD : '#475569' }}>
                    {letra}
                  </button>
                )
              })}
            </span>
          ))}
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: '#475569', cursor: 'pointer' }}>
          <input type="checkbox" checked={f.soCompletos} onChange={e => setF({ ...f, soCompletos: e.target.checked })} /> Só com os 3 testes
        </label>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, color: '#475569', cursor: 'pointer' }}>
          <input type="checkbox" checked={f.arquivados} onChange={e => setF({ ...f, arquivados: e.target.checked })} /> Incluir arquivados
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          {temFiltro && <button type="button" onClick={() => setF({ ...FILTROS_INIT, arquivados: f.arquivados, soCompletos: f.soCompletos })}
            style={{ fontSize: 12.5, padding: '6px 12px', border: `1px solid ${LINE}`, borderRadius: 8, background: '#fff', color: '#475569', cursor: 'pointer' }}>✕ Limpar filtros</button>}
          <button type="button" onClick={() => exportarCsv(filtradas)} disabled={!total}
            style={{ fontSize: 12.5, padding: '6px 12px', border: `1px solid ${BLUE}`, borderRadius: 8, background: '#fff', color: BLUE, fontWeight: 600, cursor: total ? 'pointer' : 'not-allowed', opacity: total ? 1 : 0.5 }}>⬇ CSV</button>
        </div>
      </div>

      {/* KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, marginBottom: 14 }}>
        <Kpi rotulo="Colaboradores" valor={total} sub={`${st.completos} com os 3 testes`} />
        <Kpi rotulo="Eneagrama" valor={`${st.comEnea}/${total}`}
          sub={st.eneaTop && st.eneaTop[1] ? `Mais comum: Tipo ${st.eneaTop[0]} · ${ENEA_NOMES[Number(st.eneaTop[0])]}` : 'Sem dados'} />
        <Kpi rotulo="Quatro animais" valor={`${st.comAnimais}/${total}`}
          sub={st.animalTop && st.animalTop[1] ? `Mais comum: ${EMOJI_ANIMAL[st.animalTop[0]] ?? ''} ${st.animalTop[0]}` : 'Sem dados'} />
        <Kpi rotulo="MBTI" valor={`${st.comMbti}/${total}`}
          sub={st.mbtiTop ? `Mais comum: ${st.mbtiTop[0]} (${st.mbtiTop[1]})` : 'Sem dados'} />
      </div>

      {/* Distribuições — clicar numa figurinha/tipo abre o ranking de todos naquele traço */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12, marginBottom: 14 }}>
        <Painel titulo="🐾 Quatro animais" acao={<span style={{ fontSize: 11, color: MU }}>clique para ver o % de todos</span>}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            {ANIMAIS.map(a => {
              const on = foco?.tipo === 'animal' && foco.animal === a
              return (
                <button key={a} type="button" onClick={() => alternarFoco({ tipo: 'animal', animal: a })} className="gt3-fig"
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                    border: `1.5px solid ${on ? COR_ANIMAL[a] : LINE}`, background: on ? `${COR_ANIMAL[a]}14` : '#fff',
                    boxShadow: on ? `0 4px 14px ${COR_ANIMAL[a]}33` : 'none', ['--c' as string]: COR_ANIMAL[a],
                  } as React.CSSProperties}>
                  <span className="gt3-fig-emoji" style={{ fontSize: 30, lineHeight: 1 }}>{EMOJI_ANIMAL[a]}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: TX }}>{a}</span>
                    <span style={{ display: 'block', fontSize: 11.5, color: MU }}>
                      média <b style={{ color: COR_ANIMAL[a] }}>{st.animalMedia[a]}%</b> · dom. {st.animalDom[a]}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </Painel>

        <Painel titulo="🔢 Eneagrama" acao={
          <div style={{ display: 'flex', gap: 4 }}>
            <Chip ativo={eneaModo === 'dominante'} onClick={() => setEneaModo('dominante')}>Dominante</Chip>
            <Chip ativo={eneaModo === 'top3'} onClick={() => setEneaModo('top3')}>No top 3</Chip>
          </div>
        }>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {Object.entries(ENEA_NOMES).map(([n, nome]) => {
              const t = Number(n)
              const on = foco?.tipo === 'enea' && foco.n === t
              const qtd = st.enea[t]
              return (
                <button key={n} type="button" onClick={() => alternarFoco({ tipo: 'enea', n: t })} className="gt3-fig" title={`Ver a pontuação de todos no Tipo ${n}`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
                    border: `1.5px solid ${on ? BLUE : LINE}`, background: on ? '#EEF3FC' : '#fff', ['--c' as string]: BLUE,
                  } as React.CSSProperties}>
                  <span className="gt3-fig-emoji" style={{
                    flexShrink: 0, width: 28, height: 28, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 800, background: qtd ? NAVY : '#E2E8F0', color: qtd ? GOLD : '#94A3B8',
                  }}>{n}</span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 11.5, fontWeight: 600, color: TX, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nome}</span>
                    <span style={{ display: 'block', fontSize: 11, color: qtd ? BLUE : '#CBD5E1', fontWeight: 700 }}>{qtd} {qtd === 1 ? 'pessoa' : 'pessoas'}</span>
                  </span>
                </button>
              )
            })}
          </div>
        </Painel>

        <Painel titulo="🧠 MBTI" acao={<span style={{ fontSize: 11, color: MU }}>clique num tipo</span>}>
          {!st.comMbti ? <div style={{ fontSize: 12.5, color: '#94A3B8', fontStyle: 'italic' }}>Nenhum MBTI no recorte.</div> : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4, marginBottom: 10 }}>
                {MBTI_GRADE.flat().map(t => {
                  const temp = TEMPERAMENTOS[temperamento(t)]
                  const n = st.mbtiTipos[t] ?? 0
                  const on = foco?.tipo === 'mbti' && foco.mbti === t
                  return (
                    <button key={t} type="button" onClick={() => alternarFoco({ tipo: 'mbti', mbti: t })} className="gt3-fig" title={`${t} · ${temp.nome}`}
                      style={{
                        padding: '6px 2px', borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'center',
                        border: `1.5px solid ${on ? temp.cor : n ? `${temp.cor}55` : '#EEF2F7'}`,
                        background: n ? temp.bg : '#FAFBFC', opacity: n || on ? 1 : 0.6, ['--c' as string]: temp.cor,
                        boxShadow: on ? `0 3px 10px ${temp.cor}40` : 'none',
                      } as React.CSSProperties}>
                      <span style={{ display: 'block', fontSize: 11.5, fontWeight: 800, letterSpacing: '.06em', color: n ? temp.cor : '#A0AEC0' }}>{t}</span>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 800, color: n ? TX : '#CBD5E1', fontVariantNumeric: 'tabular-nums', lineHeight: 1.2 }}>{n}</span>
                    </button>
                  )
                })}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px', marginBottom: 12 }}>
                {Object.entries(TEMPERAMENTOS).map(([k, v]) => (
                  <span key={k} style={{ fontSize: 11, color: MU, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: v.cor }} />{v.nome} ({k})
                  </span>
                ))}
              </div>
              {/* Eixos: clicar numa ponta filtra a tabela por aquela letra */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                {MBTI_EIXOS.map(([a, la, b, lb], i) => {
                  const { a: na, b: nb } = st.eixos[i]
                  const pa = Math.round((na / st.comMbti) * 100)
                  const letra = (l: string, nome: string, q: number, lado: 'a' | 'b') => {
                    const on = f.letras[i] === l
                    return (
                      <button type="button" title={`Filtrar ${nome}`} onClick={() => setF({ ...f, letras: { ...f.letras, [i]: on ? null : l } })}
                        style={{ border: 'none', background: on ? (lado === 'a' ? NAVY : GOLD) : 'transparent', color: on ? '#fff' : MU, borderRadius: 6, padding: '1px 6px', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5 }}>
                        {lado === 'a'
                          ? <><b style={{ color: on ? '#fff' : TX }}>{l}</b> {nome} · {q}</>
                          : <>{q} · {nome} <b style={{ color: on ? '#fff' : TX }}>{l}</b></>}
                      </button>
                    )
                  }
                  return (
                    <div key={i}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                        {letra(a, la, na, 'a')}{letra(b, lb, nb, 'b')}
                      </div>
                      <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: '#F1F5F9' }}>
                        <span style={{ width: `${pa}%`, background: NAVY, transition: 'width .3s' }} />
                        <span style={{ width: `${100 - pa}%`, background: GOLD, transition: 'width .3s' }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </Painel>
      </div>
      <style>{`
        .gt3-fig { transition: transform .18s cubic-bezier(.34,.8,.35,1), box-shadow .18s, border-color .18s; }
        .gt3-fig:hover { transform: translateY(-2px); border-color: var(--c) !important; }
        .gt3-fig:hover .gt3-fig-emoji { transform: scale(1.12) rotate(-6deg); }
        .gt3-fig-emoji { transition: transform .25s cubic-bezier(.3,1.5,.5,1); }
        @media (prefers-reduced-motion: reduce) { .gt3-fig, .gt3-fig-emoji { transition: none; } .gt3-fig:hover, .gt3-fig:hover .gt3-fig-emoji { transform: none; } }
      `}</style>

      {foco && <PainelFoco foco={foco} linhas={baseFoco} onFechar={() => setFoco(null)} />}

      {/* Tabela */}
      <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 900, fontSize: 12.5 }}>
            <thead>
              <tr>
                {thOrd('nome', 'Colaborador')}
                {thOrd('eneagrama', 'Eneagrama (top 3)')}
                {thOrd('animal', 'Quatro animais')}
                {thOrd('mbti', 'MBTI')}
                <th style={thStyle} />
              </tr>
            </thead>
            <tbody>
              {filtradas.map((l, li) => {
                const an = animaisOrdenados(l)
                const somaAn = an.reduce((s, a) => s + (a.percentual ?? 0), 0) || 1
                return (
                  <tr key={l.id} style={{ borderBottom: li < filtradas.length - 1 ? `1px solid #F1F5F9` : 'none', opacity: l.arquivado ? 0.65 : 1 }}>
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      <div style={{ fontWeight: 700, color: TX }}>{l.nome}{l.arquivado && <span style={{ fontSize: 10, fontWeight: 600, color: MU, marginLeft: 6 }}>arquivado</span>}</div>
                      <div style={{ fontSize: 11.5, color: MU }}>{l.funcao || '—'}</div>
                    </td>
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      {!l.eneagrama.length ? <span style={{ color: '#CBD5E1' }}>—</span> : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {l.eneagrama.slice(0, 3).map((e, i) => {
                            const t = numTipo(e.tipo), p = pts(e.pontuacao)
                            const destaque = f.enea !== null && t === f.enea
                            return (
                              <div key={i} style={{ display: 'grid', gridTemplateColumns: '18px 130px 60px 40px', gap: 6, alignItems: 'center' }}>
                                <span style={{ fontSize: 11, color: MU }}>{i + 1}º</span>
                                <span style={{ fontWeight: i === 0 ? 700 : 500, color: destaque ? BLUE : TX, whiteSpace: 'nowrap' }}>T{t ?? '?'} {t ? ENEA_NOMES[t] : e.tipo}</span>
                                <span style={{ height: 5, background: '#F1F5F9', borderRadius: 3, overflow: 'hidden' }}>
                                  <span style={{ display: 'block', height: '100%', width: p !== null ? `${(p / 25) * 100}%` : 0, background: i === 0 ? BLUE : '#9FB3D9' }} />
                                </span>
                                <span style={{ fontSize: 11, color: MU, fontVariantNumeric: 'tabular-nums' }}>{e.pontuacao || '—'}</span>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', verticalAlign: 'top', minWidth: 230 }}>
                      {!an.length ? <span style={{ color: '#CBD5E1' }}>—</span> : (
                        <>
                          <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', gap: 1, marginBottom: 5 }}>
                            {an.map(a => <span key={a.animal} title={`${a.animal} ${a.percentual ?? 0}%`} style={{ width: `${((a.percentual ?? 0) / somaAn) * 100}%`, background: COR_ANIMAL[a.animal] ?? '#94A3B8' }} />)}
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            {an.map((a, i) => (
                              <span key={a.animal} style={{ fontSize: 11.5, color: i === 0 ? TX : MU, fontWeight: i === 0 ? 700 : 500, whiteSpace: 'nowrap' }}>
                                {a.emoji || EMOJI_ANIMAL[a.animal]} {a.animal}{a.percentual != null ? ` ${a.percentual}%` : ''}
                              </span>
                            ))}
                          </div>
                        </>
                      )}
                    </td>
                    <td style={{ padding: '10px 12px', verticalAlign: 'top' }}>
                      {l.mbti
                        ? <span style={{ fontSize: 11.5, fontWeight: 800, padding: '3px 9px', borderRadius: 20, background: NAVY, color: GOLD, letterSpacing: '.08em' }}>{l.mbti}</span>
                        : <span style={{ color: '#CBD5E1' }}>—</span>}
                    </td>
                    <td style={{ padding: '10px 12px', verticalAlign: 'top', textAlign: 'right' }}>
                      <Link href={`/pdi/${l.id}`} style={{ fontSize: 12, color: BLUE, fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>Abrir PDI →</Link>
                    </td>
                  </tr>
                )
              })}
              {!filtradas.length && (
                <tr><td colSpan={5} style={{ padding: 24, textAlign: 'center', color: '#94A3B8', fontStyle: 'italic' }}>Ninguém corresponde aos filtros.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: '#94A3B8', textAlign: 'center', marginTop: 10 }}>
        Os testes são instrumentos de reflexão, não diagnóstico. Estatísticas calculadas sobre o recorte filtrado.
      </div>
    </div>
  )
}

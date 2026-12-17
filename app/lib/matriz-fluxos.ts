// Matriz de Fluxos — tipos e funções puras (usadas no cliente e no servidor).

export type Tom = 'neutro' | 'prazo' | 'liberar' | 'reprovar' | 'encaminhar'
export type Ramo = 'sim' | 'nao' | 'prox'

export type No = {
  id: string
  tipo: 'pergunta' | 'acao'
  texto: string
  detalhe: string
  tom: Tom
  sim: No | null
  nao: No | null
  prox: No | null
}

export type Area = { id: string; nome: string; ordem: number }
export type Grupo = { id: string; area_id: string; nome: string; ordem: number }
export type Fluxo = {
  id: string; area_id: string; grupo_id: string | null; titulo: string; descricao: string
  documentos_aplicaveis: string[]; ordem: number; raiz: No | null
}
export type Dados = { areas: Area[]; grupos: Grupo[]; fluxos: Fluxo[]; podeEditar: boolean }

export const TONS: Record<Tom, { label: string; color: string }> = {
  neutro: { label: 'Ação', color: '#5B6B8C' },
  prazo: { label: 'Dar prazo', color: '#C98A0B' },
  liberar: { label: 'Aprovar / liberar', color: '#1F9D6B' },
  reprovar: { label: 'Reprovar', color: '#D64545' },
  encaminhar: { label: 'Encaminhar', color: '#2A4F96' },
}

export const uuid = () => crypto.randomUUID()
export const novoNo = (tipo: 'pergunta' | 'acao'): No => ({ id: uuid(), tipo, texto: '', detalhe: '', tom: 'neutro', sim: null, nao: null, prox: null })

export const filhos = (n: No): [Ramo, No | null][] => n.tipo === 'pergunta' ? [['sim', n.sim], ['nao', n.nao]] : [['prox', n.prox]]

export function percorrer(n: No | null, fn: (n: No, pai: No | null, ramo: Ramo | null) => void, pai: No | null = null, ramo: Ramo | null = null) {
  if (!n) return
  fn(n, pai, ramo)
  for (const [r, c] of filhos(n)) percorrer(c, fn, n, r)
}
export const contarNos = (n: No | null) => { let c = 0; percorrer(n, () => c++); return c }
export const achar = (n: No | null, id: string) => { let r: No | null = null; percorrer(n, x => { if (x.id === id) r = x }); return r as No | null }

/** Passos incompletos: sem raiz, ou algum passo sem texto, ou pergunta sem um dos ramos. */
export function pendencias(f: Fluxo): number {
  if (!f.raiz) return 1
  let c = 0
  percorrer(f.raiz, n => { if (!n.texto.trim()) c++; if (n.tipo === 'pergunta' && (!n.sim || !n.nao)) c++ })
  return c
}

export const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function textoDoFluxo(f: Fluxo, area?: Area, grupo?: Grupo | null) {
  const p = [f.titulo, f.descricao, f.documentos_aplicaveis.join(' '), area?.nome, grupo?.nome]
  percorrer(f.raiz, n => { p.push(n.texto, n.detalhe) })
  return norm(p.join(' '))
}

/** Valida e normaliza uma árvore recebida (servidor não confia na UI). Ids viram uuid novos se inválidos/repetidos. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function limparArvore(raw: unknown, vistos = new Set<string>(), prof = 0): No | null {
  if (!raw || typeof raw !== 'object' || prof > 200) return null
  const r = raw as Record<string, unknown>
  const tipo = r.tipo === 'acao' ? 'acao' : 'pergunta'
  let id = typeof r.id === 'string' && UUID_RE.test(r.id) && !vistos.has(r.id.toLowerCase()) ? r.id.toLowerCase() : uuidSeguro(vistos)
  vistos.add(id)
  const tom = typeof r.tom === 'string' && r.tom in TONS ? r.tom as Tom : 'neutro'
  const n: No = { id, tipo, texto: String(r.texto ?? '').slice(0, 4000), detalhe: String(r.detalhe ?? '').slice(0, 8000), tom: tipo === 'acao' ? tom : 'neutro', sim: null, nao: null, prox: null }
  if (tipo === 'pergunta') { n.sim = limparArvore(r.sim, vistos, prof + 1); n.nao = limparArvore(r.nao, vistos, prof + 1) }
  else n.prox = limparArvore(r.prox, vistos, prof + 1)
  id = n.id
  return n
}
function uuidSeguro(vistos: Set<string>) { let x = crypto.randomUUID(); while (vistos.has(x)) x = crypto.randomUUID(); return x }

export type LinhaPasso = { id: string; parent_id: string | null; ramo: 'raiz' | Ramo; tipo: string; tom: string; texto: string; detalhe: string }

/** Árvore -> linhas de fluxo_passos (pai antes do filho). */
export function achatar(raiz: No | null): LinhaPasso[] {
  const out: LinhaPasso[] = []
  percorrer(raiz, (n, pai, ramo) => out.push({ id: n.id, parent_id: pai?.id ?? null, ramo: ramo ?? 'raiz', tipo: n.tipo, tom: n.tom, texto: n.texto, detalhe: n.detalhe }))
  return out
}

/** Linhas de fluxo_passos -> árvore. */
export function montar(linhas: LinhaPasso[]): No | null {
  const por = new Map<string, No>()
  for (const l of linhas) por.set(l.id, { id: l.id, tipo: l.tipo === 'acao' ? 'acao' : 'pergunta', texto: l.texto, detalhe: l.detalhe, tom: (l.tom in TONS ? l.tom : 'neutro') as Tom, sim: null, nao: null, prox: null })
  let raiz: No | null = null
  for (const l of linhas) {
    const n = por.get(l.id)!
    if (!l.parent_id) { raiz = n; continue }
    const pai = por.get(l.parent_id)
    if (pai && (l.ramo === 'sim' || l.ramo === 'nao' || l.ramo === 'prox')) pai[l.ramo] = n
  }
  return raiz
}

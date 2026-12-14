// Designação de Reativações — tipos e regras usados pela tela, pela API e pelo widget.

export type Area = 'empresa' | 'pessoas'
export type StatusFrente = 'pendente' | 'feito' | 'nada'
export type StatusChave = StatusFrente | 'na'

export const AREA_KEYS: Area[] = ['empresa', 'pessoas']
export const AREAS: Record<Area, { nome: string; sub: string; ic: string; curto: string }> = {
  empresa: { nome: 'Docs de empresa', sub: 'Contrato social, CNPJ, certidões…', ic: '🏢', curto: 'Empresa' },
  pessoas: { nome: 'Funcionários + PGR/PCMSO/LTCAT', sub: 'ASO, fichas, treinamentos, programas', ic: '👷', curto: 'Pessoas + PGR' },
}

export const ST: Record<StatusChave, { n: string; c: string; ic: string }> = {
  pendente: { n: 'Aguardando revisão', c: '#C53030', ic: '⏳' },
  feito: { n: 'Fez ajustes', c: '#16A34A', ic: '✔' },
  nada: { n: 'Nada a ser feito', c: '#64748B', ic: '∅' },
  na: { n: 'Não aplicável', c: '#94A3B8', ic: '🚫' },
}

export type Frente = {
  id: string
  area: Area
  responsavel_id: string | null
  nao_aplicavel: boolean
  status: StatusFrente
  finalizado_em: string | null
  finalizado_por: string | null
  obs: string | null
  ajustes: string[]
}
export type Historico = { por: string | null; acao: string; created_at: string }
export type Reativacao = {
  id: string
  empresa_id: string
  data_reativacao: string
  obs: string | null
  /** null = criada antes do campo existir. */
  alterou_atividade: boolean | null
  criado_por: string | null
  created_at: string
  frentes: Record<Area, Frente>
  historico: Historico[]
}
export const rotuloAtividade = (alterou: boolean) => (alterou ? 'Empresa alterou atividade' : 'Empresa não alterou atividade')

export type AjusteTipo = { id: string; area: Area; nome: string; ativo: boolean }
export type Pertinencia = { usuario_id: string; pode_designar: boolean; empresa: boolean; pessoas: boolean }
export type Pessoa = { id: string; nome: string; papel: string; ativo: boolean }
export type Empresa = { id: string; nome: string; contratante: string; email: string }

export type Ausencia = { usuario_id: string; inicio: string; fim: string; tipo: 'ferias' | 'folga' }

/** Data em que a disponibilidade é conferida: a da reativação, ou hoje se ela já passou. */
export const dataDeEnvio = (dataReativacao: string, hoje: string) => (dataReativacao > hoje ? dataReativacao : hoje)

export const ausenciaEm = (ausencias: Ausencia[], usuarioId: string, data: string) =>
  ausencias.find(a => a.usuario_id === usuarioId && a.inicio <= data && data <= a.fim)

/** Fila da frente: quem foi designado há mais tempo (ou nunca) vem primeiro; empate por nome.
 *  Quem está ausente não perde a vez: continua na posição e é o primeiro quando voltar. */
export function filaDaFrente(area: Area, pessoas: Pessoa[], rea: Reativacao[]): Pessoa[] {
  const ultima = new Map<string, string>()
  for (const r of rea) {
    const id = r.frentes[area].responsavel_id
    if (id && r.created_at > (ultima.get(id) ?? '')) ultima.set(id, r.created_at)
  }
  return [...pessoas].sort((a, b) => (ultima.get(a.id) ?? '').localeCompare(ultima.get(b.id) ?? '') || a.nome.localeCompare(b.nome, 'pt-BR'))
}

export const chaveStatus = (f: Frente): StatusChave => (f.nao_aplicavel ? 'na' : f.status)
export const estaAtiva = (r: Reativacao) => AREA_KEYS.some(a => r.frentes[a].status === 'pendente')
export const ehGestorAdmin = (papel: string | null | undefined) => papel === 'gestor' || papel === 'admin'

/** Comparação de nomes ignorando acentos e maiúsculas. */
export const norm = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

/** Percentual com 1 casa (pt-BR); sem denominador mostra "—". */
export const pct = (a: number, b: number) => (b ? (a / b * 100).toFixed(1).replace('.', ',') + '%' : '—')

export type Contagem = { tot: number; pendente: number; feito: number; nada: number; na: number; fin: number }

/** Só frentes finalizadas entram em `tot`/`fin`: as aguardando revisão ficam só em `pendente` (informativo).
 *  N/A entra como "nada" (no total e no denominador) quando inclNA; senão sai do cálculo. */
export function contar(frentes: Frente[], inclNA: boolean): Contagem {
  const t: Contagem = { tot: 0, pendente: 0, feito: 0, nada: 0, na: 0, fin: 0 }
  for (const f of frentes) {
    if (f.nao_aplicavel) { t.na++; if (inclNA) { t.nada++; t.tot++ } continue }
    t[f.status]++
    if (f.status !== 'pendente') t.tot++
  }
  t.fin = t.feito + t.nada
  return t
}

export const pad = (n: number) => String(n).padStart(2, '0')
/** Data local YYYY-MM-DD (não usar toISOString: vira o dia seguinte à noite). */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const fmtData = (s: string) => (s ? s.split('-').reverse().join('/') : '')
export const fmtDataHora = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// Cadastro Terceiras: etapas, progresso e cor de atraso — usado pela tela (CadastroTerceirasClient)
// e pelo Assistente GT3, para os dois sempre concordarem.

export type EtapaId = 'gt0100' | 'cc_notif' | 'pasta_rede' | 'gt0180' | 'cnpj_liberado' | 'gt8005' | 'email'
export type EtapaEstado =
  | 'pendente' | 'ok' | 'na' | 'sob_demanda' | 'mensal'
  | 'validar' | 'validado' | 'nao_liberado' | 'liberado' | 'nao_evoluiu'
export type Etapas = Partial<Record<EtapaId, EtapaEstado>>

export type GuiaEtapa = { id: EtapaId; label: string; estados: EtapaEstado[]; condicional?: boolean; reqGestor?: boolean }
export type Guia = { id: string; label: string; etapas: GuiaEtapa[] }

export const GUIAS: Guia[] = [
  {
    id: 'cadastro', label: 'Cadastro', etapas: [
      { id: 'gt0100',        label: 'GT0100',           estados: ['pendente', 'ok', 'na'] },
      { id: 'cc_notif',      label: 'CC / Notificação', estados: ['pendente', 'ok', 'na'], condicional: true },
      { id: 'pasta_rede',    label: 'Pasta Rede',       estados: ['pendente', 'ok', 'na'] },
      { id: 'gt0180',        label: 'GT0180',           estados: ['pendente', 'sob_demanda', 'mensal', 'na', 'validado'] },
      { id: 'cnpj_liberado', label: 'CNPJ Liberado',    estados: ['nao_liberado', 'liberado', 'na'] },
      { id: 'gt8005',        label: 'Cadastro GT8005',  estados: ['pendente', 'ok', 'na'] },
    ],
  },
  {
    id: 'contato', label: 'Contato inicial', etapas: [
      { id: 'email', label: 'Recebeu e-mail', estados: ['pendente', 'ok', 'na'] },
    ],
  },
]

export type EstadoInfo = { label: string; ico: string; completa: boolean; color: string; bg: string }
export const ESTADOS: Record<EtapaEstado, EstadoInfo> = {
  pendente:     { label: 'Pendente',           ico: '○',  completa: false, color: '#d97706', bg: '#fef3c7' },
  ok:           { label: 'OK',                 ico: '✓',  completa: true,  color: '#16a34a', bg: '#dcfce7' },
  na:           { label: 'Não aplica',         ico: '—',  completa: true,  color: '#6b7280', bg: '#f3f4f6' },
  sob_demanda:  { label: 'Sob demanda',        ico: '✓',  completa: true,  color: '#16a34a', bg: '#dcfce7' },
  mensal:       { label: 'Mensal',             ico: '↻',  completa: true,  color: '#2563eb', bg: '#dbeafe' },
  validar:      { label: 'Aguard. validação',  ico: '⏳', completa: false, color: '#7c3aed', bg: '#ede9fe' },
  validado:     { label: 'Validado',           ico: '✓✓', completa: true,  color: '#2563eb', bg: '#dbeafe' },
  nao_liberado: { label: 'Não liberado',       ico: '○',  completa: false, color: '#d97706', bg: '#fef3c7' },
  liberado:     { label: 'Liberado',           ico: '✓',  completa: true,  color: '#16a34a', bg: '#dcfce7' },
  nao_evoluiu:  { label: 'Não evoluiu',        ico: '✕',  completa: false, color: '#dc2626', bg: '#fee2e2' },
}

/** O mínimo de uma terceira que o cálculo precisa. */
export type TerceiraBase = { etapas: Etapas; contratante: { requer_cc: boolean } | null; sem_prazo: boolean; status: 'ativo' | 'concluido' | 'nao_evoluiu'; data: string }

export function etapasAplicaveis(t: Pick<TerceiraBase, 'contratante'>): GuiaEtapa[] {
  const requerCC = !!t.contratante?.requer_cc
  return GUIAS.flatMap(g => g.etapas.filter(e => !e.condicional || requerCC))
}

export function calcProgresso(t: Pick<TerceiraBase, 'contratante' | 'etapas'>): number {
  const etapas = etapasAplicaveis(t)
  const total = etapas.length
  const ok = etapas.filter(e => ESTADOS[t.etapas[e.id] ?? 'pendente']?.completa).length
  return total === 0 ? 0 : Math.round((ok / total) * 100)
}

/** Etapas que ainda faltam (rótulo da etapa + estado atual). */
export function etapasPendentes(t: Pick<TerceiraBase, 'contratante' | 'etapas'>): { label: string; estado: string }[] {
  return etapasAplicaveis(t).filter(e => !ESTADOS[t.etapas[e.id] ?? 'pendente']?.completa).map(e => ({ label: e.label, estado: ESTADOS[t.etapas[e.id] ?? 'pendente']?.label ?? 'Pendente' }))
}

// Cor por tempo sem avanço (dias desde o cadastro, ativa e < 100%):
//   5+ amarelo · 10+ laranja · 15+ vermelho
// Empresas marcadas como "sem controle de prazo" ficam em lilás e fora dessa regra.
export const DIAS_SEM_AVANCO = 5  // limiar para entrar na contagem (amarelo)
export const DIAS_LARANJA = 10
export const DIAS_VERMELHO = 15

export function diasDesde(dateStr: string | null, agoraMs: number = Date.now()): number {
  if (!dateStr) return 0
  const base = new Date(dateStr.slice(0, 10) + 'T00:00:00')
  if (isNaN(base.getTime())) return 0
  return Math.floor((agoraMs - base.getTime()) / 86400000)
}

export type NivelPrazo = 'normal' | 'amarelo' | 'laranja' | 'vermelho' | 'sem_prazo'

export function nivelPrazo(t: TerceiraBase, agoraMs: number = Date.now()): NivelPrazo {
  if (t.sem_prazo) return 'sem_prazo'
  if (t.status !== 'ativo' || calcProgresso(t) >= 100) return 'normal'
  const d = diasDesde(t.data, agoraMs)
  if (d >= DIAS_VERMELHO) return 'vermelho'
  if (d >= DIAS_LARANJA) return 'laranja'
  if (d >= DIAS_SEM_AVANCO) return 'amarelo'
  return 'normal'
}

// "Parada": tem cor de atraso por dias (amarelo/laranja/vermelho). Exclui as sem prazo.
export function semAvanco(t: TerceiraBase, agoraMs: number = Date.now()): boolean {
  const n = nivelPrazo(t, agoraMs)
  return n === 'amarelo' || n === 'laranja' || n === 'vermelho'
}

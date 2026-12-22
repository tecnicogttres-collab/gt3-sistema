// Uso de IA na análise (Workflow Programas). Lógica pura, usada no navegador e no servidor.

export type OrigemIa = 'claude' | 'manual' | 'nao_identificado'

/** Fica em dados.usoIa. `ciclo` identifica a análise; `rastreada` = começou (ou foi limpa)
 *  já com o registro ligado, então não ter colado significa manual. `itens` é a foto das
 *  marcações logo depois de colar. */
export type UsoIaDados = { ciclo?: string; rastreada?: boolean; coladoEm?: string; itens?: Record<string, string> }

/** Linha da tabela workflow_programas_uso_ia. */
export type UsoIaRegistro = {
  ciclo: string; analise_id: string; origem: OrigemIa
  colado_em: string | null; itens_alterados: number | null
  finalizado_por_nome: string | null; finalizado_em: string | null
  data_final: string; contratante_ids: string[]; retroativo: boolean
}

type Marcacao = { status?: string; opcoesSelecionadas?: string[] }

export const assinaturaMarcacao = (r?: Marcacao) =>
  `${r?.status || ''}|${[...(r?.opcoesSelecionadas || [])].sort().join(',')}`

/** origem null = análise anterior ao registro e sem colagem nova: o servidor decide pelo que
 *  já existe. `idsChecklist` são os itens que valem hoje (contratantes e documentos atuais). */
export function calcularUsoIa(
  uso: UsoIaDados | undefined,
  respostas: Record<string, Marcacao>,
  idsChecklist: string[],
): { origem: OrigemIa | null; itensAlterados: number | null } {
  if (uso?.coladoEm) {
    const colados = Object.entries(uso.itens || {})
    const noChecklist = new Set(idsChecklist)
    const validos = colados.filter(([id]) => noChecklist.has(id))
    // Trocou a contratante e nada do que veio do Claude sobrou: vale como manual.
    if (colados.length && !validos.length) return { origem: 'manual', itensAlterados: null }
    return { origem: 'claude', itensAlterados: validos.filter(([id, a]) => assinaturaMarcacao(respostas[id]) !== a).length }
  }
  return { origem: uso?.rastreada ? 'manual' : null, itensAlterados: null }
}

/** Para análise sem registro: só afirma "claude" se houver indício; nunca presume "manual". */
export function inferirOrigem(dados: { retornoClaude?: unknown; respostas?: Record<string, unknown> }): OrigemIa {
  const marcada = Object.values(dados.respostas || {}).some(r => !!r && typeof r === 'object' && 'claude' in r)
  return dados.retornoClaude || marcada ? 'claude' : 'nao_identificado'
}

export const ORIGEM_LABEL: Record<OrigemIa, string> = {
  claude: '🤖 Claude', manual: '✍ Manual', nao_identificado: '? Não identificado',
}

export type FiltroIa = '' | OrigemIa | 'claude_ajuste' | 'claude_sem'

export function passaFiltroIa(filtro: string, r: Pick<UsoIaRegistro, 'origem' | 'itens_alterados'>): boolean {
  if (!filtro) return true
  if (filtro === 'claude_ajuste') return r.origem === 'claude' && (r.itens_alterados ?? 0) > 0
  if (filtro === 'claude_sem') return r.origem === 'claude' && r.itens_alterados === 0
  return r.origem === filtro
}

export function resumoUsoIa(lista: Pick<UsoIaRegistro, 'origem' | 'itens_alterados'>[]) {
  const claude = lista.filter(r => r.origem === 'claude').length
  const manual = lista.filter(r => r.origem === 'manual').length
  return {
    total: lista.length, claude, manual,
    naoIdentificado: lista.length - claude - manual,
    comAjuste: lista.filter(r => passaFiltroIa('claude_ajuste', r)).length,
    percentual: claude + manual ? Math.round(claude / (claude + manual) * 100) : null,
  }
}

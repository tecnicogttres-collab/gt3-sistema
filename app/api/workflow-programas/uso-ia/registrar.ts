import { createAdminClient } from '../../../lib/supabase-admin'
import { inferirOrigem, type OrigemIa, type UsoIaDados, type UsoIaRegistro } from '../../../lib/uso-ia'

type Analise = {
  id: string; data_final: string | null
  dados: { usoIa?: UsoIaDados; contratanteIds?: string[]; retornoClaude?: { importadoEm?: string }; respostas?: Record<string, unknown> }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CAMPOS = 'ciclo, analise_id, origem, colado_em, itens_alterados, finalizado_por_nome, finalizado_em, data_final, contratante_ids, retroativo'

/** Grava uma linha por análise finalizada. Quem e quando vêm do servidor, não do navegador. */
export async function registrarUsoIa(
  admin: ReturnType<typeof createAdminClient>,
  analise: Analise,
  calculado: { origem?: OrigemIa | null; itensAlterados?: number | null } | undefined,
  userId: string,
): Promise<{ registro?: UsoIaRegistro; erro?: string }> {
  const dados = analise.dados || {}
  const ciclo = UUID.test(dados.usoIa?.ciclo ?? '') ? dados.usoIa!.ciclo! : analise.id

  const { data: anterior, error: erroLeitura } = await admin
    .from('workflow_programas_uso_ia').select(CAMPOS).eq('ciclo', ciclo).maybeSingle()
  if (erroLeitura) return { erro: erroLeitura.message }
  const antes = anterior as UsoIaRegistro | null

  // Aba antiga (sem cálculo) ou análise anterior ao registro: mantém o que já havia.
  const origem = calculado?.origem ?? antes?.origem ?? inferirOrigem(dados)
  const alterados = calculado?.origem ? calculado.itensAlterados ?? null : antes?.itens_alterados ?? null

  const { data: prof } = await admin.from('profiles').select('nome').eq('id', userId).maybeSingle()
  const { data, error } = await admin
    .from('workflow_programas_uso_ia')
    .upsert({
      ciclo,
      analise_id: analise.id,
      origem,
      colado_em: origem === 'claude' ? dados.usoIa?.coladoEm ?? antes?.colado_em ?? dados.retornoClaude?.importadoEm ?? null : null,
      itens_alterados: origem === 'claude' ? alterados : null,
      finalizado_por: userId,
      finalizado_por_nome: (prof as { nome?: string } | null)?.nome ?? null,
      finalizado_em: new Date().toISOString(),
      data_final: analise.data_final ?? new Date().toISOString().slice(0, 10),
      contratante_ids: dados.contratanteIds ?? [],
      retroativo: false,
    })
    .select(CAMPOS)
    .single()
  return error ? { erro: error.message } : { registro: data as UsoIaRegistro }
}

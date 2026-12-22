import { createAdminClient } from '../../../lib/supabase-admin'
import { getAuthUser } from '../../../lib/api-helpers'

export async function GET() {
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const admin = createAdminClient()
  const PAGE = 1000
  let all: Record<string, unknown>[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from('workflow_programas_uso_ia')
      .select('ciclo, analise_id, origem, colado_em, itens_alterados, finalizado_por_nome, finalizado_em, data_final, contratante_ids, retroativo')
      .order('ciclo')
      .range(from, from + PAGE - 1)
    if (error) return Response.json({ error: error.message }, { status: 500 })
    all = all.concat(data ?? [])
    if (!data || data.length < PAGE) break
  }
  return Response.json(all)
}

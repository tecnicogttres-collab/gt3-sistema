import { createAdminClient } from '../../../lib/supabase-admin'
import { getCaller } from '../../../lib/api-helpers'

/** Log do Assistente para a página do admin: perguntas não entendidas, respondidas por busca e recusadas. */
export async function GET() {
  const caller = await getCaller()
  if (!caller || caller.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 })

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('assistente_log')
    .select('id, user_id, pergunta, normalizada, rota, entendeu, via_busca, correcoes, created_at')
    .order('created_at', { ascending: false })
    .limit(2000)
  if (error) {
    // Tabela ainda não criada: a página explica que falta rodar o SQL.
    return Response.json({ semTabela: /assistente_log/.test(error.message) || error.code === '42P01' || error.code === 'PGRST205', error: error.message }, { status: 200 })
  }
  const ids = [...new Set((data ?? []).map(r => r.user_id as string))]
  const { data: perfis } = ids.length ? await admin.from('profiles').select('id, nome').in('id', ids) : { data: [] }
  const nomes = Object.fromEntries((perfis ?? []).map(p => [p.id as string, p.nome as string]))
  return Response.json({ itens: (data ?? []).map(r => ({ ...r, nome: nomes[r.user_id as string] ?? '—' })) })
}

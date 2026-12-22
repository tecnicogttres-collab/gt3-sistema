import { createAdminClient } from '../../../lib/supabase-admin'
import { getAuthUser } from '../../../lib/api-helpers'

// Só id, nome e se está ativo: o RLS de profiles não deixa colaborador/trainee lerem os colegas.
// Conta bloqueada = pessoa desligada: nunca entra em lista de escolha (o nome só resolve histórico).
export async function GET() {
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const admin = createAdminClient()
  const [perfis, contas] = await Promise.all([
    admin.from('profiles').select('id, nome').order('nome'),
    admin.auth.admin.listUsers({ perPage: 1000 }),
  ])
  const erro = perfis.error ?? contas.error
  if (erro) return Response.json({ error: erro.message }, { status: 500 })

  const agora = Date.now()
  const ativos = new Set(contas.data.users
    .filter(u => {
      const ate = (u as unknown as { banned_until?: string }).banned_until
      return !ate || new Date(ate).getTime() <= agora
    })
    .map(u => u.id))

  return Response.json((perfis.data ?? []).map(p => ({ id: p.id, nome: p.nome, ativo: ativos.has(p.id) })))
}

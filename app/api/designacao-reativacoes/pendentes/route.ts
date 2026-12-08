import { contexto } from '../../../lib/reativacoes-server'

/** Widget do dashboard: minhas frentes aguardando revisão. Sem tabela ainda, devolve lista vazia. */
export async function GET() {
  const c = await contexto()
  if (!c) return Response.json([], { status: 401 })

  const { data, error } = await c.admin.from('reativacoes_frentes')
    .select('area, reativacoes(id, data_reativacao, desig_empresas(nome))')
    .eq('responsavel_id', c.userId).eq('status', 'pendente')
  if (error) return Response.json([])

  type R = { id: string; data_reativacao: string; desig_empresas: { nome: string } | null }
  const itens = (data as unknown as { area: string; reativacoes: R }[])
    .map(f => ({ id: f.reativacoes.id, area: f.area, data: f.reativacoes.data_reativacao, empresa: f.reativacoes.desig_empresas?.nome ?? '—' }))
    .sort((a, b) => b.data.localeCompare(a.data) || a.empresa.localeCompare(b.empresa, 'pt-BR'))
  return Response.json(itens)
}

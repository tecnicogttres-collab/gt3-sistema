import { NextRequest } from 'next/server'
import { contexto, erro, erroBanco } from '../../../../lib/reativacoes-server'
import { norm } from '../../../../lib/reativacoes'

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await contexto()
  if (!c?.gestao) return erro('Sem permissão', 403)

  const body = await req.json()
  const patch: Record<string, unknown> = {}
  if (typeof body.ativo === 'boolean') patch.ativo = body.ativo
  if (typeof body.nome === 'string') {
    const nome = body.nome.trim().replace(/\s+/g, ' ').slice(0, 80)
    if (nome.length < 2) return erro('Escreva ao menos 2 letras.')
    const { data: eu } = await c.admin.from('reativacoes_ajuste_tipos').select('area').eq('id', id).maybeSingle()
    if (!eu) return erro('Opção não encontrada', 404)
    const { data: outros } = await c.admin.from('reativacoes_ajuste_tipos').select('nome').eq('area', eu.area).neq('id', id)
    if (outros?.some(t => norm(t.nome) === norm(nome))) return erro('Já existe uma opção com esse nome nesta frente.', 409)
    patch.nome = nome
  }
  const { error } = await c.admin.from('reativacoes_ajuste_tipos').update(patch).eq('id', id)
  if (error) return erroBanco(error)
  return Response.json({ ok: true })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await contexto()
  if (!c?.gestao) return erro('Sem permissão', 403)

  const { error } = await c.admin.from('reativacoes_ajuste_tipos').delete().eq('id', id)
  if (error?.code === '23503') return erro('Opção já usada: desative em vez de excluir.')
  if (error) return erroBanco(error)
  return new Response(null, { status: 204 })
}

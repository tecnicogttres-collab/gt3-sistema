import { NextRequest } from 'next/server'
import { contexto, erro, erroBanco } from '../../../lib/reativacoes-server'
import { AREAS, norm, type Area } from '../../../lib/reativacoes'

/** Qualquer usuário logado inclui um tipo de ajuste. Se já existir inativo, é reativado. */
export async function POST(req: NextRequest) {
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)

  const body = await req.json()
  const area = body.area as Area
  const nome = String(body.nome ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  if (!AREAS[area]) return erro('Frente inválida')
  if (nome.length < 2) return erro('Escreva ao menos 2 letras.')

  const { data: existentes, error } = await c.admin.from('reativacoes_ajuste_tipos').select('id, area, nome, ativo').eq('area', area)
  if (error) return erroBanco(error)
  const igual = existentes.find(t => norm(t.nome) === norm(nome))
  if (igual?.ativo) return erro('Essa opção já existe nesta área.', 409)

  const q = igual
    ? c.admin.from('reativacoes_ajuste_tipos').update({ ativo: true }).eq('id', igual.id)
    : c.admin.from('reativacoes_ajuste_tipos').insert({ area, nome, criado_por: c.userId })
  const { data, error: e } = await q.select('id, area, nome, ativo').single()
  if (e) return erroBanco(e)
  return Response.json(data)
}

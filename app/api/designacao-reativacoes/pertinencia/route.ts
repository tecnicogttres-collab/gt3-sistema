import { NextRequest } from 'next/server'
import { contexto, erro, erroBanco } from '../../../lib/reativacoes-server'

export async function POST(req: NextRequest) {
  const c = await contexto()
  if (!c?.gestao) return erro('Somente gestor e admin alteram a matriz', 403)

  const { usuario_id, campo, valor } = await req.json()
  if (!usuario_id || campo !== 'pode_designar') return erro('Dados inválidos')

  const { data: atual, error } = await c.admin.from('reativacoes_pertinencia')
    .select('pode_designar, empresa, pessoas').eq('usuario_id', usuario_id).maybeSingle()
  if (error) return erroBanco(error)
  const { error: e } = await c.admin.from('reativacoes_pertinencia')
    .upsert({ usuario_id, pode_designar: false, empresa: false, pessoas: false, ...atual, [campo]: !!valor })
  if (e) return erroBanco(e)
  return Response.json({ ok: true })
}

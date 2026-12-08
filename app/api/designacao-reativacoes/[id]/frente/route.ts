import { NextRequest } from 'next/server'
import { contexto, erro, erroBanco, registrar } from '../../../../lib/reativacoes-server'
import { AREAS, ST, type Area } from '../../../../lib/reativacoes'

type Params = { params: Promise<{ id: string }> }

/** Ações em uma frente: feito · nada · ajustes (editar) · obs · reabrir. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)
  const { admin, userId, gestao } = c

  const body = await req.json()
  const area = body.area as Area
  const acao = body.acao as string
  if (!AREAS[area]) return erro('Frente inválida')

  const { data: f } = await admin.from('reativacoes_frentes')
    .select('id, responsavel_id, nao_aplicavel, status, obs').eq('reativacao_id', id).eq('area', area).maybeSingle()
  if (!f) return erro('Frente não encontrada', 404)
  if (!gestao && f.responsavel_id !== userId) return erro('Só o responsável da frente, gestor ou admin', 403)
  if (f.nao_aplicavel) return erro('Frente marcada como não aplicável')

  const exigido: Record<string, string> = { feito: 'pendente', nada: 'pendente', ajustes: 'feito' }
  if (exigido[acao] && f.status !== exigido[acao]) return erro('A frente mudou de situação. Atualize a tela.', 409)
  if ((acao === 'obs' || acao === 'reabrir') && f.status === 'pendente') return erro('A frente ainda está aguardando revisão', 409)

  const obs = String(body.obs ?? '').trim().slice(0, 2000) || null
  const nome = AREAS[area].curto
  const agora = new Date().toISOString()
  let patch: Record<string, unknown>
  let historico: string

  if (acao === 'feito' || acao === 'ajustes') {
    const ids = [...new Set(Array.isArray(body.ajustes) ? body.ajustes as string[] : [])]
    const { data: tipos, error } = ids.length
      ? await admin.from('reativacoes_ajuste_tipos').select('id, nome').eq('area', area).in('id', ids)
      : { data: [], error: null }
    if (error) return erroBanco(error)
    if (!tipos?.length || tipos.length !== ids.length) return erro('Marque pelo menos um ajuste (ou inclua um novo).')
    // grava os ajustes antes de mudar o status: se falhar, a frente não fica "feito" sem ajuste
    await admin.from('reativacoes_frente_ajustes').delete().eq('frente_id', f.id)
    const { error: e } = await admin.from('reativacoes_frente_ajustes').insert(ids.map(tipo_id => ({ frente_id: f.id, tipo_id })))
    if (e) return erroBanco(e)
    const txt = tipos.map(t => t.nome).join(', ')
    patch = acao === 'feito' ? { status: 'feito', finalizado_em: agora, finalizado_por: userId, obs } : { obs }
    historico = acao === 'feito' ? `${nome}: fez ajustes (${txt})` : `${nome}: ajustes editados (${txt})`
  } else if (acao === 'nada') {
    patch = { status: 'nada', finalizado_em: agora, finalizado_por: userId, obs }
    historico = `${nome}: ${ST.nada.n.toLowerCase()}`
  } else if (acao === 'obs') {
    patch = { obs }
    historico = `${nome}: observação final ${obs ? 'editada' : 'apagada'}`
  } else if (acao === 'reabrir') {
    await admin.from('reativacoes_frente_ajustes').delete().eq('frente_id', f.id)
    patch = { status: 'pendente', finalizado_em: null, finalizado_por: null, obs: null }
    historico = `${nome}: reaberta`
  } else return erro('Ação inválida')

  const { error } = await admin.from('reativacoes_frentes').update(patch).eq('id', f.id)
  if (error) return erroBanco(error)
  await admin.from('reativacoes').update({ updated_at: agora }).eq('id', id)
  await registrar(admin, id, userId, [historico])
  return Response.json({ ok: true })
}

import { NextRequest } from 'next/server'
import { contexto, erro, erroBanco, notificar, registrar, validarResponsavel } from '../../../lib/reativacoes-server'
import { AREA_KEYS, AREAS, fmtData, rotuloAtividade } from '../../../lib/reativacoes'

type Params = { params: Promise<{ id: string }> }

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)
  const { admin, userId, gestao } = c

  const { data: atual, error: erroAtual } = await admin.from('reativacoes')
    .select('empresa_id, data_reativacao, obs, alterou_atividade, criado_por, reativacoes_frentes(id, area, responsavel_id, nao_aplicavel, status)')
    .eq('id', id).maybeSingle()
  if (erroAtual) return erroBanco(erroAtual)
  if (!atual) return erro('Reativação não encontrada', 404)
  if (!gestao && atual.criado_por !== userId) return erro('Só quem criou, gestor ou admin pode editar', 403)

  const body = await req.json()
  const update: Record<string, unknown> = {}
  const historico: string[] = []
  const designados: string[] = []

  if (body.empresa_id && body.empresa_id !== atual.empresa_id) {
    const { data: emp } = await admin.from('desig_empresas').select('nome').eq('id', body.empresa_id).maybeSingle()
    if (!emp) return erro('Empresa não encontrada')
    update.empresa_id = body.empresa_id
    historico.push(`Empresa alterada para ${emp.nome}`)
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(body.data_reativacao) && body.data_reativacao !== atual.data_reativacao) {
    update.data_reativacao = body.data_reativacao
    historico.push(`Data alterada para ${fmtData(body.data_reativacao)}`)
  }
  const obs = String(body.obs ?? '').trim().slice(0, 2000) || null
  if (body.obs !== undefined && obs !== atual.obs) { update.obs = obs; historico.push('Observação alterada') }

  if (typeof body.alterou_atividade === 'boolean' && body.alterou_atividade !== atual.alterou_atividade) {
    update.alterou_atividade = body.alterou_atividade
    historico.push(rotuloAtividade(body.alterou_atividade))
  }

  // Valida todas as trocas antes de gravar qualquer coisa
  const trocas: { frenteId: string; patch: Record<string, unknown> }[] = []
  for (const area of AREA_KEYS) {
    const v = body[area] as string | null | undefined
    const f = (atual.reativacoes_frentes as { id: string; area: string; responsavel_id: string | null; nao_aplicavel: boolean; status: string }[]).find(x => x.area === area)
    if (!v || !f) continue
    if (!f.nao_aplicavel && f.status !== 'pendente') continue // já finalizada por alguém: travada
    if (v === (f.nao_aplicavel ? 'na' : f.responsavel_id)) continue
    const limpo = { obs: null }
    if (v === 'na') {
      trocas.push({ frenteId: f.id, patch: { ...limpo, responsavel_id: null, nao_aplicavel: true, status: 'nada', finalizado_em: new Date().toISOString(), finalizado_por: userId } })
      historico.push(`${AREAS[area].curto}: não aplicável`)
    } else {
      const ok = await validarResponsavel(admin, v, area, (update.data_reativacao as string) ?? atual.data_reativacao)
      if ('erro' in ok) return erro(ok.erro)
      const nome = ok.nome
      trocas.push({ frenteId: f.id, patch: { ...limpo, responsavel_id: v, nao_aplicavel: false, status: 'pendente', finalizado_em: null, finalizado_por: null } })
      historico.push(`${AREAS[area].curto}: responsável → ${nome}`)
      designados.push(v)
    }
  }

  // updated_at sempre muda: o tempo real avisa as outras telas
  const { error } = await admin.from('reativacoes').update({ ...update, updated_at: new Date().toISOString() }).eq('id', id)
  if (error) return erroBanco(error)
  for (const t of trocas) {
    const { error: e } = await admin.from('reativacoes_frentes').update(t.patch).eq('id', t.frenteId)
    if (e) return erroBanco(e)
  }
  await registrar(admin, id, userId, historico)
  await notificar(admin, designados)
  return Response.json({ ok: true })
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)

  const { data: atual } = await c.admin.from('reativacoes').select('criado_por').eq('id', id).maybeSingle()
  if (!atual) return erro('Reativação não encontrada', 404)
  if (!c.gestao && atual.criado_por !== c.userId) return erro('Só quem criou, gestor ou admin pode excluir', 403)

  const { error } = await c.admin.from('reativacoes').delete().eq('id', id)
  if (error) return erroBanco(error)
  return new Response(null, { status: 204 })
}

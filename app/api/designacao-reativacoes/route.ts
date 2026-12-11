import { NextRequest } from 'next/server'
import { ausenciasPorUsuario, contexto, equipesDasFrentes, erro, erroBanco, notificar, registrar, proximoDaFila, validarResponsavel } from '../../lib/reativacoes-server'
import { getUsuariosDesativados } from '../../lib/usuarios-desativados'
import { AREA_KEYS, AREAS, rotuloAtividade } from '../../lib/reativacoes'

type Linha = Record<string, unknown>

export async function GET() {
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)
  const { admin } = c

  const PAGE = 1000
  let linhas: Linha[] = []
  for (let de = 0; ; de += PAGE) {
    const { data, error } = await admin.from('reativacoes')
      .select('id, empresa_id, data_reativacao, obs, alterou_atividade, criado_por, created_at, reativacoes_frentes(id, area, responsavel_id, nao_aplicavel, status, finalizado_em, finalizado_por, obs, reativacoes_frente_ajustes(tipo_id)), reativacoes_historico(por, acao, created_at)')
      .order('created_at', { ascending: false })
      .range(de, de + PAGE - 1)
    if (error) return erroBanco(error)
    linhas = linhas.concat(data as Linha[])
    if (data.length < PAGE) break
  }

  const [tipos, pert, perfis, desativados] = await Promise.all([
    admin.from('reativacoes_ajuste_tipos').select('id, area, nome, ativo').order('created_at').order('nome'),
    admin.from('reativacoes_pertinencia').select('usuario_id, pode_designar'),
    admin.from('profiles').select('id, nome, papel').order('nome'),
    getUsuariosDesativados(admin),
  ])
  const falha = tipos.error ?? pert.error ?? perfis.error
  if (falha) return erroBanco(falha)

  const reativacoes = linhas.map(({ reativacoes_frentes, reativacoes_historico, ...r }) => ({
    ...r,
    frentes: Object.fromEntries((reativacoes_frentes as Linha[]).map(({ reativacoes_frente_ajustes, ...f }) => [
      f.area as string, { ...f, ajustes: (reativacoes_frente_ajustes as { tipo_id: string }[]).map(a => a.tipo_id) },
    ])),
    historico: (reativacoes_historico as { created_at: string }[]).sort((a, b) => a.created_at.localeCompare(b.created_at)),
  })).filter(r => AREA_KEYS.every(a => (r.frentes as Record<string, unknown>)[a]))

  const usuarios = (perfis.data ?? []).map(p => ({ id: p.id as string, nome: (p.nome as string | null)?.trim() || 'Usuário', papel: p.papel ?? 'colaborador', ativo: !desativados.has(p.id) }))
  const [equipes, ausencias] = await Promise.all([equipesDasFrentes(admin), ausenciasPorUsuario(admin, usuarios.filter(u => u.ativo))])
  const designadores = new Set((pert.data ?? []).filter(p => p.pode_designar).map(p => p.usuario_id))

  return Response.json({
    reativacoes,
    tipos: tipos.data,
    pertinencia: usuarios.map(u => ({ usuario_id: u.id, pode_designar: designadores.has(u.id), empresa: equipes.empresa.has(u.id), pessoas: equipes.pessoas.has(u.id) })),
    usuarios,
    ausencias,
  })
}

export async function POST(req: NextRequest) {
  const c = await contexto()
  if (!c) return erro('Não autenticado', 401)
  const { admin, userId } = c

  const body = await req.json()
  const data_reativacao = /^\d{4}-\d{2}-\d{2}$/.test(body.data_reativacao) ? body.data_reativacao : new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  const obs = String(body.obs ?? '').trim().slice(0, 2000) || null
  if (!body.empresa_id) return erro('Escolha uma empresa cadastrada')
  const alterou_atividade: unknown = body.alterou_atividade
  if (typeof alterou_atividade !== 'boolean') return erro('Marque se a empresa alterou ou não a atividade')

  // Nome marcado automaticamente: confere se a vez ainda é dele antes de gravar
  for (const area of AREA_KEYS) {
    if (!body.auto?.[area] || !body[area] || body[area] === 'na') continue
    const prox = await proximoDaFila(admin, area, data_reativacao)
    if (prox && prox.id !== body[area]) return erro(`A fila andou: o próximo de ${AREAS[area].curto} agora é ${prox.nome}. Confira e salve de novo.`, 409)
  }

  const agora = new Date().toISOString()
  const frentes: Linha[] = []
  const historico = ['Criou a reativação', rotuloAtividade(alterou_atividade)]
  const designados: string[] = []
  for (const area of AREA_KEYS) {
    const v = body[area] as string | null
    if (!v) return erro(`${AREAS[area].curto}: escolha um responsável ou "Não aplicável"`)
    if (v === 'na') {
      frentes.push({ area, responsavel_id: null, nao_aplicavel: true, status: 'nada', finalizado_em: agora, finalizado_por: userId })
      historico.push(`${AREAS[area].curto}: não aplicável (nada feito automático)`)
    } else {
      const ok = await validarResponsavel(admin, v, area, data_reativacao)
      if ('erro' in ok) return erro(ok.erro)
      frentes.push({ area, responsavel_id: v, nao_aplicavel: false, status: 'pendente', finalizado_em: null, finalizado_por: null })
      designados.push(v)
    }
  }

  const { data: criada, error } = await admin.from('reativacoes')
    .insert({ empresa_id: body.empresa_id, data_reativacao, obs, alterou_atividade, criado_por: userId })
    .select('id').single()
  if (error) return erroBanco(error)

  const { error: erroFrentes } = await admin.from('reativacoes_frentes').insert(frentes.map(f => ({ ...f, reativacao_id: criada.id })))
  if (erroFrentes) {
    await admin.from('reativacoes').delete().eq('id', criada.id) // desfaz: não deixa reativação sem frentes
    return erroBanco(erroFrentes)
  }
  await registrar(admin, criada.id, userId, historico)
  await notificar(admin, designados)
  return Response.json({ id: criada.id })
}

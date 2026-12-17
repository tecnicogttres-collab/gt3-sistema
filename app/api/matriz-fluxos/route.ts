import { NextRequest } from 'next/server'
import { getCaller } from '../../lib/api-helpers'
import { createAdminClient } from '../../lib/supabase-admin'
import { achatar, limparArvore, montar, type Dados, type LinhaPasso } from '../../lib/matriz-fluxos'

// Matriz de Fluxos: leitura por qualquer usuário logado; escrita só admin/gestor (validada aqui E no RLS).

const erro = (msg: string, status = 400) => Response.json({ error: msg }, { status })
const podeEditar = (role: string) => role === 'admin' || role === 'gestor'
const eId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/i.test(v)
const txt = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max)

function erroBanco(e: { message: string; code?: string }) {
  if (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || /fluxo.*(does not exist|schema cache)/i.test(e.message)) {
    return Response.json({ error: 'As tabelas ainda não existem. Rode sql/matriz-fluxos.sql no Supabase.', semTabela: true }, { status: 503 })
  }
  return erro(e.message, 500)
}

export async function GET() {
  const c = await getCaller()
  if (!c) return erro('Não autenticado', 401)
  const admin = createAdminClient()
  const [a, g, f, p] = await Promise.all([
    admin.from('fluxo_areas').select('id, nome, ordem').order('ordem').order('created_at'),
    admin.from('fluxo_grupos').select('id, area_id, nome, ordem').order('ordem').order('created_at'),
    admin.from('fluxos').select('id, area_id, grupo_id, titulo, descricao, documentos_aplicaveis, ordem').order('ordem').order('created_at'),
    admin.from('fluxo_passos').select('id, fluxo_id, parent_id, ramo, tipo, tom, texto, detalhe'),
  ])
  const e = a.error ?? g.error ?? f.error ?? p.error
  if (e) return erroBanco(e)
  const por = new Map<string, LinhaPasso[]>()
  for (const l of p.data ?? []) {
    const k = l.fluxo_id as string
    if (!por.has(k)) por.set(k, [])
    por.get(k)!.push(l as LinhaPasso)
  }
  const dados: Dados = {
    areas: a.data ?? [], grupos: g.data ?? [], podeEditar: podeEditar(c.role),
    fluxos: (f.data ?? []).map(x => ({ ...(x as Omit<Dados['fluxos'][number], 'raiz'>), raiz: montar(por.get(x.id as string) ?? []) })),
  }
  return Response.json(dados)
}

type Ent = 'area' | 'grupo' | 'fluxo'
const TABELA: Record<Ent, string> = { area: 'fluxo_areas', grupo: 'fluxo_grupos', fluxo: 'fluxos' }

async function proximaOrdem(admin: ReturnType<typeof createAdminClient>, ent: Ent, filtro: Record<string, string | null>) {
  let q = admin.from(TABELA[ent]).select('ordem').order('ordem', { ascending: false }).limit(1)
  for (const [k, v] of Object.entries(filtro)) q = v === null ? q.is(k, null) : q.eq(k, v)
  const { data } = await q
  return ((data?.[0]?.ordem as number | undefined) ?? 0) + 1
}

export async function POST(req: NextRequest) {
  const c = await getCaller()
  if (!c) return erro('Não autenticado', 401)
  if (!podeEditar(c.role)) return erro('Só admin ou gestor edita a Matriz de Decisões', 403)
  const admin = createAdminClient()
  const b = await req.json().catch(() => ({}))
  const ent = b.entidade as Ent
  const nome = txt(b.nome ?? b.titulo, 200)
  if (!nome) return erro('Informe o nome')

  if (ent === 'area') {
    const { data, error } = await admin.from('fluxo_areas').insert({ nome, ordem: await proximaOrdem(admin, 'area', {}) }).select('id, nome, ordem').single()
    return error ? erroBanco(error) : Response.json(data)
  }
  if (ent === 'grupo') {
    if (!eId(b.area_id)) return erro('Área inválida')
    const { data, error } = await admin.from('fluxo_grupos').insert({ area_id: b.area_id, nome, ordem: await proximaOrdem(admin, 'grupo', { area_id: b.area_id }) }).select('id, area_id, nome, ordem').single()
    return error ? erroBanco(error) : Response.json(data)
  }
  if (ent === 'fluxo') {
    if (!eId(b.area_id)) return erro('Área inválida')
    const grupo = eId(b.grupo_id) ? b.grupo_id : null
    if (grupo) {
      const { data: g } = await admin.from('fluxo_grupos').select('area_id').eq('id', grupo).maybeSingle()
      if (!g || g.area_id !== b.area_id) return erro('Esse grupo não pertence à área')
    }
    const { data, error } = await admin.from('fluxos').insert({
      area_id: b.area_id, grupo_id: grupo, titulo: nome, descricao: '', documentos_aplicaveis: [],
      ordem: await proximaOrdem(admin, 'fluxo', { area_id: b.area_id, grupo_id: grupo }), updated_by: c.user.id,
    }).select('id, area_id, grupo_id, titulo, descricao, documentos_aplicaveis, ordem').single()
    return error ? erroBanco(error) : Response.json({ ...data, raiz: null })
  }
  return erro('Entidade inválida')
}

/** Renomear, mover de lugar (área/grupo), subir/descer e, no fluxo, gravar descrição, documentos e passos. */
export async function PATCH(req: NextRequest) {
  const c = await getCaller()
  if (!c) return erro('Não autenticado', 401)
  if (!podeEditar(c.role)) return erro('Só admin ou gestor edita a Matriz de Decisões', 403)
  const admin = createAdminClient()
  const b = await req.json().catch(() => ({}))
  const ent = b.entidade as Ent
  if (!TABELA[ent] || !eId(b.id)) return erro('Pedido inválido')
  const patch: Record<string, unknown> = {}

  if (b.nome !== undefined || b.titulo !== undefined) {
    const nome = txt(b.nome ?? b.titulo, 200)
    if (!nome) return erro('Informe o nome')
    patch[ent === 'fluxo' ? 'titulo' : 'nome'] = nome
  }

  if (ent === 'grupo' && eId(b.area_id)) {
    patch.area_id = b.area_id
    patch.ordem = await proximaOrdem(admin, 'grupo', { area_id: b.area_id })
  }

  if (ent === 'fluxo') {
    if (b.descricao !== undefined) patch.descricao = txt(b.descricao, 2000)
    if (Array.isArray(b.documentos_aplicaveis)) patch.documentos_aplicaveis = [...new Set((b.documentos_aplicaveis as unknown[]).map(x => txt(x, 300)).filter(Boolean))].slice(0, 500)
    if (b.area_id !== undefined || b.grupo_id !== undefined) {
      const { data: atual } = await admin.from('fluxos').select('area_id, grupo_id').eq('id', b.id).maybeSingle()
      if (!atual) return erro('Fluxo não encontrado', 404)
      const area = eId(b.area_id) ? b.area_id : atual.area_id as string
      const grupo = b.grupo_id === undefined ? (area === atual.area_id ? atual.grupo_id as string | null : null) : (eId(b.grupo_id) ? b.grupo_id : null)
      if (grupo) {
        const { data: g } = await admin.from('fluxo_grupos').select('area_id').eq('id', grupo).maybeSingle()
        if (!g || g.area_id !== area) return erro('Esse grupo não pertence à área')
      }
      patch.area_id = area; patch.grupo_id = grupo
      patch.ordem = await proximaOrdem(admin, 'fluxo', { area_id: area, grupo_id: grupo })
    }
    if ('raiz' in b) {
      const raiz = limparArvore(b.raiz)
      const { error } = await admin.rpc('matriz_fluxos_salvar_passos', { p_fluxo: b.id, p_passos: achatar(raiz) })
      if (error) return erroBanco(error)
    }
    patch.updated_at = new Date().toISOString()
    patch.updated_by = c.user.id
  }

  // subir / descer entre os irmãos
  if (b.mover === 'up' || b.mover === 'down') {
    const { data: eu } = await admin.from(TABELA[ent]).select('*').eq('id', b.id).maybeSingle()
    if (!eu) return erro('Item não encontrado', 404)
    let q = admin.from(TABELA[ent]).select('id').order('ordem').order('created_at')
    if (ent === 'grupo') q = q.eq('area_id', eu.area_id)
    if (ent === 'fluxo') { q = q.eq('area_id', eu.area_id); q = eu.grupo_id ? q.eq('grupo_id', eu.grupo_id) : q.is('grupo_id', null) }
    const { data: irmaos } = await q
    const ids = (irmaos ?? []).map(x => x.id as string)
    const i = ids.indexOf(b.id), j = i + (b.mover === 'up' ? -1 : 1)
    if (i >= 0 && j >= 0 && j < ids.length) {
      [ids[i], ids[j]] = [ids[j], ids[i]]
      for (let k = 0; k < ids.length; k++) await admin.from(TABELA[ent]).update({ ordem: k + 1 }).eq('id', ids[k])
    }
  }

  if (Object.keys(patch).length) {
    const { error } = await admin.from(TABELA[ent]).update(patch).eq('id', b.id)
    if (error) return erroBanco(error)
  }
  return Response.json({ ok: true })
}

/** Excluir: área pede destino dos fluxos; grupo solta os fluxos na área; fluxo leva os passos junto. */
export async function DELETE(req: NextRequest) {
  const c = await getCaller()
  if (!c) return erro('Não autenticado', 401)
  if (!podeEditar(c.role)) return erro('Só admin ou gestor edita a Matriz de Decisões', 403)
  const admin = createAdminClient()
  const u = new URL(req.url)
  const ent = u.searchParams.get('entidade') as Ent
  const id = u.searchParams.get('id')
  if (!TABELA[ent] || !eId(id)) return erro('Pedido inválido')

  if (ent === 'area') {
    const { count } = await admin.from('fluxos').select('id', { count: 'exact', head: true }).eq('area_id', id)
    if (count) {
      const destino = u.searchParams.get('destino')
      if (!eId(destino) || destino === id) return erro('Escolha outra área para receber os fluxos')
      const { data: d } = await admin.from('fluxo_areas').select('id').eq('id', destino).maybeSingle()
      if (!d) return erro('Área de destino não encontrada', 404)
      // grupos da área excluída deixam de existir: os fluxos vão soltos para o destino
      const { error } = await admin.from('fluxos').update({ area_id: destino, grupo_id: null }).eq('area_id', id)
      if (error) return erroBanco(error)
    }
  }
  const { error } = await admin.from(TABELA[ent]).delete().eq('id', id)
  return error ? erroBanco(error) : Response.json({ ok: true })
}

import { NextRequest } from 'next/server'
import { getCaller } from '../../../lib/api-helpers'
import { createAdminClient } from '../../../lib/supabase-admin'
import { achatar, limparArvore } from '../../../lib/matriz-fluxos'
import seed from '../../../matriz-fluxos/seed-matriz-fluxos.json'

// Importação inicial (uma vez, só admin). Sem corpo, usa o JSON do protótipo; com corpo, aceita
// o JSON no formato do protótipo (maes/subs/fluxos.raiz) ou da especificação (areas/grupos/fluxos.passos).
// Recusa se já houver dados: não duplica nada.

const erro = (msg: string, status = 400) => Response.json({ error: msg }, { status })
type Obj = Record<string, unknown>

export async function POST(req: NextRequest) {
  const c = await getCaller()
  if (!c) return erro('Não autenticado', 401)
  if (c.role !== 'admin') return erro('Só admin importa os dados iniciais', 403)
  const admin = createAdminClient()

  const { count, error: e0 } = await admin.from('fluxo_areas').select('id', { count: 'exact', head: true })
  if (e0) return erro(e0.message.includes('fluxo_areas') ? 'As tabelas ainda não existem. Rode sql/matriz-fluxos.sql no Supabase.' : e0.message, 503)
  if (count) return erro('Já existem dados na Matriz de Decisões. A importação só roda com o módulo vazio.', 409)

  const corpo = (await req.json().catch(() => null)) as Obj | null
  const d = (corpo && Object.keys(corpo).length ? corpo : seed) as Obj
  const lista = (v: unknown) => (Array.isArray(v) ? v as Obj[] : [])
  const areasIn = lista(d.areas ?? d.maes), gruposIn = lista(d.grupos ?? d.subs), fluxosIn = lista(d.fluxos)
  if (!areasIn.length) return erro('JSON sem áreas')

  const mapa = new Map<string, string>() // id de origem -> uuid novo
  const novo = (k: unknown) => { const o = String(k); if (!mapa.has(o)) mapa.set(o, crypto.randomUUID()); return mapa.get(o)! }

  const areas = areasIn.map((a, i) => ({ id: novo(a.id), nome: String(a.nome || 'Área').slice(0, 200), ordem: Number(a.ordem) || i + 1 }))
  const grupos = gruposIn
    .filter(g => mapa.has(String(g.area_id ?? g.mae)))
    .map((g, i) => ({ id: novo(g.id), area_id: mapa.get(String(g.area_id ?? g.mae))!, nome: String(g.nome || 'Grupo').slice(0, 200), ordem: Number(g.ordem) || i + 1 }))
  const grupoIds = new Set(grupos.map(g => g.id))

  const fluxos: Obj[] = []
  const passos = new Map<string, ReturnType<typeof achatar>>()
  fluxosIn.forEach((f, i) => {
    const area_id = mapa.get(String(f.area_id ?? f.mae))
    if (!area_id) return
    const gOrig = f.grupo_id ?? f.sub
    const grupo_id = gOrig && mapa.has(String(gOrig)) && grupoIds.has(mapa.get(String(gOrig))!) ? mapa.get(String(gOrig))! : null
    const id = novo(f.id)
    fluxos.push({
      id, area_id, grupo_id, titulo: String(f.titulo || 'Fluxo').slice(0, 200), descricao: String(f.descricao ?? f.desc ?? '').slice(0, 2000),
      documentos_aplicaveis: (Array.isArray(f.documentos_aplicaveis ?? f.aplica) ? (f.documentos_aplicaveis ?? f.aplica) as unknown[] : []).map(String),
      ordem: Number(f.ordem) || i + 1, updated_by: c.user.id,
    })
    // limparArvore gera uuids novos para os passos (os ids "n1", "nabc…" de origem não são uuid)
    passos.set(id, achatar(limparArvore(f.passos ?? f.raiz)))
  })

  const falha = async (msg: string) => {
    await admin.from('fluxo_areas').delete().in('id', areas.map(a => a.id)) // cascata limpa tudo
    return erro('Importação cancelada: ' + msg, 500)
  }
  let r = await admin.from('fluxo_areas').insert(areas)
  if (r.error) return falha(r.error.message)
  if (grupos.length) { r = await admin.from('fluxo_grupos').insert(grupos); if (r.error) return falha(r.error.message) }
  if (fluxos.length) { r = await admin.from('fluxos').insert(fluxos); if (r.error) return falha(r.error.message) }
  for (const f of fluxos) {
    const rp = await admin.rpc('matriz_fluxos_salvar_passos', { p_fluxo: f.id, p_passos: passos.get(f.id as string) ?? [] })
    if (rp.error) return falha(rp.error.message)
  }
  return Response.json({ ok: true, areas: areas.length, grupos: grupos.length, fluxos: fluxos.length, passos: [...passos.values()].reduce((s, l) => s + l.length, 0) })
}

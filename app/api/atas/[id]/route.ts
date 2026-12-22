import { NextRequest } from 'next/server'
import { createAdminClient } from '../../../lib/supabase-admin'
import { getAuthUser } from '../../../lib/api-helpers'

type Params = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles').select('papel').eq('id', user.id).single()
  if (!profile) return Response.json({ error: 'Perfil não encontrado' }, { status: 403 })

  const { data: ata, error } = await admin
    .from('atas')
    .select('*, autor:profiles!autor_id(nome)')
    .eq('id', id)
    .single()

  if (error || !ata) return Response.json({ error: 'Ata não encontrada' }, { status: 404 })

  const bloqueada = (profile.papel === 'trainee' && ata.status !== 'Validada')
    || (profile.papel === 'colaborador' && ata.status === 'Aguardando Validação')
  if (bloqueada) {
    return Response.json({ error: 'Sem permissão' }, { status: 403 })
  }

  return Response.json(ata)
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { id } = await params
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles').select('papel').eq('id', user.id).single()
  if (!profile) return Response.json({ error: 'Perfil não encontrado' }, { status: 403 })

  // colaborador edita a ata enquanto é Rascunho, sem mudar o status; excluir segue gestor/admin
  const colaborador = profile.papel === 'colaborador'
  if (!colaborador && profile.papel !== 'gestor' && profile.papel !== 'admin') {
    return Response.json({ error: 'Sem permissão' }, { status: 403 })
  }

  const body = await request.json() as Record<string, unknown>
  if (colaborador) {
    const { data: atual } = await admin.from('atas').select('status').eq('id', id).single()
    if (atual?.status !== 'Rascunho' || (body.status !== undefined && body.status !== 'Rascunho')) {
      return Response.json({ error: 'Sem permissão' }, { status: 403 })
    }
    delete body.status
  }
  const updates: Record<string, unknown> = {}
  const VALID_STATUS = ['Rascunho', 'Aguardando Validação', 'Validada']

  if (body.titulo !== undefined) updates.titulo = (body.titulo as string)?.trim() || null
  if (body.conteudo !== undefined) updates.conteudo = body.conteudo
  if (body.data !== undefined) updates.data = body.data
  if (body.cliente !== undefined) updates.cliente = (body.cliente as string)?.trim() || null
  if (body.local_reuniao !== undefined) updates.local_reuniao = (body.local_reuniao as string)?.trim() || null
  if (body.numero_ata !== undefined) updates.numero_ata = (body.numero_ata as string)?.trim() || null
  if (body.participantes !== undefined) updates.participantes = (body.participantes as string)?.trim() || null
  if (body.status !== undefined) {
    if (!VALID_STATUS.includes(body.status as string)) {
      return Response.json({ error: 'Status inválido' }, { status: 400 })
    }
    updates.status = body.status
  }

  if (Object.keys(updates).length === 0) {
    return Response.json({ error: 'Nenhum campo para atualizar' }, { status: 400 })
  }
  updates.updated_at = new Date().toISOString()

  // Detecta a transição para "Validada" para notificar os demais gestores
  let justValidated = false
  if (updates.status === 'Validada') {
    const { data: before } = await admin.from('atas').select('status').eq('id', id).single()
    justValidated = before?.status !== 'Validada'
  }

  let gravacao = admin.from('atas').update(updates).eq('id', id)
  // se alguém validar no meio do caminho, a edição do colaborador não passa
  if (colaborador) gravacao = gravacao.eq('status', 'Rascunho')
  const { data, error } = await gravacao.select('*, autor:profiles!autor_id(nome)').single()

  if (error) return Response.json({ error: error.message }, { status: 500 })

  if (justValidated) {
    // Fire-and-forget — não bloqueia a resposta. Exclui quem validou (o caller).
    fetch(`${request.nextUrl.origin}/api/notificacoes/disparar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: request.headers.get('cookie') ?? '' },
      body: JSON.stringify({ modulo: 'atas' }),
    }).catch(() => {})
  }

  return Response.json(data)
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const admin = createAdminClient()
  const { data: profile } = await admin
    .from('profiles').select('papel').eq('id', user.id).single()
  if (!profile) return Response.json({ error: 'Perfil não encontrado' }, { status: 403 })

  if (profile.papel !== 'admin' && profile.papel !== 'gestor') {
    return Response.json({ error: 'Sem permissão' }, { status: 403 })
  }

  const { error } = await admin.from('atas').delete().eq('id', id)
  if (error) return Response.json({ error: error.message }, { status: 500 })
  return new Response(null, { status: 204 })
}

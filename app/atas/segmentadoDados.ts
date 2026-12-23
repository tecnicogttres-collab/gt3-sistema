'use client'

// Acesso direto ao Supabase com a sessão do usuário: quem decide o que pode é o RLS.
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'
import { normalizarRegistro, type Categoria, type Opcao, type Registro, type TopicoFixo } from '../lib/atas-segmentadas'

export type Base = {
  categorias: Categoria[]
  fixos: TopicoFixo[]
  pessoas: Opcao[]
  contratantes: Opcao[]
}

export function useBase() {
  const [base, setBase] = useState<Base>({ categorias: [], fixos: [], pessoas: [], contratantes: [] })

  const recarregar = useCallback(async () => {
    const db = createClient()
    const [cat, fix, pes, con] = await Promise.all([
      db.from('ata_categorias').select('id, nome, ordem, ativo').order('ordem').order('nome'),
      db.from('ata_topicos_fixos').select('*').order('ordem').order('nome'),
      fetch('/api/atas/pessoas').then(r => (r.ok ? r.json() : [])),
      db.from('contratantes').select('id, name').order('name'),
    ])
    setBase({
      categorias: (cat.data ?? []) as Categoria[],
      fixos: (fix.data ?? []) as TopicoFixo[],
      pessoas: pes as Opcao[],
      contratantes: (con.data ?? []).map(c => ({ id: c.id as string, nome: c.name as string })),
    })
  }, [])

  useEffect(() => { void recarregar() }, [recarregar])

  return { base, recarregar }
}

export async function lerRegistrosDaAta(ataId: string): Promise<Registro[]> {
  const { data, error } = await createClient()
    .from('ata_registros').select('*').eq('ata_id', ataId).order('criado_em')
  if (error) throw new Error(error.message)
  return (data ?? []).map(l => normalizarRegistro<Registro>(l))
}

/** Atas em ordem cronológica e, por tópico fixo, em quais delas ele teve registro. */
export async function lerHistoricoFixos() {
  const db = createClient()
  const [atas, regs] = await Promise.all([
    db.from('atas').select('id').order('data').order('created_at').limit(1000),
    // mais recentes primeiro: se passar do limite, o que importa continua vindo
    db.from('ata_registros').select('ata_id, topico_fixo_id').not('topico_fixo_id', 'is', null)
      .order('criado_em', { ascending: false }).limit(1000),
  ])
  if (atas.error || regs.error) throw new Error((atas.error ?? regs.error)!.message)
  const porTopico = new Map<string, Set<string>>()
  for (const r of regs.data ?? []) {
    const id = r.topico_fixo_id as string
    if (!porTopico.has(id)) porTopico.set(id, new Set())
    porTopico.get(id)!.add(r.ata_id as string)
  }
  return { atas: (atas.data ?? []) as { id: string }[], porTopico }
}

export type RegistroComAta = Registro & { ata: { data: string; titulo: string | null } | null }

export async function lerTodosRegistros(): Promise<RegistroComAta[]> {
  const db = createClient()
  const todos: RegistroComAta[] = []
  for (let de = 0; ; de += 1000) {
    const { data, error } = await db
      .from('ata_registros').select('*, ata:atas(data, titulo)')
      .order('criado_em').order('id').range(de, de + 999)
    if (error) throw new Error(error.message)
    todos.push(...(data ?? []).map(l => normalizarRegistro<RegistroComAta>(l)))
    if (!data || data.length < 1000) return todos
  }
}

/** Cria a categoria (ou reaproveita a de mesmo nome) e, se pedido, o tópico fixo. */
export async function criarTopico(nome: string, fixo: boolean, categorias: Categoria[]): Promise<string> {
  const db = createClient()
  const igual = categorias.find(c => c.nome.trim().toLowerCase() === nome.toLowerCase())
  let id = igual?.id
  if (igual && !igual.ativo) {
    const { error } = await db.from('ata_categorias').update({ ativo: true }).eq('id', igual.id)
    if (error) throw new Error(error.message)
  }
  if (!id) {
    const { data, error } = await db.from('ata_categorias')
      .insert({ nome, ordem: categorias.length + 1 }).select('id').single()
    if (error) throw new Error(error.message)
    id = data.id as string
  }
  if (fixo) {
    const { error } = await db.from('ata_topicos_fixos').insert({ nome, categoria_id: id, ordem: 100 })
    if (error) throw new Error(error.code === '23505' ? 'Já existe um tópico fixo com esse nome.' : error.message)
  } else if (igual?.ativo) {
    throw new Error('Esse tópico já existe.')
  }
  return id
}

/** "Nova a partir desta": leva as ações ainda abertas para a ata nova. */
export async function levarAcoesAbertas(deAtaId: string, paraAtaId: string): Promise<void> {
  const abertas = (await lerRegistrosDaAta(deAtaId)).filter(r => r.tipos.includes('Ação') && !r.concluida)
  if (!abertas.length) return
  const db = createClient()
  const { data: sessao } = await db.auth.getUser()
  const linhas = abertas.map(r => ({
    ata_id: paraAtaId,
    categoria_id: r.categoria_id,
    autor_id: r.autor_id ?? sessao.user?.id,
    quem_trouxe_ids: r.quem_trouxe_ids,
    tipos: r.tipos,
    contratante_ids: r.contratante_ids,
    texto: r.texto,
    responsavel_ids: r.responsavel_ids,
    prazo: r.prazo,
    destino: r.destino,
    origem_id: r.id,
  }))
  let { error } = await db.from('ata_registros').insert(linhas)
  // sem sql/atas-ajustes.sql o banco só aceita o próprio usuário como autor
  if (error?.code === '42501') ({ error } = await db.from('ata_registros').insert(linhas.map(l => ({ ...l, autor_id: sessao.user?.id }))))
  if (error) throw new Error(error.message)
}

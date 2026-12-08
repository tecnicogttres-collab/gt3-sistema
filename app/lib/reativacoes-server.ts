// Designação de Reativações — apoio das rotas de API (servidor).
import { createAdminClient } from './supabase-admin'
import { getCaller } from './api-helpers'
import { getUsuariosDesativados } from './usuarios-desativados'
import { hojeBrasil } from './feriados'
import { registroEhDe } from './ferias-aviso'
import { AREAS, ausenciaEm, dataDeEnvio, ehGestorAdmin, fmtData, norm, type Area, type Ausencia } from './reativacoes'

type Admin = ReturnType<typeof createAdminClient>

export const erro = (msg: string, status = 400) => Response.json({ error: msg }, { status })

/** Erro do banco: se as tabelas ainda não existem, avisa que falta rodar o SQL. */
export function erroBanco(e: { message: string; code?: string }) {
  if (e.code === '42P01' || e.code === 'PGRST205' || /reativacoes.*(does not exist|schema cache)/i.test(e.message)) {
    return Response.json({ error: 'As tabelas ainda não existem. Rode sql/designacao-reativacoes.sql no Supabase.', semTabela: true }, { status: 503 })
  }
  return erro(e.message, 500)
}

export async function contexto() {
  const caller = await getCaller()
  if (!caller) return null
  return { admin: createAdminClient(), userId: caller.user.id, gestao: ehGestorAdmin(caller.role) }
}

export async function registrar(admin: Admin, reativacaoId: string, por: string, acoes: string[]) {
  if (!acoes.length) return
  await admin.from('reativacoes_historico').insert(acoes.map(acao => ({ reativacao_id: reativacaoId, por, acao })))
}

/** Badge na sidebar para quem foi designado (sistema de notificações existente). */
export async function notificar(admin: Admin, usuarios: string[]) {
  const alvo = [...new Set(usuarios)]
  if (!alvo.length) return
  await admin.from('notificacoes_usuario').insert(alvo.map(usuario_id => ({ usuario_id, modulo: 'designacao_reativacoes', visto: false })))
}

/** Setor da Designação de Reprovados que abastece cada frente. */
const SETOR: Record<Area, string> = { empresa: 'empresas', pessoas: 'pessoas' }

/** Exceções só das Reativações: logins que ficam fora da frente, mesmo estando no setor dos Reprovados. */
const FORA: Record<Area, string[]> = { empresa: ['gt3.rodrigo'], pessoas: [] }

export async function equipesDasFrentes(admin: Admin): Promise<Record<Area, Set<string>>> {
  const [{ data: setores }, { data: pert }, { data: perfis }] = await Promise.all([
    admin.from('desig_setores').select('id, nome'),
    admin.from('desig_pertinencia').select('setor_id, usuario_id'),
    admin.from('profiles').select('id, usuario'),
  ])
  const equipe = (area: Area) => {
    const ids = new Set((setores ?? []).filter(x => norm(x.nome as string) === SETOR[area]).map(x => x.id))
    const fora = new Set((perfis ?? []).filter(p => FORA[area].includes(norm(p.usuario as string | null))).map(p => p.id as string))
    return new Set((pert ?? []).filter(p => ids.has(p.setor_id) && !fora.has(p.usuario_id as string)).map(p => p.usuario_id as string))
  }
  return { empresa: equipe('empresa'), pessoas: equipe('pessoas') }
}

/** Férias e folgas (de hoje em diante) já ligadas ao login de cada pessoa ativa. */
export async function ausenciasPorUsuario(admin: Admin, perfis: { id: string; nome: string }[]): Promise<Ausencia[]> {
  const { data, error } = await admin.from('ferias').select('pessoa, inicio, fim, tipo').gte('fim', hojeBrasil())
  if (error) throw new Error('Não consegui ler o calendário de férias: ' + error.message)
  const nomes = perfis.map(p => p.nome)
  return (data ?? []).flatMap(r => perfis
    .filter(p => registroEhDe(r.pessoa as string, p.nome, nomes))
    .map(p => ({ usuario_id: p.id, inicio: r.inicio as string, fim: r.fim as string, tipo: r.tipo === 'folga' ? 'folga' as const : 'ferias' as const })))
}

export async function perfisAtivos(admin: Admin) {
  const [{ data }, desativados] = await Promise.all([
    admin.from('profiles').select('id, nome').order('nome'),
    getUsuariosDesativados(admin),
  ])
  return (data ?? []).filter(p => !desativados.has(p.id)).map(p => ({ id: p.id as string, nome: (p.nome as string | null)?.trim() || 'Usuário' }))
}

/** Confere equipe da frente e disponibilidade no calendário. */
export async function validarResponsavel(admin: Admin, userId: string, area: Area, dataReativacao: string): Promise<{ nome: string } | { erro: string }> {
  const [equipes, perfis] = await Promise.all([equipesDasFrentes(admin), perfisAtivos(admin)])
  const pessoa = perfis.find(p => p.id === userId)
  if (!pessoa || !equipes[area].has(userId)) return { erro: `${AREAS[area].curto}: essa pessoa não está liberada para a frente` }
  const data = dataDeEnvio(dataReativacao, hojeBrasil())
  const ausencia = ausenciaEm(await ausenciasPorUsuario(admin, perfis), userId, data)
  if (ausencia) return { erro: `${pessoa.nome} está de ${ausencia.tipo === 'folga' ? 'folga' : 'férias'} em ${fmtData(data)}. Escolha outra pessoa.` }
  return { nome: pessoa.nome }
}

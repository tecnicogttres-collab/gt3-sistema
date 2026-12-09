// Permissões do assistente: a MESMA regra do menu lateral (app/components/Sidebar.tsx).
//   admin → tudo; demais → profiles.modulos_permitidos (definido em Usuários) ou, se vazio, o padrão do perfil
//   em app/lib/modules.ts. No "Ver como" do admin vale só o padrão do perfil simulado (igual ao UserContext).
// Por cima disso, algumas restrições que as próprias telas/APIs já aplicam (ex.: Sugestões só a gestão lê).
import { MODULES } from '../modules'
import type { Papel, Usuario } from './tipos'

export const ehGestao = (u: Pick<Usuario, 'papel'>) => u.papel === 'gestor' || u.papel === 'admin'

/** O usuário vê este módulo do sistema (id de app/lib/modules.ts) no menu? */
export function veModulo(u: Usuario, moduloId: string): boolean {
  const mod = MODULES.find(m => m.id === moduloId)
  if (!mod) return false
  if (u.verComo) return mod.allowedRoles.includes(u.papel)
  if (u.papel === 'admin') return true
  if (u.modulosPermitidos !== null) return u.modulosPermitidos.includes(moduloId)
  return mod.allowedRoles.includes(u.papel)
}

/** Restrições extras de leitura, iguais às das APIs das telas. */
const SO_GESTAO_LE = new Set(['sugestoes']) // GET /api/sugestoes: só gestor/admin

/** Informação de uso da equipe: o assistente responde a todos, mesmo sem o módulo no menu. */
const LIBERADOS = new Set(['homeoffice', 'ramais'])

export function podeConsultar(u: Usuario, moduloId: string): boolean {
  if (LIBERADOS.has(moduloId)) return true
  if (!veModulo(u, moduloId)) return false
  if (SO_GESTAO_LE.has(moduloId) && !ehGestao(u)) return false
  return true
}

export const PERFIL_TXT: Record<Papel, string> = { admin: 'administrador', gestor: 'gestor', colaborador: 'colaborador', trainee: 'trainee' }

/** Mensagem de recusa padrão. */
export function mensagemSemAcesso(u: Usuario, nomeModulo: string, moduloId: string): { aviso: string; texto: string } {
  const mod = MODULES.find(m => m.id === moduloId)
  const soAdmin = !!mod && mod.allowedRoles.length === 1 && mod.allowedRoles[0] === 'admin'
  return {
    aviso: `Seu perfil (${PERFIL_TXT[u.papel]}) não tem acesso ao módulo ${nomeModulo}.`,
    texto: u.papel === 'gestor' && soAdmin ? 'Esse módulo é exclusivo do administrador do sistema.' : 'Se precisar dessa informação, fale com a gestão.',
  }
}

/** Liberado para toda a equipe (todos os perfis). Volte para false para restringir ao admin (botão e API). */
export const ASSISTENTE_PARA_TODOS: boolean = true

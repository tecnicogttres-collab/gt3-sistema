import { getCaller } from '../../../lib/api-helpers'
import { createAdminClient } from '../../../lib/supabase-admin'
import { norm } from '../../../lib/reativacoes'

/** Define a ordem das notícias do dia no dashboard, conforme as equipes da Designação de Reprovados
 *  em que a pessoa está: Pessoas e/ou PGR PCMSO LTCAT → SST primeiro; Empresas → Contábil primeiro;
 *  nos dois grupos → IA primeiro; em nenhum → ordem padrão. */
export async function GET() {
  const caller = await getCaller()
  if (!caller) return Response.json({ sst: false, empresas: false }, { status: 401 })

  const admin = createAdminClient()
  const [{ data: setores }, { data: pert }] = await Promise.all([
    admin.from('desig_setores').select('id, nome'),
    admin.from('desig_pertinencia').select('setor_id').eq('usuario_id', caller.user.id),
  ])
  const meus = new Set((pert ?? []).map(p => p.setor_id as string))
  const nomes = (setores ?? []).filter(s => meus.has(s.id as string)).map(s => norm(s.nome as string))
  const sst = nomes.some(n => n === 'pessoas' || n.startsWith('pgr'))
  const empresas = nomes.includes('empresas')
  return Response.json({ sst, empresas })
}

import { NextRequest } from 'next/server'
import { createAdminClient } from '../../lib/supabase-admin'
import { getAuthUser } from '../../lib/api-helpers'
import { papelEfetivo } from '../../lib/ver-como'
import { criarMotor } from '../../lib/assistente/motor'
import { carregarUsuario, carregarBase, carregarDados } from '../../lib/assistente/repositorio-supabase'
import { hojeSaoPaulo, ymd, norm } from '../../lib/assistente/util'
import type { Contexto } from '../../lib/assistente/tipos'
import { ASSISTENTE_PARA_TODOS } from '../../lib/assistente/permissoes'

/* Assistente GT3 — bot de regras, sem IA e sem serviço externo.
   Segurança: exige sessão; perfil SEMPRE lido do banco (nunca do navegador); o motor confere módulo e escopo
   e o repositório só carrega dados dos módulos que o perfil vê. Única gravação: assistente_log. */

const MAX_CORPO = 4096
const MAX_PERGUNTA = 500
const LIMITE_POR_MINUTO = 30
const janelas = new Map<string, number[]>()

function excedeuLimite(userId: string) {
  const agora = Date.now()
  const lista = (janelas.get(userId) ?? []).filter(t => agora - t < 60_000)
  lista.push(agora); janelas.set(userId, lista)
  if (janelas.size > 2000) for (const [k, v] of janelas) if (!v.some(t => agora - t < 60_000)) janelas.delete(k)
  return lista.length > LIMITE_POR_MINUTO
}

/** O contexto vem do navegador: aceita só o formato esperado e textos curtos (o motor revalida a rota). */
function contextoValido(c: unknown): Contexto {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  const txt = (v: unknown, max: number) => typeof v === 'string' && v.length <= max ? v : null
  const t = txt(o.t, MAX_PERGUNTA * 2), rota = txt(o.rota, 40)
  if (!t || !rota) return null
  let periodo: NonNullable<Contexto>['periodo'] = null
  const p = o.periodo as Record<string, unknown> | null
  const ehData = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
  if (p && typeof p === 'object' && ehData(p.ini) && ehData(p.fim)) periodo = { ini: p.ini as string, fim: p.fim as string, rotulo: txt(p.rotulo, 120) ?? '', futuro: !!p.futuro }
  return { t, rota, periodo, pessoa: txt(o.pessoa, 120), empresa: txt(o.empresa, 200) }
}

export async function POST(req: NextRequest) {
  const user = await getAuthUser()
  if (!user) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  const bruto = await req.text()
  if (bruto.length > MAX_CORPO) return Response.json({ error: 'Pergunta muito longa' }, { status: 413 })
  let body: { pergunta?: unknown; contexto?: unknown }
  try { body = JSON.parse(bruto) } catch { return Response.json({ error: 'Formato inválido' }, { status: 400 }) }
  const pergunta = typeof body.pergunta === 'string' ? body.pergunta.trim() : ''
  if (!pergunta) return Response.json({ error: 'Escreva uma pergunta' }, { status: 400 })
  if (pergunta.length > MAX_PERGUNTA) return Response.json({ error: `A pergunta pode ter até ${MAX_PERGUNTA} caracteres` }, { status: 400 })
  if (excedeuLimite(user.id)) return Response.json({ error: 'Muitas perguntas em sequência. Aguarde um minuto.' }, { status: 429 })

  const admin = createAdminClient()
  const usuario = await carregarUsuario(admin, user.id, papelEfetivo)
  if (!usuario) return Response.json({ error: 'Não autenticado' }, { status: 401 })

  if (!ASSISTENTE_PARA_TODOS && usuario.papel !== 'admin') return Response.json({ error: 'O assistente ainda está em teste' }, { status: 403 })

  const hoje = hojeSaoPaulo()
  const H = ymd(hoje)
  const contexto = contextoValido(body.contexto)
  try {
    // 1) roteia só com os nomes (consulta leve) para saber o que carregar
    const base = await carregarBase(admin)
    const chaves = criarMotor({ hoje, agora: new Date(), usuario, dados: base }).necessidades(pergunta, contexto)
    // 2) carrega só os módulos da rota que o perfil pode ver, e responde
    const dados = await carregarDados(admin, usuario, H, chaves)
    const resposta = criarMotor({ hoje, agora: new Date(), usuario, dados }).perguntar(pergunta, contexto)

    // 3) log (pergunta, rota e correções; nunca os dados da resposta). Falha no log não impede a resposta.
    await admin.from('assistente_log').insert({
      user_id: user.id, pergunta, normalizada: norm(pergunta).slice(0, MAX_PERGUNTA), rota: resposta.rota,
      entendeu: resposta.entendeu, via_busca: !!resposta.viaBusca, correcoes: resposta.correcoes ?? null,
    }).then(() => undefined, () => undefined)

    return Response.json({ resposta })
  } catch (e) {
    console.error('[assistente]', e)
    return Response.json({ error: 'Não consegui consultar o sistema agora. Tente de novo em instantes.' }, { status: 500 })
  }
}

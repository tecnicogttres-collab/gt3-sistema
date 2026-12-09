// Adaptadores: leem as tabelas reais do GT3 e entregam ao motor no formato de tipos.ts.
// Regras de segurança:
//  • Só leitura (a única gravação do assistente é o log, feita na rota).
//  • Só carrega um conjunto de dados se o perfil pode consultar o módulo dono dele (mesma regra do menu).
//    Assim, mesmo um erro de roteamento no motor não teria o dado de outro módulo em mãos.
//  • Colunas mínimas: PDI sem notas/avaliações/ações detalhadas; Sugestões sem autor_id; Comprovantes não existem no banco.
//  • Os filtros pessoais também são aplicados aqui (PDI e revisões de trainee da própria pessoa; lembretes visíveis).
import type { createAdminClient } from '../supabase-admin'
import { getUsuariosDesativados } from '../usuarios-desativados'
import { enqueteParaMim } from '../enquetes-destinatarios'
import { dataConfirmada, type Period } from '../lembretes'
import { carregarConfirmacoes } from '../lembretes-server'
import { podeConsultar, ehGestao } from './permissoes'
import { situacaoAnalise, type WfContratante, type WfItem, type WfDados } from '../workflow-situacao'
import { carregarAusencias, ausenciaNoPeriodo, rotuloAusencia } from '../disponibilidade-ferias'
import { calcProgresso, nivelPrazo, etapasPendentes, type Etapas } from '../terceiras-status'
import { makeModel, ST as ST_CRONO, type Item as CronoItem } from '../../cronogramas/model'
import { lerDataLivre, pad } from './util'
import { DADOS_VAZIOS, type ChaveDados, type Dados, type Papel, type Usuario, type Tratativa } from './tipos'

type Admin = ReturnType<typeof createAdminClient>
type Linha = Record<string, unknown>

/** Módulo do sistema (app/lib/modules.ts) que "possui" cada conjunto de dados. */
const DONO: Partial<Record<ChaveDados, string>> = {
  homeOffice: 'homeoffice', ferias: 'ferias', aniversarios: 'aniversarios', ramais: 'ramais', designacoes: 'designacao_reprovados',
  revisoesTrainee: 'revisoes-trainee', revisoesBsa: 'revisao', prioridades: 'prioridades', pdis: 'pdi', pdiAcoes: 'pdi', pdiCiclos: 'pdi',
  lembretes: 'lembretes', enquetes: 'enquetes', legislacoes: 'legislacoes', sugestoes: 'sugestoes', observacoes: 'observacoes',
  retornoNr: 'retorno-de-nr', emails: 'emails', manuais: 'manuais', questionarios: 'questionarios', workflow: 'workflow-programas', cafe: 'cafe', terceiras: 'terceiras', anotacoesCic: 'anotacoes-cic', campanhas: 'campanhas', cronogramas: 'cronogramas',
  repositorio: 'repositorio-modelos', revisoesDocs: 'revisoes-docs', pgrArquivos: 'pgr-pcmso-ltcat', atas: 'atas', atasContratantes: 'atas-contratantes', medicoes: 'custo-servir', melhorias: 'coisas-a-fazer',
}

const s = (v: unknown) => (v == null ? '' : String(v))
/** Todo o texto de um JSON (seções de manual etc.), sem HTML — só para busca por palavra. */
function textoDe(v: unknown, acc: string[] = []): string {
  if (typeof v === 'string') acc.push(v.replace(/<[^>]+>/g, ' '))
  else if (Array.isArray(v)) v.forEach(x => textoDe(x, acc))
  else if (v && typeof v === 'object') Object.values(v).forEach(x => textoDe(x, acc))
  return acc.join(' ').replace(/\s+/g, ' ')
}
const dia = (v: unknown) => s(v).slice(0, 10)

/** Texto simples a partir de HTML ou texto, mantendo as quebras de linha. */
const limpo = (v: unknown, max = 3000) => s(v).replace(/<(br|\/p|\/div|\/li|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, max)

/** Demais campos escritos do registro: entram na busca e aparecem quando a resposta tem poucos itens. */
function comExtra<T extends object>(o: T, ...partes: [string, unknown][]): T & { extra?: string } {
  const extra = partes.map(([rotulo, v]) => { const x = limpo(v); return x ? `${rotulo}: ${x}` : '' }).filter(Boolean).join('\n')
  return extra ? { ...o, extra } : o
}

/** Cadastro Contratantes: campos de texto, tabelas e férias coletivas. */
async function lerContratantes(admin: Admin) {
  const { data } = await admin.from('contratantes').select('id, name, segment, fields, ferias_coletivas').order('name')
  const data_br = (v: unknown) => s(v).slice(0, 10).split('-').reverse().join('/')
  return ((data ?? []) as Linha[]).map(c => {
    const campos = (Array.isArray(c.fields) ? c.fields as Linha[] : []).filter(Boolean).map(f => {
      if (f.type !== 'table') return { rotulo: s(f.label), valor: limpo(f.value, 6000) }
      const cab = (Array.isArray(f.headers) ? f.headers : []).map(s)
      const linhas = (Array.isArray(f.rows) ? f.rows as unknown[] : []).map(r => {
        const cel = Array.isArray(r) ? r : Object.values((r ?? {}) as Linha)
        return cel.map((v, i) => { const x = limpo(v, 300); return x ? (cab[i] ? `${cab[i]}: ${x}` : x) : '' }).filter(Boolean).join(' · ')
      }).filter(Boolean)
      return { rotulo: s(f.label), valor: linhas.join('\n') }
    })
    const coletivas = (Array.isArray(c.ferias_coletivas) ? c.ferias_coletivas as Linha[] : []).filter(x => x?.inicio)
    if (coletivas.length) campos.push({ rotulo: 'Férias coletivas', valor: coletivas.map(x => [`${data_br(x.inicio)} a ${data_br(x.fim)}`, s(x.unidade), x.contato ? `contato: ${s(x.contato)}` : '', s(x.email)].filter(Boolean).join(' · ')).join('\n') })
    return { id: s(c.id), nome: s(c.name), segmento: s(c.segment), campos }
  })
}

async function todas(q: () => { range: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> }): Promise<Linha[]> {
  const PAGE = 1000, LOTE = 6
  const pagina = async (n: number) => {
    const { data, error } = await q().range(n * PAGE, (n + 1) * PAGE - 1)
    if (error) throw new Error(error.message)
    return (data ?? []) as Linha[]
  }
  let out = await pagina(0)
  let ultima = out.length
  for (let n = 1; ultima === PAGE; n += LOTE) {
    const lote = await Promise.all(Array.from({ length: LOTE }, (_, i) => pagina(n + i)))
    out = out.concat(...lote)
    ultima = lote[LOTE - 1].length
  }
  return out
}

/* ---------------- usuário ---------------- */
export async function carregarUsuario(admin: Admin, userId: string, papelEfetivo: (p: string | null) => Promise<string | null>): Promise<Usuario | null> {
  const { data } = await admin.from('profiles').select('id, nome, papel, modulos_permitidos, pdi_slug').eq('id', userId).maybeSingle()
  if (!data) return null
  const real = (data.papel as string | null) ?? 'colaborador'
  const efetivo = ((await papelEfetivo(real)) ?? real) as Papel
  const { data: pdis } = await admin.from('pdis').select('id').eq('colaborador_id', userId)
  const pdiIds = [...new Set([data.pdi_slug as string | null, ...(pdis ?? []).map(p => p.id as string)].filter(Boolean))] as string[]
  return {
    id: userId, nome: (data.nome as string) || 'Usuário', papel: efetivo,
    modulosPermitidos: (data.modulos_permitidos as string[] | null) ?? null,
    verComo: real === 'admin' && efetivo !== 'admin', pdiIds,
  }
}

/* ---------------- base (nomes para reconhecer pessoa e empresa) — cache de 5 minutos ---------------- */
type Base = Pick<Dados, 'pessoas' | 'contratantes' | 'prestadores'>
let cacheBase: { v: Base; ate: number } | null = null
export async function carregarBase(admin: Admin): Promise<Base> {
  if (cacheBase && Date.now() < cacheBase.ate) return cacheBase.v
  const [perfis, desativados, contr, emp, desigEmp, prio, revT, wfEmp] = await Promise.all([
    todas(() => admin.from('profiles').select('id, nome, papel').order('nome')),
    getUsuariosDesativados(admin),
    lerContratantes(admin),
    todas(() => admin.from('desig_empresas').select('nome')),
    todas(() => admin.from('designacoes').select('empresa')),
    admin.from('prioridades').select('empresa'),
    todas(() => admin.from('revisoes_trainee').select('empresa').order('id')),
    todas(() => admin.from('workflow_programas_analises').select('empresa')),
  ])
  const v: Base = {
    pessoas: perfis.filter(p => s(p.nome).trim()).map(p => ({ id: s(p.id), nome: s(p.nome).trim(), papel: (s(p.papel) || 'colaborador') as Papel, ativo: !desativados.has(s(p.id)) })),
    contratantes: contr,
    prestadores: [...new Set([...emp, ...desigEmp, ...((prio.data ?? []) as Linha[]), ...revT, ...wfEmp].map(x => s(x.nome ?? x.empresa).trim()).filter(Boolean))],
  }
  cacheBase = { v, ate: Date.now() + 5 * 60_000 }
  return v
}

/* ---------------- módulos ---------------- */
export async function carregarDados(admin: Admin, u: Usuario, hoje: string, chaves: ChaveDados[]): Promise<Dados> {
  const D: Dados = { ...DADOS_VAZIOS(), ...(await carregarBase(admin)) }
  if (chaves.includes('contratantes')) D.contratantes = await lerContratantes(admin)
  // os campos do cadastro só para quem vê Cadastro Contratantes (os nomes servem para reconhecer a empresa)
  if (!podeConsultar(u, 'cadastro')) D.contratantes = D.contratantes.map(c => ({ ...c, segmento: '', campos: [] }))
  const gestao = ehGestao(u)
  const quer = new Set(chaves.filter(k => !DONO[k] || podeConsultar(u, DONO[k]!)))
  const ano = +hoje.slice(0, 4)
  const tarefas: Promise<void>[] = []
  const t = (k: ChaveDados, f: () => Promise<void>) => { if (quer.has(k)) tarefas.push(f()) }

  t('homeOffice', async () => {
    const { data } = await admin.from('home_office_sheets').select('year, month_idx, rows').gte('year', ano - 1).lte('year', ano + 1)
    D.homeOffice = ((data ?? []) as Linha[]).flatMap(sh => ((sh.rows as Linha[]) ?? []).flatMap(r =>
      r.type === 'normal' ? ((r.entries as string[]) ?? []).filter(Boolean).map(nome => ({ data: `${sh.year}-${pad(+(sh.month_idx as number) + 1)}-${pad(+(r.day as number))}`, nome })) : []))
  })
  t('ferias', async () => {
    const { data } = await admin.from('ferias').select('pessoa, inicio, fim, tipo, observacao')
    D.ferias = ((data ?? []) as Linha[]).map(f => comExtra({ pessoa: s(f.pessoa), inicio: dia(f.inicio), fim: dia(f.fim), tipo: f.tipo === 'folga' ? 'folga' as const : 'ferias' as const }, ['Obs', f.observacao]))
  })
  // Igual ao módulo Aniversários (GET /api/aniversarios): aniversário vinculado ao login fica em profiles
  // (aniversario_dia/mes, sem contas desativadas) + pessoas sem conta na tabela aniversarios.
  t('aniversarios', async () => {
    const [{ data: vinc }, { data: livres }, desativados] = await Promise.all([
      admin.from('profiles').select('id, nome, aniversario_dia, aniversario_mes').not('aniversario_dia', 'is', null).not('aniversario_mes', 'is', null),
      admin.from('aniversarios').select('nome, dia, mes'),
      getUsuariosDesativados(admin),
    ])
    D.aniversarios = [
      ...((vinc ?? []) as Linha[]).filter(p => !desativados.has(s(p.id))).map(p => ({ nome: s(p.nome), dia: +(p.aniversario_dia as number), mes: +(p.aniversario_mes as number) })),
      ...((livres ?? []) as Linha[]).map(a => ({ nome: s(a.nome), dia: +(a.dia as number), mes: +(a.mes as number) })),
    ].filter(a => a.nome && a.dia >= 1 && a.mes >= 1)
  })
  t('ramais', async () => {
    const { data } = await admin.from('ramais').select('nome, numero, setor, observacao')
    D.ramais = ((data ?? []) as Linha[]).map(r => comExtra({ nome: s(r.nome), numero: s(r.numero), setor: s(r.setor) }, ['Obs', r.observacao]))
  })
  t('designacoes', async () => {
    const [rows, set, docs, sit] = await Promise.all([
      todas(() => admin.from('designacoes').select('id, empresa, contratante, setores, documentos, situacao_id, responsaveis, motivo, data_verificacao, tratativa, ciencia_por, criado_por, retorno_recebido, retorno_tipo, retorno_obs, retorno_em, ligacao_em, finalizacao_obs').order('created_at', { ascending: false })),
      admin.from('desig_setores').select('id, nome'), admin.from('desig_documentos').select('id, nome'), admin.from('desig_situacoes').select('id, nome'),
    ])
    const mapa = (r: { data: unknown[] | null }) => new Map(((r.data ?? []) as Linha[]).map(x => [s(x.id), s(x.nome)]))
    const mS = mapa(set), mD = mapa(docs), mSit = mapa(sit)
    const arr = (v: unknown) => (Array.isArray(v) ? v : []) as string[]
    D.designacoes = rows.map(d => comExtra({
      id: s(d.id), empresa: s(d.empresa), contratante: s(d.contratante),
      setores: arr(d.setores).map(x => mS.get(x) ?? '').filter(Boolean), documentos: arr(d.documentos).map(x => mD.get(x) ?? '').filter(Boolean),
      situacao: mSit.get(s(d.situacao_id)) ?? '', responsaveis: arr(d.responsaveis), motivo: s(d.motivo), data: dia(d.data_verificacao),
      tratativa: s(d.tratativa) as Tratativa, cienciaPor: arr(d.ciencia_por), criadoPor: s(d.criado_por), retornoRecebido: !!d.retorno_recebido,
    }, ['Retorno da empresa', d.retorno_recebido ? [dia(d.retorno_em).split('-').reverse().join('/'), s(d.retorno_tipo), s(d.retorno_obs)].filter(Boolean).join(' · ') : ''], ['Ligação/WhatsApp', d.ligacao_em ? dia(d.ligacao_em).split('-').reverse().join('/') : ''], ['Finalização', d.finalizacao_obs]))
  })
  t('revisoesTrainee', async () => {
    const nomes = new Map(D.pessoas.map(p => [p.id, p.nome]))
    const rows = await todas(() => { let q = admin.from('revisoes_trainee').select('id, data, empresa, colaborador, documento, status, criado_por, revisado_por, observacoes, nota_revisor'); if (u.papel === 'trainee') q = q.eq('criado_por', u.id); return q.order('id') })
    D.revisoesTrainee = rows.map(r => comExtra({ id: s(r.id), data: dia(r.data), empresa: s(r.empresa), colaborador: s(r.colaborador), documento: s(r.documento), status: s(r.status), criadoPor: s(r.criado_por), criadoPorNome: nomes.get(s(r.criado_por)) ?? '', revisadoPorNome: nomes.get(s(r.revisado_por)) ?? '' }, ['Observações', r.observacoes], ['Nota de quem revisou', r.nota_revisor]))
  })
  t('revisoesBsa', async () => {
    const { data } = await admin.from('controle_revisao_sheets').select('year, month_idx, revisions').gte('year', ano - 1)
    D.revisoesBsa = ((data ?? []) as Linha[]).flatMap(sh => ((sh.revisions as Linha[]) ?? []).map(r => ({
      data: lerDataLivre(s(r.data)) ?? `${sh.year}-${pad(+(sh.month_idx as number) + 1)}-01`, documento: s(r.documento), empresa: s(r.empresa), responsavel: s(r.responsavel), inconsistencia: s(r.inconsistencia), resolvido: !!r.resolvido,
    })))
  })
  t('escalaBsa', async () => {
    const { data } = await admin.from('controle_revisao_sheets').select('year, month_idx, schedule').gte('year', ano - 1)
    D.escalaBsa = ((data ?? []) as Linha[]).flatMap(sh => ((sh.schedule as Linha[]) ?? []).map(r => ({
      data: `${sh.year}-${pad(+(sh.month_idx as number) + 1)}-${pad(+(r.day as number))}`, pessoa: s(r.person), tipo: s(r.type), rotulo: s(r.label),
    })))
  })
  t('prioridades', async () => {
    const { data } = await admin.from('prioridades').select('id, empresa, contratante, responsavel, status_feed, created_at, updated_at')
    D.prioridades = ((data ?? []) as Linha[]).map(p => {
      const feed = (Array.isArray(p.status_feed) ? p.status_feed : []) as Linha[]
      const ult = feed.slice().sort((a, b) => +(b.data as number) - +(a.data as number))[0]
      return { id: s(p.id), empresa: s(p.empresa), contratante: s(p.contratante), responsavel: s(p.responsavel), ultimoStatus: s(ult?.texto), criadoEm: dia(p.created_at), atualizadoEm: dia(p.updated_at) }
    })
  })
  // PDI: gestão vê todos; os demais só o próprio (filtrado já na consulta). Nada de notas, avaliações ou textos das ações.
  const meusPdis = u.pdiIds.length ? u.pdiIds : ['__nenhum__']
  t('pdis', async () => {
    const q = admin.from('pdis').select('id, nome, colaborador_id')
    const { data } = gestao ? await q : await q.in('id', meusPdis)
    D.pdis = ((data ?? []) as Linha[]).map(p => ({ id: s(p.id), nome: s(p.nome), colaboradorId: (p.colaborador_id as string | null) ?? null }))
  })
  t('pdiAcoes', async () => {
    const q = admin.from('pdi_acoes').select('pdi_id, competencia, termino, status')
    const { data } = gestao ? await q : await q.in('pdi_id', meusPdis)
    D.pdiAcoes = ((data ?? []) as Linha[]).map(a => ({ pdiId: s(a.pdi_id), competencia: s(a.competencia), termino: lerDataLivre(s(a.termino)), terminoTxt: s(a.termino), status: s(a.status) }))
  })
  t('pdiCiclos', async () => {
    const q = admin.from('pdi_ciclos').select('pdi_id, data_conversa, numero_ciclo')
    const { data } = gestao ? await q : await q.in('pdi_id', meusPdis)
    D.pdiCiclos = ((data ?? []) as Linha[]).map(c => ({ pdiId: s(c.pdi_id), dataConversa: (c.data_conversa as string | null) ?? null, numero: +(c.numero_ciclo as number) }))
  })
  t('lembretes', async () => {
    const { data } = await admin.from('lembretes').select('id, titulo, periodo, data_inicio, hora_inicio, dia_semana, semana_ordinal, visibilidade, destinatarios, criado_por, descricao')
    // Colaborador/trainee: só os dele (criou ou é destinatário). Gestão: os dele + os da equipe, como a tela
    // (/api/lembretes/outros): admin vê os de todos; gestor vê os de colaborador/trainee. O motor refina o recorte.
    const papelDe = new Map(D.pessoas.map(p => [p.id, p.papel]))
    const vis = ((data ?? []) as Linha[]).filter(r => {
      const dest = (r.destinatarios as string[] | null) ?? []
      if (r.criado_por === u.id || dest.includes(u.id)) return true
      if (!ehGestao(u)) return false
      if ((s(r.visibilidade) || 'todos') === 'todos') return true
      const dono = papelDe.get(s(r.criado_por))
      return u.papel === 'admin' || dono === 'colaborador' || dono === 'trainee'
    })
    const conf = await carregarConfirmacoes(admin, vis.map(r => ({ id: s(r.id), periodo: s(r.periodo) as Period })), hoje)
    const { data: adi } = await admin.from('lembretes_adiamentos').select('lembrete_id, mostrar_a_partir_de').eq('usuario_id', u.id)
    const mAdi = new Map(((adi ?? []) as Linha[]).map(a => [s(a.lembrete_id), dia(a.mostrar_a_partir_de)]))
    D.lembretes = vis.map(r => {
      const oc = { periodo: s(r.periodo) as Period, data_inicio: dia(r.data_inicio), hora_inicio: (r.hora_inicio as string | null) ?? null, dia_semana: (r.dia_semana as number | null) ?? null, semana_ordinal: (r.semana_ordinal as number | null) ?? null }
      return comExtra({
        id: s(r.id), titulo: s(r.titulo), periodo: oc.periodo, dataInicio: oc.data_inicio, horaInicio: oc.hora_inicio, diaSemana: oc.dia_semana, semanaOrdinal: oc.semana_ordinal,
        visibilidade: (s(r.visibilidade) || 'todos') as 'todos' | 'proprio' | 'selecionados', criadoPor: (r.criado_por as string | null) ?? null, destinatarios: (r.destinatarios as string[] | null) ?? [],
        confirmadas: conf.filter(c => c.lembrete_id === r.id).map(c => dataConfirmada(oc, c)).filter(Boolean) as string[], adiamento: mAdi.get(s(r.id)) ?? null,
      }, ['Descrição', r.descricao])
    })
  })
  t('enquetes', async () => {
    let q = admin.from('enquetes').select('id, titulo, status, encerramento, publico_alvo, destinatarios, descricao')
    if (!gestao) q = q.neq('status', 'draft')
    const [{ data }, resp] = await Promise.all([q, todas(() => admin.from('enquete_respostas').select('enquete_id, usuario_id'))])
    const por: Record<string, Set<string>> = {}
    resp.forEach(r => { (por[s(r.enquete_id)] ??= new Set()).add(s(r.usuario_id)) })
    D.enquetes = ((data ?? []) as Linha[]).map(e => {
      const alvo = { publico_alvo: (e.publico_alvo as string | null) ?? null, destinatarios: (e.destinatarios as string[] | null) ?? null }
      const st = s(e.status)
      return comExtra({ id: s(e.id), titulo: s(e.titulo), status: (st === 'active' || st === 'closed' ? st : 'draft') as 'active' | 'closed' | 'draft', encerramento: e.encerramento ? dia(e.encerramento) : null, paraMim: enqueteParaMim(alvo, u.id, u.papel), jaVotei: !!por[s(e.id)]?.has(u.id), totalRespostas: por[s(e.id)]?.size ?? 0 }, ['Descrição', e.descricao])
    })
  })
  t('legislacoes', async () => {
    const [{ data }, { data: lidas }, { data: cats }] = await Promise.all([
      admin.from('legislacoes').select('id, titulo, categoria, autor_nome, data, destinatarios, created_at, descricao, link'),
      admin.from('legislacoes_lidas').select('legislacao_id').eq('user_id', u.id),
      admin.from('legislacoes_categorias').select('id, label'),
    ])
    const lida = new Set(((lidas ?? []) as Linha[]).map(l => s(l.legislacao_id)))
    const cat = new Map(((cats ?? []) as Linha[]).map(c => [s(c.id), s(c.label)]))
    D.legislacoes = ((data ?? []) as Linha[]).map(l => {
      const dest = (l.destinatarios as string[] | null) ?? []
      return comExtra({ id: s(l.id), titulo: s(l.titulo), categoria: cat.get(s(l.categoria)) ?? s(l.categoria), data: lerDataLivre(s(l.data)) ?? dia(l.created_at), paraMim: dest.includes('todos') || dest.includes(u.papel) || dest.includes(u.id), lida: lida.has(s(l.id)), autor: s(l.autor_nome) }, ['Descrição', l.descricao], ['Link', l.link])
    })
  })
  t('sugestoes', async () => {
    // autor_id NUNCA é lido: as sugestões são anônimas
    const { data } = await admin.from('sugestoes').select('id, texto, created_at, lida')
    D.sugestoes = ((data ?? []) as Linha[]).map(x => ({ id: s(x.id), texto: s(x.texto), data: dia(x.created_at), lida: !!x.lida }))
  })
  t('observacoes', async () => {
    const rows = await todas(() => admin.from('observacoes').select('id, categoria, subtab, coluna, motivo, parecer, status_edicao, atualizado_em, updated_at, group_name'))
    D.observacoes = rows.map(o => comExtra({ id: s(o.id), categoria: s(o.categoria), subtab: s(o.subtab), coluna: s(o.coluna), motivo: s(o.motivo), parecer: s(o.parecer), atualizado: dia(o.atualizado_em || o.updated_at), pendente: o.status_edicao === 'pendente_validacao' }, ['Grupo', o.group_name]))
  })
  t('retornoNr', async () => {
    const { data } = await admin.from('rnr_treinamentos').select('nome, descricao, itens, ativo').eq('ativo', true)
    D.retornoNr = ((data ?? []) as Linha[]).map(r => ({ nome: s(r.nome), descricao: s(r.descricao), exigencias: (Array.isArray(r.itens) ? r.itens as Linha[] : []).map(i => s(i.texto).trim()).filter(Boolean) }))
  })
  t('emails', async () => {
    const { data } = await admin.from('email_templates').select('title, client, category, subject, tags, updated_at, corpo, notes')
    D.emails = ((data ?? []) as Linha[]).map(e => comExtra({ titulo: s(e.title), cliente: s(e.client), categoria: s(e.category), assunto: s(e.subject), tags: (Array.isArray(e.tags) ? e.tags : []).map(String), atualizado: dia(e.updated_at) }, ['Texto', e.corpo], ['Notas', e.notes]))
  })
  t('manuais', async () => {
    const [{ data }, { data: cats }] = await Promise.all([admin.from('manuais_documentos').select('titulo, categoria_id, secoes, conteudo, periodicidade, updated_at, ativo').eq('ativo', true), admin.from('manuais_categorias').select('id, nome')])
    const cat = new Map(((cats ?? []) as Linha[]).map(c => [s(c.id), s(c.nome)]))
    // Seções estruturadas (label + itens) só nos manuais em formato de checklist; o manual de NRs (tabela) segue só como texto.
    const secoesDe = (v: unknown) => Array.isArray(v) ? (v as { label?: unknown; items?: unknown }[]).filter(x => x && typeof x.label === 'string' && Array.isArray(x.items)).map(x => ({ label: x.label as string, items: (x.items as unknown[]).map(String).filter(i => i.trim()) })) : undefined
    D.manuais = ((data ?? []) as Linha[]).map(m => ({ titulo: s(m.titulo), categoria: cat.get(s(m.categoria_id)) ?? '', atualizado: dia(m.updated_at), conteudo: textoDe([m.secoes, m.conteudo, m.periodicidade]).slice(0, 12000), periodicidade: s(m.periodicidade) || undefined, secoes: secoesDe(m.secoes) }))
  })
  t('questionarios', async () => {
    const [{ data }, conv] = await Promise.all([admin.from('questionarios').select('id, titulo, publico, status, created_at'), todas(() => admin.from('questionario_convites').select('questionario_id, status'))])
    D.questionarios = ((data ?? []) as Linha[]).map(q => {
      const cs = conv.filter(c => c.questionario_id === q.id)
      return { titulo: s(q.titulo), publico: s(q.publico), status: s(q.status), enviados: cs.filter(c => c.status !== 'pendente').length, respondidos: cs.filter(c => c.status === 'respondido').length, criadoEm: dia(q.created_at) }
    })
  })
  // Workflow Programas: todas as análises (a tela mostra a todos) + catálogo para calcular a situação
  // com a MESMA função da tela (app/lib/workflow-situacao.ts).
  t('workflow', async () => {
    const [rows, { data: cfg }] = await Promise.all([
      todas(() => admin.from('workflow_programas_analises').select('id, empresa, cnpj, finalizada, data_final, criado_por_nome, created_at, dados').order('updated_at', { ascending: false })),
      admin.from('workflow_programas_config').select('dados').eq('id', 1).maybeSingle(),
    ])
    const cat = ((cfg?.dados ?? {}) as { contratantes?: (WfContratante & { nome?: string; unidade?: string })[]; itens?: WfItem[] })
    const contratantes = cat.contratantes ?? [], itens = cat.itens ?? []
    const nomeC = new Map(contratantes.map(c => [c.id, [c.nome, c.unidade].filter(Boolean).join(' - ')]))
    D.workflow = rows.map(r => {
      const dd = (r.dados ?? {}) as Partial<WfDados> & { contratanteId?: string; documentos?: string[]; data?: string; responsavel?: string }
      const dados: WfDados = { contratanteIds: Array.isArray(dd.contratanteIds) ? dd.contratanteIds : (dd.contratanteId ? [dd.contratanteId] : []), documentos: dd.documentos, respostas: dd.respostas ?? {} }
      const sit = situacaoAnalise(dados, contratantes, itens)
      return comExtra({
        id: s(r.id), empresa: s(r.empresa), cnpj: s(r.cnpj), finalizada: !!r.finalizada,
        data: (r.finalizada ? lerDataLivre(s(r.data_final)) : null) ?? lerDataLivre(s(dd.data)) ?? dia(r.created_at),
        documentos: Array.isArray(dd.documentos) && dd.documentos.length ? dd.documentos : ['PGR', 'PCMSO'],
        contratantes: dados.contratanteIds.map(id => nomeC.get(id) ?? '').filter(Boolean),
        responsavel: s(dd.responsavel) || s(r.criado_por_nome), situacao: sit.k, situacaoTexto: sit.t,
      }, ['Observações da análise', Object.values((dd.respostas ?? {}) as Record<string, { obs?: string }>).map(x => s(x?.obs).trim()).filter(Boolean).join('\n')])
    })
  })
  // Café: escala por semana (seg–sex), manhã e tarde. A semana que vira o mês aparece nas duas planilhas
  // (a tela copia os nomes) — fica uma só. Ausência (férias/folga) calculada como a tela avisa.
  t('cafe', async () => {
    const [{ data }, ausencias] = await Promise.all([
      admin.from('cafe_sheets').select('year, month_idx, weeks').gte('year', ano - 1).lte('year', ano + 1),
      carregarAusencias(admin),
    ])
    const porSemana = new Map<string, { semana: string; sexta: string; manha: string; tarde: string }>()
    for (const sh of (data ?? []) as Linha[]) for (const w of ((sh.weeks as Linha[]) ?? [])) {
      const semana = s(w.weekKey); if (!/^\d{4}-\d{2}-\d{2}$/.test(semana)) continue
      const [y, m, d] = semana.split('-').map(Number); const sx = new Date(y, m - 1, d + 4)
      const sexta = `${sx.getFullYear()}-${pad(sx.getMonth() + 1)}-${pad(sx.getDate())}`
      const atual = porSemana.get(semana)
      porSemana.set(semana, { semana, sexta, manha: s(w.manha).trim() || atual?.manha || '', tarde: s(w.tarde).trim() || atual?.tarde || '' })
    }
    D.cafe = [...porSemana.values()].sort((a, b) => a.semana.localeCompare(b.semana)).map(w => {
      const am = ausenciaNoPeriodo(w.manha, w.semana, w.sexta, ausencias), at = ausenciaNoPeriodo(w.tarde, w.semana, w.sexta, ausencias)
      return { ...w, ausenciaManha: am ? rotuloAusencia(am) : null, ausenciaTarde: at ? rotuloAusencia(at) : null }
    })
  })
  // Cadastro Terceiras: todas (a tela mostra a todos). Progresso e cor de atraso pela MESMA lib da tela.
  t('terceiras', async () => {
    const rows = await todas(() => admin.from('terceiras').select('id, razao_social, contato, data, sem_prazo, status, arquivado_em, etapas, subcontratante, observacao, contratante:terceiras_contratantes(nome, requer_cc)').order('created_at', { ascending: false }))
    const agoraMs = new Date(`${hoje}T12:00:00`).getTime()
    D.terceiras = rows.map(r => {
      const contr = (Array.isArray(r.contratante) ? r.contratante[0] : r.contratante) as { nome?: string; requer_cc?: boolean } | null
      const base = { etapas: (r.etapas ?? {}) as Etapas, contratante: contr ? { requer_cc: !!contr.requer_cc } : null, sem_prazo: !!r.sem_prazo, status: (s(r.status) || 'ativo') as 'ativo' | 'concluido' | 'nao_evoluiu', data: dia(r.data) }
      return comExtra({ id: s(r.id), razaoSocial: s(r.razao_social), contratante: s(contr?.nome), contato: s(r.contato), data: base.data, status: base.status, semPrazo: base.sem_prazo, progresso: calcProgresso(base), nivel: nivelPrazo(base, agoraMs), pendentes: etapasPendentes(base).map(e => `${e.label} (${e.estado.toLowerCase()})`), arquivadoEm: r.arquivado_em ? dia(r.arquivado_em) : null, subcontratante: s(r.subcontratante) }, ['Contato', r.contato], ['Subcontratante', r.subcontratante], ['Observação', r.observacao])
    })
  })
  t('anotacoesCic', async () => {
    const rows = await todas(() => admin.from('anotacoes_cic').select('id, nome, periodo, dados'))
    D.anotacoesCic = rows.flatMap(p => (((p.dados as Linha)?.empresas as Linha[]) ?? []).flatMap(e => ((e.concessoes as Linha[]) ?? []).map(c => ({
      pastaId: s(p.id), pasta: s(p.nome), periodo: s(p.periodo), empresa: s(e.nome), tipo: s(c.tipo), documento: s(c.documento), pessoa: s(c.pessoa), situacao: s(c.situacao), concedidoPor: s(c.concedido_por), obs: s(c.obs), anotadoPor: s(c.anotado_por_nome), anotadoEm: c.anotado_em ? dia(c.anotado_em) : '',
    }))))
  })
  t('campanhas', async () => {
    const [{ data }, { data: lidas }] = await Promise.all([
      admin.from('campanhas').select('id, titulo, categoria, data, destinatarios, autor_nome, descricao, link'),
      admin.from('campanhas_lidas').select('campanha_id').eq('user_id', u.id),
    ])
    const lida = new Set(((lidas ?? []) as Linha[]).map(l => s(l.campanha_id)))
    D.campanhas = ((data ?? []) as Linha[]).map(c => { const dest = (c.destinatarios as string[] | null) ?? []; return comExtra({ id: s(c.id), titulo: s(c.titulo), categoria: s(c.categoria), data: dia(c.data), paraMim: dest.includes('todos') || dest.includes(u.papel) || dest.includes(u.id), lida: lida.has(s(c.id)), autor: s(c.autor_nome) }, ['Descrição', c.descricao], ['Link', c.link]) })
  })
  // Cronogramas: status e atraso de cada etapa pelo MESMO modelo da tela (app/cronogramas/model.ts)
  t('cronogramas', async () => {
    const { data } = await admin.from('cronogramas').select('id, cliente, projeto, modelo, itens').eq('modelo', false)
    const hj = new Date(`${hoje}T00:00:00`)
    D.cronogramas = ((data ?? []) as Linha[]).flatMap(cr => {
      const itens = (Array.isArray(cr.itens) ? cr.itens : []) as CronoItem[]
      const m = makeModel(itens, hj)
      return itens.map(it => { const [ini, fim] = m.span(it); const st = m.status(it); return comExtra({ cronoId: s(cr.id), cliente: s(cr.cliente), projeto: s(cr.projeto), etapaId: s(it.id), titulo: s(it.t), status: st, statusTexto: ST_CRONO[st]?.l ?? st, atrasado: !!m.late(it), ini: ini ?? null, fim: fim ?? null, resp: (it.resp ?? []).map(x => x === 'C' ? 'cliente' : 'GT3').join(' e '), grupo: m.isGrp(it) }, ['Observação', (it as { obs?: string }).obs]) })
    })
  })
  t('repositorio', async () => {
    const [{ data }, { data: abas }] = await Promise.all([admin.from('repositorio_modelos').select('id, nome, categoria, tipo, filename, criado_por_nome, updated_at'), admin.from('repositorio_abas').select('id, label')])
    const aba = new Map(((abas ?? []) as Linha[]).map(a => [s(a.id), s(a.label)]))
    D.repositorio = ((data ?? []) as Linha[]).map(r => ({ id: s(r.id), nome: s(r.nome), categoria: s(r.categoria), aba: aba.get(s(r.tipo)) ?? s(r.tipo), arquivo: s(r.filename), atualizado: dia(r.updated_at), autor: s(r.criado_por_nome) }))
  })
  // Revisões Documentos: mesma contagem de pendências da tela (marcado e não corrigido)
  t('revisoesDocs', async () => {
    const rows = await todas(() => admin.from('revisoes_docs').select('id, nome, criado_por, criado_por_nome, created_at, dados'))
    D.revisoesDocs = rows.map(r => {
      const dd = (r.dados ?? {}) as { registros?: { valores?: Record<string, unknown>; corrigido?: boolean }[]; status?: string; onde_parei?: string }
      const regs = dd.registros ?? []
      const escritos = regs.map(g => Object.values(g.valores ?? {}).filter(v => typeof v === 'string' && v.trim()).join(' · ')).filter(Boolean).join('\n')
      return comExtra({ id: s(r.id), nome: s(r.nome), criadoPor: s(r.criado_por), criadoPorNome: s(r.criado_por_nome), status: (dd.status === 'finalizada' ? 'finalizada' : 'ativa') as 'ativa' | 'finalizada', registros: regs.length, pendencias: regs.filter(g => Object.values(g.valores ?? {}).some(v => v === true) && !g.corrigido).length, ondeParei: s(dd.onde_parei), criadoEm: dia(r.created_at) }, ['Registros', escritos])
    })
  })
  t('pgrArquivos', async () => {
    const { data } = await admin.from('pgr_arquivos').select('id, name, notes, situations, contratantes, created_at')
    const nomeC = new Map(D.contratantes.map(c => [c.id, c.nome]))
    D.pgrArquivos = ((data ?? []) as Linha[]).map(a => ({ id: s(a.id), nome: s(a.name), notas: s(a.notes), situacoes: ((a.situations as string[] | null) ?? []).map(x => x === 'aprovado' ? 'aprovado' : x === '60dias' ? '60 dias' : 'todas'), contratantes: ((a.contratantes as string[] | null) ?? []).map(id => id === 'all' ? 'todas' : nomeC.get(id) ?? id), criadoEm: dia(a.created_at) }))
  })
  // Atas: colaborador/trainee só veem atas GT3 validadas (igual à API da tela)
  // O conteúdo da ata é uma lista JSON de tópicos (assunto, prazo, responsável, status, andamento); atas antigas são só texto/HTML.
  const topicosDe = (v: unknown) => {
    let arr: unknown = v
    if (typeof v === 'string') { try { arr = JSON.parse(v) } catch { return [] } }
    if (!Array.isArray(arr)) return []
    return (arr as Linha[]).filter(x => x && typeof x === 'object' && s(x.titulo).trim()).map(x => ({
      titulo: s(x.titulo).trim(), descricao: s(x.descricao).trim().slice(0, 600), andamento: s(x.andamentoGeral).trim().slice(0, 600), contratante: s(x.contratante).trim(),
      prazo: /^\d{4}-\d{2}-\d{2}/.test(s(x.prazo)) ? s(x.prazo).slice(0, 10) : null, responsavel: s(x.responsavel).trim(), status: s(x.status).trim(), finalizado: x.finalizado === true,
    }))
  }
  const lerAtas = async (tabela: string, soValidadas: boolean) => {
    let q = admin.from(tabela).select('id, titulo, data, status, cliente, numero_ata, participantes, conteudo, autor:profiles!autor_id(nome)').order('data', { ascending: false }).limit(500)
    if (soValidadas) q = q.eq('status', 'Validada')
    const { data } = await q
    return ((data ?? []) as Linha[]).map(a => { const au = (Array.isArray(a.autor) ? a.autor[0] : a.autor) as { nome?: string } | null; return { id: s(a.id), titulo: s(a.titulo), data: dia(a.data), status: s(a.status), cliente: s(a.cliente), numero: s(a.numero_ata), participantes: Array.isArray(a.participantes) ? (a.participantes as unknown[]).map(x => typeof x === 'string' ? x : s((x as Linha)?.nome)).join(', ') : s(a.participantes), autor: s(au?.nome), conteudo: textoDe(a.conteudo).slice(0, 20000), topicos: topicosDe(a.conteudo) } })
  }
  t('atas', async () => { D.atas = await lerAtas('atas', u.papel === 'colaborador' || u.papel === 'trainee') })
  t('atasContratantes', async () => { D.atasContratantes = await lerAtas('atas_contratantes', false) })
  // Custo de Operação: medições. Colaborador/trainee só as próprias; gestão todas.
  t('medicoes', async () => {
    const desde = `${ano - 1}${hoje.slice(4)}`
    const [rows, { data: docs }, { data: grupos }] = await Promise.all([
      todas(() => { let q = admin.from('cs_medicoes').select('documento_id, grupo_id, duracao_ms, resultado, situacao, avaliador_id, created_at, motivo').gte('created_at', desde); if (!gestao) q = q.eq('avaliador_id', u.id); return q }),
      admin.from('cs_documentos').select('id, nome'), admin.from('cs_grupos').select('id, nome'),
    ])
    const nd = new Map(((docs ?? []) as Linha[]).map(x => [s(x.id), s(x.nome)])), ng = new Map(((grupos ?? []) as Linha[]).map(x => [s(x.id), s(x.nome)]))
    const nomes = new Map(D.pessoas.map(p => [p.id, p.nome]))
    D.medicoes = rows.map(m => comExtra({ documento: nd.get(s(m.documento_id)) ?? '', grupo: ng.get(s(m.grupo_id)) ?? '', minutos: Math.round((+(m.duracao_ms as number) / 60000) * 10) / 10, resultado: s(m.resultado), situacao: s(m.situacao), avaliadorId: s(m.avaliador_id), avaliador: nomes.get(s(m.avaliador_id)) ?? '', data: dia(m.created_at) }, ['Motivo', m.motivo]))
  })
  t('melhorias', async () => {
    const [{ data }, { data: mods }] = await Promise.all([admin.from('caf_itens').select('id, modulo_id, texto, status, origem, autor, criado_em'), admin.from('caf_modulos').select('id, nome')])
    const nm = new Map(((mods ?? []) as Linha[]).map(x => [s(x.id), s(x.nome)]))
    D.melhorias = ((data ?? []) as Linha[]).filter(i => gestao || s(i.autor).trim() === u.nome.trim()).map(i => ({ id: s(i.id), modulo: nm.get(s(i.modulo_id)) ?? '', texto: s(i.texto), status: (i.status === 'finalizado' ? 'finalizado' : 'ativo') as 'ativo' | 'finalizado', origem: s(i.origem), autor: s(i.autor), criadoEm: dia(i.criado_em) }))
  })
  if (quer.has('frase')) tarefas.push((async () => {
    const { data } = await admin.from('frases_rotacao').select('frase_id').eq('data', hoje).maybeSingle()
    if (!data) return
    const { data: f } = await admin.from('frases').select('texto, autor').eq('id', data.frase_id).maybeSingle()
    if (f) D.frase = { texto: s(f.texto), autor: s(f.autor) }
  })())

  await Promise.all(tarefas)
  return D
}

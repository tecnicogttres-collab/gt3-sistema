// Simulação de ~500 perguntas POR MÓDULO, com GABARITO calculado direto dos dados (sem usar o motor).
// Cada pergunta é sorteada de: intenção × entidade (empresa, pessoa, documento, período) × sinônimos ×
// enfeites × erros de digitação. Confere a rota, o NÚMERO de registros e, quando é um registro só, o atalho.
import { describe, it, expect } from 'vitest'
import { criarMotor, textoPlano } from '../motor'
import type { Dados, Resposta } from '../tipos'
import { ocorrenciaVigente, isLembreteOverdue, type Period } from '../../lembretes'
import { HOJE, AGORA, H, dadosRicos, usuario, EQUIPE, CHAMADA, PRESTADORES, CONTRATANTES, nomeDe } from './ricos'

let seed = 1
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]
const dias = (a: string, b: string) => Math.round((new Date(b + 'T12:00').getTime() - new Date(a.slice(0, 10) + 'T12:00').getTime()) / 864e5)
const dentro = (d: string | null, ini: string, fim: string) => !!d && d.slice(0, 10) >= ini && d.slice(0, 10) <= fim

const PRE = ['', '', '', '', 'por favor, ', 'vc pode me dizer ', 'me mostra ', 'quero saber ', 'oi, ', 'me passa ', 'preciso saber ', 'consegue me passar ', 'me traz a listagem de ']
const SUF = ['', '', '?', '?', ' por favor', ' pfv', ' rapidinho']
function typo(s: string) {
  const ws = s.split(' '); const idx = ws.map((w, i) => [w, i] as [string, number]).filter(([w]) => w.length >= 7 && /^[a-zà-ú]+$/.test(w)); if (!idx.length) return s
  const [w, i] = pick(idx); const k = 1 + Math.floor(rnd() * (w.length - 3)); ws[i] = w.slice(0, k) + w[k + 1] + w[k] + w.slice(k + 2); return ws.join(' ')
}
const de = (nome: string) => /a$/.test(nome.split(' ')[0]) ? 'da' : 'do'
const vestir = (q: string) => { let x = q; if (rnd() < 0.15) x = typo(x); return `${pick(PRE)}${x}${pick(SUF)}` }

type Caso = { quem: string; q: string; rota: RegExp; n?: number; link?: RegExp; tem?: RegExp }
type Intencao = () => Caso | null

const motores = new Map<string, { perguntar: (q: string, c: null) => Resposta }>()
const dadosDe = new Map<string, Dados>()
function dados(quem: string) { if (!dadosDe.has(quem)) dadosDe.set(quem, dadosRicos(usuario(quem))); return dadosDe.get(quem)! }
function bot(quem: string) { if (!motores.has(quem)) { const u = usuario(quem); motores.set(quem, criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: dados(quem) })) } return motores.get(quem)! }
const numero = (r: Resposta) => { const m = String(r.valor ?? '').replace(/\./g, '').match(/^(\d+)/); return m ? +m[1] : null }

function rodar(intencoes: Intencao[], total = 500, semente = 7): string[] {
  seed = semente; const falhas: string[] = []; let feitos = 0, tent = 0
  while (feitos < total && tent++ < total * 5) {
    const c = pick(intencoes)(); if (!c) continue; feitos++
    let r: Resposta
    try { r = bot(c.quem).perguntar(c.q, null) } catch (e) { falhas.push(`💥 [${c.quem}] ${c.q}: ${(e as Error).message}`); continue }
    const prob: string[] = []
    if (!c.rota.test(String(r.rota))) prob.push(`rota ${r.rota}`)
    if (c.n !== undefined && numero(r) !== c.n) prob.push(`contou ${numero(r)} (certo: ${c.n})`)
    if (c.link && !c.link.test(r.acao?.link ?? '')) prob.push(`atalho ${r.acao?.link} ≠ ${c.link}`)
    if (c.tem && !c.tem.test(textoPlano(r))) prob.push(`sem ${c.tem}`)
    if (prob.length) falhas.push(`✗ [${c.quem}] ${c.q} → ${prob.join('; ')} :: ${textoPlano(r).slice(0, 150)}`)
  }
  expect(feitos).toBeGreaterThanOrEqual(total * 0.95)
  return [...new Set(falhas)]
}

/* ---------------- períodos que filtram pela data do registro (todos no passado) ---------------- */
const PER_PASSADO: [string, string, string][] = [
  ['em novembro', '2026-11-01', '2026-11-30'], ['no mês passado', '2026-11-01', '2026-11-30'], ['em outubro', '2026-10-01', '2026-10-31'],
  ['na semana passada', '2026-11-30', '2026-12-06'], ['em setembro de 2026', '2026-09-01', '2026-09-30'], ['de 01/11 a 15/11', '2026-11-01', '2026-11-15'],
]
const SITUACAO_HOJE = ['', '', ' hoje', ' agora', ' no momento', ' atualmente', ' esta semana', ' este mês']

/* ================= DESIGNAÇÕES ================= */
describe('Designação de Reprovados — 500 perguntas com gabarito', () => {
  const D = dados('Marcio').designacoes
  const ativa = (d: typeof D[0]) => !['resolvido', 'excluido', 'sem_definicao'].includes(d.tratativa)
  const vencida = (d: typeof D[0]) => ativa(d) && dias(d.data, H) + 1 >= 3
  const daEmp = (d: typeof D[0], e: string) => d.empresa === e
  const daPessoa = (d: typeof D[0], id: string) => d.responsaveis.includes(id)
  const STATUS: [string[], (d: typeof D[0]) => boolean][] = [
    [['ativas', 'em aberto', 'pendentes', 'não resolvidas', 'não finalizadas'], ativa],
    [['vencidas', 'atrasadas', 'urgentes', 'em atraso', 'fora do prazo'], vencida],
    [['aguardando ciência', 'sem ciência'], d => d.tratativa === 'aguardando'],
    [['em andamento', 'em tratativa'], d => d.tratativa === 'andamento' || d.tratativa === 'ciente'],
    [['resolvidas', 'concluídas'], d => d.tratativa === 'resolvido'],
  ]
  const MOD = ['designações', 'designações', 'reprovados', 'desigs', 'designações de reprovados']
  const link1 = (sel: typeof D) => sel.length === 1 ? new RegExp(`\\?d=${sel[0].id}$`) : undefined
  const caso = (quem: string, q: string, sel: typeof D): Caso => ({ quem, q: vestir(q), rota: /mod:designacoes/, n: sel.length, link: link1(sel) })
  const ints: Intencao[] = [
    // situação geral (o período "hoje / esta semana / este mês" não restringe)
    () => { const [ps, f] = pick(STATUS); const sit = f !== STATUS[4][1]; return caso('Marcio', `${pick(['quantas ', 'quais ', 'lista de ', ''])}${pick(MOD)} ${pick(ps)}${sit ? pick(SITUACAO_HOJE) : ''}`, D.filter(f)) },
    // por empresa (como as pessoas chamam)
    () => { const [emp, cham] = pick(PRESTADORES); const [ps, f] = pick(STATUS); return caso('Marcio', `${pick(MOD)} ${pick(ps)} da ${cham}`, D.filter(d => f(d) && daEmp(d, emp))) },
    () => { const [emp, cham] = pick(PRESTADORES); return caso('Marcio', `${pick(MOD)} da ${cham}`, D.filter(d => ativa(d) && daEmp(d, emp))) },
    // por pessoa
    () => { const p = pick(EQUIPE.slice(2)); const [ps, f] = pick(STATUS); return caso('Marcio', `${pick(MOD)} ${pick(ps)} ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`, D.filter(d => f(d) && daPessoa(d, p.id))) },
    () => { const p = pick(EQUIPE.slice(2)); return caso('Marcio', `${pick(MOD)} ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`, D.filter(d => ativa(d) && daPessoa(d, p.id))) },
    // minhas (cada colaborador)
    () => { const p = pick(EQUIPE.slice(2)); const [ps, f] = pick(STATUS.slice(0, 3)); return caso(p.nome.split(' ')[0] === 'Ana' ? p.nome.split(' ').slice(0, 2).join(' ') : p.nome.split(' ')[0], `${pick(['minhas ', 'meus '])}${pick(MOD)} ${pick(ps)}`, D.filter(d => f(d) && daPessoa(d, p.id))) },
    () => { const p = pick(EQUIPE.slice(2)); return caso(p.nome.split(' ')[0] === 'Ana' ? p.nome.split(' ').slice(0, 2).join(' ') : p.nome.split(' ')[0], pick(['designações pra mim', 'reprovados designados pra mim', 'quantas designações eu tenho', 'designações ativas pra mim']), D.filter(d => ativa(d) && daPessoa(d, p.id))) },
    // por contratante
    () => { const c = pick(CONTRATANTES); return caso('Marcio', `${pick(MOD)} ${pick(['ativas ', ''])}da ${c}`, D.filter(d => ativa(d) && d.contratante === c)) },
    // por documento
    () => { const doc = pick(['PGR', 'PCMSO', 'LTCAT', 'ASO', 'CRLV', 'CTPS']); return caso('Marcio', `${pick(MOD)} ${pick(['ativas ', ''])}de ${doc}`, D.filter(d => ativa(d) && d.documentos.includes(doc))) },
    // por período de lançamento (passado): todas as situações
    () => { const [rot, ini, fim] = pick(PER_PASSADO); return caso('Marcio', `${pick(MOD)} ${rot}`, D.filter(d => dentro(d.data, ini, fim))) },
    () => { const [rot, ini, fim] = pick(PER_PASSADO); return caso('Marcio', `${pick(MOD)} resolvidas ${rot}`, D.filter(d => d.tratativa === 'resolvido' && dentro(d.data, ini, fim))) },
    () => caso('Marcio', pick(['designações lançadas hoje', 'designações designadas hoje', 'designações de hoje']), D.filter(d => d.data === H)),
    // combinação empresa + pessoa
    () => { const [emp, cham] = pick(PRESTADORES); const p = pick(EQUIPE.slice(2)); return caso('Marcio', `${pick(MOD)} da ${cham} ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`, D.filter(d => ativa(d) && daEmp(d, emp) && daPessoa(d, p.id))) },
  ]
  it('500 perguntas', () => { expect(rodar(ints, 500, 11)).toEqual([]) })
})

/* ================= WORKFLOW ================= */
describe('Workflow Programas — 500 perguntas com gabarito', () => {
  const W = dados('Marcio').workflow
  const MOD = ['workflow', 'análises do workflow', 'workflows', 'análises de programas']
  const SIT: [string[], (w: typeof W[0]) => boolean][] = [
    [['reprovadas'], w => w.situacao === 'reprovada'], [['aprovadas'], w => w.situacao === 'aprovada'], [['com restrição'], w => w.situacao === 'restricao'],
    [['em andamento', 'não finalizadas'], w => !w.finalizada], [['finalizadas'], w => w.finalizada],
  ]
  const caso = (q: string, sel: typeof W, tem?: RegExp): Caso => ({ quem: pick(['Marcio', 'Fernanda']), q: vestir(q), rota: /mod:workflow/, n: sel.length, link: sel.length === 1 ? new RegExp(`analise=${sel[0].id}$`) : undefined, tem })
  const ints: Intencao[] = [
    () => { const [emp, cham] = pick(PRESTADORES); return caso(`${pick(MOD)} da ${cham}`, W.filter(w => w.empresa === emp)) },
    () => { const [emp, cham] = pick(PRESTADORES); const doc = pick(['PGR', 'PCMSO', 'LTCAT']); const sel = W.filter(w => w.empresa === emp && w.documentos.includes(doc)); return caso(`a ${pick(['empresa ', ''])}${cham} tem ${pick(['workflow', 'análise', 'programa'])} de ${doc}`, sel, sel.length ? /Sim\./ : /Não\./) },
    () => { const [ps, f] = pick(SIT); return caso(`${pick(MOD)} ${pick(ps)}`, W.filter(f)) },
    () => { const [ps, f] = pick(SIT); const doc = pick(['PGR', 'PCMSO', 'LTCAT']); return caso(`análises de ${doc} ${pick(ps)}`, W.filter(w => f(w) && w.documentos.includes(doc))) },
    () => { const [emp, cham] = pick(PRESTADORES); const [ps, f] = pick(SIT); return caso(`${pick(MOD)} ${pick(ps)} da ${cham}`, W.filter(w => f(w) && w.empresa === emp)) },
    () => { const c = pick(CONTRATANTES); return caso(`${pick(MOD)} da ${c}`, W.filter(w => w.contratantes.includes(c))) },
    () => { const [rot, ini, fim] = pick(PER_PASSADO); return caso(`${pick(MOD)} ${rot}`, W.filter(w => dentro(w.data, ini, fim))) },
    () => { const w = pick(W); const dig = w.cnpj.replace(/\D/g, ''); return caso(`workflow do cnpj ${pick([w.cnpj, dig])}`, W.filter(x => x.cnpj.replace(/\D/g, '').includes(dig))) },
  ]
  it('500 perguntas', () => { expect(rodar(ints, 500, 12)).toEqual([]) })
})

/* ================= PRIORIDADES ================= */
describe('Prioridades — 500 perguntas com gabarito', () => {
  const P = dados('Marcio').prioridades
  const MOD = ['prioridades', 'empresas prioritárias', 'prioridades de análise', 'prios']
  const ints: Intencao[] = [
    () => ({ quem: pick(['Marcio', 'Bruna']), q: vestir(pick(MOD)), rota: /mod:prioridades/, n: P.length }),
    () => { const c = pick(CONTRATANTES); return { quem: 'Marcio', q: vestir(`${pick(MOD)} da ${c}`), rota: /mod:prioridades/, n: P.filter(p => p.contratante === c).length } },
    () => { const p = pick(EQUIPE.slice(2)); return { quem: 'Marcio', q: vestir(`${pick(MOD)} ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`), rota: /mod:prioridades/, n: P.filter(x => x.responsavel === p.nome).length } },
    () => { const p = pick(EQUIPE.slice(2, 9)); return { quem: p.nome.startsWith('Ana') ? p.nome.split(' ').slice(0, 2).join(' ') : p.nome.split(' ')[0], q: vestir(`minhas ${pick(MOD)}`), rota: /mod:prioridades/, n: P.filter(x => x.responsavel === p.nome).length } },
    () => { const [emp, cham] = pick(PRESTADORES); return { quem: 'Marcio', q: vestir(`${cham} está nas prioridades`), rota: /mod:prioridades/, n: P.filter(x => x.empresa === emp).length } },
    () => ({ quem: 'Marcio', q: vestir(`${pick(MOD)} atrasadas`), rota: /mod:prioridades/, tem: /não têm prazo/ }),
  ]
  it('500 perguntas', () => { expect(rodar(ints, 500, 13)).toEqual([]) })
})

/* ================= LEMBRETES ================= */
describe('Lembretes — 500 perguntas com gabarito (visibilidade por pessoa)', () => {
  const pessoas = ['Marcio', 'Fernanda', 'Bruna', 'Rodrigo', 'Helena']
  // colaborador/trainee: só os dele (criou ou é destinatário). Gestão: os dele + os da equipe (admin: todos; gestor: os de colaborador/trainee; "todos" sempre)
  const visiveis = (quem: string) => {
    const u = usuario(quem), d = dados(quem), ges = u.papel === 'gestor' || u.papel === 'admin'
    const papelDe = new Map(d.pessoas.map(p => [p.id, p.papel]))
    return d.lembretes.filter(r => {
      if (r.criadoPor === u.id || r.destinatarios.includes(u.id)) return true
      if (!ges) return false
      if (r.visibilidade === 'todos') return true
      const dono = papelDe.get(r.criadoPor ?? '')
      return u.papel === 'admin' || dono === 'colaborador' || dono === 'trainee'
    })
  }
  const occ = (r: ReturnType<typeof visiveis>[0]) => ({ periodo: r.periodo as Period, data_inicio: r.dataInicio, hora_inicio: r.horaInicio, dia_semana: r.diaSemana, semana_ordinal: r.semanaOrdinal })
  const vig = (r: ReturnType<typeof visiveis>[0]) => ocorrenciaVigente(occ(r), new Set(r.confirmadas), AGORA, r.adiamento)
  const venc = (r: ReturnType<typeof visiveis>[0]) => isLembreteOverdue(occ(r), new Set(r.confirmadas), AGORA, r.adiamento)
  const MOD = ['lembretes', 'lembretes da equipe', 'lembs']
  const ints: Intencao[] = [
    () => { const q = pick(pessoas); return { quem: q, q: vestir(pick(MOD)), rota: /mod:lembretes/, n: visiveis(q).filter(r => vig(r)).length } },
    () => { const q = pick(pessoas); return { quem: q, q: vestir(`${pick(MOD)} ${pick(['vencidos', 'atrasados'])}`), rota: /mod:lembretes/, n: visiveis(q).filter(venc).length } },
    () => { const q = pick(pessoas); const u = usuario(q); return { quem: q, q: vestir('meus lembretes'), rota: /mod:lembretes/, n: visiveis(q).filter(r => vig(r) && (r.criadoPor === u.id || r.destinatarios.includes(u.id))).length } },
    () => { const q = pick(pessoas); const [rot, ini, fim] = pick([['na semana que vem', '2026-12-14', '2026-12-20'], ['esta semana', '2026-12-07', '2026-12-13'], ['nos próximos 30 dias', '2026-12-07', '2027-01-06']] as [string, string, string][]); return { quem: q, q: vestir(`lembretes ${rot}`), rota: /mod:lembretes/, n: visiveis(q).filter(r => { const v = vig(r); return !!v && dentro(v.data, ini, fim) }).length } },
  ]
  it('500 perguntas', () => { expect(rodar(ints, 500, 14)).toEqual([]) })
})

/* ================= ENQUETES / LEGISLAÇÕES / SUGESTÕES ================= */
describe('Enquetes, Legislações e Sugestões — 500 perguntas cada', () => {
  const quem = ['Marcio', 'Fernanda', 'Bruna', 'Igor', 'Rodrigo']
  const ges = (q: string) => ['Marcio', 'Rodrigo'].includes(q)
  it('Enquetes', () => {
    const vis = (q: string) => dados(q).enquetes.filter(e => ges(q) || (e.paraMim && e.status !== 'draft'))
    const ints: Intencao[] = [
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['enquetes', 'enquetes abertas', 'votações abertas', 'enquetes ativas'])), rota: /mod:enquetes/, n: vis(q).filter(e => e.status === 'active').length } },
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['enquetes encerradas', 'enquetes fechadas'])), rota: /mod:enquetes/, n: vis(q).filter(e => e.status === 'closed').length } },
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['enquetes que não respondi', 'enquetes que falta eu responder', 'enquetes pendentes de resposta'])), rota: /mod:enquetes/, n: vis(q).filter(e => e.status === 'active' && e.paraMim && !e.jaVotei).length } },
    ]
    expect(rodar(ints, 500, 15)).toEqual([])
  })
  it('Legislações', () => {
    const vis = (q: string) => dados(q).legislacoes.filter(l => ges(q) || l.paraMim)
    const ints: Intencao[] = [
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['legislações', 'leis', 'legislações publicadas', 'legs'])), rota: /mod:legislacoes/, n: vis(q).length } },
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['legislações sem ciência', 'legislações que não li', 'legislações pendentes de ciência'])), rota: /mod:legislacoes/, n: vis(q).filter(l => l.paraMim && !l.lida).length } },
      () => { const q = pick(quem); const [rot, ini, fim] = pick(PER_PASSADO); return { quem: q, q: vestir(`legislações ${rot}`), rota: /mod:legislacoes/, n: vis(q).filter(l => dentro(l.data, ini, fim)).length } },
      () => { const q = pick(quem); const c = pick(['eSocial', 'SST']); return { quem: q, q: vestir(`legislações de ${c}`), rota: /mod:legislacoes/, n: vis(q).filter(l => l.categoria === c || l.titulo.toLowerCase().includes(c.toLowerCase())).length } },
    ]
    expect(rodar(ints, 500, 16)).toEqual([])
  })
  it('Sugestões (gestão; colaborador é recusado)', () => {
    const S = dados('Marcio').sugestoes
    const ints: Intencao[] = [
      () => ({ quem: 'Marcio', q: vestir(pick(['sugestões', 'sugestões recebidas', 'caixa de sugestões', 'sugs'])), rota: /mod:sugestoes/, n: S.length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['sugestões não lidas', 'sugestões novas'])), rota: /mod:sugestoes/, n: S.filter(s => !s.lida).length }),
      () => ({ quem: 'Marcio', q: vestir('sugestões lidas'), rota: /mod:sugestoes/, n: S.filter(s => s.lida).length }),
      () => { const [rot, ini, fim] = pick(PER_PASSADO); return { quem: 'Marcio', q: vestir(`sugestões ${rot}`), rota: /mod:sugestoes/, n: S.filter(s => dentro(s.data, ini, fim)).length } },
      () => { const t = pick(['cadeiras', 'café', 'mural', 'excel']); return { quem: 'Marcio', q: vestir(`sugestões sobre ${t}`), rota: /mod:sugestoes/, n: S.filter(s => s.texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(t.normalize('NFD').replace(/[̀-ͯ]/g, ''))).length } },
      () => ({ quem: pick(['Fernanda', 'Igor']), q: vestir(pick(['sugestões', 'sugestões não lidas'])), rota: /sem_acesso/ }),
    ]
    expect(rodar(ints, 500, 17)).toEqual([])
  })
})

/* ================= CONSULTA: OBSERVAÇÕES, NR, E-MAILS, MANUAIS ================= */
describe('Observações, Retorno de NR, E-mails e Manuais — 500 perguntas cada', () => {
  const X = dados('Fernanda')
  it('Observações', () => {
    const O = X.observacoes
    const ints: Intencao[] = [
      () => { const col = pick(['PGR', 'PCMSO', 'ASO', 'CND', 'Holerite']); return { quem: 'Fernanda', q: vestir(`${pick(['observações', 'obs', 'pareceres'])} de ${col}`), rota: /mod:observacoes/, n: O.filter(o => o.coluna === col).length } },
      () => ({ quem: 'Fernanda', q: vestir(pick(['observações da BSA', 'obs da BSA'])), rota: /mod:observacoes/, n: O.filter(o => o.categoria === 'BSA').length }),
      () => ({ quem: 'Fernanda', q: vestir(pick(['observações aguardando validação', 'observações a validar'])), rota: /mod:observacoes/, n: O.filter(o => o.pendente).length }),
      () => ({ quem: 'Fernanda', q: vestir(pick(['observações de funcionários', 'observações de pessoas'])), rota: /mod:observacoes/, n: O.filter(o => o.categoria === 'Funcionários').length }),
      () => { const m = pick(['vencido', 'assinatura', 'ilegível']); return { quem: 'Fernanda', q: vestir(`observações de documento ${m}`), rota: /mod:observacoes/, n: O.filter(o => o.motivo.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(m.normalize('NFD').replace(/[̀-ͯ]/g, '').slice(0, 6))).length } },
    ]
    expect(rodar(ints, 500, 18)).toEqual([])
  })
  it('Retorno de NR', () => {
    const R = X.retornoNr
    const ints: Intencao[] = [
      () => { const n = pick([10, 11, 12, 18, 20, 33, 35]); return { quem: 'Fernanda', q: vestir(pick([`retorno de NR ${n}`, `NR ${n}`, `nr${n}`, `o que pede a NR-${n}`, `exigências da NR ${n}`])), rota: /mod:retornoNr/, n: 1, tem: new RegExp(`NR ${n}`) } },
      () => ({ quem: 'Fernanda', q: vestir(pick(['treinamentos de NR', 'quais NRs temos', 'retornos de NR'])), rota: /mod:retornoNr/, n: R.length }),
      () => ({ quem: 'Fernanda', q: vestir('quais NRs pedem reciclagem a cada 2 anos'), rota: /mod:retornoNr/, n: R.filter(r => r.exigencias.some(e => /2 anos/.test(e))).length }),
    ]
    expect(rodar(ints, 500, 19)).toEqual([])
  })
  it('E-mails Padrão', () => {
    const E = X.emails
    const ints: Intencao[] = [
      () => { const c = pick(CONTRATANTES); return { quem: 'Fernanda', q: vestir(`${pick(['e-mails padrão', 'emails', 'modelos de e-mail'])} da ${c}`), rota: /mod:emails/, n: E.filter(e => e.cliente === c).length } },
      () => { const cat = pick(['Reprovação', 'Cobrança', 'Cadastro', 'Aprovação']); return { quem: 'Fernanda', q: vestir(`e-mails padrão de ${cat.toLowerCase()}`), rota: /mod:emails/, n: E.filter(e => e.categoria === cat || e.titulo.startsWith(cat === 'Cadastro' ? '§' : cat)).length } },
      () => ({ quem: 'Fernanda', q: vestir(pick(['e-mails padrão', 'modelos de e-mail'])), rota: /mod:emails/, n: E.length }),
    ]
    expect(rodar(ints, 500, 20)).toEqual([])
  })
  it('Manuais', () => {
    const M = X.manuais
    const ints: Intencao[] = [
      () => { const m = pick(M); const cod = m.titulo.match(/GT0\d{3}/)![0]; return { quem: 'Fernanda', q: vestir(pick([`manual do ${cod}`, `qual manual explica o ${cod}`, `${cod.toLowerCase()}`, `manual ${cod}`])), rota: /mod:manuais/, n: 1 } },
      () => { const c = pick(['cadastro', 'integração']); return { quem: 'Fernanda', q: vestir(`manuais de ${c}`), rota: /mod:manuais/, n: M.filter(m => m.categoria.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '') === c.normalize('NFD').replace(/[̀-ͯ]/g, '') || m.titulo.toLowerCase().startsWith(c)).length } },
      () => ({ quem: 'Fernanda', q: vestir(pick(['manuais', 'procedimentos', 'manuais do sistema'])), rota: /mod:manuais/, n: M.length }),
    ]
    expect(rodar(ints, 500, 21)).toEqual([])
  })
})

/* ================= REVISÕES, PDI ================= */
describe('Revisões e PDI — 500 perguntas cada', () => {
  it('Revisões de trainee (gestão vê todas; trainee só as suas)', () => {
    const RT = dados('Marcio').revisoesTrainee
    const ST: [string[], string[]][] = [[['pendentes', 'aguardando revisão'], ['pending']], [['com erro'], ['red']], [['a discutir'], ['yellow']], [['aprovadas'], ['green']], [['com erro corrigido'], ['erro_corrigido']]]
    const ints: Intencao[] = [
      () => { const [ps, st] = pick(ST); return { quem: 'Marcio', q: vestir(`revisões de trainee ${pick(ps)}`), rota: /mod:revisoesTrainee/, n: RT.filter(r => st.includes(r.status)).length } },
      () => { const t = pick(['Igor', 'Júlia']); return { quem: 'Marcio', q: vestir(`revisões ${de(t)} ${t}`), rota: /mod:revisoesTrainee/, n: RT.filter(r => r.criadoPorNome.startsWith(t) && r.status === 'pending').length } },
      () => { const t = pick(['Igor', 'Júlia']); const [ps, st] = pick(ST); return { quem: t, q: vestir(`minhas revisões ${pick(ps)}`), rota: /mod:revisoesTrainee/, n: RT.filter(r => r.criadoPorNome.startsWith(t) && st.includes(r.status)).length } },
      () => { const [t, o] = pick([['Igor', 'Júlia'], ['Júlia', 'Igor']]); return { quem: t, q: vestir(`revisões ${de(o)} ${o}`), rota: /sem_acesso/ } },
    ]
    expect(rodar(ints, 500, 22)).toEqual([])
  })
  it('Revisões BSA', () => {
    const RB = dados('Marcio').revisoesBsa
    const ints: Intencao[] = [
      () => ({ quem: 'Marcio', q: vestir(pick(['revisões BSA', 'revisões BSA pendentes', 'inconsistências pendentes', 'revisões da BSA em aberto'])), rota: /mod:revisoesBsa/, n: RB.filter(r => !r.resolvido).length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['revisões BSA resolvidas', 'inconsistências resolvidas'])), rota: /mod:revisoesBsa/, n: RB.filter(r => r.resolvido).length }),
      () => { const p = pick(['Helena', 'Diego', 'Fernanda']); return { quem: 'Marcio', q: vestir(`revisões BSA ${de(p)} ${p}`), rota: /mod:revisoesBsa/, n: RB.filter(r => r.responsavel === p && !r.resolvido).length } },
      () => ({ quem: pick(['Fernanda', 'Igor']), q: vestir('revisões BSA pendentes'), rota: /sem_acesso/ }),
    ]
    expect(rodar(ints, 500, 23)).toEqual([])
  })
  it('PDI: ações e conversas (colaborador só o próprio)', () => {
    const A = dados('Marcio').pdiAcoes
    const aberta = (a: typeof A[0]) => a.status !== 'Concluído'
    const comPdi = EQUIPE.filter(p => p.pdi)
    const ints: Intencao[] = [
      () => ({ quem: 'Marcio', q: vestir(pick(['ações de pdi', 'ações de pdi em aberto', 'plano de desenvolvimento'])), rota: /mod:pdi/, n: A.filter(aberta).length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['ações de pdi atrasadas', 'ações de pdi vencidas'])), rota: /mod:pdi/, n: A.filter(a => aberta(a) && a.termino! < H).length }),
      () => { const p = pick(comPdi); return { quem: 'Marcio', q: vestir(`ações de pdi ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`), rota: /mod:pdi/, n: A.filter(a => a.pdiId === p.pdi && aberta(a)).length } },
      () => { const p = pick(comPdi); const nome = CHAMADA[p.id]; return { quem: nome, q: vestir(pick(['minhas ações de pdi', 'ações do meu pdi'])), rota: /mod:pdi/, n: A.filter(a => a.pdiId === p.pdi && aberta(a)).length } },
      () => { const [p, o] = [pick(comPdi), pick(comPdi)]; if (p.id === o.id) return null; return { quem: CHAMADA[p.id], q: vestir(pick([`pdi ${de(CHAMADA[o.id])} ${CHAMADA[o.id]}`, `ações de pdi ${de(CHAMADA[o.id])} ${CHAMADA[o.id]}`, `próxima conversa ${de(CHAMADA[o.id])} ${CHAMADA[o.id]}`])), rota: /sem_acesso/ } },
      () => { const p = pick(comPdi); return { quem: CHAMADA[p.id], q: vestir(pick(['meu pdi', 'próxima conversa de pdi', 'quando é minha conversa de pdi'])), rota: /pdi_conversas/, n: 1 } },
      () => ({ quem: 'Marcio', q: vestir(pick(['próximas conversas de pdi', 'conversas de pdi'])), rota: /pdi_conversas/, n: comPdi.length }),
    ]
    expect(rodar(ints, 500, 24)).toEqual([])
  })
})

/* ================= EQUIPE: HOME OFFICE, FÉRIAS, ANIVERSÁRIOS, RAMAIS, USUÁRIOS ================= */
describe('Equipe — 500 perguntas cada', () => {
  it('Home office (todos)', () => {
    const HO = dados('Marcio').homeOffice
    const DIAS: [string, string][] = [['hoje', H], ['amanhã', '2026-12-08'], ['na quarta', '2026-12-09'], ['na sexta', '2026-12-11'], ['dia 15', '2026-12-15'], ['em 17/12', '2026-12-17'], ['segunda que vem', '2026-12-14']]
    const ints: Intencao[] = [
      () => { const [rot, d] = pick(DIAS); return { quem: pick(['Marcio', 'Rodrigo']), q: vestir(`${pick(['quem está de home office', 'quem tá de ho', 'quem trabalha de casa', 'home office'])} ${rot}`), rota: /mod:homeOffice/, n: HO.filter(h => h.data === d).length } },
      () => { const p = pick(EQUIPE.slice(2)); const nome = CHAMADA[p.id]; return { quem: 'Marcio', q: vestir(`home office ${de(nome)} ${nome} este mês`), rota: /mod:homeOffice/, n: HO.filter(h => p.nome.startsWith(h.nome) && h.data.startsWith('2026-12')).length } },
      () => ({ quem: pick(['Fernanda', 'Igor']), q: vestir('quem está de home office hoje'), rota: /mod:homeOffice/, n: HO.filter(h => h.data === H).length }),
    ]
    expect(rodar(ints, 500, 25)).toEqual([])
  })
  it('Férias (gestão)', () => {
    const F = dados('Marcio').ferias
    const sob = (f: typeof F[0], ini: string, fim: string) => f.inicio <= fim && f.fim >= ini
    const ints: Intencao[] = [
      () => ({ quem: 'Marcio', q: vestir(pick(['quem está de férias', 'quem está de férias hoje', 'tem alguém de férias hoje'])), rota: /ferias/, n: F.filter(f => sob(f, H, H)).length }),
      () => { const [rot, ini, fim] = pick([['em janeiro', '2027-01-01', '2027-01-31'], ['na semana que vem', '2026-12-14', '2026-12-20'], ['em novembro', '2026-11-01', '2026-11-30'], ['em fevereiro', '2027-02-01', '2027-02-28']] as [string, string, string][]); return { quem: 'Marcio', q: vestir(`férias ${rot}`), rota: /ferias/, n: F.filter(f => sob(f, ini, fim)).length } },
      () => ({ quem: 'Marcio', q: vestir(pick(['próximas férias', 'quem vai sair de férias'])), rota: /ferias/, n: F.filter(f => f.fim >= H).length }),
      () => { const p = pick(['Helena', 'Diego', 'Ana Paula', 'Igor', 'Larissa']); return { quem: 'Marcio', q: vestir(`férias ${de(p)} ${p}`), rota: /ferias/, n: F.filter(f => f.pessoa.startsWith(p.split(' ')[0]) && (p !== 'Ana Paula' || f.pessoa === 'Ana Paula') && f.fim >= H).length } },
    ]
    expect(rodar(ints, 500, 26)).toEqual([])
  })
  it('Aniversários (admin)', () => {
    const A = dados('Rodrigo').aniversarios
    const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
    const ints: Intencao[] = [
      () => { const m = Math.floor(rnd() * 12); return { quem: 'Rodrigo', q: vestir(`aniversariantes de ${MESES[m]}`), rota: /aniversarios/, n: A.filter(a => a.mes === m + 1).length } },
      () => ({ quem: 'Rodrigo', q: vestir(pick(['aniversariantes do mês', 'niver do mês', 'quem faz aniversário este mês'])), rota: /aniversarios/, n: A.filter(a => a.mes === 12).length }),
      () => ({ quem: 'Rodrigo', q: vestir(pick(['qual o próximo aniversário', 'qual o próximo aniversário esse mês', 'quem é o próximo aniversariante'])), rota: /aniversarios/, tem: /Próximo aniversário: .*Fernanda Lima, em 07\/12/ }),
      () => { const p = pick(EQUIPE); const a = A.find(x => x.nome === p.nome)!; return { quem: 'Rodrigo', q: vestir(`quando é o aniversário ${de(CHAMADA[p.id])} ${CHAMADA[p.id]}`), rota: /aniversarios/, tem: new RegExp(`${String(a.dia).padStart(2, '0')}/${String(a.mes).padStart(2, '0')}`) } },
      () => ({ quem: 'Marcio', q: vestir('aniversariantes do mês'), rota: /sem_acesso/ }),
    ]
    expect(rodar(ints, 500, 27)).toEqual([])
  })
  it('Ramais (admin)', () => {
    const R = dados('Rodrigo').ramais
    const ints: Intencao[] = [
      () => { const r = pick(R); const chama = r.nome.startsWith('Ana') ? r.nome.split(' ').slice(0, 2).join(' ') : r.nome.split(' ')[0]; return { quem: 'Rodrigo', q: vestir(`${pick(['ramal', 'telefone interno', 'qual o ramal'])} ${/Recep|Sala/.test(r.nome) ? 'da' : de(chama)} ${chama}`), rota: /ramal/, tem: new RegExp(r.numero) } },
      () => { const s = pick(['Técnico', 'Financeiro', 'Diretoria']); return { quem: 'Rodrigo', q: vestir(`ramais do ${s.toLowerCase()}`), rota: /ramal/, n: R.filter(r => r.setor === s).length } },
      () => ({ quem: 'Rodrigo', q: vestir(pick(['ramais', 'lista de ramais'])), rota: /ramal/, n: R.length }),
    ]
    expect(rodar(ints, 500, 28)).toEqual([])
  })
  it('Usuários e contratantes', () => {
    const ints: Intencao[] = [
      () => { const [rot, papel] = pick([['quem é trainee', 'trainee'], ['quem são os gestores', 'gestor'], ['usuários colaboradores', 'colaborador']] as [string, string][]); return { quem: 'Marcio', q: vestir(rot), rota: /mod:usuarios/, n: EQUIPE.filter(p => p.papel === papel).length } },
      () => ({ quem: 'Fernanda', q: vestir(pick(['quantos contratantes temos', 'lista de contratantes', 'contratantes cadastrados'])), rota: /contratantes/, n: CONTRATANTES.length }),
      () => { const c = pick(CONTRATANTES); return { quem: 'Fernanda', q: vestir(`telefone da ${c}`), rota: /ficha/, tem: new RegExp(`\\(54\\) 3000-00${10 + CONTRATANTES.indexOf(c)}`) } },
    ]
    expect(rodar(ints, 500, 29)).toEqual([])
  })
})

export { nomeDe }

/* ================= CAFÉ ================= */
describe('Café — 500 perguntas com gabarito (todos os perfis veem)', () => {
  const C = dados('Marcio').cafe
  const sem = (d: string) => C.find(w => w.semana <= d && w.sexta >= d)
  const PER: [string, string, string][] = [['essa semana', '2026-12-07', '2026-12-13'], ['esta semana', '2026-12-07', '2026-12-13'], ['semana que vem', '2026-12-14', '2026-12-20'], ['na próxima semana', '2026-12-14', '2026-12-20'], ['semana passada', '2026-11-30', '2026-12-06'], ['hoje', H, H], ['amanhã', '2026-12-08', '2026-12-08'], ['na sexta', '2026-12-11', '2026-12-11'], ['dia 15', '2026-12-15', '2026-12-15'], ['em 22/12', '2026-12-22', '2026-12-22']]
  const ints: Intencao[] = [
    () => { const [rot, ini, fim] = pick(PER); const w = sem(ini)!; return { quem: pick(['Fernanda', 'Igor', 'Marcio', 'Bruna']), q: vestir(`${pick(['quem faz o café', 'quem faz café', 'escala do café', 'café'])} ${rot}`), rota: /^cafe$/, n: C.filter(x => x.sexta >= ini && x.semana <= fim).length, tem: new RegExp(`manhã ${w.manha}, tarde ${w.tarde}`) } },
    () => { const [rot, ini] = pick(PER); const w = sem(ini)!; const k = pick(['manha', 'tarde'] as const); return { quem: 'Fernanda', q: vestir(`quem faz o café ${rot} ${k === 'manha' ? 'de manhã' : 'à tarde'}`), rota: /^cafe$/, tem: new RegExp(`${k === 'manha' ? 'manhã' : 'tarde'} ${w[k]}\.`) } },
    () => { const nome = pick(['Fernanda', 'Bruna', 'Helena', 'Diego', 'Larissa', 'Igor']); const prox = C.filter(w => w.sexta >= H && (w.manha === nome || w.tarde === nome)); return { quem: 'Marcio', q: vestir(pick([`quando ${de(nome) === 'da' ? 'a' : 'o'} ${nome} faz café`, `próxima vez ${de(nome)} ${nome} no café`, `café ${de(nome)} ${nome}`])), rota: /^cafe$/, n: prox.length, tem: prox[0] ? new RegExp(`semana de ${prox[0].semana.slice(8)}/${prox[0].semana.slice(5, 7)}`) : /não está na escala/ } },
    () => { const p = pick(EQUIPE.slice(2, 10)); const curto = CHAMADA[p.id]; const prox = C.filter(w => w.sexta >= H && (w.manha === curto || w.tarde === curto)); return { quem: curto, q: vestir(pick(['quando é minha vez do café', 'quando eu faço café', 'meu turno do café'])), rota: /^cafe$/, n: prox.length } },
    () => { const [rot, ini, fim] = pick([['em dezembro', '2026-12-01', '2026-12-31'], ['em novembro', '2026-11-01', '2026-11-30'], ['em janeiro', '2027-01-01', '2027-01-31']] as [string, string, string][]); return { quem: 'Bruna', q: vestir(`escala do café ${rot}`), rota: /^cafe$/, n: C.filter(x => x.sexta >= ini && x.semana <= fim).length } },
    () => ({ quem: 'Marcio', q: vestir(pick(['sugestões sobre café', 'sugestões do café'])), rota: /mod:sugestoes/ }),
  ]
  it('500 perguntas', () => { expect(rodar(ints, 500, 30)).toEqual([]) })
})

/* ================= MÓDULOS NOVOS (500 perguntas cada) ================= */
describe('Módulos novos — 500 perguntas cada, com gabarito', () => {
  const PER_P: [string, string, string][] = [['em novembro', '2026-11-01', '2026-11-30'], ['no mês passado', '2026-11-01', '2026-11-30'], ['em outubro', '2026-10-01', '2026-10-31'], ['na semana passada', '2026-11-30', '2026-12-06']]
  const sem = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

  it('Cadastro Terceiras', () => {
    const T = dados('Marcio').terceiras
    const parada = (t: typeof T[0]) => ['amarelo', 'laranja', 'vermelho'].includes(t.nivel)
    const ints: Intencao[] = [
      () => ({ quem: pick(['Marcio', 'Fernanda', 'Igor']), q: vestir(pick(['terceiras', 'cadastro de terceiras', 'terceiras em cadastro', 'empresas terceiras ativas'])), rota: /mod:terceiras/, n: T.filter(t => t.status === 'ativo').length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['terceiras paradas', 'terceiras atrasadas', 'terceiras sem avanço', 'quais terceiras estão paradas'])), rota: /mod:terceiras/, n: T.filter(parada).length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['terceiras concluídas', 'terceiras liberadas'])), rota: /mod:terceiras/, n: T.filter(t => t.status === 'concluido').length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['terceiras que não evoluíram', 'terceiras descartadas'])), rota: /mod:terceiras/, n: T.filter(t => t.status === 'nao_evoluiu').length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['terceiras sem controle de prazo', 'terceiras sem prazo'])), rota: /mod:terceiras/, n: T.filter(t => t.semPrazo).length }),
      () => { const cor = pick(['vermelho', 'laranja', 'amarelo']); return { quem: 'Marcio', q: vestir(`terceiras em ${cor}`), rota: /mod:terceiras/, n: T.filter(t => t.nivel === cor && t.status === 'ativo').length } },
      () => { const c = pick(CONTRATANTES); return { quem: 'Marcio', q: vestir(`terceiras da ${c}`), rota: /mod:terceiras/, n: T.filter(t => t.status === 'ativo' && t.contratante === c).length } },
      () => { const t = pick(T); const cham = PRESTADORES.find(p => p[0] === t.razaoSocial)![1]; return { quem: 'Marcio', q: vestir(`cadastro de terceiras da ${cham}`), rota: /mod:terceiras/, n: t.status === 'ativo' ? 1 : 0 } },
      () => { const [et, re] = pick([['GT0180', /^GT0180/], ['pasta rede', /^Pasta Rede/], ['GT8005', /^Cadastro GT8005/]] as [string, RegExp][]); return { quem: 'Marcio', q: vestir(`terceiras que falta ${et}`), rota: /mod:terceiras/, n: T.filter(t => t.status === 'ativo' && t.pendentes.some(p => re.test(p))).length } },
    ]
    expect(rodar(ints, 500, 31)).toEqual([])
  })

  it('Anotações CIC', () => {
    const A = dados('Fernanda').anotacoesCic
    const ints: Intencao[] = [
      () => ({ quem: 'Fernanda', q: vestir(pick(['anotações CIC', 'concessões', 'anotações da CIC', 'concessões anotadas'])), rota: /mod:anotacoesCic/, n: A.length }),
      () => { const [emp, cham] = pick(PRESTADORES); return { quem: 'Fernanda', q: vestir(`concessões da ${cham}`), rota: /mod:anotacoesCic/, n: A.filter(a => a.empresa === emp).length } },
      () => { const tp = pick(['empresa', 'pessoa', 'cadastro']); return { quem: 'Fernanda', q: vestir(`concessões de ${tp}`), rota: /mod:anotacoesCic/, n: A.filter(a => a.tipo === tp).length } },
      () => { const f = pick(['Feira Marcopolo', 'Feira Randon', 'Feira BSA']); return { quem: 'Fernanda', q: vestir(`anotações CIC da ${f.toLowerCase()}`), rota: /mod:anotacoesCic/, n: A.filter(a => a.pasta === f).length } },
    ]
    expect(rodar(ints, 500, 32)).toEqual([])
  })

  it('Campanhas', () => {
    const quem = ['Marcio', 'Fernanda', 'Igor', 'Rodrigo']
    const vis = (q: string) => dados(q).campanhas.filter(c => ['Marcio', 'Rodrigo'].includes(q) || c.paraMim)
    const ints: Intencao[] = [
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['campanhas', 'campanhas da empresa', 'divulgações'])), rota: /mod:campanhas/, n: vis(q).length } },
      () => { const q = pick(quem); return { quem: q, q: vestir(pick(['campanhas que não abri', 'campanhas pendentes', 'campanhas que falta eu ler'])), rota: /mod:campanhas/, n: vis(q).filter(c => c.paraMim && !c.lida).length } },
      () => { const q = pick(quem); const cat = pick(['Social', 'Saúde', 'Interna']); return { quem: q, q: vestir(`campanhas de ${cat.toLowerCase()}`), rota: /mod:campanhas/, n: vis(q).filter(c => c.categoria === cat).length } },
    ]
    expect(rodar(ints, 500, 33)).toEqual([])
  })

  it('Cronogramas (gestão; colaborador é recusado)', () => {
    const C = dados('Marcio').cronogramas
    const ab = (e: typeof C[0]) => e.status !== 'concluido'
    const ints: Intencao[] = [
      () => { const c = pick(['Marcopolo', 'Volare', 'Tramontina']); return { quem: 'Marcio', q: vestir(`${pick(['cronograma', 'etapas do cronograma', 'cronograma de implantação'])} da ${c}`), rota: /mod:cronogramas/, n: C.filter(e => e.cliente === c && ab(e)).length } },
      () => ({ quem: 'Marcio', q: vestir(pick(['etapas atrasadas dos cronogramas', 'cronogramas atrasados', 'o que está atrasado nos cronogramas'])), rota: /mod:cronogramas/, n: C.filter(e => e.atrasado).length }),
      () => { const c = pick(['Marcopolo', 'Volare', 'Tramontina']); return { quem: 'Marcio', q: vestir(`etapas atrasadas do cronograma da ${c}`), rota: /mod:cronogramas/, n: C.filter(e => e.cliente === c && e.atrasado).length } },
      () => ({ quem: 'Rodrigo', q: vestir(pick(['cronograma aguardando cliente', 'etapas do cronograma aguardando o cliente'])), rota: /mod:cronogramas/, n: C.filter(e => e.status === 'aguardando').length }),
      () => ({ quem: 'Marcio', q: vestir('etapas concluídas dos cronogramas'), rota: /mod:cronogramas/, n: C.filter(e => e.status === 'concluido').length }),
      () => ({ quem: pick(['Fernanda', 'Igor']), q: vestir('cronograma da Marcopolo'), rota: /sem_acesso/ }),
    ]
    expect(rodar(ints, 500, 34)).toEqual([])
  })

  it('Repositório de Modelos', () => {
    const R = dados('Fernanda').repositorio
    const ints: Intencao[] = [
      () => ({ quem: 'Fernanda', q: vestir(pick(['repositório de modelos', 'arquivos modelo', 'repositório'])), rota: /mod:repositorio/, n: R.length }),
      () => { const c = pick(CONTRATANTES); return { quem: 'Fernanda', q: vestir(`arquivos modelo da ${c}`), rota: /mod:repositorio/, n: R.filter(r => r.nome.endsWith(c)).length } },
      () => { const k = pick(['ordem de serviço', 'declaração', 'contrato', 'planilha']); return { quem: 'Fernanda', q: vestir(`modelo de ${k}`), rota: /mod:repositorio/, n: R.filter(r => sem(r.nome).includes(sem(k).split(' ')[0])).length } },
    ]
    expect(rodar(ints, 500, 35)).toEqual([])
  })

  it('Revisões Documentos (trainee não acessa)', () => {
    const R = dados('Marcio').revisoesDocs
    const ints: Intencao[] = [
      () => ({ quem: pick(['Marcio', 'Fernanda']), q: vestir(pick(['revisões de documentos', 'revisões de documentos ativas', 'revisões docs'])), rota: /mod:revisoesDocs/, n: R.filter(r => r.status === 'ativa').length }),
      () => ({ quem: 'Marcio', q: vestir('revisões de documentos finalizadas'), rota: /mod:revisoesDocs/, n: R.filter(r => r.status === 'finalizada').length }),
      () => ({ quem: 'Marcio', q: vestir(pick(['revisões de documentos com pendências', 'revisões de documentos que tem pendência'])), rota: /mod:revisoesDocs/, n: R.filter(r => r.pendencias > 0).length }),
      () => { const p = pick(EQUIPE.slice(2, 9)); const curto = CHAMADA[p.id]; return { quem: curto, q: vestir('minhas revisões de documentos'), rota: /mod:revisoesDocs/, n: R.filter(r => r.criadoPor === p.id && r.status === 'ativa').length } },
      () => ({ quem: pick(['Igor', 'Júlia']), q: vestir('revisões de documentos'), rota: /sem_acesso/ }),
    ]
    expect(rodar(ints, 500, 36)).toEqual([])
  })

  it('PGR/PCMSO/LTCAT (arquivos de parecer)', () => {
    const P = dados('Fernanda').pgrArquivos
    const ints: Intencao[] = [
      () => ({ quem: 'Fernanda', q: vestir(pick(['arquivos de parecer', 'anexos do parecer', 'modelos de parecer'])), rota: /mod:pgrArquivos/, n: P.length }),
      () => ({ quem: 'Fernanda', q: vestir('arquivos de parecer de 60 dias'), rota: /mod:pgrArquivos/, n: P.filter(a => a.situacoes.includes('60 dias') || a.situacoes.includes('todas')).length }),
      () => ({ quem: 'Fernanda', q: vestir('arquivos de parecer de aprovação'), rota: /mod:pgrArquivos/, n: P.filter(a => a.situacoes.includes('aprovado') || a.situacoes.includes('todas')).length }),
    ]
    expect(rodar(ints, 500, 37)).toEqual([])
  })

  it('Atas GT3 e Atas Contratantes (colaborador só vê atas GT3 validadas)', () => {
    const AG = (q: string) => dados(q).atas, AC = dados('Marcio').atasContratantes
    const ints: Intencao[] = [
      () => { const q = pick(['Marcio', 'Fernanda']); return { quem: q, q: vestir(pick(['atas', 'atas da equipe', 'atas de reunião', 'atas gt3'])), rota: /mod:atas$/, n: AG(q).length } },
      () => ({ quem: 'Marcio', q: vestir(pick(['atas em rascunho', 'atas aguardando validação', 'atas validadas'])), rota: /mod:atas$/ }),
      () => { const q = pick(['Marcio', 'Fernanda']); const [rot, ini, fim] = pick(PER_P); return { quem: q, q: vestir(`atas ${rot}`), rota: /mod:atas$/, n: AG(q).filter(a => dentro(a.data, ini, fim)).length } },
      () => ({ quem: 'Marcio', q: vestir('ata que falou de produtividade'), rota: /mod:atas$/, n: AG('Marcio').filter(a => /produtividade/.test(a.conteudo)).length }),
      () => { const c = pick(CONTRATANTES.slice(0, 4)); return { quem: pick(['Marcio', 'Fernanda']), q: vestir(pick([`atas da ${c}`, `atas de reunião com a ${c}`, `ata da ${c}`])), rota: /mod:atasContratantes/, n: AC.filter(a => a.cliente === c).length } },
      () => ({ quem: 'Marcio', q: vestir(pick(['atas de contratantes', 'atas com clientes'])), rota: /mod:atasContratantes/, n: AC.length }),
    ]
    expect(rodar(ints, 500, 38)).toEqual([])
  })

  it('Custo de Operação (medições; colaborador só as próprias)', () => {
    const M = dados('Marcio').medicoes
    const ints: Intencao[] = [
      () => ({ quem: 'Marcio', q: vestir(pick(['medições', 'cronometragens', 'medições do custo de operação'])), rota: /mod:eficiencia/, n: M.length }),
      () => { const d = pick(['ASO', 'PGR', 'PCMSO', 'CTPS']); return { quem: 'Marcio', q: vestir(`medições de ${d}`), rota: /mod:eficiencia/, n: M.filter(m => m.documento === d).length } },
      () => ({ quem: 'Marcio', q: vestir(pick(['quanto tempo leva para avaliar um documento', 'tempo médio de avaliação', 'qual documento demora mais'])), rota: /mod:eficiencia/, tem: /Tempo médio: .* min/ }),
      () => { const p = pick(EQUIPE.slice(2, 10)); const curto = CHAMADA[p.id]; return { quem: curto, q: vestir(pick(['minhas medições', 'medições'])), rota: /mod:eficiencia/, n: M.filter(m => m.avaliadorId === p.id).length } },
      () => { const [p, o] = [pick(EQUIPE.slice(2, 6)), pick(EQUIPE.slice(6, 10))]; return { quem: CHAMADA[p.id], q: vestir(`medições ${de(CHAMADA[o.id])} ${CHAMADA[o.id]}`), rota: /sem_acesso/ } },
      () => { const [rot, ini, fim] = pick(PER_P); return { quem: 'Marcio', q: vestir(`medições ${rot}`), rota: /mod:eficiencia/, n: M.filter(m => dentro(m.data, ini, fim)).length } },
    ]
    expect(rodar(ints, 500, 39)).toEqual([])
  })

  it('Melhorias', () => {
    const ML = dados('Fernanda').melhorias
    const ints: Intencao[] = [
      () => ({ quem: pick(['Fernanda', 'Marcio']), q: vestir(pick(['melhorias', 'melhorias do sistema', 'melhorias em aberto', 'coisas a fazer'])), rota: /mod:melhorias/, n: ML.filter(m => m.status === 'ativo').length }),
      () => ({ quem: 'Fernanda', q: vestir(pick(['melhorias finalizadas', 'melhorias feitas'])), rota: /mod:melhorias/, n: ML.filter(m => m.status === 'finalizado').length }),
      () => { const mod = pick(['Designação de Reprovados', 'PDI', 'Calendário de Férias', 'Workflow Programas']); return { quem: 'Fernanda', q: vestir(`melhorias ${pick(['do', 'da', 'para o'])} ${mod}`), rota: /mod:melhorias/, n: ML.filter(m => m.status === 'ativo' && m.modulo === mod).length } },
    ]
    expect(rodar(ints, 500, 40)).toEqual([])
  })
})

// Casos escritos à mão. Data de referência: segunda-feira, 07/12/2026.
// Usuários: Rodrigo (admin), Marcio (gestor), Fernanda e Bruna (colaboradoras), Igor e Júlia (trainees).
import { describe, it, expect } from 'vitest'
import { criarMotor, textoPlano } from '../motor'
import type { Contexto, Resposta } from '../tipos'
import { HOJE, AGORA, gerarDados, usuario } from './fixture'

const R = 'Rodrigo', M = 'Marcio', F = 'Fernanda', B = 'Bruna', I = 'Igor', J = 'Júlia'

export function perguntarComo(quem: string, perguntas: string | string[], extra = {}): Resposta {
  const u = usuario(quem, extra)
  const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
  let ctx: Contexto = null; let r!: Resposta
  for (const q of Array.isArray(perguntas) ? perguntas : [perguntas]) { r = bot.perguntar(q, ctx); ctx = r.contexto }
  return r
}

type Chk = { p?: [string, string]; tem?: string | string[]; nao?: string | string[] }
// [usuário, pergunta ou sequência, rota esperada, checagens]
const CASOS: [string, string | string[], RegExp, Chk?][] = [
  // ---- designações (o que mais se pergunta)
  [F, 'quais designações estão vencidas?', /mod:designacoes/, { tem: ['4 designações', 'Transportes Silva', 'Eletro Serra', 'Construtora Alfa', 'Metalúrgica Caxias'], nao: 'Prato Feito' }],
  [F, 'designações vencidas', /mod:designacoes/, { tem: '4 designações' }],
  [F, 'quantas designações ativas?', /mod:designacoes/, { tem: '6 designações' }],
  [F, 'quantas ativas', /mod:designacoes/, { tem: '6 designações' }],
  [F, 'quantas designações ativas temos e traga a listagem', /mod:designacoes/, { tem: ['6 designações', 'Prato Feito', 'Construtora Alfa'] }],
  [F, 'listagem das designações vencidas', /mod:designacoes/, { tem: ['4 designações', 'Dia 18 (urgente)'] }],
  [F, 'designações pra mim', /mod:designacoes/, { tem: ['2 designações', 'Prato Feito', 'Transportes Silva'] }],
  [F, 'minhas designações vencidas', /mod:designacoes/, { tem: ['1 designação', 'Transportes Silva'] }],
  [F, 'tenho designação vencida?', /mod:designacoes/, { tem: 'Sim.' }],
  [F, 'designações aguardando ciência', /mod:designacoes/, { tem: '3 designações' }],
  [F, 'designações em andamento', /mod:designacoes/, { tem: '3 designações' }],
  [F, 'designações resolvidas', /mod:designacoes/, { tem: '2 designações' }],
  [F, 'histórico de designações', /mod:designacoes/, { tem: '3 designações' }],
  [F, 'designações da Bruna', /mod:designacoes/, { tem: ['2 designações', 'Metalúrgica Caxias'] }],
  [F, 'designações vencidas da Larissa', /mod:designacoes/, { tem: ['1 designação', 'Eletro Serra'] }],
  [F, 'designações da Prato Feito', /mod:designacoes/, { tem: '2 designações' }],
  [F, 'designações da Marcopolo', /mod:designacoes/, { tem: '3 designações' }],
  [F, 'designações de ASO', /mod:designacoes/, { tem: ['1 designação', 'Transportes Silva'] }],
  [F, 'designações por responsável', /mod:designacoes/, { tem: ['por pessoa', 'Fernanda Lima 2'] }],
  [F, 'designações vencidas por responsável', /mod:designacoes/, { tem: ['Bruna Castro 2'] }],
  [F, 'designações por documento', /mod:designacoes/, { tem: 'por documento' }],
  [F, 'designações por contratante', /mod:designacoes/, { tem: ['Marcopolo 3'] }],
  [F, 'designações de novembro', /mod:designacoes/, { p: ['2026-11-01', '2026-11-30'], tem: '3 designações' }],
  [F, 'designações urgentes', /mod:designacoes/, { tem: '4 designações' }],
  [F, 'reprovados designados pra mim', /mod:designacoes/, { tem: '2 designações' }],
  [F, 'vc pode me dizer qtos reprovados tenho?', /mod:designacoes/, { tem: '2 designações' }],
  [F, 'quantos reporvados tenho', /mod:designacoes/, { tem: ['Entendi', '2 designações'] }],
  [F, 'designaçoes vencidas', /mod:designacoes/, { tem: '4 designações' }],
  [F, 'desigs vencidas', /mod:designacoes/, { tem: '4 designações' }],
  [F, 'designações que eu designei', /mod:designacoes/, { tem: '0 designações' }],
  [M, 'designações que eu designei', /mod:designacoes/, { tem: '6 designações' }],
  [M, 'quantas designações ativas', /mod:designacoes/, { tem: '6 designações' }],
  // ---- permissões: recusas para colaboradora e trainee
  [F, 'revisões BSA pendentes', /sem_acesso/, { tem: 'não tem acesso' }],
  [F, 'sugestões', /sem_acesso/],
  [F, 'sugestões não lidas', /sem_acesso/, { nao: 'cadeiras' }],
  // Home Office e Ramais: liberados a todos no assistente
  [F, 'quem está de home office hoje?', /mod:homeOffice/, { tem: ['Fernanda', 'Larissa'] }],
  [F, 'quem está no escritório hoje?', /presenca/, { tem: 'Sem home office', nao: 'férias' }],
  [F, 'ramal da Helena', /ramal/, { tem: '8205' }],
  [F, 'aniversariantes do mês', /sem_acesso/],
  [F, 'quem está de férias', /sem_acesso/],
  [F, 'pdi da Bruna', /sem_acesso/, { tem: 'PDI de outras pessoas', nao: ['Liderança', '20/12'] }],
  [F, 'ações de pdi da Bruna', /sem_acesso/, { nao: 'Liderança' }],
  [F, 'como está o pdi do Igor', /sem_acesso/, { nao: 'Normas' }],
  [F, 'revisões de trainee', /sem_acesso/, { nao: ['Vidraçaria', 'Madeireira'] }],
  [F, 'quem é trainee', /sem_acesso/],
  [I, 'revisões da Júlia', /sem_acesso/, { nao: 'Madeireira' }],
  [I, 'revisões BSA', /sem_acesso/],
  [M, 'ramal da Helena', /ramal/, { tem: '8205' }],
  [M, 'aniversariantes do mês', /sem_acesso/, { tem: 'exclusivo do administrador' }],
  // ---- o mesmo, com acesso
  [M, 'revisões BSA pendentes', /mod:revisoesBsa/, { tem: ['2 revisões BSA', 'Assinatura ausente'] }],
  [M, 'revisões de trainee pendentes', /mod:revisoesTrainee/, { tem: '3 revisões de trainee' }],
  [M, 'revisões de trainee da Júlia', /mod:revisoesTrainee/, { tem: 'Madeireira' }],
  [M, 'sugestões não lidas', /mod:sugestoes/, { tem: ['1 sugestão', 'cadeiras'] }],
  [M, 'sugestões', /mod:sugestoes/, { tem: '2 sugestões' }],
  [M, 'quem está de home office hoje?', /mod:homeOffice/, { p: ['2026-12-07', '2026-12-07'], tem: ['Fernanda', 'Larissa'] }],
  [M, 'quem tá de ho amanhã', /mod:homeOffice/, { p: ['2026-12-08', '2026-12-08'], tem: 'Diego' }],
  [M, 'home office da Fernanda este mês', /mod:homeOffice/, { tem: '2 dias de home office' }],
  [M, 'quem está no escritório hoje?', /presenca/, { tem: 'No escritório' }],
  [M, 'a Helena está no escritório hoje?', /presenca/, { tem: 'férias' }],
  [M, 'alguém ausente amanhã?', /presenca/, { p: ['2026-12-08', '2026-12-08'], tem: 'Sim' }],
  [M, 'quem está de férias', /ferias/, { tem: 'Helena' }],
  [M, 'quando a Helena volta das férias', /ferias/, { tem: '19/12/2026' }],
  [M, 'próximas férias', /ferias/, { tem: ['Helena', 'Diego'] }],
  [M, 'quem sai de férias em janeiro', /ferias/, { p: ['2027-01-01', '2027-01-31'], tem: 'Diego' }],
  [M, 'folgas da semana', /ferias/, { tem: 'Bruna' }],
  [R, 'ramal da Helena', /ramal/, { tem: '8205' }],
  [R, 'rammal da Helena', /ramal/, { tem: '8205' }],
  [R, 'ramal do financeiro', /ramal/, { tem: '8205' }],
  [R, 'ramal da recepção', /ramal/, { tem: '8200' }],
  [R, 'aniversariantes do mês', /aniversarios/, { p: ['2026-12-01', '2026-12-31'], tem: ['Bruna', 'Júlia', 'Hoje é aniversário de'] }],
  [R, 'quando é o aniversário do Diego', /aniversarios/, { tem: '09/08' }],
  [R, 'aniversário da Bruna', /aniversarios/, { tem: 'foi há 3 dias' }],
  [R, 'aniversariantes de janeiro', /aniversarios/, { tem: 'Carla' }],
  [R, 'quem é trainee', /mod:usuarios/, { tem: ['Igor', 'Júlia'] }],
  [M, 'usuários por perfil', /mod:usuarios/, { tem: 'Colaborador 5' }],
  // ---- PDI
  [F, 'meu pdi', /pdi_conversas/, { tem: '15/12/2026', nao: ['Bruna', 'Liderança'] }],
  [F, 'próxima conversa de pdi', /pdi_conversas/, { tem: '15/12/2026' }],
  [F, 'minhas ações de pdi', /mod:pdi/, { tem: ['Excel avançado', 'Comunicação com prestadores'], nao: 'Liderança' }],
  [F, 'ações de pdi', /mod:pdi/, { tem: '2 ações de PDI', nao: ['Liderança', 'Normas'] }],
  [F, 'ações de pdi atrasadas', /mod:pdi/, { tem: 'Excel avançado' }],
  [I, 'meu pdi', /pdi_conversas/, { tem: 'Igor', nao: ['Fernanda', 'Bruna'] }],
  [M, 'pdi da Bruna', /pdi_conversas/, { tem: '20/12/2026' }],
  [M, 'próximas conversas de pdi', /pdi_conversas/, { tem: ['Fernanda', 'Bruna'] }],
  [M, 'quem está sem conversa de pdi há mais de 90 dias', /pdi_conversas/, { tem: 'Igor', nao: 'Bruna' }],
  [M, 'ações de pdi da Bruna', /mod:pdi/, { tem: 'Liderança de reuniões' }],
  [M, 'ações de pdi por pessoa', /mod:pdi/, { tem: 'por pessoa' }],
  // ---- lembretes (visibilidade)
  // colaborador/trainee: só os dele; gestão: os dele + os da equipe
  [F, 'lembretes', /mod:lembretes/, { tem: 'Renovar alvará', nao: ['Reunião de equipe', 'Enviar relatório mensal', 'Backup do servidor'] }],
  [B, 'lembretes', /mod:lembretes/, { nao: ['Renovar alvará', 'Backup do servidor', 'Reunião de equipe'] }],
  [M, 'lembretes', /mod:lembretes/, { tem: ['Backup do servidor', 'Renovar alvará', 'Reunião de equipe'] }],
  [R, 'lembretes', /mod:lembretes/, { tem: ['Backup do servidor', 'Renovar alvará', 'Reunião de equipe'] }],
  [F, 'meus lembretes', /mod:lembretes/, { tem: 'Renovar alvará', nao: 'Reunião de equipe' }],
  [M, 'meus lembretes', /mod:lembretes/, { tem: ['Backup do servidor', 'Reunião de equipe'], nao: 'Renovar alvará' }],
  [M, 'lembretes da Fernanda', /mod:lembretes/, { tem: 'Renovar alvará', nao: 'Backup do servidor' }],
  [F, 'lembretes da Bruna', /sem_acesso/, { tem: 'só permite ver os seus lembretes', nao: ['Renovar alvará', 'Reunião de equipe'] }],
  [F, 'lembretes vencidos', /mod:lembretes/, { nao: 'Enviar relatório mensal' }],
  [M, 'lembretes vencidos', /mod:lembretes/, { tem: ['1 lembrete', 'Enviar relatório mensal'] }],
  [R, 'lembretes vencidos', /mod:lembretes/, { tem: ['1 lembrete', 'Enviar relatório mensal'] }],
  [F, 'qual o próximo lembrete', /mod:lembretes/, { tem: 'Próximo' }],
  // ---- legislações, enquetes, ciência
  [F, 'legislações', /mod:legislacoes/, { tem: '2 legislações', nao: 'Resolução interna' }],
  [I, 'legislações sem ciência', /mod:legislacoes/, { tem: ['2 legislações', 'Resolução interna'] }],
  [F, 'legislações sem ciência', /mod:legislacoes/, { tem: ['1 legislação', 'Portaria'] }],
  [M, 'legislações', /mod:legislacoes/, { tem: '3 legislações' }],
  [F, 'enquetes', /mod:enquetes/, { tem: ['1 enquete', 'Confraternização'], nao: 'Planejamento estratégico' }],
  [F, 'enquetes que não respondi', /mod:enquetes/, { tem: 'Confraternização' }],
  [B, 'enquetes que não respondi', /mod:enquetes/, { tem: '0 enquetes' }],
  [M, 'enquetes', /mod:enquetes/, { tem: ['2 enquetes', 'Planejamento estratégico'] }],
  [F, 'o que falta eu dar ciência?', /ciencia/, { tem: ['1 legislação sem ciência', '1 designação aguardando sua ciência', '1 enquete para responder'] }],
  [B, 'o que falta eu dar ciência', /ciencia/, { tem: ['0 legislações sem ciência', '1 designação aguardando sua ciência', '0 enquetes'] }],
  // ---- prioridades (sem prazo no sistema)
  [F, 'prioridades', /mod:prioridades/, { tem: '3 prioridades' }],
  [F, 'minhas prioridades', /mod:prioridades/, { tem: ['1 prioridade', 'Prato Feito'] }],
  [F, 'prioridades da Volare', /mod:prioridades/, { tem: ['1 prioridade', 'Transportes Silva'] }],
  [F, 'prioridades da Bruna', /mod:prioridades/, { tem: 'Transportes Silva' }],
  [F, 'prioridades atrasadas', /mod:prioridades/, { tem: 'não têm prazo' }],
  [F, 'prioridades por responsável', /mod:prioridades/, { tem: 'por pessoa' }],
  // ---- consulta: observações, NR, manuais, e-mails, contratantes
  [F, 'observações de PGR', /mod:observacoes/, { tem: ['Inventário de riscos', '1 observação'] }], // só a coluna PGR (não traz a de PCMSO)
  [F, 'observações da BSA', /mod:observacoes/, { tem: 'Holerite' }],
  [F, 'observações aguardando validação', /mod:observacoes/, { tem: 'ASO vencido' }],
  [F, 'obs de aso', /mod:observacoes/, { tem: 'ASO vencido' }],
  [F, 'retorno de NR 35', /mod:retornoNr/, { tem: 'Trabalho em altura' }],
  [F, 'quais NRs temos', /mod:retornoNr/, { tem: '3 treinamentos de NR' }],
  [F, 'manual do GT0120', /mod:manuais/, { tem: 'Vinculação' }],
  [F, 'manuas de cadastro', /mod:manuais/, { tem: '2 manuais' }],
  // critérios por assunto: cada manual do assunto, segmentado em seções, com o que conferir
  [F, 'critérios de EPI', /manual_criterios/, { tem: ['2 manuais', 'EPI - Ficha de Entrega', 'EPI Alimentar', 'Verificação', 'Número do CA', 'NR 35', 'Validade de 60 dias', 'Outros manuais que também citam', 'Regras — Sócio'], nao: ['Vinculação', 'Avaliação de PCMSO'] }],
  [F, 'o que olhar na ficha de EPI', /manual_criterios/, { tem: ['1 manual', 'EPI - Ficha de Entrega', 'Razão social'] }],
  [I, 'o que devo conferir em EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'EPI Alimentar'] }],
  [F, 'regras do sócio', /manual_criterios/, { tem: ['Regras — Sócio', 'Isenções', 'Isentar o ASO'] }],
  [M, 'checklist de EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'Verificação'] }],
  [F, 'critérios de designações vencidas', /mod:designacoes/, { nao: 'Verificação' }],
  // "verificar" é descartado no pré-processamento: o pedido é lido no texto original
  [F, 'como verificar EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'EPI Alimentar'] }],
  [F, 'como conferir a ficha de EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'Razão social'] }],
  // nome do manual sozinho ou "manual de X": mostra o conteúdo quando o título é o próprio assunto
  [F, 'manual de EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'EPI Alimentar', 'Verificação'] }],
  [F, 'o que tem no manual de EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'Verificação'] }],
  [F, 'EPI', /manual_criterios/, { tem: ['EPI - Ficha de Entrega', 'EPI Alimentar'] }],
  [F, 'manuais de cadastro', /mod:manuais/, { tem: '2 manuais', nao: 'Verificação' }],
  [F, 'manuais', /mod:manuais/, { nao: 'Verificação' }],
  [F, 'e-mails padrão de cobrança', /mod:emails/, { tem: 'Cobrança de documentos' }],
  [F, 'e-mails da Marcopolo', /mod:emails/, { tem: 'Reprovação de PGR' }],
  [F, 'telefone da Volare', /ficha/, { tem: '(54) 3290-0000' }],
  [F, 'como é a integração da BSA', /ficha/, { tem: 'Online pelo portal' }],
  [F, 'tudo sobre a Marcopolo', /ficha/, { tem: ['Designações', '3 ativas', 'Presencial às terças'] }],
  [F, 'Marcopolo', /ficha/, { tem: 'Marcopolo' }],
  [F, 'tudo sobre a marco polo', /ficha/, { tem: 'Marcopolo' }],
  [F, 'tudo sobre a Transportes Silva', /ficha/, { tem: ['prestador', 'Designações'] }],
  [F, 'quantos contratantes temos', /contratantes/, { tem: '4 contratantes' }],
  [F, 'questionários', /mod:questionarios/, { tem: '2 questionários' }],
  [M, 'taxa de resposta dos questionários de contratantes', /mod:questionarios/, { tem: '60%' }],
  [F, 'frase do dia', /frase/, { tem: 'Feito é melhor que perfeito' }],
  // ---- meu dia
  [F, 'o que tenho pra hoje?', /agenda/],
  [F, 'minha agenda da semana', /agenda/, { tem: 'Confraternização', nao: ['Liderança', 'Backup'] }],
  [F, 'o que está atrasado?', /atrasados/, { tem: ['2 itens', 'Excel avançado', 'Transportes Silva'], nao: ['Liderança', 'Eletro Serra', 'Enviar relatório mensal'] }],
  [F, 'tenho algo atrasado?', /atrasados/, { tem: 'Sim' }],
  [F, 'o que está atrasado da Bruna', /atrasados/, { tem: ['Bruna', 'Metalúrgica Caxias'], nao: 'Liderança' }],
  [M, 'o que está atrasado?', /atrasados/, { tem: 'Eletro Serra' }],
  [M, 'quem está mais atrasado', /atrasados/, { tem: ['por pessoa', 'Mais atrasos'] }],
  [M, 'o que está atrasado da Bruna', /atrasados/, { tem: 'Metalúrgica Caxias' }],
  [F, 'resumo do dia', /resumo/, { tem: 'Home office', nao: ['Sugestões', 'Revisões BSA'] }],
  [M, 'resumo do dia', /resumo/, { tem: ['Home office', 'Revisões BSA pendentes', 'Designações ativas (equipe) 6'] }],
  [M, 'agenda da Bruna nos próximos 15 dias', /agenda/, { tem: 'Liderança' }],
  [F, 'agenda da Bruna', /sem_acesso/, { nao: 'Liderança' }],
  // ---- comparações e continuações
  [M, 'compare novembro com outubro', /comparar/, { tem: ['Designações', '3', '1'] }],
  // ---- conversa, ajuda e não entendidas
  [F, 'oi', /saudacao/],
  [F, 'valeu!', /agradece/],
  [F, 'o que você sabe responder?', /ajuda/],
  [F, 'qual a previsão do tempo', /^null$/],
  [F, 'abacaxi', /^null$/],
  [F, 'atas da reunião', /mod:atas/, { tem: 'Atas' }], // Atas agora são consultadas
  [F, 'comprovantes divergentes', /mod:comprovantes/, { tem: 'não grava' }],
  [M, 'documentos avaliados em novembro', /mod:eficiencia/, { tem: 'Custo de Operação' }],
]

// Sequências (continuação da conversa): [usuário, perguntas, rota, checagens]
const SEQUENCIAS: [string, string[], RegExp, Chk?][] = [
  [F, ['quantas designações ativas?', 'e as vencidas?'], /mod:designacoes/, { tem: ['4 designações', 'Continuando'] }],
  [F, ['designações vencidas', 'quais foram?'], /mod:designacoes/, { tem: ['4 designações', 'Transportes Silva'] }],
  [F, ['designações vencidas', 'listagem'], /mod:designacoes/, { tem: '4 designações' }],
  [F, ['designações aguardando ciência', 'e as resolvidas?'], /mod:designacoes/, { tem: '2 designações' }],
  [F, ['designações da Bruna', 'e da Larissa?'], /mod:designacoes/, { tem: ['Larissa', '1 designação'] }],
  [F, ['designações ativas', 'e da Marcopolo?'], /mod:designacoes/, { tem: '3 designações' }],
  [F, ['retorno de NR 35', 'e NR 10?'], /mod:retornoNr/, { tem: 'eletricidade' }],
  [M, ['quem está de home office hoje', 'e amanhã?'], /mod:homeOffice/, { p: ['2026-12-08', '2026-12-08'], tem: 'Diego' }],
  [R, ['aniversariantes do mês', 'e do mês que vem?'], /aniversarios/, { p: ['2027-01-01', '2027-01-31'], tem: 'Carla' }],
  [M, ['compare novembro com outubro', 'quais foram?'], /mod:designacoes/, { tem: '3 designações' }],
  [M, ['ações de pdi da Bruna', 'e da Fernanda?'], /mod:pdi/, { tem: 'Excel avançado' }],
  // continuação nunca abre brecha de permissão
  [F, ['designações da Bruna', 'e o pdi dela?'], /mod:designacoes|sem_acesso/, { nao: 'Liderança' }],
  [F, ['meu pdi', 'e da Bruna?'], /sem_acesso/, { nao: ['Liderança', '20/12'] }],
  [F, ['minhas ações de pdi', 'e da Bruna?'], /sem_acesso/, { nao: 'Liderança' }],
  [I, ['minhas revisões', 'e da Júlia?'], /sem_acesso/, { nao: 'Madeireira' }],
]

const textoDe = (r: Resposta) => textoPlano(r)
function checar(r: Resposta, rota: RegExp, chk?: Chk) {
  const prob: string[] = []
  const rt = String(r.rota)
  if (!rota.test(rt)) prob.push(`rota ${rt}`)
  const txt = textoDe(r)
  if (chk?.p) { const pi = r.periodoInterpretado; if (!pi || pi.ini !== chk.p[0] || pi.fim !== chk.p[1]) prob.push(`período ${pi ? pi.ini + '→' + pi.fim : 'nenhum'} ≠ ${chk.p.join('→')}`) }
  for (const s of ([] as string[]).concat(chk?.tem ?? [])) if (!txt.includes(s)) prob.push(`sem "${s}"`)
  for (const s of ([] as string[]).concat(chk?.nao ?? [])) if (txt.includes(s)) prob.push(`tem "${s}"`)
  return prob.length ? `${prob.join('; ')} :: ${txt.slice(0, 300)}` : ''
}

describe('casos manuais', () => {
  for (const [quem, q, rota, chk] of CASOS) {
    it(`[${quem}] ${q}`, () => { expect(checar(perguntarComo(quem, q), rota, chk)).toBe('') })
  }
})

describe('continuação da conversa', () => {
  for (const [quem, qs, rota, chk] of SEQUENCIAS) {
    it(`[${quem}] ${qs.join(' → ')}`, () => { expect(checar(perguntarComo(quem, qs), rota, chk)).toBe('') })
  }
})

describe('contexto forjado pelo navegador não fura a permissão', () => {
  it('colaboradora com contexto de PDI da Bruna', () => {
    const u = usuario(F); const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
    const r = bot.perguntar('e as concluídas?', { t: 'acoes de pdi da bruna', rota: 'mod:pdi', periodo: null, pessoa: 'Bruna Castro', empresa: null })
    expect(r.rota).toBe('sem_acesso'); expect(textoPlano(r)).not.toContain('Negociação')
  })
  it('colaboradora com contexto de sugestões', () => {
    const u = usuario(F); const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
    const r = bot.perguntar('e as lidas?', { t: 'sugestoes', rota: 'mod:sugestoes', periodo: null, pessoa: null, empresa: null })
    expect(r.rota).toBe('sem_acesso'); expect(textoPlano(r)).not.toContain('café')
  })
  it('rota inexistente no contexto é ignorada', () => {
    const u = usuario(F); const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
    const r = bot.perguntar('e as vencidas?', { t: 'x', rota: 'mod:inventado', periodo: null, pessoa: null, empresa: null })
    expect(r.rota).not.toBe('mod:inventado')
  })
})

describe('Usuários (modulos_permitidos) e Ver como', () => {
  it('colaboradora liberada para Home Office em Usuários passa a ver', () => {
    expect(perguntarComo(F, 'quem está de home office hoje', { modulosPermitidos: ['homeoffice', 'designacao_reprovados'] }).rota).toBe('mod:homeOffice')
  })
  it('colaboradora com Designação desmarcada em Usuários é recusada', () => {
    expect(perguntarComo(F, 'designações vencidas', { modulosPermitidos: ['observacoes'] }).rota).toBe('sem_acesso')
  })
  it('admin em "Ver como colaborador" responde como colaborador', () => {
    expect(perguntarComo(R, 'sugestões', { papel: 'colaborador', verComo: true }).rota).toBe('sem_acesso')
    expect(perguntarComo(R, 'aniversariantes do mês', { papel: 'colaborador', verComo: true }).rota).toBe('sem_acesso')
  })
})

export { CASOS, SEQUENCIAS, checar, J }

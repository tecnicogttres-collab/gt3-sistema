// Base fictícia GRANDE e realista para a simulação de ~500 perguntas por módulo.
// Gerada com semente fixa (sempre igual). Hoje = segunda-feira, 07/12/2026.
// Tem armadilhas de propósito: empresas com nomes parecidos, palavras comuns em nomes,
// duas pessoas com o mesmo primeiro nome, datas na virada do mês e registros finalizados misturados.
import type { Dados, Usuario, Papel, Designacao, Tratativa, Lembrete, AnaliseWorkflow } from '../tipos'

export const HOJE = new Date(2026, 11, 7)
export const AGORA = new Date(2026, 11, 7, 9, 0)
export const H = '2026-12-07'

let seed = 20261207
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]
const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const diasAtras = (n: number) => ymd(new Date(2026, 11, 7 - n))
export const diasDepois = (n: number) => ymd(new Date(2026, 11, 7 + n))

export const EQUIPE: { id: string; nome: string; papel: Papel; pdi?: string }[] = [
  { id: 'u-rodrigo', nome: 'Rodrigo Teixeira', papel: 'admin' },
  { id: 'u-marcio', nome: 'Marcio Zanotto', papel: 'gestor' },
  { id: 'u-fernanda', nome: 'Fernanda Lima', papel: 'colaborador', pdi: 'pdi-fernanda' },
  { id: 'u-bruna', nome: 'Bruna Castro', papel: 'colaborador', pdi: 'pdi-bruna' },
  { id: 'u-helena', nome: 'Helena Prado', papel: 'colaborador', pdi: 'pdi-helena' },
  { id: 'u-diego', nome: 'Diego Ramos', papel: 'colaborador', pdi: 'pdi-diego' },
  { id: 'u-larissa', nome: 'Larissa Souza', papel: 'colaborador', pdi: 'pdi-larissa' },
  { id: 'u-anapaula', nome: 'Ana Paula Reis', papel: 'colaborador', pdi: 'pdi-anapaula' },
  { id: 'u-anaclara', nome: 'Ana Clara Moura', papel: 'colaborador', pdi: 'pdi-anaclara' },
  { id: 'u-igor', nome: 'Igor Mattos', papel: 'trainee', pdi: 'pdi-igor' },
  { id: 'u-julia', nome: 'Júlia Becker', papel: 'trainee' },
]
/** Como as pessoas são chamadas nas perguntas (nome único o bastante). */
export const CHAMADA: Record<string, string> = {
  'u-rodrigo': 'Rodrigo', 'u-marcio': 'Marcio', 'u-fernanda': 'Fernanda', 'u-bruna': 'Bruna', 'u-helena': 'Helena', 'u-diego': 'Diego',
  'u-larissa': 'Larissa', 'u-anapaula': 'Ana Paula', 'u-anaclara': 'Ana Clara', 'u-igor': 'Igor', 'u-julia': 'Júlia',
}
export const RESPONSAVEIS = EQUIPE.filter(p => p.papel === 'colaborador' || p.papel === 'trainee').map(p => p.id)
export const nomeDe = (id: string) => EQUIPE.find(p => p.id === id)!.nome

export function usuario(primeiro: string, extra: Partial<Usuario> = {}): Usuario {
  const p = EQUIPE.find(x => x.nome.startsWith(primeiro))!
  return { id: p.id, nome: p.nome, papel: p.papel, modulosPermitidos: null, pdiIds: p.pdi ? [p.pdi] : [], ...extra }
}

export const CONTRATANTES = ['Marcopolo', 'Volare', 'BSA', 'Randon', 'Tramontina', 'Agrale']
/** [nome completo, como as pessoas chamam, contratante] */
export const PRESTADORES: [string, string, string][] = [
  ['Prato Feito Alimentação Ltda', 'Prato Feito', 'Marcopolo'],
  ['Transportes Silva Ltda', 'Transportes Silva', 'Volare'],
  ['Transportes Serrano Ltda', 'Transportes Serrano', 'Randon'],
  ['Metalúrgica Caxias ME', 'Metalúrgica Caxias', 'Marcopolo'],
  ['Eletro Serra Instalações', 'Eletro Serra', 'BSA'],
  ['Construtora Alfa Obras', 'Construtora Alfa', 'Randon'],
  ['ABC Montagens Ltda', 'ABC', 'Marcopolo'],
  ['Limpeza Total Serviços Ltda', 'Limpeza Total', 'Tramontina'],
  ['Vigilância Forte Segurança', 'Vigilância Forte', 'Agrale'],
  ['Refrigeração Polar Ltda', 'Refrigeração Polar', 'BSA'],
  ['JR Manutenção Industrial', 'JR Manutenção', 'Volare'],
  ['Usinagem Delta Ltda', 'Usinagem Delta', 'Tramontina'],
  ['Serralheria Bento ME', 'Serralheria Bento', 'Agrale'],
  ['Andaimes Rocha Ltda', 'Andaimes Rocha', 'Randon'],
  ['Pinturas Gaúcha EIRELI', 'Pinturas Gaúcha', 'Marcopolo'],
  ['Hoje Serviços Gerais Ltda', 'Hoje Serviços Gerais', 'Volare'], // armadilha: começa com palavra comum
]
export const DOCS: [string, string][] = [['PGR', 'PGR/PCMSO'], ['PCMSO', 'PGR/PCMSO'], ['LTCAT', 'PGR/PCMSO'], ['ASO', 'Pessoas'], ['Ficha de EPI', 'Pessoas'], ['CTPS', 'Pessoas'], ['CRLV', 'Veículos'], ['Contrato social', 'Empresa'], ['Certificado NR 35', 'Pessoas']]
const TRAT_ATIVAS: Tratativa[] = ['aguardando', 'andamento', 'andamento', 'ciente']
const TRAT_FIM: Tratativa[] = ['resolvido', 'resolvido', 'resolvido', 'excluido', 'sem_definicao']

function gerarDesignacoes(): Designacao[] {
  const out: Designacao[] = []
  for (let i = 1; i <= 150; i++) {
    const [empresa, , contratante] = pick(PRESTADORES)
    const nDocs = rnd() < 0.8 ? 1 : 2
    const docs: [string, string][] = []; while (docs.length < nDocs) { const d = pick(DOCS); if (!docs.includes(d)) docs.push(d) }
    const resp = [pick(RESPONSAVEIS)]; if (rnd() < 0.2) { const r2 = pick(RESPONSAVEIS); if (r2 !== resp[0]) resp.push(r2) }
    const idade = Math.floor(rnd() < 0.5 ? rnd() * 12 : rnd() * 150) // metade recente
    const finalizada = idade > 20 ? rnd() < 0.85 : rnd() < 0.25
    const tratativa = finalizada ? pick(TRAT_FIM) : pick(TRAT_ATIVAS)
    out.push({
      id: `d${i}`, empresa, contratante, setores: [...new Set(docs.map(d => d[1]))], documentos: docs.map(d => d[0]), situacao: pick(['Reprovado', 'Vencido', 'Ilegível']),
      responsaveis: resp, motivo: '', data: diasAtras(idade), tratativa, cienciaPor: tratativa === 'aguardando' ? [] : resp, criadoPor: pick(['u-marcio', 'u-rodrigo', 'u-fernanda']), retornoRecebido: rnd() < 0.3,
    })
  }
  // casos de borda fixos: hoje, ontem, anteontem (dia 3 = vence hoje), virada do mês
  out.push({ id: 'dB1', empresa: 'ABC Montagens Ltda', contratante: 'Marcopolo', setores: ['PGR/PCMSO'], documentos: ['PGR'], situacao: 'Reprovado', responsaveis: ['u-fernanda'], motivo: '', data: H, tratativa: 'aguardando', cienciaPor: [], criadoPor: 'u-marcio', retornoRecebido: false })
  out.push({ id: 'dB2', empresa: 'ABC Montagens Ltda', contratante: 'Marcopolo', setores: ['Pessoas'], documentos: ['ASO'], situacao: 'Reprovado', responsaveis: ['u-anapaula'], motivo: '', data: diasAtras(1), tratativa: 'andamento', cienciaPor: ['u-anapaula'], criadoPor: 'u-marcio', retornoRecebido: false })
  out.push({ id: 'dB3', empresa: 'Limpeza Total Serviços Ltda', contratante: 'Tramontina', setores: ['Pessoas'], documentos: ['CTPS'], situacao: 'Reprovado', responsaveis: ['u-anaclara'], motivo: '', data: diasAtras(2), tratativa: 'aguardando', cienciaPor: [], criadoPor: 'u-marcio', retornoRecebido: false })
  out.push({ id: 'dB4', empresa: 'Hoje Serviços Gerais Ltda', contratante: 'Volare', setores: ['Empresa'], documentos: ['Contrato social'], situacao: 'Reprovado', responsaveis: ['u-diego'], motivo: '', data: '2026-11-30', tratativa: 'aguardando', cienciaPor: [], criadoPor: 'u-marcio', retornoRecebido: false })
  return out
}

function gerarWorkflow(): AnaliseWorkflow[] {
  const SIT: [AnaliseWorkflow['situacao'], string][] = [['aprovada', 'Aprovada'], ['reprovada', '2 reprovação(ões)'], ['restricao', '1 restrição(ões)'], ['orientativo', '1 orientativo(s)'], ['analise', 'Em análise']]
  const out: AnaliseWorkflow[] = []
  for (let i = 1; i <= 60; i++) {
    const [empresa, , contratante] = pick(PRESTADORES)
    const docs = pick([['PGR', 'PCMSO'], ['PGR'], ['PCMSO'], ['LTCAT'], ['PGR', 'PCMSO', 'LTCAT']])
    const finalizada = rnd() < 0.7
    const [k, t] = finalizada ? pick(SIT.slice(0, 4)) : pick(SIT)
    out.push({ id: `wf${i}`, empresa, cnpj: `${10 + i}.${100 + i}.${200 + i}/0001-${10 + (i % 80)}`, finalizada, data: diasAtras(Math.floor(rnd() * 120)), documentos: docs, contratantes: [contratante], responsavel: nomeDe(pick(RESPONSAVEIS)), situacao: k, situacaoTexto: t })
  }
  return out
}

function gerarLembretes(): Lembrete[] {
  const base: [string, string, string, string | null, 'todos' | 'proprio' | 'selecionados', string, string[]][] = [
    ['Enviar relatório mensal', 'mensal', '2026-01-05', null, 'todos', 'u-marcio', []],
    ['Reunião de equipe', 'semanal', '2026-11-02', '14:00', 'todos', 'u-marcio', []],
    ['Conferir guias do FGTS', 'mensal', '2026-01-15', null, 'todos', 'u-rodrigo', []],
    ['Backup do servidor', 'semanal', '2026-11-06', null, 'selecionados', 'u-rodrigo', ['u-marcio']],
    ['Renovar alvará da sala', 'unico', '2026-12-20', null, 'proprio', 'u-fernanda', []],
    ['Ligar para a Volare', 'unico', '2026-12-03', null, 'proprio', 'u-bruna', []],
    ['Atualizar planilha de NR', 'trimestral', '2026-03-10', null, 'todos', 'u-helena', []],
    ['Pagar contador', 'mensal', '2026-01-25', null, 'selecionados', 'u-marcio', ['u-rodrigo', 'u-fernanda']],
    ['Café com a equipe', 'diario', '2026-12-01', '15:30', 'todos', 'u-marcio', []],
    ['Revisar contratos BSA', 'anual', '2026-12-15', null, 'todos', 'u-marcio', []],
  ]
  return base.map(([titulo, periodo, dataInicio, hora, vis, cri, dest], i) => ({
    id: `l${i + 1}`, titulo, periodo, dataInicio, horaInicio: hora, diaSemana: null, semanaOrdinal: null, visibilidade: vis, criadoPor: cri, destinatarios: dest,
    confirmadas: periodo === 'mensal' ? ['2026-10-05', '2026-11-05', '2026-10-15', '2026-11-15', '2026-11-25'].filter(d => d.slice(8) === dataInicio.slice(8)) : periodo === 'semanal' ? ['2026-11-30'] : [],
    adiamento: null,
  }))
}

/** Dados vistos por um usuário (flags pessoais dependem de quem pergunta). */
export function dadosRicos(u: Usuario): Dados {
  seed = 20261207
  const designacoes = gerarDesignacoes()
  const workflow = gerarWorkflow()
  const lembretes = gerarLembretes()
  const papel = u.papel
  const colab = papel === 'colaborador' || papel === 'trainee'
  const pdis = EQUIPE.filter(p => p.pdi).map(p => ({ id: p.pdi!, nome: p.nome, colaboradorId: p.id }))
  const COMPET = ['Excel avançado', 'Comunicação com prestadores', 'Liderança de reuniões', 'Negociação', 'Normas regulamentadoras', 'Gestão do tempo', 'Atendimento ao cliente']
  const pdiAcoes = pdis.flatMap((p, i) => [0, 1, 2].map(k => {
    const term = k === 0 ? diasAtras(5 + i) : k === 1 ? diasDepois(10 + i * 7) : diasDepois(100)
    return { pdiId: p.id, competencia: `${COMPET[(i + k) % COMPET.length]} (${p.nome.split(' ')[0]})`, termino: term, terminoTxt: term.split('-').reverse().join('/'), status: k === 2 && i % 2 ? 'Concluído' : k === 0 ? 'Em andamento' : 'Não iniciado' }
  }))
  const pdiCiclos = pdis.flatMap((p, i) => i % 3 === 2 ? [{ pdiId: p.id, dataConversa: `${diasAtras(120)}T10:00:00-03:00`, numero: 1 }] : [{ pdiId: p.id, dataConversa: `${diasAtras(80)}T10:00:00-03:00`, numero: 1 }, { pdiId: p.id, dataConversa: `${diasDepois(3 + i * 4)}T10:00:00-03:00`, numero: 2 }])
  const homeOffice: Dados['homeOffice'] = []
  for (let d = 1; d <= 31; d++) { const dt = new Date(2026, 11, d); if (dt.getDay() === 0 || dt.getDay() === 6) continue; EQUIPE.slice(2).forEach((p, i) => { if ((d + i) % 4 === 0) homeOffice.push({ data: ymd(dt), nome: p.nome.split(' ').slice(0, p.nome.startsWith('Ana') ? 2 : 1).join(' ') }) }) }
  return {
    pessoas: EQUIPE.map(p => ({ id: p.id, nome: p.nome, papel: p.papel })),
    homeOffice,
    ferias: [
      { pessoa: 'Helena', inicio: '2026-12-01', fim: '2026-12-18', tipo: 'ferias' }, { pessoa: 'Diego Ramos', inicio: '2027-01-05', fim: '2027-01-20', tipo: 'ferias' },
      { pessoa: 'Bruna', inicio: '2026-12-11', fim: '2026-12-11', tipo: 'folga' }, { pessoa: 'Ana Paula', inicio: '2026-12-21', fim: '2027-01-04', tipo: 'ferias' },
      { pessoa: 'Larissa Souza', inicio: '2026-11-03', fim: '2026-11-14', tipo: 'ferias' }, { pessoa: 'Igor', inicio: '2027-02-02', fim: '2027-02-11', tipo: 'ferias' },
    ],
    aniversarios: [...EQUIPE.map((p, i) => ({ nome: p.nome, dia: [14, 17, 7, 4, 27, 9, 30, 21, 12, 3, 8][i], mes: [3, 12, 12, 12, 2, 8, 12, 1, 12, 6, 12][i] })), { nome: 'Carla Menezes', dia: 15, mes: 1 }, { nome: 'Seu Jorge (portaria)', dia: 24, mes: 12 }],
    ramais: [['Helena Prado', '8205', 'Financeiro'], ['Diego Ramos', '8210', 'Técnico'], ['Recepção', '8200', 'Recepção'], ['Fernanda Lima', '8207', 'Técnico'], ['Sala de reuniões', '8230', 'Sala de reuniões'], ['Ana Paula Reis', '8211', 'Técnico'], ['Ana Clara Moura', '8212', 'Técnico'], ['Marcio Zanotto', '8201', 'Diretoria']].map(([nome, numero, setor]) => ({ nome, numero, setor })),
    designacoes,
    revisoesTrainee: Array.from({ length: 40 }, (_, i) => { const [emp] = pick(PRESTADORES); const tr = i % 2 ? 'u-igor' : 'u-julia'; return { id: `rt${i}`, data: diasAtras(Math.floor(rnd() * 30)), empresa: emp, colaborador: pick(['João', 'Ana', 'Paulo', 'Rita']), documento: pick(DOCS)[0], status: pick(['pending', 'pending', 'red', 'yellow', 'green', 'green', 'erro_corrigido']), criadoPor: tr, criadoPorNome: nomeDe(tr), revisadoPorNome: '' } }),
    escalaBsa: [],
    revisoesBsa: Array.from({ length: 30 }, (_, i) => ({ data: diasAtras(Math.floor(rnd() * 70)), documento: pick(DOCS)[0], empresa: pick(PRESTADORES)[0], responsavel: pick(['Helena', 'Diego', 'Fernanda']), inconsistencia: pick(['Assinatura ausente', 'Data de validade divergente', 'Médico sem CRM']) + ` #${i}`, resolvido: rnd() < 0.55 })),
    prioridades: Array.from({ length: 22 }, (_, i) => { const [emp, , contr] = PRESTADORES[i % PRESTADORES.length]; return { id: `p${i}`, empresa: emp, contratante: contr, responsavel: nomeDe(pick(RESPONSAVEIS)), ultimoStatus: pick(['Aguardando PGR', 'Cobrado ASO por e-mail', 'Em análise', 'Contrato social pendente']), criadoEm: diasAtras(Math.floor(rnd() * 60)), atualizadoEm: diasAtras(Math.floor(rnd() * 5)) } }).filter((p, i, a) => a.findIndex(x => x.empresa === p.empresa) === i),
    pdis, pdiAcoes, pdiCiclos, lembretes,
    enquetes: [
      ['Confraternização de fim de ano', 'active', diasDepois(5), 'col', 'u-bruna'], ['Planejamento estratégico 2027', 'active', diasDepois(11), 'ges', ''], ['Horário de verão', 'closed', diasAtras(17), 'col', 'u-fernanda'],
      ['Uniforme novo', 'active', diasDepois(20), 'todos', ''], ['Escolha do amigo secreto', 'closed', diasAtras(40), 'todos', 'u-fernanda'], ['Rascunho interno', 'draft', null, 'ges', ''],
    ].map(([titulo, status, enc, pub, votou], i) => ({ id: `e${i + 1}`, titulo: titulo as string, status: status as 'active' | 'closed' | 'draft', encerramento: enc as string | null, paraMim: pub === 'todos' ? true : pub === 'col' ? colab : !colab, jaVotei: votou === u.id, totalRespostas: 3 + i })),
    legislacoes: Array.from({ length: 16 }, (_, i) => ({ id: `g${i}`, titulo: [`Portaria ${1000 + i} altera a NR ${(i % 35) + 1}`, `Decreto ${12000 + i} sobre eSocial`, `Resolução interna ${i}`][i % 3], categoria: ['SST', 'eSocial', 'Interna'][i % 3], data: diasAtras(i * 9), paraMim: i % 3 !== 2 || papel === 'trainee', lida: (i + u.id.length) % 4 === 0, autor: 'Rodrigo Teixeira' })),
    sugestoes: Array.from({ length: 24 }, (_, i) => ({ id: `s${i}`, texto: pick(['Comprar cadeiras ergonômicas', 'Mudar horário do café', 'Ter um mural de avisos', 'Automatizar o envio de e-mails', 'Treinamento de Excel']) + ` (${i})`, data: diasAtras(i * 6), lida: i % 3 !== 0 })),
    observacoes: Array.from({ length: 60 }, (_, i) => { const [cat, sub, col] = pick([['PGR & PCMSO & LTCAT', 'PGR & PCMSO & LTCAT', 'PGR'], ['PGR & PCMSO & LTCAT', 'PGR & PCMSO & LTCAT', 'PCMSO'], ['Funcionários', 'Ficha Registro + ASO', 'ASO'], ['Funcionários', 'Ficha Registro + ASO', 'Ficha de registro'], ['Empresas', 'Certidões', 'CND'], ['BSA', 'BSA', 'Holerite']]); return { id: `o${i}`, categoria: cat, subtab: sub, coluna: col, motivo: `${pick(['Documento vencido', 'Falta assinatura', 'Ilegível', 'Incompleto'])} ${col} ${i}`, parecer: 'Solicitar novo documento.', atualizado: diasAtras(i * 3), pendente: i % 9 === 0 } }),
    retornoNr: [10, 11, 12, 18, 20, 33, 35].map(n => ({ nome: `NR ${n} - Treinamento`, descricao: `Exigências da NR ${n}`, exigencias: [`Certificado NR ${n}`, n === 35 || n === 10 ? 'Reciclagem a cada 2 anos' : 'Reciclagem conforme norma'] })),
    emails: Array.from({ length: 20 }, (_, i) => ({ titulo: `${['Reprovação', 'Cobrança', 'Boas-vindas', 'Aprovação'][i % 4]} de ${pick(DOCS)[0]}`, cliente: CONTRATANTES[i % CONTRATANTES.length], categoria: ['Reprovação', 'Cobrança', 'Cadastro', 'Aprovação'][i % 4], assunto: 'Documentos', tags: [], atualizado: diasAtras(i * 7) })),
    manuais: Array.from({ length: 14 }, (_, i) => ({ titulo: `${['Vinculação de prestador', 'Cadastro de veículos', 'Avaliação de PCMSO', 'Avaliação de PGR', 'Cadastro de funcionário', 'Integração'][i % 6]} (GT0${100 + i * 10})`, categoria: ['Cadastro', 'Cadastro', 'SST', 'SST', 'Cadastro', 'Integração'][i % 6], atualizado: diasAtras(i * 11), conteudo: 'Passo a passo no portal' })),
    contratantes: CONTRATANTES.map((nome, i) => ({ id: `c${i}`, nome, segmento: ['Carrocerias', 'Micro-ônibus', 'Alimentos', 'Implementos', 'Utilidades', 'Tratores'][i], campos: [{ rotulo: 'TELEFONE', valor: `(54) 3000-00${10 + i}` }, { rotulo: 'INTEGRAÇÃO', valor: i % 2 ? 'Online pelo portal' : 'Presencial' }] })),
    questionarios: [{ titulo: 'Pesquisa contratantes 2026', publico: 'Contratante', status: 'ativo', enviados: 20, respondidos: 12, criadoEm: diasAtras(30) }, { titulo: 'Pesquisa prestadores 2026', publico: 'Prestador', status: 'encerrado', enviados: 50, respondidos: 30, criadoEm: diasAtras(120) }],
    workflow,
    // ---- módulos novos (dados realistas, com armadilhas) ----
    terceiras: PRESTADORES.slice(0, 14).map(([emp, , contr], i) => {
      const status = i < 9 ? 'ativo' : i < 12 ? 'concluido' : 'nao_evoluiu'
      const idade = [1, 3, 6, 8, 11, 14, 16, 22, 2, 30, 40, 50, 60, 70][i]
      const pend = status !== 'ativo' ? [] : i % 3 === 0 ? ['GT0180 (pendente)', 'CNPJ Liberado (não liberado)'] : i % 3 === 1 ? ['Pasta Rede (pendente)'] : i === 8 ? [] : ['Cadastro GT8005 (pendente)']
      const semPrazo = i === 5
      const prog = pend.length ? 100 - pend.length * 15 : 100
      const nivel = semPrazo ? 'sem_prazo' : status !== 'ativo' || prog >= 100 ? 'normal' : idade >= 15 ? 'vermelho' : idade >= 10 ? 'laranja' : idade >= 5 ? 'amarelo' : 'normal'
      return { id: `t${i}`, razaoSocial: emp, contratante: contr, contato: 'contato@exemplo.com', data: diasAtras(idade), status, semPrazo, progresso: prog, nivel, pendentes: pend, arquivadoEm: status === 'ativo' ? null : diasAtras(idade - 1), subcontratante: '' } as Dados['terceiras'][0]
    }),
    anotacoesCic: Array.from({ length: 30 }, (_, i) => { const [emp] = PRESTADORES[i % PRESTADORES.length]; return { pastaId: `cic${i % 3}`, pasta: ['Feira Marcopolo', 'Feira Randon', 'Feira BSA'][i % 3], periodo: ['nov/2026', 'out/2026', 'dez/2026'][i % 3], empresa: emp, tipo: (['empresa', 'pessoa', 'cadastro'] as const)[i % 3], documento: pick(['ASO', 'PGR', 'Ficha de EPI', 'CRLV']), pessoa: i % 3 === 1 ? pick(['João Silva', 'Maria Souza']) : '', situacao: 'Liberado com pendência', concedidoPor: pick(['Gerente da Marcopolo', 'Técnico de segurança BSA']), obs: '', anotadoPor: nomeDe(pick(RESPONSAVEIS)), anotadoEm: diasAtras(i * 2) } }),
    campanhas: [['Campanha do agasalho', 'Social', 'todos', ''], ['Outubro rosa', 'Saúde', 'todos', 'u-fernanda'], ['Treinamento de gestores', 'Interna', 'gestor', ''], ['Dia do trainee', 'Interna', 'trainee', ''], ['Natal solidário', 'Social', 'todos', '']].map(([titulo, categoria, dest, leu], i) => ({ id: `cp${i}`, titulo, categoria, data: diasAtras(i * 20), paraMim: dest === 'todos' || dest === u.papel, lida: leu === u.id, autor: 'Rodrigo Teixeira' })),
    cronogramas: ['Marcopolo', 'Volare', 'Tramontina'].flatMap((cli, ci) => Array.from({ length: 8 }, (_, k) => { const fim = diasDepois(-20 + k * 7 + ci * 3); const st = k < 3 ? 'concluido' : k === 3 ? 'andamento' : k === 4 ? 'aguardando' : 'pendente'; return { cronoId: `cr${ci}`, cliente: cli, projeto: 'Implantação Portal de Terceiros', etapaId: String(k + 1), titulo: ['Kick-off', 'Levantamento', 'Cadastro de empresas', 'Treinamento', 'Validação', 'Homologação', 'Go-live', 'Acompanhamento'][k], status: st, statusTexto: { concluido: 'Concluído', andamento: 'Em andamento', aguardando: 'Aguardando cliente', pendente: 'Pendente' }[st]!, atrasado: st !== 'concluido' && fim < H, ini: diasDepois(-27 + k * 7 + ci * 3), fim, resp: k % 2 ? 'GT3' : 'cliente', grupo: false } })),
    repositorio: Array.from({ length: 18 }, (_, i) => ({ id: `rp${i}`, nome: ['Modelo de ordem de serviço', 'Declaração de vínculo', 'Ficha de EPI', 'Planilha de treinamentos', 'Contrato de prestação', 'Formulário de integração'][i % 6] + ` ${CONTRATANTES[i % CONTRATANTES.length]}`, categoria: ['SST', 'Cadastro', 'SST', 'Treinamento', 'Jurídico', 'Integração'][i % 6], aba: ['Contratantes', 'Prestadores'][i % 2], arquivo: `modelo${i}.docx`, atualizado: diasAtras(i * 5), autor: 'Helena Prado' })),
    revisoesDocs: Array.from({ length: 10 }, (_, i) => { const cri = pick(EQUIPE.slice(2, 9)); return { id: `rd${i}`, nome: `Revisão ${['ASO', 'PGR', 'CTPS', 'Fichas'][i % 4]} ${CONTRATANTES[i % CONTRATANTES.length]}`, criadoPor: cri.id, criadoPorNome: cri.nome, status: (i % 4 === 3 ? 'finalizada' : 'ativa') as 'ativa' | 'finalizada', registros: 10 + i, pendencias: i % 3 === 0 ? 0 : i, ondeParei: 'linha 5', criadoEm: diasAtras(i * 7) } }),
    pgrArquivos: Array.from({ length: 8 }, (_, i) => ({ id: `pa${i}`, nome: ['Anexo de aprovação PGR', 'Carta 60 dias', 'Checklist PCMSO', 'Orientação LTCAT'][i % 4] + ` v${i}`, notas: 'Usar no parecer', situacoes: [['aprovado'], ['60 dias'], ['todas']][i % 3], contratantes: i % 2 ? ['todas'] : [CONTRATANTES[i % CONTRATANTES.length]], criadoEm: diasAtras(i * 9) })),
    atas: Array.from({ length: 12 }, (_, i) => ({ id: `at${i}`, titulo: ['Reunião semanal da equipe', 'Alinhamento de metas', 'Planejamento 2027', 'Reunião de férias'][i % 4], data: diasAtras(i * 7), status: (colab ? ['Validada'] : ['Validada', 'Rascunho', 'Aguardando Validação'])[i % (colab ? 1 : 3)], cliente: '', numero: String(40 - i), participantes: 'Marcio Zanotto, Helena Prado, Diego Ramos', autor: 'Rodrigo Teixeira', conteudo: i % 4 === 1 ? 'Discutimos as metas de produtividade e o novo fluxo do PGR' : 'Pauta geral', topicos: [{ titulo: 'Fluxo do PGR', descricao: 'Discutido o novo fluxo do PGR', andamento: 'Novo fluxo em teste', contratante: '', prazo: diasDepois(10 - i), responsavel: 'Helena Prado', status: 'Em andamento', finalizado: false }, { titulo: 'Metas de produtividade', descricao: 'Definir metas por analista', andamento: '', contratante: '', prazo: diasAtras(3), responsavel: 'Diego Ramos', status: i % 2 ? 'Concluído' : 'Pendente', finalizado: i % 2 === 1 }] })).filter(a => !colab || a.status === 'Validada'),
    atasContratantes: Array.from({ length: 12 }, (_, i) => ({ id: `ac${i}`, titulo: `Reunião ${['mensal', 'de implantação', 'de alinhamento'][i % 3]}`, data: diasAtras(i * 9), status: ['Validada', 'Rascunho'][i % 2], cliente: CONTRATANTES[i % 4], numero: String(10 + i), participantes: 'Marcio Zanotto, contato do cliente', autor: 'Marcio Zanotto', conteudo: i % 3 === 0 ? 'Prazo de integração e liberação de CNPJ' : 'Pauta mensal', topicos: [{ titulo: 'Prazo de integração', descricao: 'Cliente vai agendar a integração presencial', andamento: 'Aguardando retorno do cliente', contratante: CONTRATANTES[i % 4], prazo: diasDepois(5 + i), responsavel: 'Marcio Zanotto', status: 'Pendente', finalizado: false }, { titulo: 'Liberação de CNPJ', descricao: 'Cadastro dos CNPJs no portal', andamento: '', contratante: CONTRATANTES[i % 4], prazo: diasAtras(2), responsavel: 'Larissa Souza', status: 'Em análise', finalizado: false }] })),
    medicoes: Array.from({ length: 60 }, (_, i) => { const av = pick(RESPONSAVEIS); return { documento: ['ASO', 'PGR', 'PCMSO', 'Ficha de EPI', 'CTPS'][i % 5], grupo: ['Balaio A', 'Balaio B'][i % 2], minutos: [3, 12, 9, 2, 4][i % 5] + (i % 3), resultado: i % 4 === 0 ? 'reprovado' : 'aprovado', situacao: i % 10 === 0 ? 'descartada' : 'validada', avaliadorId: av, avaliador: nomeDe(av), data: diasAtras(i) } }).filter(m => !colab || m.avaliadorId === u.id),
    melhorias: Array.from({ length: 20 }, (_, i) => ({ id: `mh${i}`, modulo: ['Designação de Reprovados', 'PDI', 'Calendário de Férias', 'Workflow Programas'][i % 4], texto: ['Filtro por contratante', 'Exportar para Excel', 'Aviso por e-mail', 'Busca por CNPJ', 'Atalho no dashboard'][i % 5] + ` (${i})`, status: (i % 3 === 0 ? 'finalizado' : 'ativo') as 'ativo' | 'finalizado', origem: i % 4 === 0 ? 'sugestao' : 'interna', autor: 'Rodrigo Teixeira', criadoEm: diasAtras(i * 4) })),
    cafe: Array.from({ length: 10 }, (_, i) => { const seg = new Date(2026, 10, 2 + i * 7); const sx = new Date(2026, 10, 6 + i * 7); const nomes = ['Marcio Z', 'Fernanda', 'Bruna', 'Helena', 'Diego', 'Ana Paula', 'Larissa', 'Igor']; const sem = ymd(seg); return { semana: sem, sexta: ymd(sx), manha: nomes[i % nomes.length], tarde: nomes[(i + 3) % nomes.length], ausenciaManha: null, ausenciaTarde: null } }),
    prestadores: PRESTADORES.map(p => p[0]),
    frase: { texto: 'Feito é melhor que perfeito.', autor: '' },
  }
}

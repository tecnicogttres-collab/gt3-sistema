// Dados fictícios no formato real do GT3 Sistema (o que os adaptadores entregam ao motor).
// Data de referência: segunda-feira, 07/12/2026. Nomes e números inventados.
// Alguns textos são "marcadores" únicos por dono, usados pelos testes de vazamento entre perfis.
import type { Dados, Usuario, Papel, Designacao, Tratativa } from '../tipos'

export const HOJE = new Date(2026, 11, 7)
export const AGORA = new Date(2026, 11, 7, 9, 0)

export const PESSOAS: { id: string; nome: string; papel: Papel; pdi?: string }[] = [
  { id: 'u-rodrigo', nome: 'Rodrigo Teixeira', papel: 'admin' },
  { id: 'u-marcio', nome: 'Marcio Zanotto', papel: 'gestor' },
  { id: 'u-fernanda', nome: 'Fernanda Lima', papel: 'colaborador', pdi: 'pdi-fer' },
  { id: 'u-bruna', nome: 'Bruna Castro', papel: 'colaborador', pdi: 'pdi-bru' },
  { id: 'u-helena', nome: 'Helena Prado', papel: 'colaborador' },
  { id: 'u-diego', nome: 'Diego Ramos', papel: 'colaborador' },
  { id: 'u-larissa', nome: 'Larissa Souza', papel: 'colaborador' },
  { id: 'u-igor', nome: 'Igor Mattos', papel: 'trainee', pdi: 'pdi-igor' },
  { id: 'u-julia', nome: 'Júlia Becker', papel: 'trainee' },
]
const id = (primeiro: string) => PESSOAS.find(p => p.nome.startsWith(primeiro))!.id

export function usuario(primeiro: string, extra: Partial<Usuario> = {}): Usuario {
  const p = PESSOAS.find(x => x.nome.startsWith(primeiro))!
  return { id: p.id, nome: p.nome, papel: p.papel, modulosPermitidos: null, pdiIds: p.pdi ? [p.pdi] : [], ...extra }
}

const desig = (n: number, empresa: string, contratante: string, docs: string[], setor: string, resp: string[], data: string, tratativa: Tratativa, extra: Partial<Designacao> = {}): Designacao => ({
  id: `d${n}`, empresa, contratante, setores: [setor], documentos: docs, situacao: 'Reprovado', responsaveis: resp.map(id), motivo: '', data, tratativa,
  cienciaPor: tratativa === 'aguardando' ? [] : resp.map(id), criadoPor: id('Marcio'), retornoRecebido: false, ...extra,
})

/** Dados vistos por um usuário (flags pessoais como "já votei", "já dei ciência" dependem de quem pergunta). */
export function gerarDados(u: Usuario): Dados {
  const papel = u.papel
  return {
    pessoas: PESSOAS.map(p => ({ id: p.id, nome: p.nome, papel: p.papel })),
    homeOffice: [
      { data: '2026-12-07', nome: 'Fernanda' }, { data: '2026-12-07', nome: 'Larissa' }, { data: '2026-12-09', nome: 'Fernanda' },
      { data: '2026-12-08', nome: 'Diego' }, { data: '2026-12-14', nome: 'Bruna' }, { data: '2026-12-11', nome: 'Larissa' },
    ],
    ferias: [
      { pessoa: 'Helena', inicio: '2026-12-01', fim: '2026-12-18', tipo: 'ferias' },
      { pessoa: 'Diego Ramos', inicio: '2027-01-05', fim: '2027-01-20', tipo: 'ferias' },
      { pessoa: 'Bruna', inicio: '2026-12-11', fim: '2026-12-11', tipo: 'folga' },
    ],
    aniversarios: [
      { nome: 'Bruna Castro', dia: 4, mes: 12 }, { nome: 'Júlia Becker', dia: 8, mes: 12 }, { nome: 'Diego Ramos', dia: 9, mes: 8 },
      { nome: 'Helena Prado', dia: 27, mes: 2 }, { nome: 'Carla Menezes', dia: 15, mes: 1 }, { nome: 'Fernanda Lima', dia: 7, mes: 12 },
      { nome: 'Marcio Zanotto', dia: 17, mes: 12 }, // vem de profiles (usuário), como no módulo
    ],
    ramais: [
      { nome: 'Helena Prado', numero: '8205', setor: 'Financeiro' }, { nome: 'Diego Ramos', numero: '8210', setor: 'Técnico' },
      { nome: 'Recepção', numero: '8200', setor: 'Recepção' }, { nome: 'Fernanda Lima', numero: '8207', setor: 'Técnico' },
      { nome: 'Sala de reuniões', numero: '8230', setor: 'Sala de reuniões' },
    ],
    designacoes: [
      desig(1, 'Prato Feito Alimentação Ltda', 'Marcopolo', ['PGR'], 'PGR/PCMSO', ['Fernanda'], '2026-12-07', 'aguardando'),
      desig(2, 'Transportes Silva Ltda', 'Volare', ['ASO'], 'Pessoas', ['Fernanda', 'Bruna'], '2026-12-04', 'andamento'),
      desig(3, 'Metalúrgica Caxias ME', 'Marcopolo', ['CRLV'], 'Veículos', ['Bruna'], '2026-12-05', 'aguardando'),
      desig(4, 'Prato Feito Alimentação Ltda', 'Marcopolo', ['PCMSO'], 'PGR/PCMSO', ['Diego'], '2026-12-06', 'andamento'),
      desig(5, 'Eletro Serra Instalações', 'BSA', ['Contrato social'], 'Empresa', ['Larissa'], '2026-11-20', 'aguardando'),
      desig(6, 'Transportes Silva Ltda', 'Volare', ['ASO'], 'Pessoas', ['Fernanda'], '2026-11-10', 'resolvido'),
      desig(7, 'Metalúrgica Caxias ME', 'Marcopolo', ['CRLV'], 'Veículos', ['Helena'], '2026-10-15', 'excluido'),
      desig(8, 'Construtora Alfa Obras', 'Randon', ['Ficha de EPI'], 'Pessoas', ['Igor'], '2026-12-01', 'ciente'),
      desig(9, 'Eletro Serra Instalações', 'BSA', ['PGR'], 'PGR/PCMSO', ['Diego'], '2026-11-03', 'resolvido'),
    ],
    revisoesTrainee: [
      { id: 'rt1', data: '2026-12-07', empresa: 'Vidraçaria Cristal', colaborador: 'João', documento: 'ASO', status: 'pending', criadoPor: id('Igor'), criadoPorNome: 'Igor Mattos', revisadoPorNome: '' },
      { id: 'rt2', data: '2026-12-04', empresa: 'Vidraçaria Cristal', colaborador: 'Ana', documento: 'Ficha de EPI', status: 'pending', criadoPor: id('Igor'), criadoPorNome: 'Igor Mattos', revisadoPorNome: '' },
      { id: 'rt3', data: '2026-11-30', empresa: 'Gráfica Aurora', colaborador: 'Paulo', documento: 'CTPS', status: 'green', criadoPor: id('Igor'), criadoPorNome: 'Igor Mattos', revisadoPorNome: 'Marcio Zanotto' },
      { id: 'rt4', data: '2026-12-03', empresa: 'Madeireira Pinhal', colaborador: 'Rita', documento: 'ASO', status: 'red', criadoPor: id('Júlia'), criadoPorNome: 'Júlia Becker', revisadoPorNome: 'Marcio Zanotto' },
      { id: 'rt5', data: '2026-12-07', empresa: 'Madeireira Pinhal', colaborador: 'Caio', documento: 'PCMSO', status: 'pending', criadoPor: id('Júlia'), criadoPorNome: 'Júlia Becker', revisadoPorNome: '' },
    ],
    escalaBsa: [],
    revisoesBsa: [
      { data: '2026-12-02', documento: 'PGR', empresa: 'Eletro Serra Instalações', responsavel: 'Helena', inconsistencia: 'Assinatura ausente no laudo', resolvido: false },
      { data: '2026-12-04', documento: 'ASO', empresa: 'Usinagem Delta', responsavel: 'Diego', inconsistencia: 'Data de validade divergente', resolvido: false },
      { data: '2026-11-18', documento: 'PCMSO', empresa: 'Usinagem Delta', responsavel: 'Helena', inconsistencia: 'Médico sem CRM informado', resolvido: true },
    ],
    prioridades: [
      { id: 'p1', empresa: 'Prato Feito Alimentação Ltda', contratante: 'Marcopolo', responsavel: 'Fernanda Lima', ultimoStatus: 'Aguardando PGR revisado', criadoEm: '2026-12-01', atualizadoEm: '2026-12-05' },
      { id: 'p2', empresa: 'Transportes Silva Ltda', contratante: 'Volare', responsavel: 'Bruna Castro', ultimoStatus: 'Cobrado ASO por e-mail', criadoEm: '2026-11-25', atualizadoEm: '2026-12-04' },
      { id: 'p3', empresa: 'Eletro Serra Instalações', contratante: 'BSA', responsavel: 'Diego Ramos', ultimoStatus: 'Contrato social em análise', criadoEm: '2026-12-03', atualizadoEm: '2026-12-03' },
    ],
    pdis: [
      { id: 'pdi-fer', nome: 'Fernanda Lima', colaboradorId: id('Fernanda') },
      { id: 'pdi-bru', nome: 'Bruna Castro', colaboradorId: id('Bruna') },
      { id: 'pdi-igor', nome: 'Igor Mattos', colaboradorId: id('Igor') },
    ],
    pdiAcoes: [
      { pdiId: 'pdi-fer', competencia: 'Excel avançado', termino: '2026-11-30', terminoTxt: '30/11/2026', status: 'Em andamento' },
      { pdiId: 'pdi-fer', competencia: 'Comunicação com prestadores', termino: '2027-03-31', terminoTxt: '31/03/2027', status: 'Não iniciado' },
      { pdiId: 'pdi-bru', competencia: 'Liderança de reuniões', termino: '2026-12-15', terminoTxt: '15/12/2026', status: 'Em andamento' },
      { pdiId: 'pdi-bru', competencia: 'Negociação com contratantes', termino: '2026-10-31', terminoTxt: '31/10/2026', status: 'Concluído' },
      { pdiId: 'pdi-igor', competencia: 'Normas regulamentadoras', termino: '2026-12-20', terminoTxt: '20/12/2026', status: 'Em andamento' },
    ],
    pdiCiclos: [
      { pdiId: 'pdi-fer', dataConversa: '2026-12-15T14:00:00-03:00', numero: 2 },
      { pdiId: 'pdi-fer', dataConversa: '2026-09-10T14:00:00-03:00', numero: 1 },
      { pdiId: 'pdi-bru', dataConversa: '2026-12-20T10:00:00-03:00', numero: 1 },
      { pdiId: 'pdi-igor', dataConversa: '2026-08-01T10:00:00-03:00', numero: 1 },
    ],
    lembretes: [
      { id: 'l1', titulo: 'Enviar relatório mensal', periodo: 'mensal', dataInicio: '2026-01-05', horaInicio: null, diaSemana: null, semanaOrdinal: null, visibilidade: 'todos', criadoPor: id('Marcio'), destinatarios: [], confirmadas: ['2026-11-05', '2026-10-05'], adiamento: null },
      { id: 'l2', titulo: 'Reunião de equipe', periodo: 'semanal', dataInicio: '2026-11-02', horaInicio: '14:00', diaSemana: null, semanaOrdinal: null, visibilidade: 'todos', criadoPor: id('Marcio'), destinatarios: [], confirmadas: ['2026-11-30'], adiamento: null },
      { id: 'l3', titulo: 'Renovar alvará da sala', periodo: 'unico', dataInicio: '2026-12-20', horaInicio: null, diaSemana: null, semanaOrdinal: null, visibilidade: 'proprio', criadoPor: id('Fernanda'), destinatarios: [], confirmadas: [], adiamento: null },
      { id: 'l4', titulo: 'Backup do servidor', periodo: 'unico', dataInicio: '2026-12-10', horaInicio: null, diaSemana: null, semanaOrdinal: null, visibilidade: 'selecionados', criadoPor: id('Rodrigo'), destinatarios: [id('Marcio')], confirmadas: [], adiamento: null },
    ],
    enquetes: [
      { id: 'e1', titulo: 'Confraternização de fim de ano', status: 'active', encerramento: '2026-12-12', paraMim: papel === 'colaborador' || papel === 'trainee', jaVotei: u.nome.startsWith('Bruna'), totalRespostas: 3 },
      { id: 'e2', titulo: 'Planejamento estratégico 2027', status: 'active', encerramento: '2026-12-18', paraMim: papel === 'gestor' || papel === 'admin', jaVotei: false, totalRespostas: 0 },
      { id: 'e3', titulo: 'Horário de verão do escritório', status: 'closed', encerramento: '2026-11-20', paraMim: papel === 'colaborador' || papel === 'trainee', jaVotei: true, totalRespostas: 7 },
    ],
    legislacoes: [
      { id: 'g1', titulo: 'Portaria 1.419 altera a NR 01', categoria: 'SST', data: '2026-12-02', paraMim: true, lida: u.nome.startsWith('Bruna'), autor: 'Rodrigo Teixeira' },
      { id: 'g2', titulo: 'Resolução interna sobre revisão de trainees', categoria: 'Interna', data: '2026-11-25', paraMim: papel === 'trainee', lida: false, autor: 'Marcio Zanotto' },
      { id: 'g3', titulo: 'Decreto 12.345 sobre eSocial', categoria: 'eSocial', data: '2026-10-10', paraMim: true, lida: true, autor: 'Rodrigo Teixeira' },
    ],
    sugestoes: [
      { id: 's1', texto: 'Comprar cadeiras ergonômicas para a sala técnica', data: '2026-12-03', lida: false },
      { id: 's2', texto: 'Mudar o horário do café da tarde', data: '2026-11-12', lida: true },
    ],
    observacoes: [
      { id: 'o1', categoria: 'PGR & PCMSO & LTCAT', subtab: 'PGR & PCMSO & LTCAT', coluna: 'PGR', motivo: 'Inventário de riscos incompleto', parecer: 'Solicitar inventário com todos os GHE.', atualizado: '2026-12-01', pendente: false },
      { id: 'o2', categoria: 'PGR & PCMSO & LTCAT', subtab: 'PGR & PCMSO & LTCAT', coluna: 'PCMSO', motivo: 'Exames complementares ausentes', parecer: 'Pedir PCMSO com exames por função.', atualizado: '2026-11-15', pendente: false },
      { id: 'o3', categoria: 'Funcionários', subtab: 'Ficha Registro + ASO', coluna: 'ASO', motivo: 'ASO vencido', parecer: 'ASO com validade expirada; solicitar novo.', atualizado: '2026-10-20', pendente: true },
      { id: 'o4', categoria: 'BSA', subtab: 'BSA', coluna: 'Holerite', motivo: 'Holerite sem assinatura', parecer: 'A BSA exige holerite assinado.', atualizado: '2026-12-04', pendente: false },
    ],
    retornoNr: [
      { nome: 'NR 35 - Trabalho em altura', descricao: 'Certificado com carga horária mínima de 8 horas.', exigencias: ['Certificado com 8 horas', 'Reciclagem a cada 2 anos', 'ASO com aptidão para altura'] },
      { nome: 'NR 10 - Segurança em eletricidade', descricao: 'Curso básico de 40 horas e reciclagem bienal.', exigencias: ['Curso básico de 40 horas'] },
      { nome: 'NR 33 - Espaço confinado', descricao: 'Trabalhador autorizado: 16 horas.', exigencias: [] },
    ],
    emails: [
      { titulo: 'Reprovação de PGR', cliente: 'Marcopolo', categoria: 'Reprovação', assunto: 'PGR reprovado', tags: ['pgr'], atualizado: '2026-11-28' },
      { titulo: 'Cobrança de documentos pendentes', cliente: 'Volare', categoria: 'Cobrança', assunto: 'Documentos pendentes', tags: [], atualizado: '2026-12-02' },
      { titulo: 'Boas-vindas ao prestador', cliente: 'Geral', categoria: 'Cadastro', assunto: 'Bem-vindo', tags: [], atualizado: '2026-09-01' },
    ],
    manuais: [
      { titulo: 'Vinculação de prestador (GT0120)', categoria: 'Cadastro', atualizado: '2026-11-20' },
      { titulo: 'Avaliação de PCMSO', categoria: 'SST', atualizado: '2026-12-03' },
      { titulo: 'Cadastro de veículos (GT0210)', categoria: 'Cadastro', atualizado: '2026-08-14' },
      // manuais em formato de checklist (seções com itens): base dos testes de "critérios de EPI"
      { titulo: 'EPI - Ficha de Entrega', categoria: 'Funcionários', atualizado: '2026-11-01', periodicidade: 'Anual', conteudo: 'Razão social Número do CA NR 35 cinto talabarte',
        secoes: [{ label: 'Verificação', items: ['Razão social', 'Número do CA de cada equipamento (obrigatório para EPI)'] }, { label: 'NR 35', items: ['Verificar se há equipamentos para trabalho em altura na ficha'] }] },
      { titulo: 'EPI Alimentar', categoria: 'Alimentar', atualizado: '2026-11-02', periodicidade: 'Condicional', conteudo: 'Validade de 60 dias',
        secoes: [{ label: 'Verificação', items: ['Validade de 60 dias, exceto supervisoras de contrato'] }] },
      { titulo: 'Regras — Sócio', categoria: 'Geral', atualizado: '2026-11-03', conteudo: 'Isentar EPI somente quando não realizar atividades operacionais',
        secoes: [{ label: 'Isenções', items: ['Isentar EPI somente quando não realizar atividades operacionais', 'Isentar o ASO somente quando não realizar atividades em altura'] }] },
    ],
    contratantes: [
      { id: 'c1', nome: 'Marcopolo', segmento: 'Carrocerias', campos: [{ rotulo: 'TELEFONE', valor: '(54) 3209-4000' }, { rotulo: 'E-MAIL', valor: 'sst@exemplo-marcopolo.com.br' }, { rotulo: 'INTEGRAÇÃO', valor: 'Presencial às terças' }, { rotulo: 'GT0120', valor: 'Vincular por unidade' }] },
      { id: 'c2', nome: 'Volare', segmento: 'Micro-ônibus', campos: [{ rotulo: 'TELEFONE', valor: '(54) 3290-0000' }, { rotulo: 'AUTORIZAÇÃO P/CADASTRO', valor: 'Precisa de autorização do gestor do contrato' }] },
      { id: 'c3', nome: 'BSA', segmento: 'Alimentos', campos: [{ rotulo: 'INTEGRAÇÃO', valor: 'Online pelo portal' }] },
      { id: 'c4', nome: 'Randon', segmento: 'Implementos', campos: [] },
    ],
    questionarios: [
      { titulo: 'Pesquisa de satisfação contratantes 2026', publico: 'Contratante', status: 'ativo', enviados: 20, respondidos: 12, criadoEm: '2026-11-01' },
      { titulo: 'Pesquisa com prestadores 2026', publico: 'Prestador', status: 'encerrado', enviados: 50, respondidos: 30, criadoEm: '2026-08-01' },
    ],
    // O repositório junta desig_empresas + empresas citadas em designações, prioridades e revisões.
    workflow: [
      { id: 'wf1', empresa: 'ABC Montagens Ltda', cnpj: '12.345.678/0001-90', finalizada: true, data: '2026-11-20', documentos: ['PGR', 'PCMSO'], contratantes: ['Marcopolo - Ana Rech'], responsavel: 'Fernanda Lima', situacao: 'aprovada', situacaoTexto: 'Aprovada' },
      { id: 'wf2', empresa: 'ABC Montagens Ltda', cnpj: '12.345.678/0001-90', finalizada: false, data: '2026-12-04', documentos: ['LTCAT'], contratantes: ['Marcopolo - Ana Rech'], responsavel: 'Bruna Castro', situacao: 'analise', situacaoTexto: 'Em análise' },
      { id: 'wf3', empresa: 'Transportes Silva Ltda', cnpj: '98.765.432/0001-10', finalizada: true, data: '2026-12-02', documentos: ['PGR'], contratantes: ['Volare'], responsavel: 'Diego Ramos', situacao: 'reprovada', situacaoTexto: '2 reprovação(ões)' },
      { id: 'wf4', empresa: 'Eletro Serra Instalações', cnpj: '', finalizada: true, data: '2026-10-15', documentos: ['PCMSO'], contratantes: ['BSA'], responsavel: 'Helena Prado', situacao: 'restricao', situacaoTexto: '1 restrição(ões)' },
    ],
    terceiras: [], anotacoesCic: [], campanhas: [], cronogramas: [], repositorio: [], revisoesDocs: [], pgrArquivos: [], atas: [], atasContratantes: [], medicoes: [], melhorias: [],
    cafe: [
      { semana: '2026-11-30', sexta: '2026-12-04', manha: 'Fernanda', tarde: 'Bruna' },
      { semana: '2026-12-07', sexta: '2026-12-11', manha: 'Marcio Z', tarde: 'Helena', ausenciaTarde: 'férias' },
      { semana: '2026-12-14', sexta: '2026-12-18', manha: 'Fernanda', tarde: 'Diego' },
      { semana: '2026-12-21', sexta: '2026-12-25', manha: 'Bruna', tarde: '' },
      { semana: '2026-12-28', sexta: '2027-01-01', manha: 'Luciane', tarde: 'Marcio Z' },
      { semana: '2027-01-04', sexta: '2027-01-08', manha: '', tarde: '' },
    ],
    prestadores: ['ABC Montagens Ltda', 'Prato Feito Alimentação Ltda', 'Transportes Silva Ltda', 'Metalúrgica Caxias ME', 'Eletro Serra Instalações', 'Construtora Alfa Obras', 'Usinagem Delta', 'Vidraçaria Cristal', 'Gráfica Aurora', 'Madeireira Pinhal'],
    frase: { texto: 'Feito é melhor que perfeito.', autor: 'Anônimo' },
  }
}

// Tipos do Assistente GT3. O motor é puro: recebe {hoje, usuario, dados} e não sabe nada de Supabase.
// Os adaptadores (repositorio-supabase.ts) convertem as colunas reais para estes formatos.
import type { Periodo } from './periodo'

export type Papel = 'admin' | 'gestor' | 'colaborador' | 'trainee'

export type Usuario = {
  id: string
  nome: string
  papel: Papel
  /** profiles.modulos_permitidos (null = padrão do perfil). Ignorado quando o admin usa "Ver como". */
  modulosPermitidos: string[] | null
  /** O admin está usando "Ver como" (papel acima já é o simulado). */
  verComo?: boolean
  /** PDIs da própria pessoa (profiles.pdi_slug e pdis.colaborador_id). */
  pdiIds: string[]
}

/** ativo = false: login desativado (continua servindo para mostrar o nome em registros antigos). */
export type Pessoa = { id: string; nome: string; papel: Papel; ativo?: boolean }

export type Tratativa = 'aguardando' | 'ciente' | 'andamento' | 'resolvido' | 'excluido' | 'sem_definicao'
export type Designacao = {
  id: string; empresa: string; contratante: string
  setores: string[]; documentos: string[]; situacao: string
  responsaveis: string[]          // ids de profiles
  motivo: string; data: string    // data_verificacao (YYYY-MM-DD)
  tratativa: Tratativa
  cienciaPor: string[]; criadoPor: string; retornoRecebido: boolean
}
export type RevisaoTrainee = { id: string; data: string; empresa: string; colaborador: string; documento: string; status: string; criadoPor: string; criadoPorNome: string; revisadoPorNome: string }
export type RevisaoBsa = { data: string; documento: string; empresa: string; responsavel: string; inconsistencia: string; resolvido: boolean }
export type Prioridade = { id: string; empresa: string; contratante: string; responsavel: string; ultimoStatus: string; criadoEm: string; atualizadoEm: string }
export type PdiResumo = { id: string; nome: string; colaboradorId: string | null }
export type PdiAcao = { pdiId: string; competencia: string; termino: string | null; terminoTxt: string; status: string }
export type PdiCiclo = { pdiId: string; dataConversa: string | null; numero: number }
export type Lembrete = {
  id: string; titulo: string; periodo: string; dataInicio: string; horaInicio: string | null
  diaSemana: number | null; semanaOrdinal: number | null
  visibilidade: 'todos' | 'proprio' | 'selecionados'; criadoPor: string | null; destinatarios: string[]
  confirmadas: string[]; adiamento: string | null
}
export type Enquete = { id: string; titulo: string; status: 'active' | 'closed' | 'draft'; encerramento: string | null; paraMim: boolean; jaVotei: boolean; totalRespostas: number }
export type Legislacao = { id: string; titulo: string; categoria: string; data: string; paraMim: boolean; lida: boolean; autor: string }
export type Sugestao = { id: string; texto: string; data: string; lida: boolean }
export type Observacao = { id: string; categoria: string; subtab: string; coluna: string; motivo: string; parecer: string; atualizado: string; pendente: boolean }
export type TreinamentoNr = { nome: string; descricao: string; exigencias: string[] }
export type EmailPadrao = { titulo: string; cliente: string; categoria: string; assunto: string; tags: string[]; atualizado: string }
/** Seção de um manual (ex.: "Verificação", "Regra de data") com os itens a conferir. */
export type SecaoManual = { label: string; items: string[] }
/** Tópico de uma ata (a ata guarda uma lista deles: assunto, prazo, responsável, status e andamento). "Continuação" de reunião leva os tópicos para a ata nova, então a ata mais recente tem o estado atual. */
export type AtaTopico = { titulo: string; descricao: string; andamento: string; contratante: string; prazo: string | null; responsavel: string; status: string; finalizado: boolean }
export type AtaDado = { id: string; titulo: string; data: string; status: string; cliente: string; numero: string; participantes: string; autor: string; conteudo: string; topicos?: AtaTopico[] }
export type Manual = { titulo: string; categoria: string; atualizado: string; conteudo?: string; periodicidade?: string; secoes?: SecaoManual[] }
export type Contratante = { id: string; nome: string; segmento: string; campos: { rotulo: string; valor: string }[] }
export type Questionario = { titulo: string; publico: string; status: string; enviados: number; respondidos: number; criadoEm: string }

export type Dados = {
  pessoas: Pessoa[]
  homeOffice: { data: string; nome: string }[]
  ferias: { pessoa: string; inicio: string; fim: string; tipo: 'ferias' | 'folga' }[]
  aniversarios: { nome: string; dia: number; mes: number }[]
  ramais: { nome: string; numero: string; setor: string }[]
  designacoes: Designacao[]
  revisoesTrainee: RevisaoTrainee[]
  revisoesBsa: RevisaoBsa[]
  escalaBsa: { data: string; pessoa: string; tipo: string; rotulo: string }[]
  prioridades: Prioridade[]
  pdis: PdiResumo[]
  pdiAcoes: PdiAcao[]
  pdiCiclos: PdiCiclo[]
  lembretes: Lembrete[]
  enquetes: Enquete[]
  legislacoes: Legislacao[]
  sugestoes: Sugestao[]
  observacoes: Observacao[]
  retornoNr: TreinamentoNr[]
  emails: EmailPadrao[]
  manuais: Manual[]
  contratantes: Contratante[]
  questionarios: Questionario[]
  workflow: AnaliseWorkflow[]
  /** Escala do Café (uma linha por semana, seg–sex). ausencia*: "férias"/"folga" se a pessoa da escala estiver fora (como a tela avisa). */
  cafe: { semana: string; sexta: string; manha: string; tarde: string; ausenciaManha?: string | null; ausenciaTarde?: string | null }[]
  /** Cadastro Terceiras (progresso e cor de atraso calculados com app/lib/terceiras-status.ts, os mesmos da tela). */
  terceiras: { id: string; razaoSocial: string; contratante: string; contato: string; data: string; status: 'ativo' | 'concluido' | 'nao_evoluiu'; semPrazo: boolean; progresso: number; nivel: 'normal' | 'amarelo' | 'laranja' | 'vermelho' | 'sem_prazo'; pendentes: string[]; arquivadoEm: string | null; subcontratante: string }[]
  /** Anotações CIC: uma linha por concessão anotada (pasta = feira/período). */
  anotacoesCic: { pastaId: string; pasta: string; periodo: string; empresa: string; tipo: string; documento: string; pessoa: string; situacao: string; concedidoPor: string; obs: string; anotadoPor: string; anotadoEm: string }[]
  campanhas: { id: string; titulo: string; categoria: string; data: string; paraMim: boolean; lida: boolean; autor: string }[]
  /** Cronogramas: uma linha por etapa (status e atraso calculados com app/cronogramas/model.ts, os mesmos da tela). */
  cronogramas: { cronoId: string; cliente: string; projeto: string; etapaId: string; titulo: string; status: string; statusTexto: string; atrasado: boolean; ini: string | null; fim: string | null; resp: string; grupo: boolean }[]
  repositorio: { id: string; nome: string; categoria: string; aba: string; arquivo: string; atualizado: string; autor: string }[]
  revisoesDocs: { id: string; nome: string; criadoPor: string; criadoPorNome: string; status: 'ativa' | 'finalizada'; registros: number; pendencias: number; ondeParei: string; criadoEm: string }[]
  pgrArquivos: { id: string; nome: string; notas: string; situacoes: string[]; contratantes: string[]; criadoEm: string }[]
  /** Atas GT3 (colaborador/trainee só as validadas, como a tela) e Atas Contratantes. conteudo só serve para a busca. */
  atas: AtaDado[]
  atasContratantes: AtaDado[]
  /** Custo de Operação: medições (cronometragens). Colaborador/trainee recebem só as próprias. */
  medicoes: { documento: string; grupo: string; minutos: number; resultado: string; situacao: string; avaliadorId: string; avaliador: string; data: string }[]
  /** Melhorias (coisas a fazer) por módulo do sistema. */
  melhorias: { id: string; modulo: string; texto: string; status: 'ativo' | 'finalizado'; origem: string; autor: string; criadoEm: string }[]
  /** Nomes de prestadores (desig_empresas) — só para reconhecer a empresa na pergunta. */
  prestadores: string[]
  frase: { texto: string; autor: string } | null
}

export type ChaveDados = keyof Dados

export const DADOS_VAZIOS = (): Dados => ({
  pessoas: [], homeOffice: [], ferias: [], aniversarios: [], ramais: [], designacoes: [], revisoesTrainee: [], revisoesBsa: [], escalaBsa: [],
  prioridades: [], pdis: [], pdiAcoes: [], pdiCiclos: [], lembretes: [], enquetes: [], legislacoes: [], sugestoes: [], observacoes: [],
  retornoNr: [], emails: [], manuais: [], contratantes: [], questionarios: [], workflow: [], cafe: [], terceiras: [], anotacoesCic: [], campanhas: [], cronogramas: [], repositorio: [], revisoesDocs: [], pgrArquivos: [], atas: [], atasContratantes: [], medicoes: [], melhorias: [], prestadores: [], frase: null,
})

/** Contexto da conversa: vai e volta com cada pergunta (o servidor não guarda estado). */
export type Contexto = { t: string; rota: string; periodo: Periodo | null; pessoa: string | null; empresa: string | null } | null

/** link: caminho interno do sistema para abrir o registro (atalho). */
export type Linha = { titulo: string; direita?: string | null; detalhe?: string | null; atrasado?: boolean; link?: string | null }
/** Atalho principal da resposta: abre o registro (quando é um só) ou o módulo. */
export type Acao = { rotulo: string; link: string }
/** Bloco de outro módulo na mesma resposta (ex.: "email Jung" → cadastro do contratante e E-mails Padrão). */
export type Secao = { titulo: string; linhas: Linha[]; acao?: Acao | null }
export type Barra = { rotulo: string; valor: number; texto: string }

export type Resposta = {
  rota: string | null
  negado?: boolean
  entendeu: boolean
  viaBusca?: boolean
  acao?: Acao | null
  /** Pessoa de quem a resposta falou (vai para o contexto: "e depois dela?"). */
  ref?: string | null
  correcoes?: [string, string][]
  continuando?: boolean
  /** Texto curto em destaque. **negrito** é marcado com asteriscos duplos (renderizado pelo React). */
  lead?: string | null
  aviso?: string | null
  titulo?: string | null
  valor?: string | null
  sub?: string | null
  texto?: string | null
  /** Nome do bloco principal quando há outros módulos junto, e os blocos antes e depois dele. */
  secao?: string | null
  antes?: Secao[]
  depois?: Secao[]
  barras?: Barra[] | null
  linhas?: Linha[] | null
  limite?: number
  periodo?: string | null
  fonte?: string | null
  chips?: string[]
  contexto: Contexto
  periodoInterpretado?: { ini: string; fim: string } | null
}

/** Análise do Workflow Programas (situação calculada com app/lib/workflow-situacao.ts, a mesma da tela). */
export type AnaliseWorkflow = {
  id: string; empresa: string; cnpj: string; finalizada: boolean
  data: string            // data da análise (dados.data) ou, se finalizada, data_final
  documentos: string[]    // PGR, PCMSO, LTCAT, GERAL
  contratantes: string[]  // nomes
  responsavel: string
  situacao: 'analise' | 'reprovada' | 'restricao' | 'orientativo' | 'aprovada'
  situacaoTexto: string
}

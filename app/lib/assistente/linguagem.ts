// Camada de linguagem — portada do protótipo (preparar, abreviações, enfeites, correção de digitação),
// com o vocabulário real do GT3 Sistema acrescentado.
import { MESES, MES_RE, NUM_PAL, norm } from './util'

export const PARADAS = new Set(('quais qual quanto quantos quantas quando onde como porque quem sobre para pela pelo pelas pelos entre desde ainda agora temos tenho tem estao esta estamos estes essas esses aquela aquele '
  + 'proximo proxima proximos proximas ultimo ultima ultimos ultimas vencem vence vencendo vencer vencidos vencidas vencido vencida venceu atrasados atrasadas atrasado pendente pendentes prazo prazos '
  + 'lista listar mostra mostre mostrar quero saber gostaria preciso todos todas tudo cada alguma algum dias semana semanas meses periodo mesmo nesse neste desse deste hoje amanha ontem total valor valores '
  + 'soma somar fazer feito feitas foram sera serao podem pode existe existem cadastrado cadastrados cadastradas registrado registrados ativas ativos ativa ativo urgente urgentes abertas abertos '
  // (análise/análises é palavra genérica: "prioridades de análise", "análises do workflow")
  + 'listagem relacao andamento aguardando sistema equipe analise analises sobre sobra').split(' ').concat(MESES))

export const radical = (w: string) => { const b = w.replace(/(oes|aes)$/, 'o').replace(/s$/, ''); return b.slice(0, Math.max(4, b.length - 1)) }

const GENERICO = /^(acoes|acao|observac|parecer|requisit|retorno|emails?|modelos?|manua|procediment|homes?|office|ferias|folgas?|aniversari|ramais|ramal|revis|trainees?|pdis?|prioridade|tarefa|sugest|lembrete|enquete|legisla|notificac|reprovad|designad|designac|questionari|pesquisa|documentos?|usuarios?|contratantes?|clientes?|prestador|empresas?|registros?|informac|assistente|maior|menor|ranking|top|agrup|compar|soma|total|valor|quantidade|relacao|numero|existe|alguma?|nenhum|cadastrad|todas?|todos|lista|mostr|quero|preciso|saber|tenho|temos|vamos|teremos|ainda|aberto|abertas?|abertos|meus?|minhas?|designados?|vencid|atrasad|urgent|ativ|tratativ|cienc|andamento|aguardando|resolvid|pendent|bsa|campanh|divulgac|terceir|concess|anotac|cronogram|etapas?|repositori|medic|cronometr|melhori|atas?|parecer|anexos?|arquivos?|workflows?|escala)/
export const SIGLAS = /^(nr|pgr|pcmso|ltcat|aso|epi|crlv|ctps|cnpj|cnh|rpa|ppp|cpf|mei|bsa|pls|csg|imec|cat|fgts|gfip|sst|gt\d{4})$/
// palavras de 4+ letras que não são comuns ("café", "obra") também filtram
export const termos = (t: string) => t.split(' ').filter(w => !GENERICO.test(w) && ((w.length >= 4 && !COMUNS.has(w)) || SIGLAS.test(w)) && !PARADAS.has(w) && !/^\d/.test(w))

const ABREV: Record<string, string> = {
  pfv: 'por favor', pf: 'por favor', plz: 'por favor', vc: 'voce', vcs: 'voces', ce: 'voce', q: 'que', pq: 'porque', hj: 'hoje', amnh: 'amanha', tb: 'tambem', tbm: 'tambem', pra: 'para', pro: 'para o', pras: 'para as', pros: 'para os', ta: 'esta', tao: 'estao', to: 'estou',
  qto: 'quanto', qtos: 'quantos', qtas: 'quantas', qnt: 'quanto', qnto: 'quanto', qnts: 'quantos', qd: 'quando', qdo: 'quando', qndo: 'quando', qm: 'quem', msm: 'mesmo', mto: 'muito', mt: 'muito', td: 'tudo', tds: 'todos', cmg: 'comigo',
  obg: 'obrigado', obgd: 'obrigado', vlw: 'valeu', prox: 'proximo', proxs: 'proximos', ult: 'ultimo', fds: 'fim de semana', finde: 'fim de semana', info: 'informacoes', infos: 'informacoes', dps: 'depois', agr: 'agora',
  tava: 'estava', tamo: 'estamos', tamos: 'estamos', ctz: 'certeza', blz: 'beleza', ho: 'home office', obs: 'observacoes', rep: 'reprovados', reps: 'reprovados', repro: 'reprovados', prio: 'prioridade', prios: 'prioridades',
  lemb: 'lembrete', lembs: 'lembretes', leg: 'legislacao', legs: 'legislacoes', sug: 'sugestao', sugs: 'sugestoes', niver: 'aniversario', aniver: 'aniversario', rev: 'revisao', revs: 'revisoes',
  desig: 'designacao', desigs: 'designacoes', emp: 'empresa', emps: 'empresas', cli: 'cliente', clis: 'clientes', contr: 'contratante', contrs: 'contratantes', colab: 'colaborador', colabs: 'colaboradores', qq: 'qualquer', docs: 'documentos', doc: 'documento', quest: 'questionario',
  qtd: 'quantidade', qtde: 'quantidade', segunda_feira: 'segunda', hrs: 'h', hr: 'h', horas: 'h', hora: 'h',
}
const MES_ABREV: Record<string, string> = { jan: 'janeiro', fev: 'fevereiro', mar: 'marco', abr: 'abril', mai: 'maio', jun: 'junho', jul: 'julho', ago: 'agosto', set: 'setembro', out: 'outubro', nov: 'novembro', dez: 'dezembro' }
const ABR_RE = Object.keys(MES_ABREV).join('|')
const ENFEITES = [
  /\bpor (favor|gentileza|obsequio)\b/g, /\bse (possivel|puder)\b/g, /\b(tudo bem|td bem)\b/g,
  /\b(voce|voces|tu) (sabe|sabem|saberia|consegue|conseguiria|pode|poderia)( me| nos)?( dizer| falar| informar| mostrar| listar| trazer| passar| ver| checar)?\b/g,
  /\b(eu )?(gostaria|queria|quero|preciso|precisava|desejo) (de )?(saber|ver|consultar|uma lista( de)?|a lista( de)?|um resumo( de)?|a relacao( de)?|a listagem( de)?)?\b/g,
  /\b(me|nos) (conta|conte|diz|diga|fala|fale|mostra|mostre|passa|passe|traz|traga|informa|informe|lista|liste|manda|mande|envia|envie|ajuda a ver)\b/g,
  /\b(mostra|mostre|mostrar|liste|listar|traga|trazer|informe|informar|consulte|consultar|verifica|verifique|verificar|checa|cheque|checar|busca|busque|buscar|procura|procure|levanta|levante)\b/g,
  /\b(ai|ae|hein|tipo assim|rapidinho|rapidao|ali|entao|olha|escuta)\b/g, /\bne\b(?=\s*$)/g,
  /^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite)\b(?=.{10,})/g, /\b(claude|assistente|bot)\b(?=.{10,})/g,
]
export const COMUNS = new Set(('para pela pelo pelas pelos como esta estao tem temos tenho teve foi foram vai vamos isso esse essa este esta esses essas estes dela dele delas deles nos nossa nosso nossas nossos muito muita mais menos todo todos toda todas '
  + 'algum alguma alguns algumas nenhum nenhuma agora ainda tambem depois antes fazer feito feita preciso quero saber lista dados valor valores total soma numero media inicio comeco meio final passado passada retrasado retrasada '
  + 'anterior seguinte atual corrente manha tarde noite hora horas sobre entre desde quanto quantos quantas quais qual quando onde quem como porque cada outro outra outros outras mesmo mesma aqui isso aquilo algo coisa coisas '
  + 'gente voce voces dizer falar falta faltam falte vezes vale sera seria serao existe existem havia haver pode podem posso deve devem devia preciso precisamos precisa sempre nunca quase apenas somente so tudo nada '
  + 'certo certa errado bem mal melhor pior grande pequeno novo nova novos novas velho primeira primeiro segunda segundo terceiro quarto ultima ultimo ultimas ultimos proxima proximo proximas proximos maior menor maiores menores '
  + 'sim nao talvez obrigado obrigada valeu beleza perfeito otimo show legal bacana certeza quer queria gostaria tipo forma jeito estado situacao status resumo geral hoje amanha ontem anteontem agora logo breve semana semanas '
  + 'mes meses ano anos dia dias periodo data datas prazo prazos atrasado atrasada atrasados atrasadas fim final quinzena semestre trimestre todos todas ninguem alguem usuario sistema dentro fora acima abaixo '
  + 'entra entram entrar entrou sobra sobrou sobram sobrar deve devem gastou gastaram pagou pagaram sugeriu sugeriram precisam precisamos melhores melhor piores previsao previsto prevista previstos previstas consegue consigo fazer fazendo feitos tenho tinha tivemos teremos estamos estava '
  + 'esperando aguardando falando sabendo vendo olhando pensando quanto quantidade quantidades relacao detalhe detalhes detalhar lista listas listagem importante importantes urgente urgentes '
  + 'nossos nossas clientes empresas empresa cliente pessoa pessoas equipe todos geral gerais mensal mensais anual anuais semanal diario diaria hoje existem ativas ativos ativa ativo '
  // palavras comuns que também aparecem em nomes de empresa: nunca reconhecidas sozinhas como empresa ou pessoa
  + 'momento momentos atual atualmente instante sistema sistemas favor ajuda tempo lugar parte grupo area setor trabalho servico servicos '
  + 'nesse neste nessa nesta isso aqui agora entao ainda mesmo cada pouco caso forma maneira geral final inicio central principal unica unico').split(' '))

export const VOCAB_BASE = ('observacao observacoes parecer pareceres motivo motivos requisito requisitos contratante contratantes prestador prestadores terceiros terceira terceiras '
  + 'empresa empresas cliente clientes retorno norma normas reprovado reprovados reprovada reprovadas designado designados designada designadas designacao designacoes tratativa tratativas '
  + 'resolvido resolvidos resolvida resolvidas revisao revisoes revisar revisada revisadas trainee trainees home office remoto ferias folga folgas aniversario aniversarios aniversariante aniversariantes ramal ramais '
  + 'prioridade prioridades tarefa tarefas sugestao sugestoes lembrete lembretes enquete enquetes legislacao legislacoes ciencia questionario questionarios pesquisa pesquisas '
  + 'satisfacao manual manuais procedimento emails email modelo modelos padrao usuario usuarios perfil perfis '
  + 'documentos documento pendente pendentes atrasado atrasados atrasada atrasadas vencido vencidos vencida vencidas urgente urgentes aberta abertas aberto abertos concluida concluidas concluido concluidos '
  + 'andamento aguardando excluido excluidos definicao inconsistencia inconsistencias discutir aprovado aprovados aprovada aprovadas encerrada encerradas respondi respondeu responderam presencial escritorio ausente ausentes colaborador colaboradores colaboradora setor setores '
  + 'conversa conversas acoes competencia desenvolvimento cadastro agenda compromisso compromissos calendario telefone autorizacao integracao '
  + 'segunda terca quarta quinta sexta sabado domingo janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro '
  + 'sobre minha minhas meus semana ultimos ultimas proximos proximas acumulado retrasado quinzena trimestre semestre maiores menores '
  + 'workflow workflows analise analises programa programas finalizada finalizadas responder resposta respostas fechada fechadas votacao votacoes prioritaria prioritarias restricao restricoes orientativo orientativos reprovacao reprovacoes holerite ilegivel incompleto vencido assinatura pessoas pessoa funcionarios validacao validar corrigido interno telefone reciclagem financeiro tecnico diretoria recepcao gestor gestores administrador admin socios escala turno cafezinho terceira terceiras concessao concessoes anotacao anotacoes parada paradas amarelo amarela laranja vermelho vermelha liberada liberadas liberado descartada descartadas campanha campanhas divulgacao cronograma cronogramas etapa etapas repositorio medicao medicoes cronometragem cronometragens melhoria melhorias rascunho rascunhos validada validadas reuniao reunioes parecer pareceres anexo anexos controle interna divulgacoes arquivo arquivos modelo modelos planilha planilhas contrato contratos declaracao declaracoes formulario ordem servico medio media avaliacao avaliacoes aprovacao revisa revisam revisor revisores escala').split(' ')

export function distancia(a: string, b: string) {
  const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9
  const d = Array.from({ length: m + 1 }, (_, i) => { const r = new Array(n + 1).fill(0); r[0] = i; return r })
  for (let j = 1; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[m][n]
}

export type Preparado = { t: string; fix: [string, string][] }

export function preparar(texto: string, vocab: Set<string>): Preparado {
  let t = norm(String(texto).replace(/(\d)\s*º/g, '$1o').replace(/-feira/gi, ''))
  t = t.replace(/\ba gente\b/g, 'nos').replace(/\bagente\b/g, 'nos')
  t = t.split(' ').map(w => ABREV[w] !== undefined ? ABREV[w] : w).join(' ')
  t = t.replace(/\bnr\s*-?\s*(\d{1,2})\b/g, 'nr $1').replace(/\bhome-?office\b|\bhomeoffice\b/g, 'home office').replace(/\be-mails?\b/g, m => m.replace('-', ''))
  // meses abreviados: "10 de jan", "jan/27", "de mar a jun"
  t = t.replace(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${ABR_RE})\\b`, 'g'), (_, d, mm) => `${d} de ${MES_ABREV[mm]}`)
    .replace(new RegExp(`\\b(${ABR_RE})\\s*\\/\\s*(\\d{2,4})\\b`, 'g'), (_, mm, y) => `${MES_ABREV[mm]} de ${y.length === 2 ? '20' + y : y}`)
    .replace(new RegExp(`\\b(de|em|entre|ate|a|e|desde|no|do)\\s+(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov)\\b`, 'g'), (_, p, mm) => `${p} ${MES_ABREV[mm]}`)
  // números por extenso antes de unidades de tempo e ordinais
  t = t.replace(/\b(um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|quinze|vinte|trinta|quarenta|sessenta|noventa)\s+(dias?|semanas?|mes|meses|anos?|quinzenas?)\b/g, (_, n, u) => `${NUM_PAL[n]} ${u}`)
    .replace(/\bdia primeiro\b/g, 'dia 1').replace(new RegExp(`\\bprimeiro de (${MES_RE})`, 'g'), '1 de $1').replace(/\b(\d{1,2})o de\b/g, '$1 de')
    .replace(/(\d{1,2})\s*h\s*(\d{2})?\b/g, (_, h, mm) => `${h}h${mm || ''}`).replace(/(\d{1,2}):(\d{2})/g, '$1h$2')
  for (const re of ENFEITES) t = t.replace(re, ' ')
  t = t.replace(/\s+/g, ' ').trim()
  // erros de digitação: só palavras de 5+ letras fora do vocabulário
  const fix: [string, string][] = []
  const lista = [...vocab]
  t = t.split(' ').map(w => {
    if (w.length < 5 || /\d/.test(w) || vocab.has(w) || COMUNS.has(w) || PARADAS.has(w)) return w
    for (const suf of ['dos', 'das', 'dores', 'ndo', 'mos', 'ram', 'vam', 'va', 'mente', 'coes', 'cao', 'os', 'as', 's']) {
      if (!w.endsWith(suf)) continue
      const raiz = w.slice(0, w.length - suf.length); if (raiz.length < 5) continue
      if (suf === 's' ? vocab.has(raiz) : lista.some(v => v.startsWith(raiz))) return w
    }
    const lim = w.length >= 9 ? 2 : 1; let best: string | null = null, bd = 9
    for (const v of lista) {
      if (Math.abs(v.length - w.length) > lim || v[0] !== w[0]) continue
      const dd = distancia(w, v)
      if (dd < bd || (dd === bd && v.length === w.length && best && best.length !== w.length)) { bd = dd; best = v }
    }
    if (best && bd <= lim) { fix.push([w, best]); return best }
    return w
  }).join(' ')
  return { t, fix }
}

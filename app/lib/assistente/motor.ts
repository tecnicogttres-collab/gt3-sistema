/* ====== Motor do Assistente GT3 · regras + catálogo de módulos (sem IA, sem API) ======
   Puro e determinístico: recebe {hoje, usuario, dados} e responde. Não conhece Supabase.
   Linguagem e datas portadas do protótipo; catálogo e consultas refeitos sobre os dados reais do GT3 Sistema.
   Regras de negócio vêm das mesmas funções das telas (urgência da designação, lembretes, enquetes, nomes). */
import { urgenciaDesig } from '../desig-urgencia'
import { MODULES } from '../modules'
import { ocorrenciaVigente, isLembreteOverdue, type LembreteOcorrencia, type Period } from '../lembretes'
import { nameMatchesPessoa } from '../feriados'
import { mesmaPessoa } from '../disponibilidade-ferias'
import { MESES_TXT, norm, ymd, parse, br, brCurto, addD, num, pct, diasEntre, plural, quando, escRe, capitalizar } from './util'
import { periodo, type Periodo } from './periodo'
import { preparar, termos, radical, distancia, VOCAB_BASE, SIGLAS, COMUNS, PARADAS } from './linguagem'
import { podeConsultar, veModulo, ehGestao, mensagemSemAcesso } from './permissoes'
import { DADOS_VAZIOS, type ChaveDados, type Contexto, type Dados, type AtaTopico, type AtaDado, type Designacao, type Linha, type Barra, type Resposta, type Usuario, type Tratativa, type Lembrete, type Secao } from './tipos'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type R = any

/** estado = true: o status descreve a situação de hoje (ativa, vencida, aguardando…), não um fato datado. */
type Status = [rotulo: string, re: RegExp, teste: (r: R) => boolean, estado?: boolean]
type Grupo = [nome: string, re: RegExp, chaves: (r: R) => string[]]

type Ficha = {
  chave: string
  /** id do módulo em app/lib/modules.ts (permissão) */
  sistema: string
  nome: string; um: string; varios: string; fem: boolean
  re: RegExp
  desativado?: string
  dados: () => R[]
  /** Registros "da pessoa" (escopo próprio) — colaborador/trainee só podem pedir os seus. */
  escopoProprio?: (r: R) => boolean
  msgEscopo?: string
  data?: (r: R) => string | null
  rotData?: string
  aberto?: (r: R) => boolean
  vencido?: (r: R) => boolean
  rotVencido?: [string, string]
  padraoAbertos?: boolean
  rotAbertos?: string
  /** Busca livre prefere a palavra inteira ao começo de palavra. */
  palavraExata?: boolean
  /** Palavras que só nomeiam o módulo e não filtram registros. */
  palavrasDoModulo?: RegExp
  /** "ativas hoje / este mês" = situação de hoje (o período não filtra a data do registro). */
  situacaoAtual?: boolean
  periodoPadrao?: 'hoje'
  aviso?: number
  semAviso?: boolean
  titulo: (r: R) => string
  detalhe: (r: R) => string
  status: Status[]
  texto?: (r: R) => string
  empresas?: (r: R) => string[]
  pessoas?: (r: R) => string[]
  pessoaMinha?: (r: R, t: string) => boolean
  pre?: (sel: R[], t: string, filtros: string[]) => R[]
  lead?: (sel: R[], t: string) => string | null
  grupos?: Grupo[]
  chips?: string[]
  necessidades: ChaveDados[]
  /** Atalho para abrir o registro na tela (link interno). Sem link, a resposta oferece o módulo. */
  link?: (r: R) => string | null
}

/** Caminho do módulo no menu (app/lib/modules.ts). */
const caminhoModulo = (sistema: string) => MODULES.find(m => m.id === sistema)?.path ?? null
const enc = encodeURIComponent

export type OpcoesMotor = { hoje: Date; agora?: Date; usuario: Usuario; dados: Partial<Dados> }

const TRAT_LABEL: Record<Tratativa, string> = { aguardando: 'Aguardando ciência', ciente: 'Ciente', andamento: 'Em andamento', resolvido: 'Resolvido', excluido: 'Doc(s) excluído', sem_definicao: 'Sem definição' }
const FINALIZADAS: Tratativa[] = ['resolvido', 'excluido', 'sem_definicao']
const REV_TRAINEE_LABEL: Record<string, string> = { pending: 'Pendente', red: 'Erro', yellow: 'A discutir', green: 'Aprovado', erro_corrigido: 'Erro corrigido' }
const PERIODO_LEMBRETE: Record<string, string> = { unico: 'único', diario: 'diário', semanal: 'semanal', mensal: 'mensal', trimestral: 'trimestral', semestral: 'semestral', anual: 'anual', mensal_dia_semana: 'mensal (dia da semana)' }
const PAPEL_LABEL: Record<string, string> = { admin: 'Administrador', gestor: 'Gestor', colaborador: 'Colaborador', trainee: 'Trainee' }

const corta = (s: string, n = 90) => { const x = String(s ?? '').replace(/\s+/g, ' ').trim(); return x.length > n ? x.slice(0, n - 1) + '…' : x }
const SUFIXOS_EMP = /\b(ltda|me|epp|eireli|s ?a|sa|cia|inc)\b\.?/g
const normEmp = (s: string) => norm(s).replace(SUFIXOS_EMP, ' ').replace(/\s+/g, ' ').trim()
const GENERICAS_EMP = new Set(('grupo feito transportes transporte metalurgica eletrica limpeza montagens montagem usinagem andaimes refrigeracao vigilancia pinturas pintura caldeiraria logistica manutencao industrial construtora '
  + 'climatizacao rota vale verde precisao altura viva forte expressa empresa cliente contratante prestador servicos servico solucoes engenharia comercio industria seguranca sistemas tecnologia consultoria '
  + 'brasil sul norte nacional global geral assessoria administracao construcoes obras instalacoes equipamentos maquinas alimentos alimentacao saude ambiental').split(' '))

export function mesmaEmpresa(a: string, b: string): boolean {
  const x = normEmp(a), y = normEmp(b)
  if (!x || !y) return false
  return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' ')
}

export function criarMotor(opts: OpcoesMotor) {
  const hoje = new Date(opts.hoje.getFullYear(), opts.hoje.getMonth(), opts.hoje.getDate())
  const agora = opts.agora ?? new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate(), 12)
  const D: Dados = { ...DADOS_VAZIOS(), ...opts.dados }
  const U = opts.usuario
  const H = ymd(hoje)
  const gestao = ehGestao(U)
  const nomeCurto = (n: string) => n.split(' ')[0]
  const pessoaPorId = new Map(D.pessoas.map(p => [p.id, p]))
  const nomeDe = (id: string | null | undefined) => (id && pessoaPorId.get(id)?.nome) || '—'
  const P = (txt: string): Periodo => ({ ...(periodo(txt, hoje) as Periodo), padrao: true })
  const janela = (dias: number, rot?: string): Periodo => ({ ini: H, fim: ymd(addD(hoje, dias)), rotulo: rot || `próximos ${dias} dias`, padrao: true, futuro: true })
  const dentro = (d: string | null | undefined, p: Periodo) => !!d && d.slice(0, 10) >= p.ini && d.slice(0, 10) <= p.fim
  const rotuloP = (p: Periodo | null | undefined) => p ? p.rotulo + (p.padrao ? ' (padrão, nenhum período informado)' : '') : null
  const pode = (sistema: string) => podeConsultar(U, sistema)

  /* ---------- regras compartilhadas com as telas ---------- */
  const desigFinalizada = (d: Designacao) => FINALIZADAS.includes(d.tratativa)
  const desigDia = (d: Designacao) => urgenciaDesig(d.data, hoje).dia
  /** Vencida = ativa e no dia 3 ou mais desde a designação (mesmo vermelho/“urgente” da tela). */
  const desigVencida = (d: Designacao) => !desigFinalizada(d) && desigDia(d) >= 3
  const desigTratLabel = (d: Designacao) => TRAT_LABEL[d.tratativa] ?? d.tratativa
  const lembOcc = (r: Lembrete): LembreteOcorrencia => ({ periodo: r.periodo as Period, data_inicio: r.dataInicio, hora_inicio: r.horaInicio, dia_semana: r.diaSemana, semana_ordinal: r.semanaOrdinal })
  const lembVig = (r: Lembrete) => ocorrenciaVigente(lembOcc(r), new Set(r.confirmadas), agora, r.adiamento)
  const lembVencido = (r: Lembrete) => isLembreteOverdue(lembOcc(r), new Set(r.confirmadas), agora, r.adiamento)
  /** Lembrete que é meu: criei ou sou destinatário. */
  const lembreteMeu = (r: Lembrete) => r.criadoPor === U.id || r.destinatarios.includes(U.id)
  /** Colaborador/trainee: só os meus. Gestão: os meus + os da equipe (admin: de todos; gestor: os de colaborador/trainee;
   *  os marcados para "toda a equipe" aparecem para a gestão), igual à tela de Lembretes. */
  const lembreteVisivel = (r: Lembrete) => {
    if (lembreteMeu(r)) return true
    if (!gestao) return false
    if (r.visibilidade === 'todos') return true
    const dono = pessoaPorId.get(r.criadoPor ?? '')?.papel
    return U.papel === 'admin' || dono === 'colaborador' || dono === 'trainee'
  }
  const pdiNome = new Map(D.pdis.map(p => [p.id, p.nome]))
  const pdiDono = new Map(D.pdis.map(p => [p.id, p.colaboradorId]))
  const pdiMeu = (pdiId: string) => U.pdiIds.includes(pdiId) || pdiDono.get(pdiId) === U.id
  const pdiDaPessoa = (pdiId: string, nome: string) => {
    const dono = pdiDono.get(pdiId); const p = D.pessoas.find(x => x.nome === nome)
    if (p && dono === p.id) return true
    return nameMatchesPessoa(pdiNome.get(pdiId) ?? '', nome) || nameMatchesPessoa(nome, pdiNome.get(pdiId) ?? '')
  }
  const casaNome = (livre: string, nome: string) => !!livre && (nameMatchesPessoa(livre, nome) || nameMatchesPessoa(nome, livre) || norm(livre).split(' ')[0] === norm(nome).split(' ')[0] && norm(livre).split(' ').length === 1)

  /* ---------- entidades: contratante/prestador e pessoa ---------- */
  const nomesContratantes = D.contratantes.map(c => c.nome)
  // O repositório entrega em D.prestadores todos os nomes (desig_empresas + designações, prioridades, revisões),
  // já no carregamento leve; assim o reconhecimento é igual antes e depois de carregar os módulos.
  const nomesPrestadores = [...new Set(D.prestadores.filter(Boolean))]
  const VOCAB = new Set(VOCAB_BASE.concat(['quanto', 'quantos', 'quantas', 'quando', 'prazo', 'prazos', 'agenda', 'hoje', 'amanha', 'semana', 'proximo', 'proxima', 'proximos', 'proximas', 'ultimo', 'ultima', 'ontem', 'mostrar', 'pendencias', 'resumo', 'situacao', 'geral', 'status', 'total', 'valor', 'media', 'maior', 'menor', 'melhor', 'pior', 'ranking', 'quinzena', 'semestre', 'trimestre', 'atrasado', 'atrasados', 'atrasadas', 'passado', 'passada', 'retrasado', 'retrasada', 'manha', 'tarde', 'noite']))
  nomesContratantes.concat(D.pessoas.map(p => p.nome), nomesPrestadores).forEach(n => norm(n).split(' ').forEach(w => { if (w.length >= 4) VOCAB.add(w) }))

  D.contratantes.forEach(x => x.campos.forEach(f => norm(f.rotulo).split(' ').forEach(w => { if (w.length >= 4) VOCAB.add(w) })))
  ;['integracao', 'cracha', 'crachas', 'coletivas', 'recesso', 'contato', 'contatos'].forEach(w => VOCAB.add(w))

  /** Palavra do dia a dia ou do vocabulário do sistema: nunca vira nome de empresa/pessoa por coincidência. */
  const primeirosNomes = new Set(D.pessoas.map(p => norm(p.nome).split(' ')[0]).filter(Boolean))
  const palavraComum = (w: string) => GENERICAS_EMP.has(w) || VOCAB_BASE.includes(w) || COMUNS.has(w) || PARADAS.has(w) || VOCAB_BASE.includes(w.replace(/s$/, ''))
  /** A frase (já normalizada) contém a palavra/expressão inteira? */
  const temPalavra = (t: string, s: string) => new RegExp('(^|[^a-z0-9])' + escRe(s) + '($|[^a-z0-9])').test(t)
  // prefixos de 2+ palavras de cada prestador (sem LTDA/ME) e quantos prestadores compartilham cada um
  const prefixosPrest = new Map<string, Set<string>>()
  for (const nome of nomesPrestadores) {
    const toks = normEmp(nome).split(' ').filter(Boolean)
    for (let k = 2; k <= toks.length; k++) { const p = toks.slice(0, k).join(' '); if (!prefixosPrest.has(p)) prefixosPrest.set(p, new Set()); prefixosPrest.get(p)!.add(nome) }
  }
  const tokensPrest = new Map<string, string[]>()
  for (const nome of nomesPrestadores) {
    const tok = normEmp(nome).split(' ').find(w => w.length >= 3 && !palavraComum(w) && !SIGLAS.test(w) && !/^\d+$/.test(w))
    if (tok && !primeirosNomes.has(tok)) tokensPrest.set(tok, [...(tokensPrest.get(tok) ?? []), nome])
  }
  /** "FCC - Campo Bom" → grupo "fcc", unidade "campo bom". */
  const grupoDe = (nome: string) => normEmp(nome.split(/\s+-\s+/)[0].replace(/\(.*?\)/g, ' ')).replace(/^grupo /, '')
  const unidadeDe = (nome: string) => normEmp(nome.split(/\s+-\s+/).slice(1).join(' ').replace(/\(.*?\)/g, ' '))

  /* ----- campos do Cadastro Contratantes ("integração FCC", "contatos da Marcopolo") ----- */
  const rotuloNorm = (s: string) => norm(s).replace(/e-?mails?/g, 'email')
  const SINONIMOS: [RegExp, RegExp][] = [
    [/^contatos?$|^falar$|^responsave(l|is)$/, /contato|telefone|email/],
    [/^(telefones?|fone|celular|whatsapp|ligar)$/, /telefone/],
    [/^emails?$/, /email|autorizac/],
    [/^integrac/, /integrac/],
    [/^cracha/, /cracha/],
    [/^(logins?|acessos?)$/, /login/],
    [/^autoriz/, /autorizac/],
    [/^(seguranca|sst)$/, /seguranca/],
    [/^fisca(l|is)$/, /fisca/],
    [/^(recesso|coletivas?)$/, /coletivas/],
  ]
  const IGNORAR = new Set('qual quais como onde quando quem que tem para por com uma dos das nos nas sobre informacoes informacao dados campo campos escrito funciona favor empresa contratante cliente unidade unidades todos todas tudo ficha cadastro presencial'.split(' '))
  /** Palavras da pergunta que podem nomear um campo (sem o nome da empresa). */
  function palavrasDeCampo(t: string, empresa: string) {
    const apelidos = /jungheinrich/.test(norm(empresa)) ? ['jung'] : /marcopolo/.test(norm(empresa)) ? ['marco', 'polo'] : []
    const doNome = new Set(normEmp(empresa).split(' ').concat(grupoDe(empresa).split(' '), apelidos))
    return t.split(' ').filter(w => (w.length >= 4 || /^(sst|gt\d+|mei|ead)$/.test(w)) && !doNome.has(w) && (!IGNORAR.has(w) || w === 'presencial' || w === 'cadastro'))
  }
  /** Unidades do grupo citado e, em cada uma, os campos que respondem à pergunta. */
  function camposPedidos(t: string, empresa: string) {
    let unidades = D.contratantes.filter(x => grupoDe(x.nome) === grupoDe(empresa))
    const citadas = unidades.filter(x => unidadeDe(x.nome) && temPalavra(t, unidadeDe(x.nome)))
    if (citadas.length) unidades = citadas
    const nomesUnidades = new Set(citadas.flatMap(x => unidadeDe(x.nome).split(' ')))
    const ws = palavrasDeCampo(t, empresa).filter(w => !nomesUnidades.has(w))
    const pontos = (rotulo: string) => {
      const r = rotuloNorm(rotulo), tokens = r.split(/[^a-z0-9]+/)
      return ws.filter(w => SINONIMOS.some(([q, alvo]) => q.test(w) && alvo.test(r)) || tokens.some(x => x.length >= 3 && x.startsWith(radical(w)))).length
    }
    let achados = unidades.flatMap(u => u.campos.filter(f => f.valor.trim()).map(f => ({ u, f, n: pontos(f.rotulo) })))
    const max = Math.max(0, ...achados.map(a => a.n))
    const emBranco = unidades.flatMap(u => u.campos.filter(f => !f.valor.trim() && pontos(f.rotulo) > max).map(f => f.rotulo))
    const nomeado = ws.find(w => SINONIMOS.some(([q]) => q.test(w))) ?? (emBranco.length ? emBranco[0].toLowerCase() : null)
    if (max && !emBranco.length) return { unidades, ws, achados: achados.filter(a => a.n === max), porValor: false, faltando: null }
    if (nomeado) return { unidades, ws, achados: [], porValor: false, faltando: nomeado }
    // nenhum campo com esse nome: procura a palavra dentro do que está escrito
    const longas = ws.filter(w => w.length >= 5)
    achados = longas.length ? achados.filter(a => longas.some(w => norm(a.f.valor).includes(radical(w)))) : []
    return { unidades, ws, achados, porValor: true, faltando: null }
  }

  /** Empresa citada e o trecho exato da pergunta que a nomeia (para não reler esse trecho como data ou pessoa). */
  function acharEmpresa(t: string): { nome: string; tipo: 'contratante' | 'prestador'; trecho: string } | null {
    let melhor: string | null = null, nota = 0, trechoC = ''
    for (const nome of nomesContratantes) {
      const n = normEmp(nome); if (!n) continue
      if (temPalavra(t, n)) { if (n.length + 100 > nota) { melhor = nome; nota = n.length + 100; trechoC = n } continue }
      for (const tok of n.split(' ')) if (tok.length >= 4 && !palavraComum(tok) && temPalavra(t, tok) && tok.length > nota) { melhor = nome; nota = tok.length; trechoC = tok }
    }
    if (!melhor && /\bmarco polo\b/.test(t)) { melhor = nomesContratantes.find(n => /marcopolo/i.test(norm(n))) ?? null; trechoC = 'marco polo'; nota = 100 }
    if (!melhor && /\bbsa\b/.test(t) && !/revis/.test(t)) { melhor = nomesContratantes.find(n => /\bbsa\b/.test(norm(n))) ?? null; if (melhor) { trechoC = 'bsa'; nota = 100 } }
    // apelido usado pela equipe: "Jung" = Jungheinrich
    if (nota < 100 && /\bjung\b/.test(t)) { const j = nomesContratantes.find(x => /jungheinrich/.test(norm(x))); if (j) { melhor = j; trechoC = 'jung'; nota = 100 } }
    if (nota < 100) { const doGrupo = nomesContratantes.filter(x => grupoDe(x).length >= 3 && temPalavra(t, grupoDe(x))); if (doGrupo.length) { melhor = doGrupo.find(x => unidadeDe(x) && temPalavra(t, unidadeDe(x))) ?? doGrupo[0]; trechoC = grupoDe(melhor); nota = 100 } }
    // prestador: o maior trecho do início do nome que aparece na pergunta e aponta para UMA empresa só
    // ("Vigilância Forte", "Limpeza Total", "Transportes Silva"); ou a palavra própria única do nome ("ABC", "Prato")
    let prest: string | null = null, notaP = 0, trechoP = ''
    for (const [p, nomes] of prefixosPrest) {
      if (p.length < 6 || !temPalavra(t, p)) continue
      const unico = nomes.size === 1 ? [...nomes][0] : [...nomes].find(n => normEmp(n) === p)
      if (!unico) continue
      const sc = (normEmp(unico) === p ? 100 : 50) + p.length
      if (sc > notaP) { prest = unico; notaP = sc; trechoP = p }
    }
    if (!prest) for (const [tok, nomes] of tokensPrest) if (nomes.length === 1 && temPalavra(t, tok) && tok.length + 30 > notaP) { prest = nomes[0]; notaP = tok.length + 30; trechoP = tok }
    if (prest && (notaP > nota || !melhor)) return { nome: prest, tipo: 'prestador', trecho: trechoP }
    if (melhor) return { nome: melhor, tipo: 'contratante', trecho: trechoC }
    return null
  }
  const tipoEmpresa = (nome: string | null) => nome && nomesContratantes.includes(nome) ? 'contratante' : 'prestador'

  const NOMES_AMBIGUOS = new Set(['marco', 'rosa', 'clara', 'vitoria', 'gloria', 'luz', 'mel', 'sol', 'cruz', 'flor', 'paz', 'neves', 'santos', 'silva'])
  function acharPessoa(t: string): string | null {
    // nome completo ou nome + sobrenome primeiro
    let achou: string | null = null, nota = 0
    for (const p of pessoasAtivas()) {
      const toks = norm(p.nome).split(' ').filter(Boolean); if (!toks.length) continue
      for (let k = toks.length; k >= 1; k--) {
        const alvo = toks.slice(0, k).join(' ')
        if (k === 1) {
          if (NOMES_AMBIGUOS.has(alvo) || alvo.length < 3 || palavraComum(alvo)) break
          const mesmoPrimeiro = D.pessoas.filter(o => norm(o.nome).split(' ')[0] === alvo).length
          if (mesmoPrimeiro > 1) break
        }
        if (new RegExp(`\\b${escRe(alvo)}\\b`).test(t) && alvo.length > nota) { achou = p.nome; nota = alvo.length; break }
      }
    }
    if (achou) return achou
    if (/\b(minha|minhas|meu|meus|eu|tenho|fiz|comigo|pra mim|para mim)\b/.test(t)) return U.nome
    return null
  }
  /** Nomes que não são usuários (ramais, aniversários): procura pelo primeiro nome. */
  function acharNomeLivre(t: string, nomes: string[]): string | null {
    let achou: string | null = null, nota = 0
    for (const nome of nomes) {
      const toks = norm(nome).split(' ').filter(Boolean)
      for (let k = toks.length; k >= 1; k--) {
        const alvo = toks.slice(0, k).join(' ')
        if (alvo.length < 3 || (k === 1 && NOMES_AMBIGUOS.has(alvo))) break
        if (new RegExp(`\\b${escRe(alvo)}\\b`).test(t) && alvo.length > nota) { achou = nome; nota = alvo.length; break }
      }
    }
    return achou
  }

  /* ---------- montagem das respostas ---------- */
  const resp = (o: Partial<Resposta>): Resposta => ({ rota: null, entendeu: true, contexto: null, ...o })
  const negado = (nomeModulo: string, sistema: string, motivo?: string): Resposta => {
    const m = mensagemSemAcesso(U, nomeModulo, sistema)
    return resp({ negado: true, aviso: motivo || m.aviso, texto: motivo ? 'Se precisar dessa informação, fale com a gestão.' : m.texto })
  }
  const RE_EXISTE = /^(tem|temos|tenho|existe|existem|ha|havera|algum|alguma|teremos|vai ter|vamos ter|tem alguma?|sera que tem|alguem)\b/
  // "tem algum…?", e também "a empresa X tem workflow de PGR?" / "a Volare possui designação vencida?"
  const perguntaExiste = (t: string) => RE_EXISTE.test(t) || (/\b(tem|possui|existe|existem|ha)\b/.test(t) && !/^(quant|qual|quais|quem|o que|como|onde|quando|lista|listagem)/.test(t) && !/\b(quant[oa]s|tenho)\b/.test(t))
  const leadExiste = (t: string, n: number, um: string, varios: string, fem: boolean) => !perguntaExiste(t) ? null : n ? `**Sim.** ${plural(n, um, varios)}.` : `**Não.** ${fem ? 'Nenhuma' : 'Nenhum'} ${um} com esses filtros.`

  /* ================= catálogo de módulos (dados reais) ================= */
  const nomesResp = (d: Designacao) => d.responsaveis.map(nomeDe)
  const MOD: Record<string, Ficha> = {
    designacoes: {
      chave: 'designacoes', sistema: 'designacao_reprovados', nome: 'Designação de Reprovados', um: 'designação', varios: 'designações', fem: true,
      re: /reprovad|designad|designac/,
      dados: () => D.designacoes, data: r => r.data, rotData: 'data da designação',
      aberto: r => !desigFinalizada(r), vencido: r => desigVencida(r), rotVencido: ['vencida (dia 3 ou mais)', 'vencidas (dia 3 ou mais)'],
      padraoAbertos: true, rotAbertos: 'ativas', aviso: 7, semAviso: true, situacaoAtual: true,
      titulo: r => `${r.empresa}${r.documentos.length ? ' · ' + r.documentos.join(', ') : ''}`,
      detalhe: r => [r.contratante, desigTratLabel(r), desigFinalizada(r) ? null : `Dia ${desigDia(r)}${desigDia(r) >= 3 ? ' (urgente)' : ''}`, `resp.: ${nomesResp(r).join(', ')}`].filter(Boolean).join(' · '),
      status: [
        ['aguardando ciência', /aguardando|sem ciencia|nao (deram|deu|dei) ciencia|falta ciencia/, r => r.tratativa === 'aguardando', true],
        ['em andamento', /andamento|em tratativa|tratando|\bciente\b/, r => r.tratativa === 'andamento' || r.tratativa === 'ciente', true],
        // negações ("não resolvidas", "não finalizadas") caem em "ativas", mais abaixo
        ['resolvidas', /(?<!nao )resolvid|(?<!nao )conclu/, r => r.tratativa === 'resolvido'],
        ['doc(s) excluído', /(?<!nao )exclui|(?<!nao )excluid/, r => r.tratativa === 'excluido'],
        ['sem definição', /sem definic/, r => r.tratativa === 'sem_definicao'],
        ['histórico (finalizadas)', /historico|(?<!nao )finalizad|(?<!nao )encerrad/, r => desigFinalizada(r)],
        ['ativas', /\bativ[oa]s?\b|em aberto|\babert[oa]s?\b|pendentes?\b|nao resolvid|em tratamento|nao finalizad/, r => !desigFinalizada(r), true],
        ['com retorno da empresa', /retorn(ou|aram|o recebido)|com retorno/, r => r.retornoRecebido],
      ],
      // documento citado ("de PGR", "de ficha de EPI", "do contrato social") filtra pelo NOME do documento,
      // nunca pelo setor (o setor "PGR/PCMSO" traria PCMSO e LTCAT junto)
      pre: (sel, t, f) => {
        const docs = [...new Set(D.designacoes.flatMap(d => d.documentos))].sort((a, b) => b.length - a.length)
        const achados = docs.filter(doc => new RegExp(`\\b${escRe(norm(doc))}\\b`).test(t))
        const doc = achados.find(d => !achados.some(o => o !== d && norm(o).includes(norm(d))))
        if (doc) { f.push(doc); return sel.filter(d => d.documentos.includes(doc)) }
        const setor = [...new Set(D.designacoes.flatMap(d => d.setores))].find(s => new RegExp(`\\bsetor (de |do |da )?${escRe(norm(s))}\\b`).test(t) || (/veicul/.test(norm(s)) && /\bveicul/.test(t)))
        if (setor) { f.push(`setor ${setor}`); return sel.filter(d => d.setores.includes(setor)) }
        return sel
      },
      texto: r => `${r.empresa} ${r.contratante} ${r.documentos.join(' ')} ${r.situacao} ${r.motivo}`,
      empresas: r => [r.empresa, r.contratante],
      pessoas: r => nomesResp(r),
      pessoaMinha: (r, t) => /\b(designei|eu designei|que eu (criei|lancei|designei)|criadas? por mim|lancei)\b/.test(t) ? r.criadoPor === U.id : r.responsaveis.includes(U.id),
      grupos: [
        ['setor', /\bpor setor\b|cada setor|(qual|que) setor (mais|tem mais)/, r => r.setores.length ? r.setores : ['—']],
        ['documento', /\bpor documento\b|cada documento|(qual|que) documento (mais|com mais)|documentos? mais reprovad/, r => r.documentos.length ? r.documentos : ['—']],
        ['tratativa', /\bpor (tratativa|status|situacao|etapa)\b/, r => [desigTratLabel(r)]],
        ['situação do documento', /\bpor (motivo|situacao do documento)\b/, r => [r.situacao || '—']],
      ],
      chips: ['Designações vencidas', 'Designações ativas por responsável', 'Designações pra mim'],
      link: r => `/designacao-reprovados?d=${enc(r.id)}`,
      necessidades: ['designacoes'],
    },
    revisoesTrainee: {
      chave: 'revisoesTrainee', sistema: 'revisoes-trainee', nome: 'Revisões Trainee', um: 'revisão de trainee', varios: 'revisões de trainee', fem: true,
      re: /revis\w* (de |do |da |dos |das )?trainees?|trainees?.*revis/,
      dados: () => U.papel === 'trainee' ? D.revisoesTrainee.filter(r => r.criadoPor === U.id) : D.revisoesTrainee,
      escopoProprio: r => r.criadoPor === U.id, msgEscopo: 'Seu perfil (trainee) só permite ver as suas revisões.',
      data: r => r.data, rotData: 'data do documento', aberto: r => r.status === 'pending', padraoAbertos: true, rotAbertos: 'pendentes', semAviso: true,
      titulo: r => `${r.documento} · ${r.empresa}`, detalhe: r => [r.criadoPorNome, REV_TRAINEE_LABEL[r.status] ?? r.status, r.colaborador, r.revisadoPorNome ? `revisada por ${r.revisadoPorNome}` : null].filter(Boolean).join(' · '),
      status: [
        ['pendentes', /pendente|aguardando|sem revis|em aberto/, r => r.status === 'pending'],
        ['erro corrigido', /erro corrigido|corrigid/, r => r.status === 'erro_corrigido'],
        ['com erro', /\berros?\b|vermelh/, r => r.status === 'red'],
        ['a discutir', /discutir|amarel|duvida/, r => r.status === 'yellow'],
        ['aprovadas', /aprovad|verde|\bok\b/, r => r.status === 'green'],
      ],
      texto: r => `${r.documento} ${r.empresa} ${r.colaborador}`, empresas: r => [r.empresa], pessoas: r => [r.criadoPorNome],
      pessoaMinha: r => r.criadoPor === U.id,
      grupos: [['status', /\bpor (status|situacao)\b/, r => [REV_TRAINEE_LABEL[r.status] ?? r.status]]],
      necessidades: ['revisoesTrainee'], link: () => '/revisoes-trainee',
    },
    revisoesBsa: {
      chave: 'revisoesBsa', sistema: 'revisao', nome: 'Revisões BSA', um: 'revisão BSA', varios: 'revisões BSA', fem: true,
      re: /revis\w* (da |de |do )?bsa|bsa.*revis|revisoes? bsa|inconsistenc/,
      dados: () => D.revisoesBsa, data: r => r.data, rotData: 'data', aberto: r => !r.resolvido, padraoAbertos: true, rotAbertos: 'pendentes', semAviso: true,
      titulo: r => `${r.documento} · ${r.empresa}`, detalhe: r => [r.inconsistencia, r.responsavel, r.resolvido ? 'resolvida' : 'pendente'].filter(Boolean).join(' · '),
      status: [['pendentes', /pendente|em aberto|nao resolvid|abert/, r => !r.resolvido], ['resolvidas', /resolvid/, r => r.resolvido]],
      texto: r => `${r.documento} ${r.empresa} ${r.inconsistencia}`, empresas: r => [r.empresa], pessoas: r => [r.responsavel],
      grupos: [['inconsistência', /\bpor (inconsistencia|tipo|motivo)\b|(qual|que) inconsistencia mais/, r => [r.inconsistencia || '—']]],
      necessidades: ['revisoesBsa'], link: () => '/controle-revisao',
    },
    prioridades: {
      chave: 'prioridades', sistema: 'prioridades', nome: 'Prioridades', um: 'prioridade', varios: 'prioridades', fem: true,
      re: /prioridade|prioritari/,
      dados: () => D.prioridades, data: r => r.criadoEm, rotData: 'data de entrada na lista',
      titulo: r => r.empresa, detalhe: r => [r.contratante, `resp.: ${r.responsavel}`, r.ultimoStatus ? `último status: ${corta(r.ultimoStatus, 70)}` : null].filter(Boolean).join(' · '),
      status: [],
      texto: r => `${r.empresa} ${r.contratante} ${r.ultimoStatus}`, empresas: r => [r.empresa, r.contratante], pessoas: r => [r.responsavel],
      pessoaMinha: r => casaNome(r.responsavel, U.nome),
      chips: ['Prioridades por responsável', 'Prioridades por contratante'],
      necessidades: ['prioridades'], link: () => '/prioridades',
    },
    pdi: {
      chave: 'pdi', sistema: 'pdi', nome: 'PDI (ações)', um: 'ação de PDI', varios: 'ações de PDI', fem: true,
      re: /\bac(oes|ao)\b.*\bpdi\b|\bpdi\b.*\bac(oes|ao)\b|plano de desenvolvimento|acoes de desenvolvimento|competencias? (do|da|de) pdi/,
      dados: () => gestao ? D.pdiAcoes : D.pdiAcoes.filter(a => pdiMeu(a.pdiId)),
      escopoProprio: r => pdiMeu(r.pdiId), msgEscopo: 'O PDI de outras pessoas só aparece para a gestão e para a própria pessoa.',
      data: r => r.termino, rotData: 'término', aberto: r => norm(r.status) !== 'concluido', padraoAbertos: true, rotAbertos: 'em aberto', aviso: 30,
      vencido: r => norm(r.status) !== 'concluido' && !!r.termino && r.termino < H,
      titulo: r => r.competencia || 'Ação de PDI', detalhe: r => [pdiNome.get(r.pdiId), r.status || 'Não iniciado', r.terminoTxt ? `término ${r.terminoTxt}` : null].filter(Boolean).join(' · '),
      status: [['concluídas', /conclu|feit|finaliz/, r => norm(r.status) === 'concluido'], ['em andamento', /andamento/, r => norm(r.status) === 'em andamento'], ['não iniciadas', /nao iniciad/, r => norm(r.status) === 'nao iniciado' || !r.status], ['em aberto', /abert|pendente/, r => norm(r.status) !== 'concluido']],
      texto: r => r.competencia, pessoas: r => [pdiNome.get(r.pdiId) ?? ''],
      pessoaMinha: r => pdiMeu(r.pdiId),
      necessidades: ['pdis', 'pdiAcoes'], link: r => gestao ? `/pdi/${enc(r.pdiId)}` : '/pdi',
    },
    lembretes: {
      chave: 'lembretes', sistema: 'lembretes', nome: 'Lembretes', um: 'lembrete', varios: 'lembretes', fem: false,
      re: /lembrete|lembrar/,
      dados: () => D.lembretes.filter(lembreteVisivel),
      data: r => lembVig(r)?.data ?? null, rotData: 'próxima ocorrência', aberto: r => !!lembVig(r), vencido: r => lembVencido(r), padraoAbertos: true, rotAbertos: 'pendentes', aviso: 7,
      titulo: r => r.titulo, detalhe: r => [PERIODO_LEMBRETE[r.periodo] ?? r.periodo, r.horaInicio ? `às ${r.horaInicio.slice(0, 5)}` : null, r.visibilidade === 'todos' ? 'equipe' : r.visibilidade === 'proprio' ? 'só seu' : 'pessoas selecionadas', lembVencido(r) ? 'vencido' : null].filter(Boolean).join(' · '),
      status: [['vencidos', /vencid|atrasad/, r => lembVencido(r)]],
      texto: r => r.titulo, pessoaMinha: lembreteMeu,
      // da pessoa = quem criou ou é destinatário (para "toda a equipe" sem destinatários, só o criador)
      pessoas: r => [nomeDe(r.criadoPor), ...r.destinatarios.map(nomeDe)],
      escopoProprio: lembreteMeu, msgEscopo: 'Seu perfil só permite ver os seus lembretes. Os da equipe aparecem para a gestão.',
      necessidades: ['lembretes'], link: r => `/lembretes?highlight=${enc(r.id)}`,
    },
    enquetes: {
      chave: 'enquetes', sistema: 'enquetes', nome: 'Enquetes', um: 'enquete', varios: 'enquetes', fem: true,
      re: /enquete|votac|votar/,
      dados: () => gestao ? D.enquetes : D.enquetes.filter(e => e.paraMim && e.status !== 'draft'),
      data: r => r.encerramento, rotData: 'encerramento', aberto: r => r.status === 'active', padraoAbertos: true, rotAbertos: 'abertas', semAviso: true,
      pre: (sel, t, f) => { if (/nao respond|falta (eu )?responder|ainda nao (votei|respondi)|que eu nao|pendentes? de resposta/.test(t)) { f.push('que você não respondeu'); return sel.filter(r => r.status === 'active' && r.paraMim && !r.jaVotei) } return sel },
      titulo: r => r.titulo, detalhe: r => [r.status === 'active' ? 'aberta' : r.status === 'closed' ? 'encerrada' : 'rascunho', `${plural(r.totalRespostas, 'resposta', 'respostas')}`, r.paraMim ? (r.jaVotei ? 'você já respondeu' : 'falta você responder') : null].filter(Boolean).join(' · '),
      status: [['abertas', /abert|ativ|em andamento/, r => r.status === 'active'], ['encerradas', /encerrad|fechad|finaliz/, r => r.status === 'closed'], ['rascunhos', /rascunho/, r => r.status === 'draft']],
      texto: r => r.titulo, necessidades: ['enquetes'], link: r => r.status === 'draft' ? '/enquetes' : `/enquetes?enquete=${enc(r.id)}`,
    },
    legislacoes: {
      chave: 'legislacoes', sistema: 'legislacoes', nome: 'Legislações', um: 'legislação', varios: 'legislações', fem: true,
      re: /legisla|\blei\b|\bleis\b|portaria|decreto|resoluc|norma tecnica/,
      dados: () => gestao ? D.legislacoes : D.legislacoes.filter(l => l.paraMim),
      data: r => r.data, rotData: 'data de publicação',
      pre: (sel, t, f) => { if (/sem ciencia|nao (dei|deu|deram) ciencia|falta (dar )?ciencia|pendentes? de ciencia|nao li\b|nao lidas?|nao vi\b|para ler|a ler\b/.test(t)) { f.push('sem a sua ciência'); return sel.filter(r => r.paraMim && !r.lida) } return sel },
      titulo: r => r.titulo, detalhe: r => [r.categoria, r.autor ? `por ${r.autor}` : null, r.paraMim ? (r.lida ? 'você já deu ciência' : 'falta sua ciência') : null].filter(Boolean).join(' · '),
      status: [], texto: r => `${r.titulo} ${r.categoria}`,
      grupos: [['categoria', /\bpor (categoria|assunto|tipo)\b/, r => [r.categoria || '—']]],
      necessidades: ['legislacoes'], link: () => '/legislacoes',
    },
    sugestoes: {
      chave: 'sugestoes', sistema: 'sugestoes', nome: 'Sugestões', um: 'sugestão', varios: 'sugestões', fem: true,
      re: /sugest|suger|caixa de sugest|\bideias?\b/,
      // autor NUNCA é lido nem mostrado (sugestões são anônimas)
      dados: () => D.sugestoes, data: r => r.data, rotData: 'data de envio',
      titulo: r => corta(r.texto, 110), detalhe: r => r.lida ? 'lida' : 'não lida',
      status: [['não lidas', /nao lid|novas?\b|sem ler/, r => !r.lida], ['lidas', /\blidas?\b/, r => r.lida]],
      texto: r => r.texto, necessidades: ['sugestoes'], link: () => '/sugestoes',
    },
    observacoes: {
      chave: 'observacoes', sistema: 'observacoes', nome: 'Observações', um: 'observação', varios: 'observações', fem: true,
      re: /observac|parecer|pareceres|motivos? de reprova/,
      dados: () => D.observacoes, data: r => r.atualizado, rotData: 'data de atualização',
      pre: (sel, t, f) => {
        if (/aguardando validac|a validar|pendentes? de validac/.test(t)) { f.push('aguardando validação'); sel = sel.filter(r => r.pendente) }
        // 1º a COLUNA citada pelo nome ("de PGR", "de CND", "de Holerite", "de ficha de registro"): é o mais preciso
        const cols = [...new Set(D.observacoes.map(o => o.coluna))].filter(Boolean).sort((a, b) => b.length - a.length)
        const col = cols.find(cn => temPalavra(t, norm(cn)))
        if (col) { f.push(col); return sel.filter(r => r.coluna === col) }
        // 2º a categoria
        const cat = ([['PGR & PCMSO & LTCAT', /\bpgr\b|pcmso|ltcat/], ['Funcionários', /funcionari|\bpessoas?\b|\baso\b|\bepi\b|ctps|ficha registro|holerite/], ['Empresas', /\bempresas?\b|alvara|contrato social|cnpj|certid/], ['BSA', /\bbsa\b/], ['Contratantes', /\bcontratantes?\b/], ['Orientações Gerais', /orientac/]] as [string, RegExp][]).find(([, re]) => re.test(t))
        if (cat) { const s = sel.filter(r => r.categoria === cat[0]); if (s.length) { f.push(cat[0]); return s } }
        return sel
      },
      titulo: r => `${r.coluna} · ${corta(r.motivo, 70)}`, detalhe: r => [`${r.categoria} › ${r.subtab}`, r.parecer ? corta(r.parecer, 110) : null, r.pendente ? 'edição aguardando validação' : null].filter(Boolean).join(' · '),
      status: [], texto: r => `${r.categoria} ${r.subtab} ${r.coluna} ${r.motivo} ${r.parecer}`,
      empresas: r => [r.coluna, r.subtab, r.categoria],
      grupos: [['categoria', /\bpor (categoria|area|assunto)\b/, r => [r.categoria]], ['subcategoria', /\bpor (subcategoria|guia|aba)\b/, r => [r.subtab]]],
      necessidades: ['observacoes'], link: r => `/observacoes?cat=${enc(r.categoria)}&subtab=${enc(r.subtab)}&obs=${enc(r.id)}`,
    },
    retornoNr: {
      chave: 'retornoNr', sistema: 'retorno-de-nr', nome: 'Retorno de NR', um: 'treinamento de NR', varios: 'treinamentos de NR', fem: false,
      re: /retorno (de|da|sobre) nr|\bnrs?\b|norma regulamentadora/,
      dados: () => D.retornoNr,
      pre: (sel, t, f) => { const m = t.match(/\bnr (\d{1,2})\b/); if (!m) return sel; f.push('NR ' + m[1]); return sel.filter(r => new RegExp(`\\bnr\\s*-?\\s*0?${m[1]}\\b`).test(norm(r.nome + ' ' + r.descricao))) },
      titulo: r => r.nome, detalhe: r => r.exigencias.length ? r.exigencias.slice(0, 3).map((x: string) => corta(x, 70)).join(' · ') + (r.exigencias.length > 3 ? ` · +${r.exigencias.length - 3}` : '') : corta(r.descricao, 120), status: [], texto: r => `${r.nome} ${r.descricao} ${r.exigencias.join(' ')}`,
      necessidades: ['retornoNr'], link: () => '/retorno-de-nr',
    },
    emails: {
      chave: 'emails', sistema: 'emails', nome: 'E-mails Padrão', um: 'e-mail padrão', varios: 'e-mails padrão', fem: false,
      re: /emails? padr|modelos? de email|email (de|para|sobre)|texto padrao|template|\bemails?\b/,
      dados: () => D.emails, data: r => r.atualizado, rotData: 'data de atualização',
      titulo: r => r.titulo, detalhe: r => [r.cliente, r.categoria, r.assunto ? `assunto: ${corta(r.assunto, 60)}` : null].filter(Boolean).join(' · '),
      status: [], texto: r => `${r.titulo} ${r.cliente} ${r.categoria} ${r.assunto} ${r.tags.join(' ')}`, empresas: r => [r.cliente],
      grupos: [['categoria', /\bpor (categoria|assunto|tipo)\b/, r => [r.categoria]], ['contratante', /\bpor (contratante|cliente)\b/, r => [r.cliente]]],
      necessidades: ['emails', 'contratantes'], link: () => '/emails',
    },
    manuais: {
      chave: 'manuais', sistema: 'manuais', nome: 'Manuais', um: 'manual', varios: 'manuais', fem: false,
      re: /manua(l|is)|procedimento|passo a passo|tutorial|como (faco|fazer|se faz|cadastr|vincul|avali)|\bgt0\d{3}\b/,
      dados: () => D.manuais, data: r => r.atualizado, rotData: 'data de atualização',
      titulo: r => r.titulo, detalhe: r => r.categoria, status: [], texto: r => `${r.titulo} ${r.categoria} ${r.conteudo ?? ''}`,
      grupos: [['categoria', /\bpor (categoria|area|assunto)\b/, r => [r.categoria]]],
      necessidades: ['manuais'], link: () => '/manuais',
    },
    questionarios: {
      chave: 'questionarios', sistema: 'questionarios', nome: 'Questionários', um: 'questionário', varios: 'questionários', fem: false,
      re: /questionari|pesquisas? de satisfacao|\bpesquisas?\b|taxa de resposta/,
      dados: () => D.questionarios, data: r => r.criadoEm, rotData: 'data de criação',
      titulo: r => r.titulo, detalhe: r => [r.publico, r.status, `${num(r.respondidos)} de ${num(r.enviados)} responderam`].join(' · '),
      status: [['ativos', /\bativ/, r => r.status === 'ativo'], ['encerrados', /encerrad/, r => r.status === 'encerrado'], ['rascunhos', /rascunho/, r => r.status === 'rascunho']],
      pre: (sel, t, f) => /prestador/.test(t) ? (f.push('prestadores'), sel.filter(r => r.publico === 'Prestador')) : /contratante/.test(t) && !/por contratante/.test(t) ? (f.push('contratantes'), sel.filter(r => r.publico === 'Contratante')) : sel,
      lead: (sel, t) => { if (!/taxa|responderam|respostas|quantos responderam/.test(t) || !sel.length) return null; const env = sel.reduce((a, r) => a + r.enviados, 0), res = sel.reduce((a, r) => a + r.respondidos, 0); return `Taxa de resposta: **${pct(res / Math.max(1, env))}** (${num(res)} de ${num(env)} convites).` },
      texto: r => r.titulo, necessidades: ['questionarios'], link: () => '/questionarios',
    },
    usuarios: {
      chave: 'usuarios', sistema: 'logins', nome: 'Usuários', um: 'usuário', varios: 'usuários', fem: false,
      re: /usuario|perfis? de acesso|quem e (trainee|gestor|admin|colaborador)|\bperfis\b|quem tem acesso|quem sao os (trainees|gestores|colaboradores)/,
      dados: () => D.pessoas.filter(p => p.ativo !== false), titulo: r => r.nome, detalhe: r => PAPEL_LABEL[r.papel] ?? r.papel, status: [],
      pre: (sel, t, f) => { const pf = ([['trainee', /trainee/], ['colaborador', /colaborador/], ['gestor', /gestor|gestao|socio/], ['admin', /\badmin/]] as [string, RegExp][]).find(([, re]) => re.test(t)); if (pf) { f.push(PAPEL_LABEL[pf[0]]); return sel.filter(r => r.papel === pf[0]) } return sel },
      grupos: [['perfil', /\bpor (perfil|papel|tipo)\b/, r => [PAPEL_LABEL[r.papel] ?? r.papel]]],
      necessidades: ['pessoas'], link: () => '/logins',
    },
    homeOffice: {
      chave: 'homeOffice', sistema: 'homeoffice', nome: 'Home Office', um: 'dia de home office', varios: 'dias de home office', fem: false,
      re: /home office|\bremoto\b|trabalh\w* de casa|\bde casa\b/,
      dados: () => D.homeOffice, data: r => r.data, rotData: 'data', periodoPadrao: 'hoje', semAviso: true,
      titulo: r => r.nome, detalhe: r => `${br(r.data)} (${quando(r.data, H)})`, status: [], texto: r => r.nome, pessoas: r => [r.nome],
      necessidades: ['homeOffice'], link: () => '/home-office',
    },
    workflow: {
      chave: 'workflow', sistema: 'workflow-programas', nome: 'Workflow Programas', um: 'análise', varios: 'análises', fem: true,
      re: /work ?flow|analises? (de |do |dos )?(programas?|pgr|pcmso|ltcat)\b|checklist (de |do )?(pgr|pcmso|ltcat)|parecer (de |do )?(pgr|pcmso|ltcat)|programas? (de )?(pgr|pcmso|ltcat)/,
      dados: () => D.workflow, data: r => r.data, rotData: 'data da análise',
      titulo: r => `${r.empresa || '(sem nome)'}${r.cnpj ? ' · ' + r.cnpj : ''}`,
      detalhe: r => [r.documentos.filter((x: string) => x !== 'GERAL').join('/') || null, r.contratantes.join(', ') || null, r.situacaoTexto, r.finalizada ? 'finalizada (banco de dados)' : 'em andamento', r.responsavel ? `resp.: ${r.responsavel}` : null].filter(Boolean).join(' · '),
      status: [
        ['em andamento', /em andamento|abert[ao]s?|nao finalizad|em preenchimento|rascunho/, r => !r.finalizada, true],
        ['reprovadas', /(?<!nao )reprovad/, r => r.situacao === 'reprovada'],
        ['com restrição', /restric/, r => r.situacao === 'restricao'],
        ['com orientativo', /orientativ/, r => r.situacao === 'orientativo'],
        ['aprovadas', /(?<!nao )aprovad/, r => r.situacao === 'aprovada'],
        ['em análise (sem marcação)', /\bem analise\b|sem marcac/, r => r.situacao === 'analise'],
        ['finalizadas', /(?<!nao )finalizad|banco de dados|conclu/, r => r.finalizada],
      ],
      pre: (sel, t, f) => {
        const doc = t.match(/\b(pgr|pcmso|ltcat)\b/)
        if (doc) { f.push(doc[1].toUpperCase()); sel = sel.filter(r => r.documentos.includes(doc[1].toUpperCase())) }
        // CNPJ com ou sem pontuação ("12.345.678/0001-90" vira "12 345 678/0001-90" depois de normalizar)
        const m = t.match(/\d{2}[ .]?\d{3}[ .]?\d{3}[ /]?\d{4}[ -]?\d{2}|\b\d{8,14}\b/)
        if (m) { const dig = m[0].replace(/\D/g, ''); f.push(`CNPJ ${dig}`); sel = sel.filter(r => String(r.cnpj).replace(/\D/g, '').includes(dig)) }
        return sel
      },
      texto: r => `${r.empresa} ${r.cnpj} ${r.documentos.join(' ')} ${r.contratantes.join(' ')} ${r.responsavel}`,
      empresas: r => [r.empresa, ...r.contratantes], pessoas: r => [r.responsavel],
      grupos: [['situação', /\bpor (situacao|status|resultado)\b/, r => [r.situacaoTexto.replace(/^\d+ /, '')]], ['documento', /\bpor documento\b/, r => r.documentos]],
      chips: ['Análises de PGR em andamento', 'Análises reprovadas este mês'],
      necessidades: ['workflow'], link: r => `/workflow-programas?analise=${enc(r.id)}`,
    },
    terceiras: {
      chave: 'terceiras', sistema: 'terceiras', nome: 'Cadastro Terceiras', um: 'empresa terceira', varios: 'empresas terceiras', fem: true,
      re: /\bterceiras?\b|cadastro (de |das |da )?terceir|empresas? (em|no) cadastro|liberac\w* (de |do )?cnpj|cnpj liberado|\bgt8005\b|pasta rede/,
      dados: () => D.terceiras, data: r => r.data, rotData: 'data do cadastro',
      aberto: r => r.status === 'ativo', padraoAbertos: true, rotAbertos: 'em cadastro',
      vencido: r => ['amarelo', 'laranja', 'vermelho'].includes(r.nivel), rotVencido: ['parada (5+ dias sem concluir)', 'paradas (5+ dias sem concluir)'],
      titulo: r => r.razaoSocial, detalhe: r => [r.contratante, `${r.progresso}%`, r.status === 'ativo' ? (r.pendentes.length ? `falta: ${r.pendentes.join(', ')}` : 'todas as etapas concluídas') : r.status === 'concluido' ? 'concluído (liberado)' : 'não evoluiu', r.semPrazo ? 'sem controle de prazo' : r.nivel !== 'normal' && r.status === 'ativo' ? `${diasEntre(r.data, H)} dias sem concluir` : null].filter(Boolean).join(' · '),
      status: [
        ['paradas', /parad|sem avanco|travad/, r => ['amarelo', 'laranja', 'vermelho'].includes(r.nivel), true],
        ['sem controle de prazo', /sem (controle de )?prazo|nao controla prazo|lilas/, r => r.semPrazo],
        ['não evoluiu', /nao evolu|descartad/, r => r.status === 'nao_evoluiu'],
        ['concluídas', /(?<!nao )conclu|(?<!nao )liberad|finalizad|historico|arquivad/, r => r.status === 'concluido'],
        ['em cadastro', /\bativ[oa]s?\b|em cadastro|em andamento|pendentes?\b|abert/, r => r.status === 'ativo', true],
      ],
      pre: (sel, t, f) => {
        const cor = t.match(/\b(vermelh|laranj|amarel)/)
        if (cor) { const n = cor[1] === 'vermelh' ? 'vermelho' : cor[1] === 'laranj' ? 'laranja' : 'amarelo'; f.push(`cor ${n}`); return sel.filter(r => r.nivel === n && r.status === 'ativo') }
        const etapa = ([['GT0100', /gt0100/], ['CC / Notificação', /\bcc\b|notificac/], ['Pasta Rede', /pasta rede|pasta na rede/], ['GT0180', /gt0180/], ['CNPJ Liberado', /cnpj/], ['Cadastro GT8005', /gt8005/], ['Recebeu e-mail', /recebeu e?-?mail|contato inicial/]] as [string, RegExp][]).find(([, re]) => re.test(t))
        if (etapa && /falta|pendent|sem |nao (fiz|feito|fez)|aguard/.test(t)) { f.push(`falta ${etapa[0]}`); return sel.filter(r => r.status === 'ativo' && r.pendentes.some((p: string) => p.startsWith(etapa[0]))) }
        return sel
      },
      texto: r => `${r.razaoSocial} ${r.contratante} ${r.contato} ${r.subcontratante}`, empresas: r => [r.razaoSocial, r.contratante, r.subcontratante],
      grupos: [['etapa pendente', /\bpor etapa\b|(qual|que) etapa (mais|trava)/, r => r.pendentes.length ? r.pendentes.map((p: string) => p.replace(/ \(.*\)$/, '')) : ['—']], ['cor', /\bpor (cor|nivel|prazo)\b/, r => [r.nivel]]],
      chips: ['Terceiras paradas', 'Terceiras por contratante'],
      necessidades: ['terceiras'], link: () => '/cadastro-terceiras',
    },
    anotacoesCic: {
      chave: 'anotacoesCic', sistema: 'anotacoes-cic', nome: 'Anotações CIC', um: 'concessão anotada', varios: 'concessões anotadas', fem: true,
      re: /anotac\w* (da |do |de )?cic|\bcic\b|concess(ao|oes)|excec(ao|oes) (da|de|do) (feira|contratante)/,
      dados: () => D.anotacoesCic, data: r => r.anotadoEm || null, rotData: 'data da anotação',
      titulo: r => `${r.empresa}${r.documento ? ' · ' + r.documento : ''}`, detalhe: r => [r.tipo ? `concessão de ${r.tipo}` : null, r.pessoa, r.situacao, r.concedidoPor ? `concedido por ${r.concedidoPor}` : null, `${r.pasta}${r.periodo ? ` (${r.periodo})` : ''}`, r.obs ? corta(r.obs, 60) : null].filter(Boolean).join(' · '),
      status: [['de empresa', /concess\w* de empresa/, r => r.tipo === 'empresa'], ['de pessoa', /concess\w* de pessoa/, r => r.tipo === 'pessoa'], ['de cadastro', /concess\w* de cadastro/, r => r.tipo === 'cadastro']],
      texto: r => `${r.empresa} ${r.documento} ${r.pessoa} ${r.situacao} ${r.concedidoPor} ${r.pasta} ${r.periodo} ${r.obs}`, empresas: r => [r.empresa, r.pasta], pessoas: r => [r.anotadoPor],
      grupos: [['feira', /\bpor (feira|pasta|periodo)\b/, r => [r.pasta]], ['quem concedeu', /\bpor quem concedeu\b|quem (mais )?concedeu/, r => [r.concedidoPor || '—']]],
      necessidades: ['anotacoesCic'], link: () => '/anotacoes-cic',
    },
    campanhas: {
      chave: 'campanhas', sistema: 'campanhas', nome: 'Campanhas', um: 'campanha', varios: 'campanhas', fem: true,
      re: /campanha|divulgac/,
      dados: () => gestao ? D.campanhas : D.campanhas.filter(c => c.paraMim), data: r => r.data, rotData: 'data',
      titulo: r => r.titulo, detalhe: r => [r.categoria, r.autor ? `por ${r.autor}` : null, r.paraMim ? (r.lida ? 'você já abriu' : 'falta você abrir') : null].filter(Boolean).join(' · '),
      status: [['que você não abriu', /nao (li|lid|abri|vi)|pendentes?\b|falta (eu )?(abrir|ler)/, r => r.paraMim && !r.lida], ['que você já abriu', /\b(ja )?(lidas?|abertas?|abri|vi)\b/, r => r.paraMim && r.lida]],
      texto: r => `${r.titulo} ${r.categoria}`, grupos: [['categoria', /\bpor categoria\b/, r => [r.categoria]]],
      pre: (sel, t, f) => { const cat = [...new Set(D.campanhas.map(c => c.categoria))].filter(Boolean).find(x => temPalavra(t, norm(x))); if (cat) { f.push(cat); return sel.filter(r => r.categoria === cat) } return sel },
      necessidades: ['campanhas'], link: () => '/campanhas',
    },
    cronogramas: {
      chave: 'cronogramas', sistema: 'cronogramas', nome: 'Cronogramas', um: 'etapa de cronograma', varios: 'etapas de cronograma', fem: true,
      re: /cronograma|implantac\w* (do |da )?portal|etapas? (atrasad|pendente|em atraso|aguardando)\w*/,
      dados: () => D.cronogramas.filter(e => !e.grupo), data: r => r.fim, rotData: 'prazo da etapa',
      aberto: r => r.status !== 'concluido', padraoAbertos: true, rotAbertos: 'em aberto', vencido: r => r.atrasado, aviso: 14,
      titulo: r => `${r.cliente} · ${r.etapaId} ${r.titulo}`, detalhe: r => [r.statusTexto, r.resp ? `resp.: ${r.resp}` : null, r.ini || r.fim ? `${r.ini ? brCurto(r.ini) : '?'} a ${r.fim ? brCurto(r.fim) : '?'}` : null].filter(Boolean).join(' · '),
      status: [['concluídas', /(?<!nao )conclu|finalizad/, r => r.status === 'concluido'], ['aguardando cliente', /aguardando( o)? cliente|com o cliente|aguardando/, r => r.status === 'aguardando', true], ['em andamento', /andamento/, r => r.status === 'andamento', true], ['pendentes', /pendentes?\b|nao iniciad/, r => r.status === 'pendente', true]],
      pre: (sel, t, f) => /\b(gt3|nossas?|nossos)\b/.test(t) && /\bresp/.test(t) ? (f.push('responsável GT3'), sel.filter(r => /GT3/.test(r.resp))) : /(do|da|pelo) cliente|responsabilidade do cliente/.test(t) ? (f.push('responsável cliente'), sel.filter(r => /cliente/.test(r.resp))) : sel,
      texto: r => `${r.cliente} ${r.projeto} ${r.titulo}`, empresas: r => [r.cliente],
      grupos: [['contratante', /\bpor (contratante|cliente|cronograma)\b/, r => [r.cliente]], ['situação', /\bpor (status|situacao)\b/, r => [r.statusTexto]]],
      necessidades: ['cronogramas'], link: () => '/cronogramas',
    },
    repositorio: {
      chave: 'repositorio', sistema: 'repositorio-modelos', nome: 'Repositório de Modelos', um: 'arquivo modelo', varios: 'arquivos modelo', fem: false,
      re: /repositorio|arquivos? modelos?|modelos? de (arquivo|documento|planilha|contrato|declarac|ficha|formulario|ordem)/,
      dados: () => D.repositorio, data: r => r.atualizado, rotData: 'data de atualização',
      titulo: r => r.nome, detalhe: r => [r.categoria, r.aba, r.arquivo].filter(Boolean).join(' · '), status: [], palavraExata: true,
      texto: r => `${r.nome} ${r.categoria} ${r.aba} ${r.arquivo}`, grupos: [['categoria', /\bpor categoria\b/, r => [r.categoria]], ['aba', /\bpor (aba|tipo)\b/, r => [r.aba]]],
      necessidades: ['repositorio'], link: () => '/repositorio-modelos',
    },
    revisoesDocs: {
      chave: 'revisoesDocs', sistema: 'revisoes-docs', nome: 'Revisões Documentos', um: 'revisão de documentos', varios: 'revisões de documentos', fem: true,
      re: /revis\w* (de |dos |das )?(documentos|docs)\b|checklists? de pendenc/,
      dados: () => D.revisoesDocs, data: r => r.criadoEm, rotData: 'data de criação', aberto: r => r.status === 'ativa', padraoAbertos: true, rotAbertos: 'ativas',
      titulo: r => r.nome, detalhe: r => [`${plural(r.pendencias, 'pendência', 'pendências')} em ${plural(r.registros, 'registro', 'registros')}`, r.status === 'finalizada' ? 'finalizada' : 'ativa', r.criadoPorNome ? `por ${r.criadoPorNome}` : null, r.ondeParei ? `parou em: ${corta(r.ondeParei, 40)}` : null].filter(Boolean).join(' · '),
      status: [['com pendências', /com pendenc|pendencias? abertas?|tem pendenc/, r => r.pendencias > 0, true], ['finalizadas', /(?<!nao )finalizad|conclu|encerrad/, r => r.status === 'finalizada'], ['ativas', /\bativ[oa]s?\b|em andamento|abert/, r => r.status === 'ativa', true]],
      texto: r => `${r.nome} ${r.criadoPorNome}`, pessoas: r => [r.criadoPorNome], pessoaMinha: r => r.criadoPor === U.id,
      necessidades: ['revisoesDocs'], link: () => '/revisoes-docs',
    },
    pgrArquivos: {
      chave: 'pgrArquivos', sistema: 'pgr-pcmso-ltcat', nome: 'PGR / PCMSO / LTCAT (arquivos de parecer)', um: 'arquivo de parecer', varios: 'arquivos de parecer', fem: false,
      re: /arquivos? (do |de |para )?(parecer|pgr|pcmso|ltcat)|anexos? (do |de |para )?(parecer|pgr)|modelos? de parecer|construtor de (e-?mail|parecer)|pgr ?\/ ?pcmso ?\/ ?ltcat|modulo (do )?pgr/,
      dados: () => D.pgrArquivos, data: r => r.criadoEm, rotData: 'data de envio',
      titulo: r => r.nome, detalhe: r => [`situação: ${r.situacoes.join(', ') || '—'}`, `contratantes: ${r.contratantes.join(', ') || '—'}`, r.notas ? corta(r.notas, 60) : null].filter(Boolean).join(' · '),
      status: [['de aprovação', /aprovad|aprovac/, r => r.situacoes.includes('aprovado') || r.situacoes.includes('todas')], ['de 60 dias', /60 dias/, r => r.situacoes.includes('60 dias') || r.situacoes.includes('todas')]],
      texto: r => `${r.nome} ${r.notas} ${r.contratantes.join(' ')}`, empresas: r => r.contratantes.includes('todas') ? [...nomesContratantes] : r.contratantes,
      necessidades: ['pgrArquivos', 'contratantes'], link: () => '/pgr-pcmso-ltcat',
    },
    atasContratantes: {
      chave: 'atasContratantes', sistema: 'atas-contratantes', nome: 'Atas Contratantes', um: 'ata de contratante', varios: 'atas de contratantes', fem: true,
      re: /\batas? (de |da |do |com |das |dos )?(contratantes?|clientes?|reuniao com)|\batas? contratantes?/,
      dados: () => D.atasContratantes, data: r => r.data, rotData: 'data da reunião',
      titulo: r => `${r.numero ? `Ata ${r.numero} · ` : ''}${r.titulo || '(sem título)'}`, detalhe: r => [r.cliente, r.status, r.participantes ? `participantes: ${corta(r.participantes, 60)}` : null, r.autor ? `por ${r.autor}` : null].filter(Boolean).join(' · '),
      status: [['rascunhos', /rascunho/, r => /rascunho/i.test(r.status)], ['aguardando validação', /aguardando|validar/, r => /aguardando/i.test(r.status)], ['validadas', /(?<!nao )validad/, r => /^validad/i.test(r.status)]],
      texto: r => `${r.titulo} ${r.cliente} ${r.participantes} ${r.numero} ${r.conteudo}`, empresas: r => [r.cliente], pessoas: r => r.participantes.split(/,\s*/),
      grupos: [['contratante', /\bpor (contratante|cliente)\b/, r => [r.cliente || '—']]],
      palavrasDoModulo: /^reuni/,
      necessidades: ['atasContratantes'], link: r => `/atas-contratantes?ata=${enc(r.id)}`,
    },
    atas: {
      chave: 'atas', sistema: 'atas', nome: 'Atas GT3', um: 'ata', varios: 'atas', fem: true,
      re: /\batas?\b|ata de reuniao/,
      dados: () => D.atas, data: r => r.data, rotData: 'data da reunião',
      titulo: r => `${r.numero ? `Ata ${r.numero} · ` : ''}${r.titulo || '(sem título)'}`, detalhe: r => [r.status, r.participantes ? `participantes: ${corta(r.participantes, 60)}` : null, r.autor ? `por ${r.autor}` : null].filter(Boolean).join(' · '),
      status: [['rascunhos', /rascunho/, r => /rascunho/i.test(r.status)], ['aguardando validação', /aguardando|validar/, r => /aguardando/i.test(r.status)], ['validadas', /(?<!nao )validad/, r => /^validad/i.test(r.status)]],
      texto: r => `${r.titulo} ${r.participantes} ${r.numero} ${r.conteudo}`, pessoas: r => r.participantes.split(/,\s*/),
      palavrasDoModulo: /^reuni/,
      necessidades: ['atas'], link: r => `/atas?ata=${enc(r.id)}`,
    },
    comprovantes: { chave: 'comprovantes', sistema: 'comparador_comprovantes', nome: 'Comparador de Comprovantes', um: 'comprovante', varios: 'comprovantes', fem: false, re: /comprovant|deposito/, desativado: 'O Comparador de Comprovantes confere os PDFs no navegador e não grava o resultado, então não há conferências para consultar.', dados: () => [], titulo: () => '', detalhe: () => '', status: [], necessidades: [], link: () => '/comparador-comprovantes' },
    comparativo: { chave: 'comparativo', sistema: 'comparativo-guia-fgts', nome: 'Comparativo Guia x Relatório', um: 'comparativo', varios: 'comparativos', fem: false, re: /comparativo (da )?guia|guia (do )?fgts|guia x relatorio/, desativado: 'O Comparativo Guia x Relatório compara os PDFs no navegador e não grava o resultado, então não há o que consultar.', dados: () => [], titulo: () => '', detalhe: () => '', status: [], necessidades: [], link: () => '/comparativo-guia-fgts' },
    eficiencia: {
      chave: 'eficiencia', sistema: 'custo-servir', nome: 'Custo de Operação (medições)', um: 'medição', varios: 'medições', fem: true,
      re: /eficiencia|produtividade|documentos? avaliados|tempo (medio|de avaliacao|que (a equipe )?(leva|gasta|demora))|cronometr|custo de operacao|custo de servir|da mais trabalho|\bmedic(ao|oes)\b|quanto tempo (leva|demora)|demora mais/,
      dados: () => D.medicoes, data: r => r.data, rotData: 'data da medição',
      escopoProprio: r => r.avaliadorId === U.id, msgEscopo: 'Seu perfil só permite ver as suas medições do Custo de Operação.',
      titulo: r => r.documento || 'Documento', detalhe: r => [`${num(r.minutos)} min`, r.resultado, r.situacao === 'descartada' ? 'descartada' : null, r.avaliador, r.grupo].filter(Boolean).join(' · '),
      status: [['aprovados', /(?<!nao )aprovad/, r => r.resultado === 'aprovado'], ['reprovados', /reprovad/, r => r.resultado === 'reprovado'], ['descartadas', /descartad/, r => r.situacao === 'descartada'], ['validadas', /validad/, r => r.situacao === 'validada']],
      lead: (sel, t) => {
        if (!sel.length || !/tempo|demora|minuto|media|medio|leva|gasta|trabalho/.test(t)) return null
        const val = sel.filter(m => m.situacao !== 'descartada'); if (!val.length) return null
        const media = val.reduce((a, m) => a + m.minutos, 0) / val.length
        const porDoc: Record<string, number[]> = {}; val.forEach(m => { (porDoc[m.documento] ??= []).push(m.minutos) })
        const top = Object.entries(porDoc).map(([d, xs]) => [d, xs.reduce((a, b) => a + b, 0) / xs.length] as [string, number]).sort((a, b) => b[1] - a[1])[0]
        return `Tempo médio: **${num(Math.round(media * 10) / 10)} min** por documento (${plural(val.length, 'medição validada', 'medições validadas')})${top && Object.keys(porDoc).length > 1 ? ` · o que mais demora: **${top[0]}** (${num(Math.round(top[1] * 10) / 10)} min)` : ''}.`
      },
      texto: r => `${r.documento} ${r.grupo}`, pessoas: r => [r.avaliador], pessoaMinha: r => r.avaliadorId === U.id,
      grupos: [['documento', /\bpor documento\b|(qual|que) documento/, r => [r.documento || '—']], ['grupo', /\bpor (grupo|balaio)\b/, r => [r.grupo || '—']], ['resultado', /\bpor resultado\b/, r => [r.resultado]]],
      necessidades: ['medicoes'], link: () => '/custo-servir',
    },
    melhorias: {
      chave: 'melhorias', sistema: 'coisas-a-fazer', nome: 'Melhorias', um: 'melhoria', varios: 'melhorias', fem: true,
      re: /melhoria|coisas a fazer|pedidos? de ajuste (do|no) sistema/,
      dados: () => D.melhorias, data: r => r.criadoEm, rotData: 'data de criação', aberto: r => r.status === 'ativo', padraoAbertos: true, rotAbertos: 'em aberto',
      titulo: r => corta(r.texto, 110), detalhe: r => [r.modulo, r.status === 'ativo' ? 'em aberto' : 'finalizada', r.origem === 'sugestao' ? 'veio de sugestão' : null, r.autor ? `por ${r.autor}` : null].filter(Boolean).join(' · '),
      status: [['finalizadas', /(?<!nao )finalizad|(?<!nao )feit[ao]s?|conclu|(?<!nao )pront/, r => r.status === 'finalizado'], ['em aberto', /abert|pendentes?\b|\bativ|a fazer|nao feit/, r => r.status === 'ativo', true]],
      pre: (sel, t, f) => { const mods = [...new Set(D.melhorias.map(m => m.modulo))].filter(Boolean).sort((a, b) => b.length - a.length); const m = mods.find(x => temPalavra(t, norm(x))); if (m) { f.push(m); return sel.filter(r => r.modulo === m) } return sel },
      texto: r => `${r.texto} ${r.modulo}`, grupos: [['módulo', /\bpor modulo\b|(qual|que) modulo (tem )?mais/, r => [r.modulo || '—']]],
      necessidades: ['melhorias'], link: () => '/coisas-a-fazer',
    },
    notificacoes: { chave: 'notificacoes', sistema: 'notificacoes', nome: 'Notificações', um: 'notificação', varios: 'notificações', fem: true, re: /notificac/, desativado: 'As notificações do sistema são só os contadores do menu lateral, por módulo; não há mensagens para consultar.', dados: () => [], titulo: () => '', detalhe: () => '', status: [], necessidades: [] },
  }
  for (const F of Object.values(MOD)) {
    const base = F.texto
    if (base) F.texto = r => r.extra ? `${base(r)} ${r.extra}` : base(r)
  }
  /** Com poucos resultados, mostra o que está escrito nos demais campos. */
  const escrito = (r: R) => r.extra ? `\n${r.extra.length > 700 ? r.extra.slice(0, 700) + '…' : r.extra}` : ''
  const ORDEM_MOD = ['comprovantes', 'comparativo', 'notificacoes', 'melhorias', 'workflow', 'atasContratantes', 'atas', 'revisoesDocs', 'cronogramas', 'terceiras', 'anotacoesCic', 'campanhas', 'pgrArquivos', 'repositorio', 'eficiencia', 'sugestoes', 'legislacoes', 'retornoNr', 'revisoesTrainee', 'revisoesBsa', 'designacoes', 'questionarios', 'enquetes', 'lembretes', 'pdi', 'prioridades', 'homeOffice', 'usuarios', 'emails', 'manuais', 'observacoes']

  /* ----- utilidades: horário, agrupamento, top N ----- */
  const AGRUP_COMUNS: Grupo[] = [
    ['mês', /\bpor mes\b|mes a mes|\bmensalmente\b|evolucao mensal|cada mes/, () => []],
    ['pessoa', /\bpor (pessoa|colaborador\w*|responsavel|usuario|analista|quem)\b|cada (pessoa|colaborador\w*|analista|responsavel)|quem (fez|faz|tem|tratou|trata|resolveu|revisou|conferiu|atualizou|recebeu) mais|(qual|que) (pessoa|colaborador\w*|responsavel) (tem )?mais/, () => []],
    ['contratante', /\bpor (contratante|cliente)\b|cada (contratante|cliente)|(qual|que|quais) (contratante|cliente)s? (mais|tem mais|teve mais|com mais)/, () => []],
    ['empresa', /\bpor (empresa|prestador|terceir\w*)\b|cada (empresa|prestador)|(qual|que|quais) (empresa|prestador)s? (mais|tem mais|teve mais|com mais)/, () => []],
  ]
  function agrupar(t: string, sel: R[], M: Ficha): { nome: string; barras: Barra[] } | null {
    const g = [...(M.grupos ?? []), ...AGRUP_COMUNS].find(([, re]) => re.test(t)); if (!g || !sel.length) return null
    const [nome] = g
    const chaves = (r: R): string[] => {
      if (nome === 'mês') { const d = M.data?.(r); return [d ? d.slice(0, 7) : '—'] }
      if (nome === 'pessoa') return M.pessoas ? M.pessoas(r).filter(Boolean) : ['—']
      if (nome === 'contratante') { const e = M.empresas?.(r) ?? []; const c = M.chave === 'designacoes' || M.chave === 'prioridades' ? r.contratante : e.find(x => tipoEmpresa(x) === 'contratante'); return [c || '—'] }
      if (nome === 'empresa') return [r.empresa || (M.empresas?.(r) ?? [])[0] || '—']
      return g[2](r)
    }
    const acc: Record<string, number> = {}
    sel.forEach(r => { const ks = chaves(r); (ks.length ? ks : ['—']).forEach(k => { acc[k] = (acc[k] || 0) + 1 }) })
    let keys = Object.keys(acc)
    keys = nome === 'mês' ? keys.sort() : keys.sort((a, b) => acc[b] - acc[a] || a.localeCompare(b, 'pt-BR'))
    const rot = (k: string) => nome === 'mês' && /^\d{4}-\d{2}$/.test(k) ? `${MESES_TXT[+k.slice(5) - 1].slice(0, 3)}/${k.slice(2, 4)}` : k
    return { nome, barras: keys.slice(0, 14).map(k => ({ rotulo: rot(k), valor: acc[k], texto: num(acc[k]) })) }
  }
  function topN(t: string, sel: R[], M: Ficha): { sel: R[]; rot: string } | null {
    const m = t.match(/\btop\s*(\d+)|\b(\d+)\s+(mais|primeir\w*|ultim\w*|principais)\b/)
    let n = m ? +(m[1] || m[2]) : null
    const antigo = /mais antig|mais velh/.test(t), recente = /mais recente|mais nov[oa]s?|ultim[oa]s? (cadastrad|registrad|lancad|criad|designad|publicad|atualizad)/.test(t)
    if (!n && /\b(o|a|qual (o|a|foi o|foi a|e o|e a)?)\s*(mais (antig|recente))/.test(t)) n = 1
    if (!(antigo || recente) || !M.data) return null
    const s = sel.slice().sort((a, b) => antigo ? String(M.data!(a) ?? '').localeCompare(String(M.data!(b) ?? '')) : String(M.data!(b) ?? '').localeCompare(String(M.data!(a) ?? '')))
    return { sel: n ? s.slice(0, n) : s, rot: (antigo ? 'mais antigas' : 'mais recentes') + (n ? ` (${n})` : '') }
  }

  type Ctx = { t: string; periodo: Periodo | null; empresa: string | null; pessoa: string | null; _dois?: [Periodo, Periodo] | null; bruto?: string }

  /** Buscas interligadas: da empresa/pessoa citada, sugere os outros módulos que o perfil pode ver. */
  function chipsRelacionados(M: Ficha, c: Ctx): string[] {
    const out: string[] = []
    if (c.empresa) {
      const curto = c.empresa.replace(/\s+(ltda|me|eireli|epp|s\/?a)\.?$/i, '')
      if (M.chave !== 'designacoes' && pode('designacao_reprovados')) out.push(`Designações da ${curto}`)
      if (M.chave !== 'workflow' && pode('workflow-programas')) out.push(`Workflow da ${curto}`)
      out.push(`Tudo sobre a ${curto}`)
    } else if (c.pessoa && c.pessoa !== U.nome) {
      const p = c.pessoa.split(' ')[0]
      if (M.chave !== 'designacoes' && pode('designacao_reprovados')) out.push(`Designações ${/a$/.test(p) ? 'da' : 'do'} ${p}`)
      if (gestao) out.push(`O que está atrasado ${/a$/.test(p) ? 'da' : 'do'} ${p}`)
    }
    return out
  }

  /** Atalho principal: um registro só → abre ele; vários → abre o módulo. */
  function acaoDe(M: Ficha, sel: R[]): { rotulo: string; link: string } | null {
    const um = sel.length === 1 ? M.link?.(sel[0]) : null
    if (um) return { rotulo: `Abrir ${M.um}`, link: um }
    const p = caminhoModulo(M.sistema)
    return p ? { rotulo: `Abrir ${M.nome.replace(/ \(.*\)$/, '')}`, link: p } : null
  }

  /** Resultado vazio: diz qual filtro zerou e quantos havia antes dele (nunca um "nenhum" sem explicação). */
  function explicarVazio(trilha: [string, number][], M: Ficha): string {
    if (trilha[0][1] === 0) return `Não há ${M.varios} cadastradas no sistema${M.chave === 'designacoes' ? '' : ' que você possa ver'}.`.replace('cadastradas', M.fem ? 'cadastradas' : 'cadastrados')
    const i = trilha.findIndex(([, n]) => n === 0)
    if (i <= 0) return 'Nenhum registro com esses filtros.'
    const [nome] = trilha[i], antes = trilha[i - 1][1]
    const filtrosAntes = trilha.slice(1, i).map(([n]) => n).filter(Boolean)
    return `Nenhum registro depois do filtro “${nome}”. Antes dele havia ${plural(antes, M.um, M.varios)}${filtrosAntes.length ? ` (com: ${filtrosAntes.join(', ')})` : ''}.`
  }

  /* ----- consulta genérica: serve a qualquer módulo do catálogo ----- */
  function consultaModulo(mk: string, c: Ctx): Resposta {
    const M = MOD[mk], t = c.t
    if (M.desativado) return resp({ aviso: M.desativado, fonte: M.nome })
    if (!pode(M.sistema)) return negado(M.nome, M.sistema)
    let sel = M.dados().slice(); const filtros: string[] = []
    // trilha de filtros: quantos registros sobravam depois de cada um (explica um resultado vazio)
    const trilha: [string, number][] = [['', sel.length]]
    const passo = (nome: string) => trilha.push([nome, sel.length])
    // escopo próprio: colaborador/trainee pedindo registros de outra pessoa
    if (M.escopoProprio && !gestao && c.pessoa && c.pessoa !== U.nome) return negado(M.nome, M.sistema, M.msgEscopo)
    const empNoNome = !!c.empresa && norm(M.nome).split(' ').includes(normEmp(c.empresa)) // "revisões BSA": BSA é o nome do módulo
    if (empNoNome) { /* não filtra */ }
    else if (c.empresa && M.empresas) { const e = c.empresa; const g = tipoEmpresa(e) === 'contratante' && !(unidadeDe(e) && temPalavra(t, unidadeDe(e))) ? grupoDe(e) : ''; const f = sel.filter(r => M.empresas!(r).some(x => x && (mesmaEmpresa(x, e) || norm(x).includes(normEmp(e)) || (!!g && temPalavra(norm(x), g))))); sel = f; filtros.push(g && D.contratantes.filter(x => grupoDe(x.nome) === g).length > 1 ? g.toUpperCase() : e); passo(`empresa ${e}`) }
    else if (c.empresa && M.texto) { const e = normEmp(c.empresa); sel = sel.filter(r => norm(M.texto!(r)).includes(e)); filtros.push(c.empresa); passo(`empresa ${c.empresa}`) }
    if (c.pessoa) {
      if (c.pessoa === U.nome && M.pessoaMinha) { sel = sel.filter(r => M.pessoaMinha!(r, t)); const rot = /\b(designei|lancei)\b/.test(t) && mk === 'designacoes' ? 'designadas por você' : 'suas'; filtros.push(rot); passo(rot) }
      else if (M.pessoas) { const p = c.pessoa; sel = sel.filter(r => M.pessoas!(r).some(x => casaNome(x, p))); filtros.push(p); passo(`pessoa ${p}`) }
    }
    if (M.pre) { const antes = filtros.length; sel = M.pre(sel, t, filtros); if (filtros.length > antes) passo(filtros[filtros.length - 1]) }
    const RE_VENC = /vencid|atrasad|em atraso|passou do prazo|fora do prazo|expirad|urgente/
    // "observações de documento vencido": em módulo sem prazo, "vencido" é palavra do texto, não situação
    const mVenc = t.match(/vencid\w*|atrasad\w*|expirad\w*/)
    const vencNoTexto = !M.vencido && !!M.texto && !!mVenc && M.dados().some(r => norm(M.texto!(r)).includes(radical(mVenc[0])))
    const vencidos = RE_VENC.test(t) && !vencNoTexto
    const st1 = M.status.find(([, re]) => re.test(t))
    if (st1 && !(vencidos && /venc|atras/.test(st1[0]))) { sel = sel.filter(st1[2]); filtros.push(st1[0]); passo(st1[0]) }
    // palavras livres: "observações de holerite", "manuais de cadastro", "designações de PGR"
    if (M.texto) {
      const usados = new Set(norm(filtros.join(' ')).split(/[ /]/))
      const listaTermos = termos(t)
      if (vencNoTexto && mVenc && !listaTermos.includes(mVenc[0])) listaTermos.push(mVenc[0])
      // expressões com número ("a cada 2 anos", "8 horas"): o texto precisa ter a expressão inteira
      for (const ex of t.match(/\b\d+ (anos?|meses|mes|dias?|horas?|h)\b/g) ?? []) {
        if (norm(filtros.join(' ')).includes(ex)) continue
        const f = sel.filter(r => norm(M.texto!(r)).includes(ex))
        if (f.length && f.length < sel.length) { sel = f; filtros.push(`“${ex}”`) }
      }
      for (const w of listaTermos) {
        if (M.palavrasDoModulo?.test(w) || usados.has(w) || M.status.some(([, re]) => re.test(w)) || (RE_VENC.test(w) && !vencNoTexto) || (c.empresa && normEmp(c.empresa).includes(w)) || (c.pessoa && norm(c.pessoa).split(' ').includes(w))) continue
        const rad = SIGLAS.test(w) ? w : radical(w)
        const palavras = (r: R) => norm(M.texto!(r)).split(/[ /]/)
        let f = sel.filter(r => palavras(r).some(x => SIGLAS.test(w) ? x === w || x.startsWith(w) : x.startsWith(rad)))
        if (M.palavraExata) { const exatas = sel.filter(r => palavras(r).some(x => x === w || x === w + 's' || x + 's' === w)); if (exatas.length) f = exatas }
        // erro de digitação numa palavra do próprio registro ("caediras", "ileigvel"): tolera 1 troca (2 em palavra longa)
        if (!f.length && w.length >= 6 && !SIGLAS.test(w)) { const lim = w.length >= 8 ? 2 : 1; f = sel.filter(r => palavras(r).some(x => x[0] === w[0] && Math.abs(x.length - w.length) <= lim && distancia(w, x) <= lim)) }
        if (f.length && f.length < sel.length) { sel = f; filtros.push(`“${w}”`) }
      }
    }
    let p = c.periodo, modo: 'todos' | 'vencidos' | 'proximos' = 'todos', avisoV = ''
    // Pergunta de SITUAÇÃO ("ativas", "vencidas", "aguardando ciência" hoje/agora/esta semana/este mês) é sobre o estado
    // de hoje, não sobre a data em que o registro foi lançado. Só filtra pela data se a pessoa pedir isso
    // ("designadas em novembro", "lançadas hoje") ou se o período estiver todo no passado.
    let notaSituacao: string | null = null
    const pedeDataLancamento = /\b(designad|lancad|criad|registrad|cadastrad)[oa]s?\b(?! (pra|para) mim| a mim)|\bdata da designac/.test(t)
    const ehSituacao = vencidos || !!st1?.[3]
    if (M.situacaoAtual && ehSituacao && p && p.fim >= H && !pedeDataLancamento) {
      notaSituacao = `situação de hoje (${br(H)}) — “${p.rotulo}” não filtra a data da designação; para isso pergunte “designadas ${p.rotulo.replace(/\s*\(.*\)$/, '')}”`
      p = null
    }
    const unico = /\b(qual|quando)\b.*\bproxim[oa]\b|\bvencem? primeiro\b|^(o|a) proxim[oa]\b|\bproxim[oa] (lembrete|enquete|revisao|acao|prazo)\b/.test(t)
    // "sem prazo" / "sem controle de prazo" é uma situação, não pedido de prazos futuros
    const tProx = t.replace(/\bsem (controle de )?prazo\b|nao controla prazo/g, ' ')
    const querProx = /venc|proxim|a vencer|prazo|futur|agendad|programad|em breve|ate o fim/.test(tProx) && !vencidos && !(/\bfalta|pendente|em aberto/.test(tProx) && !/venc|proxim|prazo/.test(tProx))
    if (vencidos && !M.vencido) {
      return resp({ aviso: `${M.nome} não têm prazo de vencimento no sistema, então não dá para saber o que está atrasado.`, texto: `Posso listar ${M.varios} ${M.rotAbertos ?? ''}, por pessoa ou por contratante.`.replace(/\s+,/, ','), fonte: M.nome, chips: M.chips })
    }
    if (M.data || M.vencido) {
      if (!p && M.periodoPadrao && !querProx && !vencidos) { const pp = P(M.periodoPadrao); p = { ...pp, rotulo: `${pp.rotulo} (padrão, nenhum período informado)`, padrao: false } }
      if (vencidos && M.vencido) { modo = 'vencidos'; sel = sel.filter(r => M.vencido!(r) && (!p || dentro(M.data?.(r), p))); passo(M.rotVencido ? M.rotVencido[1] : 'vencidos') }
      // designação não tem prazo futuro: a data é a do lançamento, então período é sempre filtro simples por ela
      else if (M.data && M.aberto && !M.situacaoAtual && (querProx || (p && p.futuro && !M.periodoPadrao))) {
        if (p && !p.futuro && p.fim >= H && p.ini < H) p = { ...p, ini: H, rotulo: `${p.rotulo}, de hoje em diante` }
        if (!p) p = (c.empresa || unico) ? { ini: H, fim: '9999-12-31', rotulo: 'de hoje em diante', futuro: true } : janela(M.aviso || 30, `próximos ${M.aviso || 30} dias`)
        const venc = M.vencido ? sel.filter(r => M.vencido!(r)).length : 0
        sel = sel.filter(r => M.aberto!(r) && dentro(M.data!(r), p!)); modo = 'proximos'; passo(`período ${p.rotulo}`)
        if (venc && p.ini >= H && !M.semAviso) avisoV = `Atenção: ${plural(venc, M.um + ' já vencid' + (M.fem ? 'a' : 'o'), M.varios + ' já vencid' + (M.fem ? 'as' : 'os'))}.`
      } else if (p && M.data) { sel = sel.filter(r => dentro(M.data!(r), p!)); passo(`período ${p.rotulo} (${M.rotData})`) }
      else if (M.padraoAbertos && M.aberto && !st1) { sel = sel.filter(r => M.aberto!(r)); filtros.push(M.rotAbertos ?? 'em aberto'); passo(M.rotAbertos ?? 'em aberto') }
      if (M.data) {
        // pendências (abertas/vencidas/a vencer) da mais antiga para a mais nova; consultas por período, da mais nova
        const ordemAsc = modo !== 'todos' || (!!M.padraoAbertos && !p && (!st1 || !!M.aberto && sel.every(M.aberto)))
        sel.sort((a, b) => { const x = String(M.data!(a) ?? ''), y = String(M.data!(b) ?? ''); return ordemAsc ? x.localeCompare(y) : y.localeCompare(x) })
      }
    }
    if (unico && modo === 'proximos' && sel.length) sel = sel.slice(0, 1)
    const tp = topN(t, sel, M); if (tp) { sel = tp.sel; filtros.push(tp.rot) }
    const grp = agrupar(t, sel, M)
    const rotV = M.rotVencido ? M.rotVencido[1] : (M.fem ? 'vencidas' : 'vencidos')
    const tituloModo = modo === 'vencidos' ? ' ' + rotV : modo === 'proximos' ? (M.fem ? ' a vencer' : ' a vencer') : ''
    const d0 = sel.length && M.data ? M.data(sel[0]) : null
    const leadU = unico && modo === 'proximos' && sel.length && d0 ? `Próxim${M.fem ? 'a' : 'o'}: **${M.titulo(sel[0])}**, em ${br(d0)} (${quando(d0, H)}).` : null
    const fonteEscopo = M.escopoProprio && !gestao ? ' · só os seus registros' : mk === 'enquetes' && !gestao ? ' · só as enquetes para você' : mk === 'legislacoes' && !gestao ? ' · só as direcionadas a você' : mk === 'lembretes' ? ' · os que você pode ver' : ''
    return resp({
      aviso: avisoV || null,
      lead: leadU || leadExiste(t, sel.length, M.um, M.varios, M.fem) || (M.lead ? M.lead(sel, t) : null),
      titulo: `${capitalizar(M.varios)}${tituloModo}${filtros.length ? ' · ' + filtros.join(' · ') : ''}${grp ? ' · por ' + grp.nome : ''}`,
      barras: grp ? grp.barras : null, limite: grp ? 4 : 8,
      valor: plural(sel.length, M.um, M.varios),
      texto: sel.length ? null : explicarVazio(trilha, M),
      linhas: sel.map(r => {
        const d = M.data ? M.data(r) : null
        const det = (d && modo !== 'todos' ? `${quando(d, H)} · ` : '') + M.detalhe(r) + (sel.length <= 3 ? escrito(r) : '')
        return { titulo: M.titulo(r), direita: d ? br(d) : null, detalhe: det, atrasado: !!(M.vencido && M.vencido(r)), link: M.link?.(r) ?? null }
      }),
      acao: acaoDe(M, sel),
      periodo: notaSituacao ?? (p ? rotuloP(p) : null),
      fonte: `${M.nome}${M.data ? `, por ${M.rotData}` : ''}${fonteEscopo}`,
      chips: (avisoV ? [`${capitalizar(M.varios)} ${rotV}`] : []).concat(chipsRelacionados(M, c), M.chips || []).filter((x, i, a) => a.indexOf(x) === i).slice(0, 4),
    })
  }

  /* ----- utilidades das consultas especiais ----- */
  const sobrepoe = (ini: string, fim: string, p: Periodo) => ini <= p.fim && fim >= p.ini
  const fimDeSemana = (dia: string) => { const d = parse(dia).getDay(); return d === 0 || d === 6 }
  const pessoasAtivas = () => D.pessoas.filter(p => p.ativo !== false)
  const deFerias = (nome: string, dia: string) => D.ferias.find(f => casaNome(f.pessoa, nome) && f.inicio <= dia && f.fim >= dia)
  const emHomeOffice = (nome: string, dia: string) => D.homeOffice.some(h => casaNome(h.nome, nome) && h.data === dia)
  const proximoAniversario = (dia: number, mes: number) => { const a = (y: number) => ymd(new Date(y, mes - 1, dia)); let d = a(hoje.getFullYear()); if (d < H) d = a(hoje.getFullYear() + 1); return d }
  const CHIPS_INICIO = ['O que tenho pra hoje?', 'Designações vencidas', 'Designações pra mim', 'O que falta eu dar ciência?']

  const E_: Record<string, (c: Ctx) => Resposta> = {
    saudacao: () => resp({ texto: `Olá, ${nomeCurto(U.nome)}! Posso consultar o GT3 Sistema no que o seu perfil enxerga: designações de reprovados, prioridades, lembretes, legislações, enquetes, PDI, observações, manuais, e-mails padrão, contratantes${pode('homeoffice') ? ', home office' : ''}${pode('ferias') ? ', férias' : ''}${pode('aniversarios') ? ', aniversários' : ''}${pode('ramais') ? ', ramais' : ''}${pode('revisao') ? ', revisões BSA' : ''}${pode('revisoes-trainee') ? ', revisões de trainee' : ''}.`, chips: CHIPS_INICIO }),
    agradece: () => resp({ texto: 'Por nada! Se precisar de outra coisa, é só perguntar.', chips: ['O que tenho pra hoje?', 'Resumo do dia'] }),
    ajuda: () => resp({
      titulo: 'O que eu sei responder', texto: 'Entendo o português do dia a dia, inclusive abreviações (vc, qtas, hj, desig, obs) e erros de digitação, e combino período, contratante, pessoa e status. Respeito o que o seu perfil pode ver. Exemplos:',
      linhas: [
        { titulo: 'Designações', detalhe: 'Quais designações estão vencidas? · Quantas designações ativas? · Designações pra mim · Designações aguardando ciência · Designações por responsável' },
        { titulo: 'Meu dia', detalhe: 'O que tenho pra hoje? · O que está atrasado? · O que falta eu dar ciência? · Meus lembretes · Meu PDI' },
        { titulo: 'Consulta', detalhe: 'Observações de PGR · Retorno de NR 35 · Manual do GT0120 · E-mails padrão de cobrança · Legislações sem ciência · Enquetes que não respondi' },
        { titulo: 'Contratantes', detalhe: 'Tudo sobre a Marcopolo · Telefone da Volare · Prioridades da BSA · Quantos contratantes temos?' },
        ...(pode('homeoffice') || pode('ferias') || pode('ramais') || pode('aniversarios') ? [{ titulo: 'Equipe', detalhe: [pode('homeoffice') ? 'Quem está de home office hoje?' : '', pode('ferias') ? 'Quem está de férias?' : '', pode('aniversarios') ? 'Aniversariantes do mês' : '', pode('ramais') ? 'Ramal da recepção' : ''].filter(Boolean).join(' · ') }] : []),
        ...(gestao ? [{ titulo: 'Gestão', detalhe: 'Quem está mais atrasado? · Próximas conversas de PDI · Revisões BSA pendentes · Sugestões não lidas · Compare novembro com outubro' }] : []),
        { titulo: 'Formas de perguntar', detalhe: '“tem algum…?” · por pessoa / por contratante / por mês / por documento · e as resolvidas? (continua a anterior) · quais foram?' },
      ], limite: 12, chips: ['O que tenho pra hoje?', 'Designações vencidas', 'Resumo do dia'],
    }),
    // Café: escala semanal (seg–sex), turnos manhã e tarde — mesma planilha da tela do Café
    cafe: c => {
      if (!pode('cafe')) return negado('Café', 'cafe')
      const acao = { rotulo: 'Abrir Café', link: '/cafe' }
      const turno: 'manha' | 'tarde' | null = /\bmanha\b/.test(c.t) && !/\btarde\b/.test(c.t) ? 'manha' : /\btarde\b/.test(c.t) && !/\bmanha\b/.test(c.t) ? 'tarde' : null
      const nomesCafe = [...new Set(D.cafe.flatMap(w => [w.manha, w.tarde]).filter(Boolean))]
      const ehDe = (escala: string, nome: string) => !!escala && !!nome && (mesmaPessoa(escala, nome) || mesmaPessoa(nome, escala) || casaNome(escala, nome))
      const citado = acharNomeLivre(c.t, nomesCafe) || (c.pessoa && c.pessoa !== U.nome ? c.pessoa : null)
      const minha = c.pessoa === U.nome || /\b(minha vez|meu turno|eu (faco|fico|vou fazer)|quando (eu )?(faco|fico)|tenho (que|de) fazer)\b/.test(c.t)
      const alvo = citado ?? (minha ? U.nome : null)
      const turnoTxt = (k: 'manha' | 'tarde') => k === 'manha' ? 'manhã' : 'tarde'
      const descr = (w: Dados['cafe'][0]) => (['manha', 'tarde'] as const).filter(k => !turno || k === turno)
        .map(k => { const n = w[k], a = k === 'manha' ? w.ausenciaManha : w.ausenciaTarde; return `${turnoTxt(k)}: ${n || '(vazio)'}${a ? ` — está de ${a}!` : ''}` }).join(' · ')
      const linha = (w: Dados['cafe'][0]): Linha => ({ titulo: `Semana de ${brCurto(w.semana)} a ${brCurto(w.sexta)}`, detalhe: descr(w), atrasado: !!((turno !== 'tarde' && w.ausenciaManha) || (turno !== 'manha' && w.ausenciaTarde)), link: '/cafe' })
      if (alvo) {
        const p = c.periodo ?? { ini: H, fim: '9999-12-31', rotulo: 'de hoje em diante', futuro: true, padrao: true }
        const sel = D.cafe.filter(w => w.sexta >= p.ini && w.semana <= p.fim && ((turno !== 'tarde' && ehDe(w.manha, alvo)) || (turno !== 'manha' && ehDe(w.tarde, alvo))))
        const eu = alvo === U.nome
        const w0 = sel[0]
        const t0 = w0 ? (['manha', 'tarde'] as const).filter(k => (!turno || k === turno) && ehDe(w0[k], alvo)).map(turnoTxt).join(' e ') : ''
        return resp({
          lead: w0 ? `${eu ? 'Sua próxima vez' : `Próxima vez de **${nomeCurto(alvo)}**`} no café: semana de **${brCurto(w0.semana)} a ${brCurto(w0.sexta)}**, turno da **${t0}**${w0.semana <= H && w0.sexta >= H ? ' (é esta semana)' : ''}.` : `${eu ? 'Você não está' : `${nomeCurto(alvo)} não está`} na escala do café ${p.rotulo}.`,
          titulo: `Café · ${eu ? 'suas semanas' : nomeCurto(alvo)}`, valor: plural(sel.length, 'semana', 'semanas'), linhas: sel.map(linha), limite: 8, ref: alvo,
          periodo: rotuloP(p), fonte: 'Café (escala semanal, manhã e tarde)', acao,
        })
      }
      // sem pessoa: a escala do período (padrão: esta semana; no fim de semana, a próxima)
      const dow = hoje.getDay()
      const p = c.periodo ?? (dow === 0 || dow === 6 ? { ...P('semana que vem'), padrao: true } : P('esta semana'))
      const dia = p.ini === p.fim ? p.ini : null
      if (dia && [0, 6].includes(parse(dia).getDay())) return resp({ texto: `${br(dia)} é fim de semana: não há café na escala.`, periodo: rotuloP(p), fonte: 'Café', acao })
      const sel = D.cafe.filter(w => w.sexta >= p.ini && w.semana <= p.fim)
      const w0 = sel.length === 1 ? sel[0] : null
      const vazio = (w: Dados['cafe'][0]) => (turno ? !w[turno] : !w.manha && !w.tarde)
      const ausente = sel.flatMap(w => [turno !== 'tarde' && w.ausenciaManha ? `${w.manha} (${w.ausenciaManha}, manhã de ${brCurto(w.semana)})` : null, turno !== 'manha' && w.ausenciaTarde ? `${w.tarde} (${w.ausenciaTarde}, tarde de ${brCurto(w.semana)})` : null]).filter(Boolean)
      return resp({
        lead: !sel.length ? null : w0 ? (vazio(w0) ? null : `Café ${dia ? `em ${br(dia)}` : `da semana de ${brCurto(w0.semana)} a ${brCurto(w0.sexta)}`}: ${(['manha', 'tarde'] as const).filter(k => !turno || k === turno).map(k => `${turnoTxt(k)} **${w0[k] || '(vazio)'}**`).join(', ')}.`) : null,
        aviso: ausente.length ? `Atenção: na escala, mas fora do escritório — ${ausente.join('; ')}.` : null,
        titulo: 'Escala do café', valor: plural(sel.length, 'semana', 'semanas'), linhas: sel.map(linha), limite: 8,
        texto: !sel.length ? `A escala do café ${p.rotulo} ainda não foi montada.` : w0 && vazio(w0) ? `A escala dessa semana ainda não foi preenchida${turno ? ` para a ${turnoTxt(turno)}` : ''}.` : null,
        periodo: rotuloP(p), fonte: 'Café (escala semanal, manhã e tarde)', acao,
      })
    },
    // Privacidade do PDI: o assistente nunca lê nem mostra testes comportamentais, notas, avaliações ou anotações.
    pdi_privado: () => resp({ negado: true, aviso: 'Testes comportamentais (Eneagrama, DISC, MBTI, animais), notas, avaliações e anotações do PDI não aparecem no assistente.', texto: 'Para ver esses dados, abra o PDI (o acesso segue as regras do módulo).', acao: pode('pdi') ? { rotulo: 'Abrir PDI', link: '/pdi' } : null }),
    frase: () => D.frase ? resp({ titulo: 'Frase do dia', texto: `“${D.frase.texto}”${D.frase.autor ? ` — ${D.frase.autor}` : ''}`, fonte: 'Frases Diárias' }) : resp({ texto: 'A frase de hoje ainda não foi sorteada. Ela aparece no Dashboard assim que alguém abre o sistema.', fonte: 'Frases Diárias' }),

    presenca: c => {
      if (!pode('homeoffice') && !pode('ferias')) return negado('Home Office', 'homeoffice')
      const p = c.periodo || P('hoje'); const dia = p.ini
      if (fimDeSemana(dia)) return resp({ texto: `${br(dia)} é fim de semana: não há expediente.`, periodo: rotuloP(p), fonte: 'Home Office e Calendário de Férias' })
      const linhas: Linha[] = []
      const ho: string[] = [], fer: string[] = [], esc: string[] = []
      pessoasAtivas().forEach(x => { const f = pode('ferias') && deFerias(x.nome, dia); if (f) fer.push(`${x.nome}${f.tipo === 'folga' ? ' (folga)' : ''}`); else if (pode('homeoffice') && emHomeOffice(x.nome, dia)) ho.push(x.nome); else esc.push(x.nome) })
      if (c.pessoa) {
        const nome = c.pessoa; const f = pode('ferias') && deFerias(nome, dia)
        const st = f ? `de ${f.tipo === 'folga' ? 'folga' : 'férias'} (até ${br(f.fim)})` : pode('homeoffice') && emHomeOffice(nome, dia) ? 'de home office' : pode('ferias') ? 'no escritório (sem registro de home office ou férias)' : 'sem registro de home office'
        return resp({ lead: `${nomeCurto(nome)} está **${st}** em ${br(dia)}.`, periodo: rotuloP(p), fonte: 'Home Office e Calendário de Férias' })
      }
      const ausentes = /ausente|folga|fora|falta/.test(c.t)
      if (ho.length && pode('homeoffice')) linhas.push({ titulo: 'Home office', direita: num(ho.length), detalhe: ho.join(', ') })
      if (fer.length) linhas.push({ titulo: 'Férias / folga', direita: num(fer.length), detalhe: fer.join(', ') })
      if (!ausentes) linhas.push({ titulo: pode('ferias') ? 'No escritório' : 'Sem home office', direita: num(esc.length), detalhe: esc.join(', ') || '—' })
      const lead = ausentes ? (ho.length + fer.length ? `**Sim.** ${plural(ho.length + fer.length, 'pessoa fora', 'pessoas fora')} do escritório.` : '**Não.** Ninguém de home office ou férias.') : null
      return resp({ lead, titulo: `Presença em ${br(dia)}`, linhas, limite: 6, periodo: rotuloP(p), fonte: pode('ferias') ? 'Home Office e Calendário de Férias (quem não tem registro conta como presencial)' : 'Home Office', acao: pode('homeoffice') ? { rotulo: 'Abrir Home Office', link: '/home-office' } : null })
    },
    ferias: c => {
      if (!pode('ferias')) return negado('Calendário de Férias', 'ferias')
      const futuro = /proxim|quando|vai sair|vao sair|sai de|saem de|volta|retorna/.test(c.t)
      let p = c.periodo
      if (!p) p = futuro || c.pessoa ? { ini: H, fim: '9999-12-31', rotulo: 'de hoje em diante', futuro: true, padrao: true } : { ...P('hoje') }
      const folga = /folga/.test(c.t)
      let sel = D.ferias.filter(f => sobrepoe(f.inicio, f.fim, p!) && (!folga || f.tipo === 'folga'))
      if (c.pessoa) sel = sel.filter(f => casaNome(f.pessoa, c.pessoa!))
      sel.sort((a, b) => a.inicio.localeCompare(b.inicio))
      const linhas = sel.map(f => {
        const dur = diasEntre(f.inicio, f.fim) + 1
        const st = f.inicio <= H && f.fim >= H ? `de ${f.tipo === 'folga' ? 'folga' : 'férias'} agora, volta em ${brCurto(ymd(addD(parse(f.fim), 1)))}` : f.inicio > H ? `começa ${quando(f.inicio, H)}` : 'já terminou'
        return { titulo: f.pessoa, direita: `${brCurto(f.inicio)} a ${brCurto(f.fim)}`, detalhe: `${plural(dur, 'dia', 'dias')} · ${f.tipo === 'folga' ? 'folga' : 'férias'} · ${st}` }
      })
      const lead = c.pessoa && /volta|retorna/.test(c.t) && sel[0] ? `${nomeCurto(c.pessoa)} volta em **${br(ymd(addD(parse(sel[0].fim), 1)))}**.` : leadExiste(c.t, sel.length, 'período de férias', 'períodos de férias', false)
      return resp({ lead, titulo: `Férias${folga ? ' e folgas' : ''}${c.pessoa ? ' · ' + c.pessoa : ''}`, valor: plural(sel.length, 'período', 'períodos'), linhas, texto: sel.length ? null : 'Ninguém de férias nesse período.', periodo: rotuloP(p), fonte: 'Calendário de Férias (períodos que se sobrepõem ao período pedido)', acao: { rotulo: 'Abrir Calendário de Férias', link: '/calendario-ferias' } })
    },
    aniversarios: c => {
      if (!pode('aniversarios')) return negado('Aniversários', 'aniversarios')
      const acaoAniv = { rotulo: 'Abrir Aniversários', link: '/aniversarios' }
      // pessoas que batem com o nome digitado; com nome repetido ("Marcio"), vale a do aniversário mais próximo
      const candidatosDe = (txt: string) => {
        const nomeT = acharNomeLivre(txt, D.aniversarios.map(a => a.nome)); if (!nomeT) return []
        const primeiro = norm(nomeT).split(' ')[0]; const digitouSobrenome = norm(txt).includes(norm(nomeT).split(' ').slice(0, 2).join(' ')) && norm(nomeT).split(' ').length > 1
        return D.aniversarios.filter(a => digitouSobrenome ? a.nome === nomeT : norm(a.nome).split(' ')[0] === primeiro)
          .sort((x, y) => proximoAniversario(x.dia, x.mes).localeCompare(proximoAniversario(y.dia, y.mes)))
      }
      // "e depois do Marcio?" / "quem faz aniversário depois da Júlia?": o aniversário SEGUINTE ao dessa pessoa
      // (na continuação a frase anterior vem junto: vale o ÚLTIMO "depois do/da …")
      const mDepois = [...c.t.matchAll(/\b(?:depois|apos|seguinte ao|seguinte a|em seguida a)\s+(?:(?:do|da|de|dos|das|o|a)\s+)?/g)].pop()
      if (mDepois) {
        const resto = c.t.slice((mDepois.index ?? 0) + mDepois[0].length)
        // "e depois dela/dele?": a pessoa da resposta anterior
        const cands = /^(dele|dela|desse|dessa|deste|desta|ele|ela)\b/.test(resto) && c.pessoa
          ? D.aniversarios.filter(a => a.nome === c.pessoa).concat(c.pessoa && !D.aniversarios.some(a => a.nome === c.pessoa) ? candidatosDe(c.pessoa) : [])
          : candidatosDe(resto)
        if (cands.length) {
          const ref = cands[0]; const dRef = proximoAniversario(ref.dia, ref.mes)
          const seguinte = (a: { dia: number; mes: number }) => { const y = +dRef.slice(0, 4); let d = ymd(new Date(y, a.mes - 1, a.dia)); if (d <= dRef) d = ymd(new Date(y + 1, a.mes - 1, a.dia)); return d }
          const lista = D.aniversarios.filter(a => a !== ref).map(a => ({ a, d: seguinte(a) })).sort((x, y) => x.d.localeCompare(y.d) || x.a.nome.localeCompare(y.a.nome, 'pt-BR'))
          const d0 = lista[0]?.d; const prox = lista.filter(x => x.d === d0)
          const outros = cands.slice(1).map(x => `${x.nome} (${String(x.dia).padStart(2, '0')}/${String(x.mes).padStart(2, '0')})`)
          return resp({
            lead: prox.length ? `Depois de **${ref.nome}** (${brCurto(dRef)}), o próximo aniversário é de ${prox.map(x => `**${x.a.nome}**`).join(' e ')}, em ${brCurto(d0!)} (${quando(d0!, H)}).` : 'Não há outro aniversário cadastrado.',
            aviso: outros.length ? `Considerei ${ref.nome}, o aniversário mais próximo com esse nome. Também há: ${outros.join(', ')}.` : null,
            ref: prox[0]?.a.nome ?? null, titulo: 'Aniversários seguintes', linhas: lista.slice(0, 5).map(x => ({ titulo: x.a.nome, direita: brCurto(x.d), detalhe: quando(x.d, H) })), limite: 5,
            fonte: 'Aniversários (usuários e pessoas sem login)', acao: acaoAniv,
          })
        }
      }
      const cands = candidatosDe(c.t)
      const nome = cands[0]?.nome || (c.pessoa && c.pessoa !== U.nome ? c.pessoa : null)
      if (nome) {
        const a = D.aniversarios.find(x => x.nome === nome) || D.aniversarios.find(x => casaNome(x.nome, nome))
        if (!a) return resp({ texto: `Não encontrei o aniversário de ${nome} no módulo Aniversários.`, fonte: 'Aniversários' })
        if (cands.length > 1) {
          // nome repetido: mostra todos, do mais próximo para o mais distante
          return resp({ lead: `Há ${cands.length} pessoas com esse nome: ${cands.map(x => `**${x.nome}** em ${String(x.dia).padStart(2, '0')}/${String(x.mes).padStart(2, '0')} (${quando(proximoAniversario(x.dia, x.mes), H)})`).join(' · ')}.`, fonte: 'Aniversários (usuários e pessoas sem login)', acao: acaoAniv })
        }
        const esteAno = ymd(new Date(hoje.getFullYear(), a.mes - 1, a.dia)); const ant = diasEntre(esteAno, H)
        const lead = esteAno === H ? `Hoje (${brCurto(H)}) é aniversário de **${a.nome}**! 🎉` : ant > 0 && ant <= 30 ? `O aniversário de **${a.nome}** foi em ${brCurto(esteAno)} (foi há ${ant} dias).` : `O aniversário de **${a.nome}** é em ${brCurto(proximoAniversario(a.dia, a.mes))} (${quando(proximoAniversario(a.dia, a.mes), H)}).`
        return resp({ lead, ref: a.nome, fonte: 'Aniversários (usuários e pessoas sem login)', acao: { rotulo: 'Abrir Aniversários', link: '/aniversarios' } })
      }
      // "qual o próximo aniversário (deste mês)?": a partir de hoje; sem período, olha os próximos 12 meses
      const proximo = /\bproxim[oa]s?\b|\bvem\b|\bfalta(m)?\b|\bainda\b/.test(c.t)
      let p: Periodo = c.periodo || (proximo ? { ini: H, fim: ymd(addD(hoje, 365)), rotulo: 'de hoje em diante', futuro: true, padrao: true } : { ...P('este mes') })
      if (proximo && p.ini < H && p.fim >= H) p = { ...p, ini: H, rotulo: `${p.rotulo}, de hoje em diante` }
      const anos: number[] = []; for (let y = +p.ini.slice(0, 4); y <= +p.fim.slice(0, 4) && anos.length < 3; y++) anos.push(y)
      let sel = D.aniversarios.flatMap(a => anos.map(y => ({ a, d: ymd(new Date(y, a.mes - 1, a.dia)) }))).filter(x => dentro(x.d, p)).sort((x, y) => x.d.localeCompare(y.d) || x.a.nome.localeCompare(y.a.nome, 'pt-BR'))
      const hj = sel.filter(x => x.d === H)
      const unicoAniv = proximo && /\b(qual|quem|quando)\b.*\bproxim[oa]\b|^(o |a )?proxim[oa] aniversari/.test(c.t) && !/\bproxim[oa]s\b/.test(c.t)
      if (unicoAniv && sel.length) { const d0 = sel[0].d; sel = sel.filter(x => x.d === d0) }
      const leadProx = unicoAniv && sel.length ? `Próximo aniversário: ${sel.map(x => `**${x.a.nome}**`).join(' e ')}, em ${brCurto(sel[0].d)} (${quando(sel[0].d, H)}).` : null
      return resp({ ref: unicoAniv && sel.length === 1 ? sel[0].a.nome : null,
        lead: leadProx || (hj.length ? `Hoje é aniversário de ${hj.map(x => `**${x.a.nome}**`).join(' e ')}! 🎉` : leadExiste(c.t, sel.length, 'aniversariante', 'aniversariantes', false)),
        titulo: 'Aniversariantes', valor: plural(sel.length, 'aniversariante', 'aniversariantes'),
        linhas: sel.map(x => ({ titulo: x.a.nome, direita: brCurto(x.d), detalhe: quando(x.d, H) })), limite: 12,
        texto: sel.length ? null : D.aniversarios.length ? `Nenhum aniversário em ${p.rotulo}. Há ${plural(D.aniversarios.length, 'aniversário cadastrado', 'aniversários cadastrados')} no módulo.` : 'Nenhum aniversário cadastrado no módulo Aniversários.',
        periodo: rotuloP(p), fonte: 'Aniversários (usuários e pessoas sem login)', acao: { rotulo: 'Abrir Aniversários', link: '/aniversarios' },
      })
    },
    ramal: c => {
      if (!pode('ramais')) return negado('Ramais', 'ramais')
      const nome = acharNomeLivre(c.t, D.ramais.map(r => r.nome)) || (c.pessoa && c.pessoa !== U.nome ? c.pessoa : null)
      if (nome) {
        const sel = D.ramais.filter(r => r.nome === nome || casaNome(r.nome, nome))
        if (sel.length) return resp({ lead: sel.map(r => `Ramal de **${r.nome}**: **${r.numero}**${r.setor ? ` (${r.setor})` : ''}`).join(' · '), fonte: 'Ramais' })
      }
      const setores = [...new Set(D.ramais.map(r => r.setor).filter(Boolean))]
      // setor pelo nome, tolerando erro de digitação ("financerio", "diertoria", "técncio")
      const palavrasT = c.t.split(' ')
      const setor = setores.find(s => new RegExp(`\\b${escRe(radical(norm(s)))}`).test(c.t))
        ?? setores.find(s => { const n = norm(s); return n.length >= 5 && !n.includes(' ') && palavrasT.some(w => w[0] === n[0] && Math.abs(w.length - n.length) <= 2 && distancia(w, n) <= (n.length >= 8 ? 2 : 1)) })
      const sel = setor ? D.ramais.filter(r => r.setor === setor) : D.ramais
      if (!setor && nome === null && termos(c.t).length && !/todos|lista|ramais\b/.test(c.t)) return resp({ texto: 'Não encontrei esse nome ou setor nos ramais.', linhas: D.ramais.map(r => ({ titulo: r.nome, direita: r.numero, detalhe: r.setor })), limite: 10, fonte: 'Ramais' })
      return resp({ titulo: `Ramais${setor ? ' · ' + setor : ''}`, valor: plural(sel.length, 'ramal', 'ramais'), linhas: sel.map(r => ({ titulo: r.nome, direita: r.numero, detalhe: r.setor })), limite: 20, fonte: 'Ramais', acao: { rotulo: 'Abrir Ramais', link: '/ramais' } })
    },
    ciencia: c => {
      const quem = c.pessoa && c.pessoa !== U.nome ? c.pessoa : null
      if (quem) return resp({ texto: 'A ciência é pessoal: só consigo mostrar o que falta para você.', fonte: 'Legislações, Designações e Enquetes' })
      const so = /legisla|lei\b/.test(c.t) ? 'leg' : /reprovad|designa/.test(c.t) ? 'des' : /enquete/.test(c.t) ? 'enq' : null
      const linhas: Linha[] = []; const partes: string[] = []
      if ((!so || so === 'leg') && pode('legislacoes')) { const l = D.legislacoes.filter(x => x.paraMim && !x.lida); partes.push(plural(l.length, 'legislação sem ciência', 'legislações sem ciência')); l.forEach(x => linhas.push({ titulo: x.titulo, direita: br(x.data), detalhe: `Legislação · ${x.categoria}`, link: '/legislacoes' })) }
      if ((!so || so === 'des') && pode('designacao_reprovados')) { const d = D.designacoes.filter(x => x.responsaveis.includes(U.id) && x.tratativa === 'aguardando' && !x.cienciaPor.includes(U.id)); partes.push(plural(d.length, 'designação aguardando sua ciência', 'designações aguardando sua ciência')); d.forEach(x => linhas.push({ titulo: MOD.designacoes.titulo(x), direita: br(x.data), detalhe: `Designação · Dia ${desigDia(x)}`, atrasado: desigVencida(x), link: MOD.designacoes.link!(x) })) }
      if ((!so || so === 'enq') && pode('enquetes')) { const e = D.enquetes.filter(x => x.paraMim && x.status === 'active' && !x.jaVotei); partes.push(plural(e.length, 'enquete para responder', 'enquetes para responder')); e.forEach(x => linhas.push({ titulo: x.titulo, direita: x.encerramento ? br(x.encerramento) : null, detalhe: 'Enquete', link: MOD.enquetes.link!(x) })) }
      return resp({ lead: linhas.length ? `Falta: ${partes.join(', ')}.` : '**Nada pendente.** Você está em dia com ciências e enquetes.', titulo: 'Pendências de ciência', linhas, limite: 10, fonte: 'Legislações, Designação de Reprovados e Enquetes · só as suas' })
    },
    pdi_conversas: c => {
      if (!pode('pdi')) return negado('PDI', 'pdi')
      const outra = c.pessoa && c.pessoa !== U.nome ? c.pessoa : null
      if (!gestao && outra) return negado('PDI', 'pdi', 'O PDI de outras pessoas só aparece para a gestão e para a própria pessoa.')
      let pdis = D.pdis.filter(p => gestao ? true : pdiMeu(p.id))
      if (outra) pdis = pdis.filter(p => pdiDaPessoa(p.id, outra))
      else if (!gestao || /\bmeu\b|\bminha\b/.test(c.t)) pdis = pdis.filter(p => pdiMeu(p.id))
      if (!pdis.length) return resp({ texto: outra ? `Não encontrei PDI de ${outra}.` : 'Não encontrei um PDI vinculado ao seu usuário.', fonte: 'PDI' })
      const agoraIso = H
      const sem90 = /90 dias|sem conversa|atrasad|vencid/.test(c.t)
      let linhas = pdis.map(p => {
        const cs = D.pdiCiclos.filter(x => x.pdiId === p.id && x.dataConversa).map(x => x.dataConversa!.slice(0, 10)).sort()
        const prox = cs.find(d => d >= agoraIso) ?? null; const ult = [...cs].reverse().find(d => d < agoraIso) ?? null
        const acoes = D.pdiAcoes.filter(a => a.pdiId === p.id); const abertas = acoes.filter(a => norm(a.status) !== 'concluido'); const atras = abertas.filter(a => a.termino && a.termino < H)
        const semConversa = !prox && (!ult || diasEntre(ult, H) > 90)
        return { p, prox, ult, semConversa, l: { titulo: p.nome, direita: prox ? br(prox) : '—', detalhe: [prox ? `próxima conversa ${quando(prox, H)}` : 'sem próxima conversa marcada', ult ? `última em ${br(ult)}` : null, `${plural(abertas.length, 'ação aberta', 'ações abertas')}${atras.length ? ` (${atras.length} atrasada${atras.length > 1 ? 's' : ''})` : ''}`].filter(Boolean).join(' · '), atrasado: semConversa || atras.length > 0, link: gestao ? `/pdi/${enc(p.id)}` : '/pdi' } }
      })
      if (sem90) linhas = linhas.filter(x => x.semConversa)
      linhas.sort((a, b) => (a.prox ?? '9999').localeCompare(b.prox ?? '9999'))
      const um = linhas.length === 1 ? linhas[0] : null
      return resp({
        lead: um ? (um.prox ? `Próxima conversa de PDI${outra || gestao ? ` de **${um.p.nome}**` : ''}: **${br(um.prox)}** (${quando(um.prox, H)}).` : 'Não há próxima conversa de PDI marcada.') : null,
        titulo: `Conversas de PDI${sem90 ? ' · sem conversa há mais de 90 dias' : ''}`, valor: plural(linhas.length, 'PDI', 'PDIs'),
        acao: um && um.l.link ? { rotulo: 'Abrir PDI', link: um.l.link } : { rotulo: 'Abrir PDI', link: '/pdi' }, linhas: linhas.map(x => x.l), limite: 10, fonte: `PDI (datas de conversa e status das ações; notas e avaliações não aparecem)${gestao ? '' : ' · só o seu'}`,
      })
    },
    atrasados: c => {
      const outra = c.pessoa && c.pessoa !== U.nome ? c.pessoa : null
      if (outra && !gestao) {
        // designações de outra pessoa a tela mostra a todos; PDI não
        const nome = outra
        const d = pode('designacao_reprovados') ? D.designacoes.filter(x => desigVencida(x) && x.responsaveis.some(id => casaNome(nomeDe(id), nome))) : []
        return resp({ titulo: `Designações vencidas · ${nome}`, valor: plural(d.length, 'designação', 'designações'), linhas: d.map(x => ({ titulo: MOD.designacoes.titulo(x), direita: br(x.data), detalhe: MOD.designacoes.detalhe(x), atrasado: true })), texto: 'Pendências pessoais (PDI e lembretes) de outras pessoas só aparecem para a gestão.', fonte: 'Designação de Reprovados (dia 3 ou mais)' })
      }
      const doUsuario = (nome: string, id: string | null) => {
        const itens: (Linha & { mod: string; quem: string[] })[] = []
        if (pode('designacao_reprovados')) D.designacoes.filter(x => desigVencida(x) && (id ? x.responsaveis.includes(id) : true)).forEach(x => itens.push({ mod: 'Designação', quem: nomesResp(x), titulo: MOD.designacoes.titulo(x), direita: br(x.data), detalhe: `Designação · Dia ${desigDia(x)} · ${desigTratLabel(x)} · resp.: ${nomesResp(x).join(', ')}`, atrasado: true, link: MOD.designacoes.link!(x) }))
        if (pode('pdi')) D.pdiAcoes.filter(a => MOD.pdi.vencido!(a) && (id ? (id === U.id ? pdiMeu(a.pdiId) : pdiDaPessoa(a.pdiId, nome)) : gestao || pdiMeu(a.pdiId))).forEach(a => itens.push({ mod: 'PDI', quem: [pdiNome.get(a.pdiId) ?? ''], titulo: a.competencia || 'Ação de PDI', direita: a.termino ? br(a.termino) : null, detalhe: `Ação de PDI · ${pdiNome.get(a.pdiId)} · ${a.status}`, atrasado: true, link: MOD.pdi.link!(a) }))
        if (pode('lembretes') && (!id || id === U.id)) D.lembretes.filter(r => lembreteMeu(r) && lembVencido(r)).forEach(r => itens.push({ mod: 'Lembrete', quem: [nomeDe(r.criadoPor)], titulo: r.titulo, direita: lembVig(r)?.data ? br(lembVig(r)!.data) : null, detalhe: 'Lembrete vencido (sem OK)', atrasado: true, link: MOD.lembretes.link!(r) }))
        return itens
      }
      const porPessoa = gestao && /por pessoa|quem (esta|tem|ta) mais atrasad|mais atrasad|cada pessoa/.test(c.t)
      const alvo = outra ? D.pessoas.find(x => x.nome === outra) ?? null : null
      const itens = doUsuario(outra ?? U.nome, outra ? alvo?.id ?? '__' : (gestao && !/\b(meu|minha|meus|minhas|eu|tenho|pra mim)\b/.test(c.t) ? null : U.id))
      const legs = pode('legislacoes') && !outra ? D.legislacoes.filter(l => l.paraMim && !l.lida).length : 0
      if (porPessoa) {
        const acc: Record<string, number> = {}
        itens.filter(i => i.mod !== 'Lembrete').forEach(i => i.quem.forEach(q => { if (q && q !== '—') acc[q] = (acc[q] || 0) + 1 }))
        const barras = Object.entries(acc).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ rotulo: k, valor: v, texto: num(v) }))
        return resp({ lead: barras[0] ? `Mais atrasos: **${barras[0].rotulo}** (${plural(barras[0].valor, 'item', 'itens')}).` : '**Ninguém com atraso.**', titulo: 'Atrasados por pessoa', barras, fonte: 'Designações (dia 3 ou mais) e ações de PDI vencidas' })
      }
      const cont: Record<string, number> = {}; itens.forEach(i => { cont[i.mod] = (cont[i.mod] || 0) + 1 })
      return resp({
        lead: RE_EXISTE.test(c.t) ? (itens.length ? `**Sim.** ${plural(itens.length, 'item atrasado', 'itens atrasados')}.` : '**Não.** Nada atrasado.') : null,
        aviso: legs ? `Você também tem ${plural(legs, 'legislação sem ciência', 'legislações sem ciência')}.` : null,
        titulo: `Atrasados${outra ? ' · ' + outra : itens.length && !gestao ? ' · seus' : ''}`, valor: plural(itens.length, 'item', 'itens'),
        sub: Object.entries(cont).map(([k, v]) => `${k}: ${num(v)}`).join(' · ') || null,
        linhas: itens, limite: 10, texto: itens.length ? null : 'Nada atrasado. 👏',
        fonte: `Designações (dia 3 ou mais desde a designação), ações de PDI com término vencido e lembretes sem OK${gestao && !outra ? '' : ' · no seu escopo'}`,
        chips: gestao ? ['Quem está mais atrasado?', 'Designações vencidas por responsável'] : ['Designações pra mim', 'Meu PDI'],
      })
    },
    contratantes: c => {
      if (!pode('cadastro')) return negado('Cadastro Contratantes', 'cadastro')
      const porSeg = /segmento|por (tipo|area|ramo)/.test(c.t)
      const sel = D.contratantes.slice().sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      const acc: Record<string, number> = {}; sel.forEach(x => { const k = x.segmento || '—'; acc[k] = (acc[k] || 0) + 1 })
      const campoPedido = c.t.match(/coparticipac\w*|balaio|\bcc\b|empresas ativas/)?.[0]
      const aviso = campoPedido && !sel.some(x => x.campos.some(f => norm(f.rotulo).includes(campoPedido))) ? `O cadastro de contratantes não tem um campo de “${campoPedido}”, então não dá para filtrar por isso. Segue a lista completa.` : undefined
      return resp({ aviso, titulo: 'Contratantes cadastrados', valor: plural(sel.length, 'contratante', 'contratantes'), barras: porSeg ? Object.entries(acc).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ rotulo: k, valor: v, texto: num(v) })) : null, linhas: sel.map(x => ({ titulo: x.nome, detalhe: x.segmento || null })), limite: porSeg ? 4 : 20, fonte: 'Cadastro Contratantes', chips: ['Tudo sobre a Marcopolo'], acao: { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' } })
    },
    coletivas: () => {
      if (!pode('cadastro')) return negado('Cadastro Contratantes', 'cadastro')
      const linhas = D.contratantes.flatMap(x => x.campos.filter(f => /coletivas/.test(norm(f.rotulo)) && f.valor.trim()).map(f => ({ titulo: x.nome, detalhe: f.valor })))
      return resp({ titulo: 'Férias coletivas dos contratantes', valor: plural(linhas.length, 'contratante', 'contratantes'), linhas, limite: 12, fonte: 'Cadastro Contratantes', acao: { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' } })
    },
    ficha: c => {
      const nome = c.empresa!; const ehContr = tipoEmpresa(nome) === 'contratante'
      if (ehContr && pode('cadastro') && !/tudo|ficha|panorama|resumo/.test(c.t)) {
        const { unidades, achados, porValor, ws, faltando } = camposPedidos(c.t, nome)
        if (faltando) {
          const quem = unidades.map(u => u.nome).join(' e ')
          return resp({
            aviso: `O cadastro de ${quem} está sem ${({ integracao: 'integração', cracha: 'crachá', autoriza: 'autorização', autorizacao: 'autorização', login: 'login', telefone: 'telefone', email: 'e-mail', contato: 'contato', contatos: 'contato' } as Record<string, string>)[faltando] ?? `“${faltando}”`}.`, fonte: 'Cadastro Contratantes',
            chips: [`Tudo sobre a ${grupoDe(nome).toUpperCase()}`], acao: { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' },
          })
        }
        if (achados.length) {
          const varias = unidades.length > 1
          const semCampo = unidades.filter(u => !achados.some(a => a.u === u)).map(u => u.nome)
          return resp({
            titulo: `${varias ? grupoDe(nome).toUpperCase() : unidades[0].nome} · ${porValor ? `“${ws.join(' ')}”` : [...new Set(achados.map(a => a.f.rotulo.toUpperCase()))].slice(0, 3).join(', ')}`,
            linhas: achados.map(a => ({ titulo: varias ? `${a.u.nome} · ${a.f.rotulo}` : a.f.rotulo, detalhe: a.f.valor })),
            limite: 12, aviso: semCampo.length && !porValor ? `Sem esse campo preenchido em: ${semCampo.join(', ')}.` : undefined,
            fonte: 'Cadastro Contratantes', chips: [`Tudo sobre a ${grupoDe(nome).toUpperCase()}`], acao: { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' },
          })
        }
      }
      const linhas: Linha[] = []; let lead: string | null = null; const fontes: string[] = []
      if (ehContr && pode('cadastro')) {
        const ct = D.contratantes.find(x => x.nome === nome)!
        fontes.push('Cadastro Contratantes')
        const campos = ct.campos.filter(f => f.valor && f.valor.trim())
        // campo específico ("telefone da Volare", "integração da BSA", "GT0120 da Marcopolo")
        const pedido = campos.filter(f => { const ws = norm(f.rotulo).split(' ').filter(w => w.length >= 4 || /^gt\d/.test(w)); return ws.length && ws.some(w => new RegExp(`\\b${escRe(radical(w))}`).test(c.t)) })
        if (pedido.length) lead = pedido.map(f => `**${capitalizar(f.rotulo.toLowerCase())}** da ${nome}: ${corta(f.valor, 200)}`).join(' · ')
        if (ct.segmento) linhas.push({ titulo: 'Segmento', detalhe: ct.segmento })
        campos.slice(0, 12).forEach(f => linhas.push({ titulo: capitalizar(f.rotulo.toLowerCase()), detalhe: corta(f.valor, 160) }))
      }
      if (pode('designacao_reprovados')) {
        const d = D.designacoes.filter(x => mesmaEmpresa(x.empresa, nome) || (x.contratante && mesmaEmpresa(x.contratante, nome)))
        const at = d.filter(x => !desigFinalizada(x)); const venc = at.filter(desigVencida)
        if (d.length) {
          fontes.push('Designação de Reprovados')
          linhas.push({ titulo: 'Designações', direita: `${num(at.length)} ativa${at.length === 1 ? '' : 's'}`, detalhe: `${plural(venc.length, 'vencida', 'vencidas')} · ${plural(d.length - at.length, 'finalizada', 'finalizadas')} no histórico`, atrasado: venc.length > 0, link: at.length === 1 ? MOD.designacoes.link!(at[0]) : '/designacao-reprovados' })
          // cada designação ativa vira um atalho para o card dela
          at.slice().sort((a, b) => a.data.localeCompare(b.data)).forEach(x => linhas.push({ titulo: `↳ ${x.documentos.join(', ') || 'Designação'}${ehContr ? ' · ' + x.empresa : ''}`, direita: br(x.data), detalhe: `${desigTratLabel(x)} · Dia ${desigDia(x)}${desigVencida(x) ? ' (urgente)' : ''} · resp.: ${nomesResp(x).join(', ')}`, atrasado: desigVencida(x), link: MOD.designacoes.link!(x) }))
        }
      }
      if (pode('terceiras')) {
        const te = D.terceiras.filter(x => mesmaEmpresa(x.razaoSocial, nome) || (ehContr && mesmaEmpresa(x.contratante, nome)))
        if (te.length) { fontes.push('Cadastro Terceiras'); (ehContr ? [{ ...te[0], resumo: true }] : te).forEach(x => linhas.push(ehContr ? { titulo: 'Terceiras em cadastro', direita: num(te.filter(y => y.status === 'ativo').length), detalhe: `${te.filter(y => ['amarelo', 'laranja', 'vermelho'].includes(y.nivel)).length} paradas · ${te.filter(y => y.status === 'concluido').length} concluídas`, link: '/cadastro-terceiras' } : { titulo: 'Cadastro Terceiras', direita: `${x.progresso}%`, detalhe: MOD.terceiras.detalhe(x), atrasado: ['amarelo', 'laranja', 'vermelho'].includes(x.nivel), link: '/cadastro-terceiras' })) }
      }
      if (pode('cronogramas') && ehContr) {
        const cr = D.cronogramas.filter(x => !x.grupo && mesmaEmpresa(x.cliente, nome))
        if (cr.length) { fontes.push('Cronogramas'); const ab = cr.filter(x => x.status !== 'concluido'); linhas.push({ titulo: 'Cronograma de implantação', direita: `${Math.round((cr.length - ab.length) / cr.length * 100)}% concluído`, detalhe: `${ab.length} etapas em aberto · ${cr.filter(x => x.atrasado).length} atrasadas`, atrasado: cr.some(x => x.atrasado), link: '/cronogramas' }) }
      }
      if (pode('atas-contratantes') && ehContr) {
        const at = D.atasContratantes.filter(x => x.cliente && mesmaEmpresa(x.cliente, nome))
        if (at.length) { fontes.push('Atas Contratantes'); linhas.push({ titulo: 'Atas de reunião', direita: num(at.length), detalhe: `última em ${br(at[0].data)}: ${corta(at[0].titulo, 50)}`, link: MOD.atasContratantes.link!(at[0]) }) }
      }
      if (pode('anotacoes-cic') && !ehContr) {
        const ac = D.anotacoesCic.filter(x => mesmaEmpresa(x.empresa, nome))
        if (ac.length) { fontes.push('Anotações CIC'); linhas.push({ titulo: 'Concessões anotadas (CIC)', direita: num(ac.length), detalhe: ac.slice(0, 3).map(x => x.documento || x.tipo).join(', '), link: '/anotacoes-cic' }) }
      }
      if (pode('workflow-programas')) {
        const wf = D.workflow.filter(x => mesmaEmpresa(x.empresa, nome) || x.contratantes.some(cn => mesmaEmpresa(cn, nome))).sort((a, b) => b.data.localeCompare(a.data))
        if (wf.length) {
          fontes.push('Workflow Programas')
          ;(ehContr ? wf.slice(0, 5) : wf).forEach(x => linhas.push({ titulo: `Workflow · ${x.documentos.filter(dd => dd !== 'GERAL').join('/') || 'análise'}${ehContr ? ' · ' + x.empresa : ''}`, direita: x.data ? br(x.data) : null, detalhe: `${x.situacaoTexto} · ${x.finalizada ? 'finalizada' : 'em andamento'}${x.responsavel ? ' · resp.: ' + x.responsavel : ''}`, atrasado: x.situacao === 'reprovada', link: MOD.workflow.link!(x) }))
        }
      }
      if (pode('prioridades')) { const pr = D.prioridades.filter(x => mesmaEmpresa(x.empresa, nome) || mesmaEmpresa(x.contratante, nome)); if (pr.length) { fontes.push('Prioridades'); linhas.push({ titulo: 'Prioridades', direita: num(pr.length), detalhe: pr.slice(0, 4).map(x => `${x.empresa} (${x.responsavel})`).join(', ') }) } }
      if (pode('emails') && ehContr) { const em = D.emails.filter(x => mesmaEmpresa(x.cliente, nome)); if (em.length) { fontes.push('E-mails Padrão'); linhas.push({ titulo: 'E-mails padrão', direita: num(em.length), detalhe: em.slice(0, 4).map(x => x.titulo).join(' · ') }) } }
      if (pode('revisao') && /bsa/.test(norm(nome))) { const rb = D.revisoesBsa.filter(x => !x.resolvido); fontes.push('Revisões BSA'); linhas.push({ titulo: 'Revisões BSA pendentes', direita: num(rb.length) }) }
      if (!ehContr && pode('revisoes-trainee')) { const rt = MOD.revisoesTrainee.dados().filter((x: R) => mesmaEmpresa(x.empresa, nome)); if (rt.length) { fontes.push('Revisões Trainee'); linhas.push({ titulo: 'Revisões de trainee', direita: num(rt.length), detalhe: `${rt.filter((x: R) => x.status === 'pending').length} pendentes` }) } }
      if (!linhas.length) return ehContr && !pode('cadastro') ? negado('Cadastro Contratantes', 'cadastro') : resp({ texto: `Não encontrei registros de ${nome} nos módulos que você pode ver.`, fonte: 'Busca nos módulos permitidos' })
      return resp({ lead, titulo: `${nome} · ${ehContr ? 'contratante' : 'prestador'}`, linhas, limite: 20, fonte: fontes.join(', '), chips: [`Designações da ${nome}`, ehContr ? `Observações da ${nome}` : `Workflow da ${nome}`], acao: ehContr && pode('cadastro') ? { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' } : (linhas.find(l => l.link && l.link !== '/designacao-reprovados')?.link ? { rotulo: 'Abrir o registro', link: linhas.find(l => l.link && l.link !== '/designacao-reprovados')!.link! } : null) })
    },
    ficha_pessoa: c => {
      const nome = c.pessoa!; const pessoa = D.pessoas.find(x => x.nome === nome)
      const linhas: Linha[] = []; const fontes: string[] = []; let lead: string | null = null
      if (U.papel === 'admin' && pessoa) linhas.push({ titulo: 'Perfil de acesso', detalhe: PAPEL_LABEL[pessoa.papel] })
      if (pode('ramais')) { const r = D.ramais.filter(x => casaNome(x.nome, nome)); if (r.length) { fontes.push('Ramais'); linhas.push({ titulo: 'Ramal', direita: r.map(x => x.numero).join(', '), detalhe: r[0].setor }); if (/ramal|telefone/.test(c.t)) lead = `Ramal de **${nome}**: **${r.map(x => x.numero).join(', ')}**` } }
      if (pode('aniversarios')) { const a = D.aniversarios.find(x => casaNome(x.nome, nome)); if (a) { fontes.push('Aniversários'); const d = proximoAniversario(a.dia, a.mes); linhas.push({ titulo: 'Aniversário', direita: brCurto(d), detalhe: quando(d, H) }) } }
      if (pode('homeoffice')) { const ho = D.homeOffice.filter(h => casaNome(h.nome, nome) && h.data >= H.slice(0, 8) + '01' && h.data <= ymd(addD(hoje, 30))).map(h => brCurto(h.data)); fontes.push('Home Office'); linhas.push({ titulo: 'Home office (este mês e próximos 30 dias)', direita: num(ho.length), detalhe: ho.join(', ') || 'nenhum dia' }) }
      if (pode('ferias')) { const f = D.ferias.filter(x => casaNome(x.pessoa, nome) && x.fim >= H).sort((a, b) => a.inicio.localeCompare(b.inicio)); if (f.length) { fontes.push('Calendário de Férias'); linhas.push({ titulo: 'Férias', direita: `${brCurto(f[0].inicio)} a ${brCurto(f[0].fim)}`, detalhe: f[0].inicio <= H ? 'de férias agora' : `começa ${quando(f[0].inicio, H)}` }) } }
      if (pode('designacao_reprovados') && pessoa) { const d = D.designacoes.filter(x => x.responsaveis.includes(pessoa.id) && !desigFinalizada(x)); fontes.push('Designação de Reprovados'); linhas.push({ titulo: 'Designações ativas', direita: num(d.length), detalhe: `${d.filter(desigVencida).length} vencidas`, atrasado: d.some(desigVencida) }) }
      if (pode('prioridades')) { const pr = D.prioridades.filter(x => casaNome(x.responsavel, nome)); if (pr.length) { fontes.push('Prioridades'); linhas.push({ titulo: 'Prioridades', direita: num(pr.length), detalhe: pr.slice(0, 5).map(x => x.empresa).join(', ') }) } }
      if (gestao && pode('pdi')) { const ps = D.pdis.filter(p => pdiDaPessoa(p.id, nome)); const cs = D.pdiCiclos.filter(x => ps.some(p => p.id === x.pdiId) && x.dataConversa && x.dataConversa.slice(0, 10) >= H).map(x => x.dataConversa!.slice(0, 10)).sort(); if (ps.length) { fontes.push('PDI'); linhas.push({ titulo: 'Próxima conversa de PDI', direita: cs[0] ? br(cs[0]) : '—', detalhe: cs[0] ? quando(cs[0], H) : 'não marcada' }) } }
      if (!linhas.length) return resp({ texto: `Não tenho informações de ${nome} nos módulos que você pode ver.`, fonte: 'Módulos permitidos para o seu perfil' })
      return resp({ lead, titulo: nome, linhas, limite: 12, fonte: fontes.join(', ') || 'Usuários' })
    },
    agenda: c => {
      const outra = c.pessoa && c.pessoa !== U.nome ? c.pessoa : null
      if (outra && !gestao) return resp({ negado: true, aviso: 'A agenda de outras pessoas só aparece para a gestão.', texto: 'Posso mostrar a sua agenda ou as designações dessa pessoa.' })
      const p = c.periodo || janela(7, 'próximos 7 dias')
      const alvo = outra ? D.pessoas.find(x => x.nome === outra) : { id: U.id, nome: U.nome }
      const id = alvo?.id ?? '__'; const nome = outra ?? U.nome
      const itens: (Linha & { d: string })[] = []
      if (pode('designacao_reprovados')) D.designacoes.filter(x => !desigFinalizada(x) && x.responsaveis.includes(id)).forEach(x => { const prazo = ymd(addD(parse(x.data), 2)); if (dentro(prazo, p) || prazo < H) itens.push({ d: prazo, titulo: MOD.designacoes.titulo(x), direita: br(prazo), detalhe: `Designação · ${desigTratLabel(x)} · Dia ${desigDia(x)}${desigVencida(x) ? ' (urgente)' : ''}`, atrasado: desigVencida(x), link: MOD.designacoes.link!(x) }) })
      if (pode('lembretes') && !outra) D.lembretes.filter(lembreteMeu).forEach(r => { const v = lembVig(r); if (v && (dentro(v.data, p) || lembVencido(r))) itens.push({ d: v.data, titulo: r.titulo, direita: br(v.data), detalhe: `Lembrete${r.horaInicio ? ' às ' + r.horaInicio.slice(0, 5) : ''}${lembVencido(r) ? ' · vencido' : ''}`, atrasado: lembVencido(r), link: MOD.lembretes.link!(r) }) })
      if (pode('pdi')) {
        const meus = (pid: string) => outra ? pdiDaPessoa(pid, nome) : pdiMeu(pid)
        D.pdiAcoes.filter(a => meus(a.pdiId) && norm(a.status) !== 'concluido' && a.termino && (dentro(a.termino, p) || a.termino < H)).forEach(a => itens.push({ d: a.termino!, titulo: a.competencia || 'Ação de PDI', direita: br(a.termino!), detalhe: `Ação de PDI · ${a.status}`, atrasado: a.termino! < H, link: MOD.pdi.link!(a) }))
        D.pdiCiclos.filter(x => meus(x.pdiId) && x.dataConversa && dentro(x.dataConversa, p)).forEach(x => itens.push({ d: x.dataConversa!.slice(0, 10), titulo: 'Conversa de PDI', direita: br(x.dataConversa!), detalhe: 'PDI', link: gestao ? `/pdi/${enc(x.pdiId)}` : '/pdi' }))
      }
      if (pode('enquetes') && !outra) D.enquetes.filter(e => e.paraMim && e.status === 'active' && !e.jaVotei).forEach(e => itens.push({ d: e.encerramento?.slice(0, 10) ?? H, titulo: e.titulo, direita: e.encerramento ? br(e.encerramento) : null, detalhe: 'Enquete para responder', link: MOD.enquetes.link!(e) }))
      if (pode('ferias')) D.ferias.filter(f => casaNome(f.pessoa, nome) && dentro(f.inicio, p)).forEach(f => itens.push({ d: f.inicio, titulo: `Início das ${f.tipo === 'folga' ? 'folgas' : 'férias'}`, direita: br(f.inicio), detalhe: `até ${br(f.fim)}` }))
      if (pode('homeoffice')) D.homeOffice.filter(h => casaNome(h.nome, nome) && dentro(h.data, p)).forEach(h => itens.push({ d: h.data, titulo: 'Home office', direita: br(h.data), detalhe: quando(h.data, H) }))
      if (pode('aniversarios')) D.aniversarios.forEach(a => { const d = proximoAniversario(a.dia, a.mes); if (dentro(d, p)) itens.push({ d, titulo: `Aniversário de ${a.nome}`, direita: br(d), detalhe: quando(d, H) }) })
      if (pode('cafe')) D.cafe.filter(w => w.sexta >= p.ini && w.semana <= p.fim).forEach(w => (['manha', 'tarde'] as const).forEach(k => { const n = w[k]; if (n && (mesmaPessoa(n, nome) || mesmaPessoa(nome, n))) itens.push({ d: w.semana < p.ini ? p.ini : w.semana, titulo: `Café (${k === 'manha' ? 'manhã' : 'tarde'})`, direita: `${brCurto(w.semana)}–${brCurto(w.sexta)}`, detalhe: 'Escala do café da semana', link: '/cafe' }) }))
      itens.sort((a, b) => a.d.localeCompare(b.d))
      const atras = itens.filter(i => i.atrasado).length
      return resp({
        lead: itens.length ? null : '**Agenda livre** nesse período.',
        aviso: atras ? `${plural(atras, 'item atrasado', 'itens atrasados')} (aparecem no topo).` : null,
        titulo: `Agenda${outra ? ' · ' + outra : ''}`, valor: plural(itens.length, 'item', 'itens'), linhas: itens, limite: 12,
        periodo: rotuloP(p), fonte: `Designações (prazo de tratativa = dia 3), lembretes, PDI, enquetes${pode('ferias') ? ', férias' : ''}${pode('homeoffice') ? ', home office' : ''}${pode('aniversarios') ? ', aniversários' : ''}${outra ? '' : ' · só os seus itens'}`,
      })
    },
    resumo: c => {
      const p = c.periodo || P('hoje'); const dia = p.ini
      const linhas: Linha[] = []
      if (pode('homeoffice')) { const ho = D.homeOffice.filter(h => h.data === dia).map(h => h.nome); linhas.push({ titulo: 'Home office', direita: num(ho.length), detalhe: ho.join(', ') || 'ninguém' }) }
      if (pode('ferias')) { const f = D.ferias.filter(x => x.inicio <= dia && x.fim >= dia).map(x => x.pessoa); linhas.push({ titulo: 'Férias / folga', direita: num(f.length), detalhe: f.join(', ') || 'ninguém' }) }
      if (pode('aniversarios')) { const m = +dia.slice(5, 7); const a = D.aniversarios.filter(x => x.mes === m).sort((x, y) => x.dia - y.dia); linhas.push({ titulo: 'Aniversariantes do mês', direita: num(a.length), detalhe: a.map(x => `${x.nome} (${String(x.dia).padStart(2, '0')})`).join(', ') || '—' }) }
      if (pode('designacao_reprovados')) {
        const minhas = D.designacoes.filter(x => !desigFinalizada(x) && x.responsaveis.includes(U.id))
        linhas.push({ titulo: 'Suas designações ativas', direita: num(minhas.length), detalhe: `${minhas.filter(desigVencida).length} vencidas · ${minhas.filter(x => x.tratativa === 'aguardando').length} aguardando sua ciência`, atrasado: minhas.some(desigVencida) })
        if (gestao) { const at = D.designacoes.filter(x => !desigFinalizada(x)); linhas.push({ titulo: 'Designações ativas (equipe)', direita: num(at.length), detalhe: `${at.filter(desigVencida).length} vencidas`, atrasado: at.some(desigVencida) }) }
      }
      if (pode('prioridades')) { const pr = D.prioridades.filter(x => casaNome(x.responsavel, U.nome)); linhas.push({ titulo: 'Suas prioridades', direita: num(pr.length), detalhe: pr.map(x => x.empresa).slice(0, 6).join(', ') || '—' }) }
      if (pode('legislacoes')) { const l = D.legislacoes.filter(x => x.paraMim && !x.lida).length; linhas.push({ titulo: 'Legislações sem sua ciência', direita: num(l) }) }
      if (pode('enquetes')) { const e = D.enquetes.filter(x => x.paraMim && x.status === 'active' && !x.jaVotei).length; linhas.push({ titulo: 'Enquetes para responder', direita: num(e) }) }
      if (pode('lembretes')) { const l = D.lembretes.filter(lembreteMeu).filter(r => lembVig(r)?.data === dia || lembVencido(r)); linhas.push({ titulo: 'Lembretes de hoje e vencidos', direita: num(l.length), detalhe: l.map(r => r.titulo).slice(0, 5).join(', ') || '—', atrasado: l.some(lembVencido) }) }
      if (pode('revisao')) linhas.push({ titulo: 'Revisões BSA pendentes', direita: num(D.revisoesBsa.filter(x => !x.resolvido).length) })
      if (pode('revisoes-trainee')) linhas.push({ titulo: U.papel === 'trainee' ? 'Suas revisões pendentes' : 'Revisões de trainee pendentes', direita: num(MOD.revisoesTrainee.dados().filter((x: R) => x.status === 'pending').length) })
      if (gestao && pode('sugestoes')) linhas.push({ titulo: 'Sugestões não lidas', direita: num(D.sugestoes.filter(x => !x.lida).length) })
      return resp({ titulo: `Resumo de ${br(dia)}`, linhas, limite: 14, periodo: rotuloP(p), fonte: 'Vários módulos, no que o seu perfil enxerga', chips: ['O que está atrasado?', 'Minha agenda da semana'] })
    },
    comparar: c => {
      const [p1, p2] = c._dois!
      const t = c.t
      type Met = { nome: string; sistema: string; conta: (p: Periodo) => number; fonte: string }
      const minhasOuTodas = (x: Designacao) => !/\b(meu|minha|meus|minhas|pra mim)\b/.test(t) || x.responsaveis.includes(U.id)
      const mets: [RegExp, Met][] = [
        [/revis\w* (de )?trainee/, { nome: 'Revisões de trainee', sistema: 'revisoes-trainee', conta: p => MOD.revisoesTrainee.dados().filter((x: R) => dentro(x.data, p)).length, fonte: 'Revisões Trainee, por data' }],
        [/revis|bsa|inconsistenc/, { nome: 'Revisões BSA', sistema: 'revisao', conta: p => D.revisoesBsa.filter(x => dentro(x.data, p)).length, fonte: 'Revisões BSA, por data' }],
        [/sugest/, { nome: 'Sugestões recebidas', sistema: 'sugestoes', conta: p => D.sugestoes.filter(x => dentro(x.data, p)).length, fonte: 'Sugestões, por data de envio' }],
        [/resolvid/, { nome: 'Designações resolvidas (designadas no período)', sistema: 'designacao_reprovados', conta: p => D.designacoes.filter(x => x.tratativa === 'resolvido' && minhasOuTodas(x) && dentro(x.data, p)).length, fonte: 'Designação de Reprovados, por data da designação' }],
        [/./, { nome: 'Designações', sistema: 'designacao_reprovados', conta: p => D.designacoes.filter(x => minhasOuTodas(x) && dentro(x.data, p)).length, fonte: 'Designação de Reprovados, por data da designação' }],
      ]
      const met = mets.find(([re]) => re.test(t))![1]
      if (!pode(met.sistema)) return negado(met.nome, met.sistema)
      const a = met.conta(p1), b = met.conta(p2)
      const dif = a - b, var_ = b ? dif / b : null
      return resp({
        lead: `${met.nome}: **${num(a)}** em ${p1.rotulo} contra **${num(b)}** em ${p2.rotulo}${var_ !== null ? ` (${dif >= 0 ? '+' : ''}${pct(var_)})` : ''}.`,
        titulo: `Comparação · ${met.nome}`, barras: [{ rotulo: p1.rotulo, valor: a, texto: num(a) }, { rotulo: p2.rotulo, valor: b, texto: num(b) }],
        periodo: `${p1.rotulo} × ${p2.rotulo}`, fonte: met.fonte, chips: ['Quais foram?'],
      })
    },
  }

  const fichaDeUmaUnidade = E_.ficha
  E_.ficha = c => {
    const r = fichaDeUmaUnidade(c)
    if (r.aviso || r.negado || !r.linhas?.some(l => l.titulo === 'Segmento') || tipoEmpresa(c.empresa) !== 'contratante') return r
    const outras = D.contratantes.filter(x => x.nome !== c.empresa && grupoDe(x.nome) === grupoDe(c.empresa!)).map(x => x.nome)
    return outras.length ? { ...r, aviso: `Mostrando ${c.empresa}. Outras unidades: ${outras.join(', ')}.` } : r
  }

  /** Módulos que entram nos blocos quando têm algo sobre o mesmo assunto da empresa. */
  const EXTRAS = ['designacoes', 'prioridades', 'workflow', 'terceiras', 'atasContratantes', 'atas', 'cronogramas', 'anotacoesCic', 'campanhas', 'repositorio', 'revisoesDocs', 'pgrArquivos', 'legislacoes']

  /* ----- resposta em blocos: o mesmo pedido pode estar em mais de um módulo ----- */
  function emBlocos(r: Resposta, rota: string, c: Ctx): Resposta {
    const emp = c.empresa
    if (r.negado || !emp || tipoEmpresa(emp) !== 'contratante' || /tudo|ficha|panorama|resumo/.test(c.t)) return r
    const noCadastro = rota === 'ficha'
    if (!noCadastro && !['mod:emails', 'mod:manuais', 'mod:observacoes'].includes(rota)) return r
    const g = grupoDe(emp), un = unidadeDe(emp), citouUnidade = !!un && temPalavra(c.t, un)
    const daEmpresa = (texto: string) => { const x = norm(texto); return temPalavra(x, g) && (!citouUnidade || temPalavra(x, un) || !D.contratantes.some(o => o.nome !== emp && grupoDe(o.nome) === g && temPalavra(x, unidadeDe(o.nome)))) || (!!un && temPalavra(x, un)) }
    // palavras do assunto, tirando o nome da empresa e o nome dos próprios módulos
    const assunto = palavrasDeCampo(c.t, emp).filter(w => !/^(emails?|manua|observac|modelos?|padrao|cadastr)/.test(w) && !(un && un.split(' ').includes(w)))
    const querEmail = /\bemails?\b/.test(c.t)
    const casa = (texto: string) => { const ws = norm(texto).split(/[^a-z0-9]+/); return assunto.some(w => ws.some(x => x.startsWith(radical(w)))) }
    const blocos: { chave: string; secao: Secao }[] = []
    if (!noCadastro && pode('cadastro')) {
      const { unidades, achados, porValor } = camposPedidos(c.t, emp)
      if (achados.length && !porValor) blocos.push({ chave: 'cadastro', secao: { titulo: 'Informações do contratante', linhas: achados.map(a => ({ titulo: unidades.length > 1 ? `${a.u.nome} · ${a.f.rotulo}` : a.f.rotulo, detalhe: a.f.valor })), acao: { rotulo: 'Abrir Cadastro Contratantes', link: '/cadastro-contratantes' } } })
    }
    const outros: [string, string, string, string, Linha[]][] = [
      ['mod:emails', 'emails', 'E-mails Padrão', '/emails',
        D.emails.filter(e => daEmpresa(`${e.cliente} ${e.titulo}`) && (assunto.length ? casa(`${e.titulo} ${e.assunto} ${e.categoria} ${e.tags.join(' ')}`) : querEmail))
          .map(e => ({ titulo: e.titulo, detalhe: [e.cliente, e.assunto ? `Assunto: ${e.assunto}` : ''].filter(Boolean).join(' · '), link: '/emails' }))],
      ['mod:manuais', 'manuais', 'Manuais', '/manuais',
        assunto.length ? D.manuais.filter(m => daEmpresa(m.titulo) && casa(m.titulo)).map(m => ({ titulo: m.titulo, detalhe: m.categoria, link: '/manuais' })) : []],
      ['mod:observacoes', 'observacoes', 'Observações', '/observacoes',
        assunto.length ? D.observacoes.filter(o => daEmpresa(`${o.subtab} ${o.coluna} ${o.motivo}`) && casa(`${o.coluna} ${o.motivo} ${o.parecer}`)).map(o => ({ titulo: `${o.coluna} · ${o.motivo}`, detalhe: corta(o.parecer, 240), link: '/observacoes' })) : []],
    ]
    // demais módulos: só quando há um assunto, e só pelo título do registro (evita ruído)
    if (assunto.length) for (const k of EXTRAS) {
      const M = MOD[k]
      const achou = visiveis(M).filter(x => {
        const nomes = M.empresas?.(x) ?? []
        return (nomes.length ? daEmpresa(nomes.join(' ')) : daEmpresa(M.titulo(x))) && casa(M.titulo(x))
      })
      const link = M.link?.(achou[0] ?? {}) ?? ''
      outros.push(['mod:' + k, M.sistema, M.nome, link.split('?')[0], achou.map(x => ({ titulo: M.titulo(x), detalhe: M.detalhe(x), link: M.link?.(x) }))])
    }
    for (const [chave, sistema, titulo, link, linhas] of outros) {
      if (chave !== rota && linhas.length && pode(sistema)) blocos.push({ chave, secao: { titulo, linhas, acao: { rotulo: `Abrir ${titulo}`, link } } })
    }
    if (!blocos.length) return r
    // ordem fixa: cadastro, e-mails, manuais, observações e depois os demais — o bloco principal entra na posição dele
    const ORDEM = ['cadastro', 'mod:emails', 'mod:manuais', 'mod:observacoes']
    const aqui = ORDEM.indexOf(noCadastro ? 'cadastro' : rota)
    const secao = { cadastro: 'Informações do contratante', 'mod:emails': 'E-mails Padrão', 'mod:manuais': 'Manuais', 'mod:observacoes': 'Observações' }[ORDEM[aqui]]
    return {
      ...r, secao,
      antes: blocos.filter(b => ORDEM.includes(b.chave) && ORDEM.indexOf(b.chave) < aqui).map(b => b.secao),
      depois: blocos.filter(b => !ORDEM.includes(b.chave) || ORDEM.indexOf(b.chave) > aqui).map(b => b.secao),
    }
  }

  /* ----- comparação: dois períodos na mesma frase ----- */
  function doisPeriodos(t: string): [Periodo, Periodo] | null {
    const partes = t.split(/\s+(?:com|contra|versus|vs|x|e|ao|a)\s+/)
    if (partes.length < 2) return null
    for (let i = 1; i < partes.length; i++) {
      const a = periodo(partes.slice(0, i).join(' '), hoje), b = periodo(partes.slice(i).join(' '), hoje)
      if (a && b && (a.ini !== b.ini || a.fim !== b.fim)) return [a, b]
    }
    return null
  }

  /* ----- roteamento: perguntas especiais primeiro, depois o catálogo de módulos ----- */
  const algumModulo = (t: string) => Object.values(MOD).some(M => M.re.test(t))

  /* ----- critérios dos manuais: "critérios de EPI", "o que olhar na ficha de EPI", "regras do sócio" ----- */
  const PEDE_CRITERIO = /criterio|o que (olhar|conferir|verificar|checar|analisar|observar|ver|devo (olhar|conferir|verificar|checar)|preciso (olhar|conferir|verificar|checar))|como (conferir|verificar|checar|analisar|avaliar|olhar)|\b(conferir|verificar|checar|checklist|requisitos?|exigenc\w*|regras?)\b|quais (itens|pontos)|pontos? de atencao/
  const ASSUNTO_STOP = /^(criterios?|olhar|conferir|verificar|checar|analisar|observar|requisitos?|exigenc\w*|regras?|itens|pontos?|atencao|checklist|manuais?|procedimentos?|devo|preciso)$/
  /** Manuais do assunto: os que têm o termo no título (principais) e os que só o citam em alguma seção (outros). */
  const manuaisDoAssunto = (t: string) => {
    let ws = termos(t).filter(w => !ASSUNTO_STOP.test(w))
    // título feito de palavras "comuns" ("Docs Pessoais"): sem termo forte, usa as palavras da pergunta (só casam com o título)
    if (!ws.length) ws = t.split(' ').filter(w => w.length >= 3 && !ASSUNTO_STOP.test(w) && !/^(como|que|qual|quais|para|com|sem|dos|das|nos|nas|uma|uns|por|tem)$/.test(w))
    if (!ws.length) return null
    const casa = (txt: string, w: string) => norm(txt).split(' ').some(x => x.startsWith(SIGLAS.test(w) ? w : radical(w)))
    const rows = D.manuais.map(m => {
      // no título o casamento é mais estrito que no conteúdo ("sócios" não pode puxar "Social")
      const tit = ws.filter(w => norm(m.titulo).split(' ').some(x => x.startsWith(w.replace(/s$/, '')))).length
      const secs = (m.secoes ?? []).map(s => ({ label: s.label, hit: s.items.filter(i => ws.some(w => casa(i, w))), lab: ws.some(w => casa(s.label, w)) }))
      const cont = secs.some(x => x.hit.length || x.lab) || (!m.secoes && ws.some(w => casa(m.conteudo ?? '', w)))
      return { m, tit, secs, cont }
    }).filter(x => x.tit || x.cont)
    if (!rows.length) return null
    const max = Math.max(...rows.map(x => x.tit))
    const principais = max ? rows.filter(x => x.tit === max) : []
    return { ws, principais, outros: rows.filter(x => !principais.includes(x)) }
  }
  const PEDE_MANUAL = /\bmanual\b|\bmanuais\b|\bprocedimentos?\b|passo a passo|o que (tem|diz|fala) (no|do|sobre)/
  /** A pergunta é sobre o conteúdo de um manual? Pedido de critério ("critérios de EPI") vale sobre qualquer módulo cujo
   *  nome não seja o assunto; "manual de EPI" ou só "EPI" só quando o título de um manual (com seções) é o próprio assunto. */
  const claimManual = (t: string, tb: string, c: Ctx): boolean => {
    if (!pode('manuais')) return false
    const crit = PEDE_CRITERIO.test(tb), man = PEDE_MANUAL.test(tb)
    if (!crit && !man && t.split(' ').length > 8) return false
    if (!crit && /\bmanuais\b/.test(tb)) return false // "manuais de cadastro": é a lista da categoria, não o conteúdo
    const a = manuaisDoAssunto(t); if (!a) return false
    // forte: todas as palavras do assunto estão no título de um (poucos) manual com seções
    const forte = a.principais.length > 0 && a.principais.length <= 4 && a.principais.some(x => x.tit === a.ws.length && !!x.m.secoes?.length)
    // título de 2+ palavras é muito específico: vale mais que um nome de empresa/módulo que casou por parecença
    const especifico = forte && a.ws.length >= 2
    if (c.empresa && !especifico) return false
    const livre = !algumModulo(t) || MOD.manuais.re.test(t)
    return crit ? forte || livre : forte && (livre || especifico) && !c.pessoa
  }
  /* ----- atas (GT3 e contratantes): tópicos com prazo, responsável e andamento ----- */
  const CTX_ATA = /\batas?\b|\breuni(ao|oes)\b/
  const PEDE_ATA = /pendenc|em aberto|\babert[oa]s?\b|prazo|vencid|atrasad|responsav|ficou|decid|combinad|encaminh|topico|pauta|discut|falad|tratad|andamento|acompanhament|o que (foi|ficou|tem|rolou|precisa|falta)|quem (ficou|participou|esteve|estava|foi)|participante|presentes?\b|a fazer|\bacoes?\b|assuntos?|conclu|finalizad|resumo|resumir|o que diz/
  const NAO_ATA = /validac|validad|rascunho|aguardando|quantas|quantos/ // são pedidos de lista/contagem de atas, não de conteúdo
  const claimAta = (tb: string): boolean => (pode('atas') || pode('atas-contratantes')) && CTX_ATA.test(tb) && PEDE_ATA.test(tb) && !NAO_ATA.test(tb)
  /* ----- cronogramas: prazo, término, progresso e próxima etapa ----- */
  const CTX_CRONO = /cronograma|implantac|go ?-?live|projeto de implantacao/
  const PEDE_CRONO = /prazo|quando (termina|acaba|finaliza|fica pronto|conclui|entrega|vai)|termino|previsao|ate quando|quanto falta|falta (quanto|pra|para)|em que (etapa|fase)|etapa atual|fase atual|proxima etapa|proximas etapas|progresso|percentual|\d ?%|como (esta|anda)|situacao (do|da|geral)|resumo|data (de|do) (inicio|termino)|\binicio\b/
  const claimCrono = (tb: string, c: Ctx): boolean => pode('cronogramas') && PEDE_CRONO.test(tb)
    && (CTX_CRONO.test(tb) || (!!c.empresa && /\betapas?\b/.test(tb) && D.cronogramas.some(e => mesmaEmpresa(e.cliente, c.empresa!))))
  const ESPECIAIS: [string, RegExp, ((t: string, c: Ctx) => boolean)?][] = [
    // escala diária de revisores (não confundir com as inconsistências registradas)
    ['escala_bsa', /\bescala\b.*(bsa|revis)|(bsa|revis\w*).*\bescala\b|quem (e (o |a )?)?(revisa|revisam|revisara|revisor\w*|esta revisando|vai revisar|faz a revisao)\b|\brevisor\w*\b/, t => !/trainee|inconsist|\bmais\b/.test(t)],
    // "oi, enquetes" é pedido, não saudação: só cumprimenta quando a frase não pede nada
    ['saudacao', /^(oi|ola|bom dia|boa tarde|boa noite|e ai|opa|hey|eae|salve|tudo bem)\b/, t => t.split(' ').length <= 6 && !algumModulo(t) && !/contratante|cliente|rama(l|is)|telefone|ferias|folga|aniversari|niver|atrasad|vencid|agenda|resumo|escritorio|ciencia|pdi|frase|usuario|trainee|gestor|cafe/.test(t)],
    ['agradece', /^(obrigad\w*|valeu|show|perfeito|otimo|beleza|massa|legal|certo|ok|entendi|blz|joia|tranquilo)\b/, t => t.split(' ').length <= 4 && !/\d/.test(t)],
    ['ajuda', /\bajuda\b|o que (voce|tu) (sabe|faz|responde|consegue)|o que (posso|consigo|da para|da pra|eu posso) (perguntar|consultar|saber)|exemplos? de pergunta|como (te |voce )?(uso|funciona)|^\s*(menu|comandos|help)\s*$/],
    ['frase', /frase do dia|frase de hoje|frases? diaria|mensagem do dia/],
    // café da escala (não "sugestão sobre o café", não lembrete, não empresa com "café" no nome)
    ['cafe', /\bcafe\b|\bcafezinho\b/, (t, c) => !/sugest|ideia|lembrete|lembrar/.test(t) && !c.empresa],
    ['pdi_privado', /eneagrama|\bmbti\b|\bdisc\b|perfil comportamental|teste (comportamental|de perfil|dos animais)|\banimal\b.*\bperfil|autoavaliac|avaliacao diretiva|nota (do|da|de) pdi|notas? (do|da) (pdi|avaliacao)|anotac\w* (do|de|da) pdi|diario (do|de|da) pdi/],
    ['comparar', /compar|\bvs\b|versus|\bx\b|em relacao a|frente a|contra o|cresceu|caiu|aumentou|diminuiu|diferenca entre/, (t, c) => { const d = doisPeriodos(t); if (d) c._dois = d; return !!d }],
    ['aniversarios', /aniversari|nasceu|faz anos|fazem anos|parabens/],
    ['ramal', /\bramal\b|\bramais\b|telefone interno|extensao|numero interno/],
    ['ferias', /\bferias\b|\bfolgas?\b/, t => !/designac|reprovad/.test(t)],
    ['presenca', /\b(alguem|quem) (esta |estara |vai estar )?(ausente|de folga|fora)\b|\bausentes?\b|quem (vem|vai|veio) (ao|no|pro|para o|pra) escritorio|quem (esta|estao|vai estar|estara|vem|veio|ta|tao|vai) (no escritorio|presencial|trabalhando|fora|ausente|de folga|aqui|na empresa)|quem (falta|faltou|nao vem)|presenca|quem trabalha|(esta|ta) no escritorio|vem (hoje|amanha) ao escritorio|vai estar (no escritorio|aqui)/, t => !/de casa|home office|remoto/.test(t)],
    ['ciencia', /\bciencia\b|nao (li|lidas?|vi)\b|nao lid|pendente de leitura|falta (eu )?ler|que eu (ainda )?nao (li|vi)/, t => !algumModulo(t) || /^o que|falta eu|que eu (ainda )?nao|minhas pendencias/.test(t)],
    ['pdi_conversas', /conversas? de pdi|proxima conversa|ultima conversa|\bmeu pdi\b|pdi d[ao] \w+|como esta o pdi|ciclo de pdi|\bpdis?\b/, t => !/\bac(oes|ao)\b|melhoria|coisas a fazer|anotac\w* (da|do) cic|cronograma/.test(t)],
    ['atrasados', /(o que|tudo que|tudo o que|quais itens|quais coisas|algo|alguma coisa|tem algo|tem alguma coisa) (esta|estao|ficou|ficaram|temos|tem|tenho)? ?(atrasad|vencid|em atraso)|^(atrasados|em atraso|pendencias atrasadas|o que esta atrasado)|quem (esta|tem|ta) mais atrasad|passou do prazo|pendencias (atrasadas|vencidas)|(atrasad|vencid)\w* (minhas|meus|da|do)|perdi (algum )?prazo|esqueci|tenho (algo|alguma coisa) (atrasad|vencid)/, t => !/reprovad|designa|prioridade|revis|lembrete|acoes|acao|enquete|legisla/.test(t)],
    ['contratantes', /(quant[oa]s|total|numero de|qtd|quantidade de|lista de|todos os|todas as) (de )?(contratantes|clientes)|^(contratantes|clientes|carteira)$|contratantes (por|de cada) segmento|contratantes cadastrad/, (t, c) => !c.empresa && !algumModulo(t)],
    ['resumo', /resumo|como (foi|foram|esta sendo|ta sendo|fechou|fechamos)\b|como (estamos|esta|vai|anda|estao)|panorama|visao geral|balanco|o que (temos|tem) de (novo|importante)|situacao geral|status geral|meu dia\b(?! de)/, (t, c) => !c.empresa && !c.pessoa && !algumModulo(t)],
    ['ficha', /tudo (sobre|da|do|de)|o que (temos|sabemos|tem|consta|existe) (sobre|da|do)|ficha|situacao d|historico d|dados d|como (esta|anda|ta) (a|o)\b|cadastro d[ao] |informacoes (da|do|sobre)|status (da|do)|panorama (da|do)|resumo (da|do)|telefone|email d|contato d|autorizac|integrac|gt0\d{3}|segmento/, (t, c) => !!c.empresa && !(/\bemails? padr|modelos? de email/.test(t))],
    ['ficha_pessoa', /tudo (sobre|da|do|de)|quem e (a|o)\b|ficha|dados d|cargo|funcao d|setor d|o que (ela|ele) faz|informacoes (da|do|sobre)/, (t, c) => !!c.pessoa && c.pessoa !== U.nome],
  ]
  const RE_AGENDA = /\bvence|vencend|vencimento|\bprazos?\b|agenda|compromisso|o que (eu |nos |a gente )?(tem|temos|tenho|ha|rola|vem)\b|(esta|ta|vai estar|estara) (cheia|corrida|tranquila|livre|apertada)|o que (fazer|preciso fazer|precisamos fazer|falta fazer)|programacao|minha semana|meu dia|nosso dia|tem algo|tem alguma coisa|o que esta marcado|pendencias\b/

  function rotear(c: Ctx): string | null {
    const t = c.t
    // conversa (oi/obrigado/ajuda/frase/comparar/privacidade do PDI) primeiro; depois, se a pergunta NOMEIA um módulo
    // específico ("melhorias das férias", "campanha de aniversário", "ata sobre home office"), ele vale antes das regras gerais
    const CONVERSA = new Set(['saudacao', 'agradece', 'ajuda', 'frase', 'comparar', 'pdi_privado'])
    for (const [id, re, cond] of ESPECIAIS) if (CONVERSA.has(id) && re.test(t) && (!cond || cond(t, c))) return id
    if (claimManual(t, c.bruto ?? t, c)) return 'manual_criterios'
    if (claimAta(c.bruto ?? t)) return 'ata_topicos'
    if (claimCrono(c.bruto ?? t, c)) return 'cronograma_resumo'
    if (/ferias coletivas|recesso/.test(t)) return c.empresa ? 'ficha' : 'coletivas'
    if (c.empresa && tipoEmpresa(c.empresa) === 'contratante' && !/emails? padr|modelos? de email|designac|reprovad|workflow|terceira|\batas?\b|manua|cronograma|observac|campanha|legisla|nr \d/.test(t)
      && (/integrac|\bcontatos?\b|telefone|cracha|autorizac|\bemail\b|\blogin|gt ?\d{3,4}\b/.test(t) || (!algumModulo(t) && !/revis|prioridade|atrasad|vencid|agenda/.test(t) && camposPedidos(t, c.empresa).achados.length > 0))) return 'ficha'
    const NOMEADOS = ['comprovantes', 'comparativo', 'melhorias', 'workflow', 'atasContratantes', 'atas', 'revisoesDocs', 'cronogramas', 'terceiras', 'anotacoesCic', 'campanhas', 'pgrArquivos', 'repositorio']
    for (const k of NOMEADOS) if (MOD[k].re.test(t)) return k === 'atas' && c.empresa && tipoEmpresa(c.empresa) === 'contratante' && pode('atas-contratantes') ? 'mod:atasContratantes' : 'mod:' + k
    for (const [id, re, cond] of ESPECIAIS) if (!CONVERSA.has(id) && re.test(t) && (!cond || cond(t, c))) return id
    for (const k of ORDEM_MOD) {
      if (!MOD[k].re.test(t)) continue
      // "ata da Marcopolo": ata de contratante
      if (k === 'atas' && c.empresa && tipoEmpresa(c.empresa) === 'contratante' && pode('atas-contratantes')) return 'mod:atasContratantes'
      return 'mod:' + k
    }
    // "revisões" sem dizer qual: do trainee se quem pergunta é trainee, se cita trainee ou um(a) trainee pelo nome
    const pessoaTrainee = !!c.pessoa && D.pessoas.find(p => p.nome === c.pessoa)?.papel === 'trainee'
    if (/\brevis(oes|ao|ar|ei|ou)\b/.test(t)) return U.papel === 'trainee' || /trainee/.test(t) || pessoaTrainee || !pode('revisao') ? 'mod:revisoesTrainee' : 'mod:revisoesBsa'
    if (/(contratantes?|clientes?)\b/.test(t) && !c.empresa) return 'contratantes'
    if (/\b(vencid|urgente|ativas|em aberto|aguardando ciencia)/.test(t) && !c.empresa && t.split(' ').length <= 4) return 'mod:designacoes'
    if (RE_AGENDA.test(t) || (c.periodo && c.periodo.futuro && t.split(' ').length <= 5 && !termos(t).length)) return 'agenda'
    if (c.empresa) return 'ficha'
    if (c.pessoa && c.pessoa !== U.nome && t.split(' ').length <= 3) return 'ficha_pessoa'
    return null
  }

  /** Módulos que o perfil pode consultar (para a busca geral). */
  const modulosBusca = () => Object.values(MOD).filter(M => M.texto && !M.desativado && pode(M.sistema))

  /** Registros que o perfil pode ver (trainee/colaborador só os próprios, onde o módulo exige). */
  const visiveis = (M: Ficha): R[] => M.escopoProprio && !ehGestao(U) ? M.dados().filter(M.escopoProprio) : M.dados()

  /* busca em todos os módulos que o perfil pode ver, quando nenhuma regra serve */
  function buscaGeral(t: string): Resposta | null {
    const ws = termos(t); if (!ws.length) return null
    const res: { mod: string; hits: number; tit: string; det: string }[] = []
    const fontes: [string, R[], (r: R) => string, (r: R) => string, (r: R) => string][] = modulosBusca().map(M => [M.nome, visiveis(M), (r: R) => `${M.texto!(r)} ${(M.empresas?.(r) ?? []).join(' ')}`, M.titulo, M.detalhe])
    if (pode('cadastro')) fontes.push(['Contratantes', D.contratantes, x => `${x.nome} ${x.segmento} ${x.campos.filter((f: R) => f.valor.trim()).map((f: R) => `${f.rotulo} ${f.valor}`).join(' ')}`, x => x.nome, x => x.segmento || 'contratante'])
    for (const [mod, arr, txt, tit, det] of fontes) for (const r of arr) {
      const n = norm(txt(r)).split(' '); const hits = ws.filter(w => n.some(x => x.startsWith(SIGLAS.test(w) ? w : radical(w)))).length
      if (hits) {
        const trechos: string[] = r.campos ? r.campos.map((f: R) => `${f.rotulo}: ${f.valor}`) : String(r.extra ?? '').split('\n')
        const trecho = trechos.find(l => ws.some(w => norm(l).includes(radical(w))))
        res.push({ mod, hits, tit: tit(r), det: det(r) + (trecho ? `\n${corta(trecho, 240)}` : '') })
      }
    }
    if (!res.length) return null
    const max = Math.max(...res.map(x => x.hits)); const top = res.filter(x => x.hits === max)
    const cont: Record<string, number> = {}; top.forEach(x => { cont[x.mod] = (cont[x.mod] || 0) + 1 })
    const NA_FRENTE = ['Contratantes', MOD.emails.nome, MOD.manuais.nome, MOD.observacoes.nome]
    const posicao = (m: string) => NA_FRENTE.includes(m) ? NA_FRENTE.indexOf(m) : NA_FRENTE.length
    const blocos: Secao[] = Object.keys(cont).sort((a, b) => posicao(a) - posicao(b) || cont[b] - cont[a])
      .map(m => ({ titulo: m, linhas: top.filter(x => x.mod === m).map(x => ({ titulo: x.tit, detalhe: x.det })) }))
    return resp({
      secao: blocos[0].titulo, depois: blocos.slice(1),
      aviso: 'Não tenho uma pergunta pronta para isso, então procurei as palavras nos módulos que você pode ver.', titulo: `Busca por “${ws.join(' ')}”`,
      valor: plural(top.length, 'registro encontrado', 'registros encontrados'),
      barras: Object.entries(cont).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ rotulo: k, valor: v, texto: num(v) })),
      linhas: blocos[0].linhas, limite: 6, fonte: 'Busca nos módulos permitidos para o seu perfil', chips: ['O que você sabe responder?'],
    })
  }

  // grupos que se substituem numa continuação ("e as vencidas?", "e as resolvidas?")
  const GRUPOS_CONT = [/\b(de|pela|na|a) (manha|tarde|noite)\b|\b\d{1,2}h\d*\b|\b(depois|antes) das? \d+h?/g, /vencid\w*|atrasad\w*|vencend\w*|a vencer|proxim\w*|\bvenc\w*|urgente\w*/g,
    /pendente\w*|aguardando( ciencia)?|em tratativa|em andamento|andamento|resolvid\w*|aprovad\w*|abert\w*|encerrad\w*|\bativ[oa]s?\b|histori\w*|finalizad\w*|exclui\w*|sem definic\w*|conclu\w*|\blidas?\b|nao lid\w*|\bnovas?\b|a discutir|com erro|erro corrigido/g,
    /\bnr \d{1,2}\b/g, /integrac\w*|\bcontatos?\b|telefone|\bemails?\b|cracha\w*|\blogins?\b|autorizac\w*|ferias coletivas/g, /\bpgr\b|pcmso|ltcat|funcionari\w*|\bempresas\b|\bbsa\b/g]
  /** Critérios dos manuais sobre um assunto: cada manual do assunto, com as seções e os itens a conferir. */
  E_.manual_criterios = c => {
    if (!pode('manuais')) return negado('Manuais', 'manuais')
    const a = manuaisDoAssunto(c.t)
    const acao = { rotulo: 'Abrir Manuais', link: '/manuais' }
    if (!a) return resp({ entendeu: false, texto: 'Não achei esse assunto nos manuais que você pode ver.', acao })
    const assunto = a.ws.join(' ').toUpperCase()
    const bloco = (x: (typeof a.principais)[number]): Secao => ({
      titulo: [x.m.titulo, x.m.categoria, x.m.periodicidade ? `periodicidade: ${x.m.periodicidade}` : ''].filter(Boolean).join(' · '),
      linhas: x.m.secoes?.length
        ? x.m.secoes.filter(s => s.items.length).map(s => ({ titulo: s.label, detalhe: s.items.map(i => `• ${i}`).join('\n') }))
        : [{ titulo: 'Este manual ainda não tem seções detalhadas', detalhe: corta(x.m.conteudo ?? '', 240) || null }],
      acao,
    })
    const outros: Secao[] = a.outros.length ? [{
      titulo: a.principais.length ? `Outros manuais que também citam ${assunto}` : `Manuais que citam ${assunto}`,
      linhas: a.outros.map(x => {
        const trechos = x.secs.filter(s => s.hit.length || s.lab).slice(0, 3).map(s => `${s.label}: ${corta((s.hit.length ? s.hit : []).join(' · '), 200)}`.replace(/: $/, ''))
        return { titulo: x.m.titulo, direita: x.m.categoria || null, detalhe: trechos.join('\n') || null }
      }),
      acao,
    }] : []
    const n = a.principais.length
    return resp({
      titulo: n ? `${assunto}: o que olhar em cada manual` : `${assunto} nos manuais`,
      valor: n ? plural(n, 'manual', 'manuais') : plural(a.outros.length, 'manual cita', 'manuais citam'),
      texto: n ? 'Cada manual abaixo traz o que conferir, separado por seção.' : 'Nenhum manual tem esse assunto no título; veja onde ele aparece.',
      depois: [...a.principais.map(bloco), ...outros], fonte: 'Manuais', chips: ['Manuais de cadastro', 'O que você sabe responder?'],
    })
  }

  /** Atas (GT3 e de contratantes): tópicos em aberto, prazos, responsáveis, o que foi tratado e quem participou.
   *  A "continuação" de reunião leva os tópicos para a ata nova; por isso, sem assunto específico, vale a ata mais recente
   *  (de cada contratante). Com assunto ("sobre CNPJ"), busca em todas e mostra a versão mais recente de cada tópico. */
  const ATA_STOP = /^(atas?|reuni\w*|topicos?|pendenc\w*|prazos?|abert\w*|responsav\w*|ficou|decid\w*|falad\w*|discut\w*|tratad\w*|interna?s?|externa?s?|contratantes?|clientes?|gt3|andamento|ultim\w*|recente|pauta|assuntos?|pontos?|resum\w*|vencid\w*|atrasad\w*|conclu\w*|finalizad\w*|acoes?|encaminh\w*|combinad\w*|quais|particip\w*|presentes?|quem|esteve|estava|foi|fazer|falta|rolou|precisa)$/
  const TOPICO_FIM = new Set(['Concluído', 'Cancelado'])
  const topicoAberto = (x: AtaTopico) => !x.finalizado && !TOPICO_FIM.has(x.status)
  E_.ata_topicos = c => {
    const tb = c.bruto ?? c.t
    const podeInt = pode('atas'), podeExt = pode('atas-contratantes')
    const pedeExt = (!!c.empresa && tipoEmpresa(c.empresa) === 'contratante') || /contratantes?|clientes?|externa|reuniao com/.test(tb)
    const pedeInt = /\binternas?\b|\bgt3\b|\bequipe\b|\bnossas?\b/.test(tb)
    const usaExt = podeExt && (!pedeInt || pedeExt), usaInt = podeInt && (!pedeExt || pedeInt)
    if (!usaExt && !usaInt) return negado(pedeExt ? 'Atas Contratantes' : 'Atas GT3', pedeExt ? 'atas-contratantes' : 'atas')
    const fontes = [...(usaExt ? [{ nome: 'Atas Contratantes', atas: D.atasContratantes, ext: true, link: '/atas-contratantes' }] : []), ...(usaInt ? [{ nome: 'Atas GT3', atas: D.atas, ext: false, link: '/atas' }] : [])]
    const nAta = tb.match(/\bata (?:n[o]? ?)?(\d{1,3})\b/)?.[1]
    const ultima = /\bultim[ao]\b|mais recente|\brecente\b/.test(tb)
    const modoPart = /particip|presentes?\b|esteve|estava|quem foi/.test(tb)
    const modoDecisao = /decid|combinad|ficou|discut|falad|tratad|resum|o que diz/.test(tb)
    const quer = { concl: /conclu|finalizad|resolvid/.test(tb), venc: /vencid|atrasad/.test(tb), prazo: /prazo/.test(tb) }
    const empNomes = new Set([...(c.empresa ? norm(c.empresa).split(' ') : []), ...(c.pessoa ? norm(c.pessoa).split(' ') : [])])
    const ws = termos(c.t).filter(w => !ATA_STOP.test(w) && !empNomes.has(w))
    const quemResp = c.pessoa ?? (/\bmeus?\b|\bminhas?\b|\beu\b|comigo|\btenho\b/.test(tb) ? U.nome : null)
    const ataNome = (a: AtaDado) => `${a.numero ? `Ata ${a.numero} · ` : ''}${a.titulo || '(sem título)'}${a.cliente ? ` · ${a.cliente}` : ''}`
    const ordenar = (a: AtaDado[]) => a.slice().sort((x, y) => y.data.localeCompare(x.data) || (+y.numero || 0) - (+x.numero || 0))
    const estadoAtual = !nAta && !ws.length
    const escolhidas: { f: (typeof fontes)[number]; a: AtaDado }[] = []
    for (const f of fontes) {
      let pool = ordenar(f.atas)
      if (f.ext && c.empresa) pool = pool.filter(a => mesmaEmpresa(a.cliente, c.empresa!))
      if (nAta) pool = pool.filter(a => String(+a.numero) === String(+nAta))
      if (estadoAtual || ultima) { const vistos = new Set<string>(); pool = pool.filter(a => { const k = f.ext ? norm(a.cliente) : ''; if (vistos.has(k)) return false; vistos.add(k); return true }) }
      pool.forEach(a => escolhidas.push({ f, a }))
    }
    const fonte = fontes.map(f => f.nome).join(' e ')
    const acao = { rotulo: fontes.length === 1 ? `Abrir ${fontes[0].nome}` : 'Abrir Atas', link: fontes[0].link }
    if (!escolhidas.length) return resp({ titulo: 'Atas', texto: `Não achei ${nAta ? `a ata ${nAta}` : 'atas'}${c.empresa ? ` de ${c.empresa}` : ''} entre as que você pode ver.`, fonte, acao })
    if (modoPart) return resp({
      titulo: 'Participantes das atas', valor: plural(escolhidas.length, 'ata', 'atas'), limite: 6, fonte, acao,
      linhas: escolhidas.slice(0, 12).map(({ f, a }) => ({ titulo: ataNome(a), direita: br(a.data), detalhe: a.participantes ? `Participantes: ${a.participantes}` : 'Participantes não registrados', link: `${f.link}?ata=${enc(a.id)}` })),
    })
    type Item = { f: (typeof fontes)[number]; a: AtaDado; t: AtaTopico }
    let itens: Item[] = escolhidas.flatMap(({ f, a }) => (a.topicos ?? []).map(t => ({ f, a, t })))
    const soAbertos = !quer.concl && !modoDecisao && /pendenc|aberto|prazo|vencid|atrasad|a fazer|andamento|falta|acoes?/.test(tb)
    if (quer.concl) itens = itens.filter(i => !topicoAberto(i.t))
    else if (soAbertos) itens = itens.filter(i => topicoAberto(i.t))
    const vencido = (i: Item) => !!i.t.prazo && topicoAberto(i.t) && i.t.prazo < H
    if (quer.venc) itens = itens.filter(vencido)
    if (quer.prazo) { itens = itens.filter(i => i.t.prazo); if (c.periodo && !c.periodo.padrao) itens = itens.filter(i => dentro(i.t.prazo, c.periodo!)) }
    if (quemResp) itens = itens.filter(i => casaNome(i.t.responsavel, quemResp))
    if (ws.length) {
      const hits = (i: Item) => { const txt = norm(`${i.t.titulo} ${i.t.descricao} ${i.t.andamento} ${i.t.contratante}`).split(' '); return ws.filter(w => txt.some(x => x.startsWith(SIGLAS.test(w) ? w : radical(w)))).length }
      const mx = Math.max(0, ...itens.map(hits)); itens = mx ? itens.filter(i => hits(i) === mx) : []
      const vistos = new Set<string>(); itens = itens.filter(i => { const k = `${norm(i.a.cliente)}|${norm(i.t.titulo)}`; if (vistos.has(k)) return false; vistos.add(k); return true })
    }
    itens.sort((x, y) => Number(vencido(y)) - Number(vencido(x)) || (x.t.prazo ?? '9').localeCompare(y.t.prazo ?? '9'))
    const base = quer.venc ? 'Tópicos vencidos' : quer.prazo ? 'Prazos dos tópicos' : modoDecisao ? 'O que as atas registram' : soAbertos ? 'Tópicos em aberto' : quer.concl ? 'Tópicos concluídos' : 'Tópicos das atas'
    const titulo = `${base}${c.empresa ? ` · ${c.empresa}` : ''}${ws.length ? ` · “${ws.join(' ')}”` : ''}${quemResp ? ` · resp.: ${quemResp}` : ''}`
    if (!itens.length) {
      // atas antigas (texto livre) ou assunto que só aparece no texto: cai na busca pelo conteúdo
      const nos = ws.length ? escolhidas.filter(({ a }) => ws.some(w => norm(a.conteudo).includes(SIGLAS.test(w) ? w : radical(w)))) : []
      if (nos.length) return resp({ titulo: `${titulo} (no texto das atas)`, valor: plural(nos.length, 'ata', 'atas'), limite: 6, fonte, acao, linhas: nos.slice(0, 12).map(({ f, a }) => ({ titulo: ataNome(a), direita: br(a.data), detalhe: [a.status, a.participantes ? `participantes: ${corta(a.participantes, 60)}` : null].filter(Boolean).join(' · '), link: `${f.link}?ata=${enc(a.id)}` })) })
      const semTopicos = escolhidas.every(({ a }) => !(a.topicos ?? []).length)
      return resp({ titulo, valor: '0 tópicos', texto: semTopicos ? 'As atas consideradas ainda não têm tópicos registrados (são texto livre). Abra a ata para ler.' : `Nenhum tópico encontrado${estadoAtual ? ' na ata mais recente' : ''}.`, fonte, acao })
    }
    const ref = (i: Item) => `Ata ${i.a.numero || '—'}${i.a.cliente ? ` · ${i.a.cliente}` : ''} · ${br(i.a.data)}${i.a.status ? ` · ${i.a.status}` : ''}`
    return resp({
      titulo, valor: plural(itens.length, 'tópico', 'tópicos'), limite: 6, fonte, acao,
      sub: estadoAtual ? `Considera a ata mais recente${fontes.some(f => f.ext) && !c.empresa ? ' de cada contratante' : ''}: ela leva os tópicos adiante de uma reunião para a outra.` : null,
      linhas: itens.slice(0, 40).map(i => ({
        titulo: i.t.titulo, direita: i.t.prazo ? br(i.t.prazo) : null, atrasado: vencido(i), link: `${i.f.link}?ata=${enc(i.a.id)}`,
        detalhe: [[ref(i), i.t.responsavel ? `resp.: ${i.t.responsavel}` : null, i.t.finalizado ? 'finalizado' : i.t.status || null, i.t.prazo && topicoAberto(i.t) ? quando(i.t.prazo, H) : null].filter(Boolean).join(' · '),
          i.t.andamento ? `Andamento: ${corta(i.t.andamento, 200)}` : null, i.t.descricao ? `Até aqui: ${corta(i.t.descricao, 200)}` : null].filter(Boolean).join('\n'),
      })),
    })
  }

  /** Cronogramas: término previsto, progresso, próxima etapa e prazo de uma etapa específica. */
  const CRONO_STOP = /^(cronogramas?|implantac\w*|prazos?|etapas?|termin\w*|quando|previsao|quanto|falta|proxim\w*|fase|atual|progresso|situacao|resumo|inicio|projeto|portal|conclu\w*|status|como|anda|esta|percentual|entrega\w*|finaliza\w*|acaba\w*)$/
  E_.cronograma_resumo = c => {
    if (!pode('cronogramas')) return negado('Cronogramas', 'cronogramas')
    const tb = c.bruto ?? c.t
    const acao = { rotulo: 'Abrir Cronogramas', link: '/cronogramas' }
    const etapas = D.cronogramas.filter(e => !e.grupo && (!c.empresa || mesmaEmpresa(e.cliente, c.empresa)))
    if (!etapas.length) return resp({ titulo: 'Cronogramas', texto: c.empresa ? `Não achei cronograma de ${c.empresa}.` : 'Ainda não há cronogramas cadastrados.', fonte: 'Cronogramas', acao })
    const porCrono = new Map<string, typeof etapas>()
    etapas.forEach(e => porCrono.set(e.cronoId, [...(porCrono.get(e.cronoId) ?? []), e]))
    const resumo = (es: typeof etapas) => {
      const abertas = es.filter(e => e.status !== 'concluido'), ok = es.length - abertas.length
      const fins = es.map(e => e.fim).filter((x): x is string => !!x).sort(), inis = es.map(e => e.ini).filter((x): x is string => !!x).sort()
      return { cliente: es[0].cliente, projeto: es[0].projeto, total: es.length, ok, abertas, atras: abertas.filter(e => e.atrasado), aguard: es.filter(e => e.status === 'aguardando'),
        termino: fins.length ? fins[fins.length - 1] : null, inicio: inis[0] ?? null, prox: abertas.slice().sort((a, b) => (a.fim ?? '9').localeCompare(b.fim ?? '9'))[0] ?? null }
    }
    const nomeEt = (e: (typeof etapas)[number]) => `${e.etapaId} ${e.titulo}`
    const linhaEt = (e: (typeof etapas)[number], comCliente: boolean) => ({
      titulo: `${comCliente ? `${e.cliente} · ` : ''}${nomeEt(e)}`, direita: e.fim ? br(e.fim) : null, atrasado: e.atrasado, link: '/cronogramas',
      detalhe: [e.statusTexto, e.resp ? `resp.: ${e.resp}` : null, e.ini || e.fim ? `${e.ini ? brCurto(e.ini) : '?'} a ${e.fim ? brCurto(e.fim) : '?'}` : null, e.fim && e.status !== 'concluido' ? quando(e.fim, H) : null].filter(Boolean).join(' · '),
    })
    const empNomes = new Set(c.empresa ? norm(c.empresa).split(' ') : [])
    const ws = termos(c.t).filter(w => !CRONO_STOP.test(w) && !empNomes.has(w))
    const nEt = tb.match(/\betapa (\d+(?:\.\d+)*)\b/)?.[1]
    const pedida = nEt ? etapas.filter(e => e.etapaId === nEt)
      : ws.length ? etapas.filter(e => ws.every(w => norm(e.titulo).split(' ').some(x => x.startsWith(SIGLAS.test(w) ? w : radical(w))))) : []
    const comCli = !c.empresa || porCrono.size > 1
    if (pedida.length && pedida.length <= 8) {
      const e0 = pedida[0]
      return resp({
        titulo: `Prazo da etapa${pedida.length > 1 ? 's' : ''} “${nEt ? nomeEt(e0) : ws.join(' ')}”${c.empresa ? ` · ${c.empresa}` : ''}`,
        valor: pedida.length === 1 && e0.fim ? `${br(e0.fim)} (${e0.status === 'concluido' ? 'concluída' : quando(e0.fim, H)})` : plural(pedida.length, 'etapa', 'etapas'),
        linhas: pedida.map(e => linhaEt(e, comCli)), limite: 6, fonte: 'Cronogramas', acao, chips: ['Quando termina o cronograma?'],
      })
    }
    const resumos = [...porCrono.values()].map(resumo).sort((a, b) => (a.termino ?? '9').localeCompare(b.termino ?? '9'))
    if (/proxima etapa|proximas etapas|em que (etapa|fase)|etapa atual|fase atual/.test(tb)) {
      const linhas = resumos.flatMap(r => { const em = r.abertas.filter(e => e.status === 'andamento'); return (em.length ? em : r.prox ? [r.prox] : []).map(e => linhaEt(e, comCli)) })
      return resp({ titulo: `Etapa atual do cronograma${c.empresa ? ` · ${c.empresa}` : ''}`, valor: linhas.length ? plural(linhas.length, 'etapa', 'etapas') : 'Todas concluídas', linhas, limite: 6, fonte: 'Cronogramas', acao })
    }
    if (resumos.length === 1) {
      const r = resumos[0]
      const encerrado = r.termino && r.termino < H && r.abertas.length
      return resp({
        titulo: `Cronograma · ${r.cliente}${r.projeto ? ` · ${r.projeto}` : ''}`,
        lead: r.termino ? `Término previsto em **${br(r.termino)}** (${quando(r.termino, H)}).${encerrado ? ` O prazo final já passou e ainda há ${plural(r.abertas.length, 'etapa em aberto', 'etapas em aberto')}.` : ''}` : 'Este cronograma ainda não tem datas definidas.',
        linhas: [
          { titulo: 'Progresso', direita: `${r.ok} de ${r.total} · ${pct(r.total ? r.ok / r.total : 0)}`, detalhe: r.inicio ? `Início em ${br(r.inicio)}` : null },
          ...(r.prox ? [{ ...linhaEt(r.prox, false), titulo: `Próxima etapa: ${nomeEt(r.prox)}` }] : []),
          ...(r.atras.length ? [{ titulo: 'Etapas atrasadas', direita: String(r.atras.length), atrasado: true, detalhe: r.atras.map(e => `${nomeEt(e)} (${br(e.fim ?? '')})`.replace(' ()', '')).join('\n') }] : []),
          ...(r.aguard.length ? [{ titulo: 'Aguardando o cliente', direita: String(r.aguard.length), detalhe: r.aguard.map(nomeEt).join('\n') }] : []),
        ], limite: 8, fonte: 'Cronogramas', acao, chips: [`Próxima etapa do cronograma${c.empresa ? ` da ${c.empresa}` : ''}`],
      })
    }
    return resp({
      titulo: 'Cronogramas · término previsto', valor: plural(resumos.length, 'cronograma', 'cronogramas'), limite: 8, fonte: 'Cronogramas', acao,
      linhas: resumos.map(r => ({ titulo: `${r.cliente}${r.projeto ? ` · ${r.projeto}` : ''}`, direita: r.termino ? br(r.termino) : 'sem data', atrasado: r.atras.length > 0, link: '/cronogramas',
        detalhe: [`${r.ok}/${r.total} etapas (${pct(r.total ? r.ok / r.total : 0)})`, r.atras.length ? plural(r.atras.length, 'etapa atrasada', 'etapas atrasadas') : null, r.prox ? `próxima: ${nomeEt(r.prox)}${r.prox.fim ? ` até ${brCurto(r.prox.fim)}` : ''}` : 'concluído'].filter(Boolean).join(' · ') })),
    })
  }

  /** Quem revisa BSA no dia ou no período, dia por dia (sem período: hoje). */
  E_.escala_bsa = c => {
    if (!pode('revisao')) return negado('Revisões BSA', 'revisao')
    const dHoje = H
    const ini = c.periodo?.ini ?? dHoje, fim = c.periodo?.fim ?? ini
    const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`
    const dia = (d: string) => `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8)).getDay()]} ${dm(d)}`
    const quem = (r: { tipo: string; pessoa: string; rotulo: string }) => r.tipo === 'holiday' ? `Feriado${r.rotulo ? ` · ${r.rotulo}` : ''}` : r.pessoa || 'sem revisor definido'
    const sel = D.escalaBsa.filter(r => r.data >= ini && r.data <= fim && (r.tipo !== 'weekend' || r.pessoa || ini === fim)).sort((a, b) => a.data.localeCompare(b.data))
    const base = { fonte: 'Revisões BSA · escala diária', acao: { rotulo: 'Abrir Revisões BSA', link: '/controle-revisao' }, chips: ['Quem revisa BSA essa semana?', 'Quem revisa BSA amanhã?'] }
    const quando = ini === fim ? (ini === dHoje ? `hoje (${dm(ini)})` : dia(ini)) : `de ${dm(ini)} a ${dm(fim)}`
    if (!sel.length) return resp({ ...base, titulo: `Revisor BSA ${quando}`, texto: 'A escala desse período ainda não foi preenchida em Revisões BSA.' })
    if (ini === fim) return resp({ ...base, titulo: `Revisor BSA ${quando}`, valor: sel[0].tipo === 'weekend' && !sel[0].pessoa ? 'Fim de semana, sem revisor' : quem(sel[0]) })
    return resp({ ...base, titulo: `Escala de revisão BSA ${quando}`, linhas: sel.map(r => ({ titulo: dia(r.data), direita: quem(r), atrasado: false })), limite: 31 })
  }

  const ROTAS_VALIDAS = new Set([...Object.keys(E_), ...Object.keys(MOD).map(k => 'mod:' + k)])

  function analisar(texto: string, contexto: Contexto) {
    const ultimo = contexto && ROTAS_VALIDAS.has(contexto.rota) ? contexto : null
    const prep = preparar(String(texto).slice(0, 500), VOCAB); const t = prep.t
    const emp = acharEmpresa(t)
    // o nome da empresa e números de CNPJ não podem ser relidos como data ("Hoje Serviços", "12.345.678/0001-90") nem como pessoa
    const tSemEmp = (emp ? t.replace(new RegExp(`\\b${escRe(emp.trecho)}\\b`), ' ') : t).replace(/\d{2}[ .]?\d{3}[ .]?\d{3}[ /]?\d{4}[ -]?\d{2}|\b\d{8,14}\b/g, ' ')
    const c: Ctx = { t, periodo: periodo(tSemEmp, hoje), empresa: emp?.nome ?? null, pessoa: acharPessoa(tSemEmp) }
    if (ultimo && /(mesmo|nesse|neste|desse|deste|no) periodo|mesma (epoca|data)/.test(t)) { c.periodo = c.periodo || ultimo.periodo; c.pessoa = c.pessoa || ultimo.pessoa; c.empresa = c.empresa || ultimo.empresa }
    const bruto = norm(texto)
    c.bruto = bruto // texto original normalizado: o pré-processamento tira palavras como "verificar" de c.t
    let rota = /\bajuda\b|o que (voce|tu) (sabe|faz|responde|consegue)|o que (posso|consigo|da para|da pra|eu posso) (perguntar|consultar|saber)|como (te |voce )?(uso|funciona)/.test(bruto) ? 'ajuda' : rotear(c)
    let continua = false
    const pedeDetalhe = !!ultimo && /^(quais|quem|que) (foram|sao|seriam|e|eram)( (essas|esses|elas|eles|isso))?$|^(lista|listagem|detalh\w*|abre|abrir|ver) (isso|essas|esses|tudo|elas|eles)$|^(detalhes|detalha|me da a lista|quais sao|quais|a lista|a listagem|listagem)$/.test(t)
    const n = t.split(' ').length
    const comecaCont = /^(e|e se|e quanto|e quantos|e quantas|e para|e no|e na|e em|e do|e da|e de|e os|e as|e o|e a|agora|e agora|mas|so que|tambem|idem)\b/.test(t)
    const pareceCont = !!ultimo && ((comecaCont && n <= 8) || (!rota && n <= 3 && !!(c.periodo || c.pessoa || c.empresa)) || ((rota === 'ficha' || rota === 'ficha_pessoa') && comecaCont) || (rota === 'agenda' && comecaCont && ultimo.rota !== 'agenda'))
    if (pareceCont && !pedeDetalhe && ultimo) {
      let base = ultimo.t
      for (const g of GRUPOS_CONT) { if (new RegExp(g.source).test(t)) base = base.replace(g, ' ') }
      c.t = (base + ' ' + t.replace(/^(e se|e agora|e|agora|mas|so que|tambem|idem)\s+/, '')).replace(/\s+/g, ' ').trim()
      c.periodo = c.periodo || ultimo.periodo; c.pessoa = c.pessoa || ultimo.pessoa; c.empresa = c.empresa || ultimo.empresa
      if (ultimo.rota === 'comparar') { const d = doisPeriodos(c.t); if (d) { c._dois = d; rota = 'comparar' } else rota = rotear({ ...c, _dois: null }) || ultimo.rota } else rota = ultimo.rota
      if (rota === 'comparar' && !c._dois) rota = rotear({ ...c }) || 'mod:designacoes'
      continua = true
    }
    if (pedeDetalhe && ultimo) {
      if (ultimo.rota === 'comparar') { c.t = ultimo.t.replace(/compar\w*|\bvs\b|versus|\bx\b/g, ' '); const d = doisPeriodos(ultimo.t); c.periodo = d ? d[0] : ultimo.periodo; rota = rotear({ ...c, _dois: null }); if (!rota || rota === 'comparar') rota = 'mod:designacoes' }
      else { c.t = ultimo.t; c.periodo = ultimo.periodo; c.pessoa = ultimo.pessoa; c.empresa = ultimo.empresa; rota = ultimo.rota }
    }
    return { prep, c, rota, continua }
  }

  /** Home Office e Ramais são respondidos a todos; o atalho para a tela só vai para quem a tem no menu. */
  const semAtalhoProibido = (r: Resposta): Resposta => {
    const barrado = (link?: string | null) => !!link && MODULES.some(m => m.path === link.split('?')[0] && !veModulo(U, m.id))
    return { ...r, acao: barrado(r.acao?.link) ? null : r.acao, linhas: r.linhas?.map(l => barrado(l.link) ? { ...l, link: undefined } : l) ?? r.linhas }
  }

  function perguntar(texto: string, contexto: Contexto = null): Resposta {
    const { prep, c, rota, continua } = analisar(texto, contexto)
    if (!c.t) return resp({ entendeu: false, texto: 'Escreva uma pergunta.', chips: CHIPS_INICIO })
    let r: Resposta | null = null
    if (rota && rota.startsWith('mod:')) r = consultaModulo(rota.slice(4), c)
    else if (rota) r = E_[rota](c)
    const correcoes = prep.fix.length ? prep.fix : undefined
    const pi = c.periodo ? { ini: c.periodo.ini, fim: c.periodo.fim } : null
    if (!r) {
      const b = buscaGeral(c.t)
      if (b) return { ...b, rota: 'busca', viaBusca: true, correcoes, contexto: contexto, periodoInterpretado: pi }
      return resp({ rota: null, entendeu: false, correcoes, texto: 'Ainda não sei responder isso e não achei essas palavras nos módulos que você pode ver. Anotei a pergunta para o catálogo ser ampliado.', sub: 'Tente reformular ou escolha uma destas:', chips: ['O que você sabe responder?', 'O que tenho pra hoje?', 'Resumo do dia'], contexto, periodoInterpretado: pi })
    }
    const novoCtx: Contexto = ['saudacao', 'agradece', 'ajuda', 'frase'].includes(rota!) ? contexto : { t: c.t, rota: rota!, periodo: c.periodo, pessoa: r.ref ?? c.pessoa, empresa: c.empresa }
    return { ...semAtalhoProibido(emBlocos(r, rota!, c)), rota: r.negado ? 'sem_acesso' : rota, continuando: continua || undefined, correcoes, contexto: novoCtx, periodoInterpretado: pi, chips: r.chips ?? [] }
  }

  /** Quais conjuntos de dados a pergunta precisa (para carregar só o necessário). */
  function necessidades(texto: string, contexto: Contexto): ChaveDados[] {
    const { rota } = analisar(texto, contexto)
    const tudoPermitido = (): ChaveDados[] => [...new Set(Object.values(MOD).filter(M => !M.desativado && pode(M.sistema)).flatMap(M => M.necessidades).concat(['contratantes', 'pessoas']))]
    if (!rota) return tudoPermitido()
    const dosBlocos = (): ChaveDados[] => ['contratantes', 'emails', 'manuais', 'observacoes', ...EXTRAS.filter(k => pode(MOD[k].sistema)).flatMap(k => MOD[k].necessidades)]
    if (['mod:emails', 'mod:manuais', 'mod:observacoes'].includes(rota)) return [...new Set<ChaveDados>([...dosBlocos(), 'pessoas'])]
    if (rota === 'ficha') return [...new Set<ChaveDados>([...dosBlocos(), 'revisoesBsa', 'revisoesTrainee', 'pessoas'])]
    if (rota.startsWith('mod:')) return [...new Set<ChaveDados>([...MOD[rota.slice(4)].necessidades, 'pessoas'])]
    const MAPA: Record<string, ChaveDados[]> = {
      saudacao: [], agradece: [], ajuda: [], frase: ['frase'], pdi_privado: [], cafe: ['cafe', 'pessoas'],
      coletivas: ['contratantes'], presenca: ['pessoas', 'homeOffice', 'ferias'], ferias: ['ferias', 'pessoas'], aniversarios: ['aniversarios', 'pessoas'], ramal: ['ramais', 'pessoas'],
      ciencia: ['legislacoes', 'designacoes', 'enquetes'],
      pdi_conversas: ['pdis', 'pdiCiclos', 'pdiAcoes'],
      atrasados: ['designacoes', 'pdis', 'pdiAcoes', 'lembretes', 'legislacoes', 'pessoas'],
      contratantes: ['contratantes'], escala_bsa: ['escalaBsa'], manual_criterios: ['manuais', 'pessoas'], ata_topicos: ['atas', 'atasContratantes', 'pessoas'], cronograma_resumo: ['cronogramas'],
      ficha_pessoa: ['pessoas', 'ramais', 'aniversarios', 'homeOffice', 'ferias', 'designacoes', 'prioridades', 'pdis', 'pdiCiclos'],
      agenda: ['cafe', 'designacoes', 'lembretes', 'pdis', 'pdiAcoes', 'pdiCiclos', 'enquetes', 'ferias', 'homeOffice', 'aniversarios', 'pessoas'],
      resumo: ['homeOffice', 'ferias', 'aniversarios', 'designacoes', 'prioridades', 'legislacoes', 'enquetes', 'lembretes', 'revisoesBsa', 'revisoesTrainee', 'sugestoes'],
      comparar: ['designacoes', 'revisoesBsa', 'revisoesTrainee', 'sugestoes'],
    }
    return MAPA[rota] ?? tudoPermitido()
  }

  return { perguntar, necessidades, CHIPS_INICIO, hoje: H }
}

/** Texto plano da resposta (testes com tem:/nao: e depuração). */
export function textoPlano(r: Resposta): string {
  const p: string[] = []
  if (r.correcoes?.length) p.push(`Entendi ${r.correcoes.map(([a, b]) => `“${a}” como “${b}”`).join(', ')}.`)
  if (r.continuando) p.push('Continuando a pergunta anterior')
  for (const k of ['lead', 'aviso', 'titulo', 'valor', 'sub', 'texto'] as const) if (r[k]) p.push(String(r[k]).replace(/\*\*/g, ''))
  r.barras?.forEach(b => p.push(`${b.rotulo} ${b.texto}`))
  const lim = r.limite ?? 8
  r.linhas?.slice(0, lim).forEach(l => p.push([l.titulo, l.direita, l.detalhe].filter(Boolean).join(' ')))
  if (r.linhas && r.linhas.length > lim) p.push(`e mais ${r.linhas.length - lim}`)
  for (const s of [...(r.antes ?? []), ...(r.depois ?? [])]) p.push(s.titulo, ...s.linhas.slice(0, 6).map(l => [l.titulo, l.detalhe].filter(Boolean).join(' ')))
  if (r.periodo) p.push(`Período: ${r.periodo}`)
  if (r.fonte) p.push(`Fonte: ${r.fonte}`)
  return p.join(' | ')
}

/** Todo o conteúdo da resposta, inclusive linhas além do limite (para testes de vazamento). */
export function textoCompleto(r: Resposta): string {
  return [textoPlano(r), ...[...(r.antes ?? []), ...(r.depois ?? [])].flatMap(s => s.linhas).concat(r.linhas ?? []).map(l => [l.titulo, l.direita, l.detalhe].filter(Boolean).join(' '))].join(' | ')
}

export { veModulo }

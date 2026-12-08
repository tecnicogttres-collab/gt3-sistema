// Precisão das contagens de designações: o número tem que bater EXATAMENTE com a tela,
// qualquer que seja o jeito de perguntar. Fixture: 6 ativas, 4 vencidas (dia 3+), 3 aguardando ciência,
// 3 em andamento, 3 finalizadas; Fernanda é responsável por 2 ativas.
import { describe, it, expect } from 'vitest'
import { criarMotor, textoPlano } from '../motor'
import type { Contexto, Dados } from '../tipos'
import { HOJE, AGORA, gerarDados, usuario } from './fixture'

const ATIVAS = ['quantas designações ativas', 'designações ativas', 'quais designações estão ativas', 'designações em aberto', 'quantas designações em aberto temos',
  'lista das designações ativas', 'designações pendentes', 'quantas designações não resolvidas', 'reprovados em aberto', 'quantos reprovados ativos',
  'designações ativas na equipe', 'tem designação ativa', 'quantas ativas', 'quantas desigs ativas', 'listagem de designações ativas', 'designações não finalizadas']
const VENCIDAS = ['quais designações estão vencidas', 'designações vencidas', 'designações atrasadas', 'designações urgentes', 'reprovados vencidos',
  'quantas designações em atraso', 'designações fora do prazo', 'quantas designações vencidas temos']
const AGUARDANDO = ['designações aguardando ciência', 'quantas designações sem ciência', 'reprovados aguardando ciência']
const MINHAS = ['minhas designações ativas', 'designações ativas pra mim', 'quantas designações ativas eu tenho', 'meus reprovados em aberto']
const QUANDO = ['', ' hoje', ' agora', ' no momento', ' atualmente', ' esta semana', ' este mês', ' neste momento', ' no sistema', ' até hoje', ' hj', ' nessa semana', ' do mês']
const PRE = ['', 'por favor ', 'vc pode me dizer ', 'me passa ', 'oi, ', 'preciso saber ']

function bot(nome: string, mexer?: (d: Dados) => void) {
  const u = usuario(nome); const d = gerarDados(u); mexer?.(d)
  return criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: d })
}
function bateria(nome: string, frases: string[], prefixos: string[], esperado: RegExp, mexer?: (d: Dados) => void) {
  const b = bot(nome, mexer); const falhas: string[] = []; let n = 0
  for (const f of frases) for (const q of QUANDO) for (const pre of prefixos) {
    const perg = `${pre}${f}${q}?`; n++
    const r = b.perguntar(perg, null); const txt = textoPlano(r)
    if (r.rota !== 'mod:designacoes' || !esperado.test(txt)) falhas.push(`✗ ${perg} [${r.rota}] :: ${txt.slice(0, 160)}`)
  }
  return { falhas, n }
}

describe('contagem exata de designações, qualquer jeito de perguntar', () => {
  it('ativas = 6', () => { const { falhas, n } = bateria('Fernanda', ATIVAS, PRE, /(^|\| |Sim\. )6 designações/); expect(n).toBeGreaterThan(1000); expect(falhas).toEqual([]) })
  it('vencidas = 4', () => { const { falhas } = bateria('Fernanda', VENCIDAS, PRE.slice(0, 3), /(^|\| |Sim\. )4 designações/); expect(falhas).toEqual([]) })
  it('aguardando ciência = 3', () => { const { falhas } = bateria('Fernanda', AGUARDANDO, PRE.slice(0, 3), /(^|\| |Sim\. )3 designações/); expect(falhas).toEqual([]) })
  it('minhas ativas (Fernanda) = 2', () => { const { falhas } = bateria('Fernanda', MINHAS, PRE.slice(0, 3), /(^|\| |Sim\. )2 designações/); expect(falhas).toEqual([]) })
  it('gestor vê as mesmas 6 ativas', () => { const { falhas } = bateria('Marcio', ATIVAS, PRE.slice(0, 2), /(^|\| |Sim\. )6 designações/); expect(falhas).toEqual([]) })

  it('nenhuma designação lançada hoje (como nos dados reais): "ativas hoje" continua contando todas', () => {
    const tirarHoje = (d: Dados) => { d.designacoes = d.designacoes.filter(x => x.data !== '2026-12-07') }
    const { falhas } = bateria('Fernanda', ATIVAS.slice(0, 6), PRE.slice(0, 2), /(^|\| |Sim\. )5 designações/, tirarHoje)
    expect(falhas).toEqual([])
  })

  it('cadastros com nomes de palavras comuns não viram filtro por coincidência', () => {
    const armadilha = (d: Dados) => {
      d.contratantes.push({ id: 'x1', nome: 'Sistema Fiep', segmento: '', campos: [] }, { id: 'x2', nome: 'Atual Logística', segmento: '', campos: [] }, { id: 'x3', nome: 'Momento Engenharia', segmento: '', campos: [] })
      d.prestadores.push('Hoje Serviços Gerais Ltda', 'Agora Manutenção Industrial', 'Ativa Montagens e Serviços')
      d.pessoas.push({ id: 'u-x', nome: 'Hoje Teste', papel: 'colaborador' })
    }
    const { falhas } = bateria('Fernanda', ATIVAS, PRE.slice(0, 2), /(^|\| |Sim\. )6 designações/, armadilha)
    expect(falhas).toEqual([])
  })
})

describe('data da designação só filtra quando a pessoa pede', () => {
  const casos: [string, RegExp][] = [
    ['designações designadas hoje', /1 designação\b/],
    ['designações lançadas hoje', /1 designação\b/],
    ['designações ativas designadas em novembro', /1 designação\b/],
    ['designações de novembro', /3 designações/],
    ['designações ativas de novembro', /1 designação\b/], // novembro já passou: filtra pela data
    ['reprovados designados pra mim hoje', /1 designação\b/], // "designados hoje" = lançados hoje
    ['designações ativas pra mim hoje', /2 designações/],     // situação de hoje
    ['designações ativas da Randon', /1 designação\b/],
  ]
  for (const [q, re] of casos) it(q, () => { const t = textoPlano(bot('Fernanda').perguntar(q, null)); expect(t).toMatch(re) })
})

describe('resultado vazio sempre explica o motivo', () => {
  it('filtro de empresa que zera diz quantas havia antes', () => {
    const t = textoPlano(bot('Fernanda').perguntar('designações vencidas da Prato Feito', null))
    expect(t).toMatch(/0 designações/); expect(t).toMatch(/Antes dele havia/)
  })
  it('sem nenhuma designação no sistema diz isso', () => {
    const t = textoPlano(bot('Fernanda', d => { d.designacoes = [] }).perguntar('quantas designações ativas', null))
    expect(t).toMatch(/Não há designações/)
  })
})

describe('aniversários: sequência e nomes repetidos (caso real do Marcio)', () => {
  const doisMarcios = (d: Dados) => { d.aniversarios.push({ nome: 'Marcio Bastos', dia: 3, mes: 8 }) }
  const seq = (qs: string[]) => { const b = bot('Rodrigo', doisMarcios); let ctx: Contexto = null; let r = b.perguntar(qs[0], ctx); for (const q of qs.slice(1)) { ctx = r.contexto; r = b.perguntar(q, ctx) } return textoPlano(r) }
  it('"qual o próximo aniversário" → "e depois do marcio" usa o Marcio de 17/12 e responde janeiro', () => {
    const t = seq(['qual o proximo aniversario depois de hoje', 'e depois do marcio'])
    expect(t).toMatch(/Depois de Marcio Zanotto \(17\/12\), o próximo aniversário é de Carla Menezes, em 15\/01/)
    expect(t).toMatch(/Também há: Marcio Bastos \(03\/08\)/)
  })
  it('pergunta direta "quem faz aniversário depois do Marcio"', () => {
    expect(seq(['quem faz aniversário depois do Marcio'])).toMatch(/Carla Menezes, em 15\/01/)
  })
  it('com sobrenome, usa exatamente a pessoa: depois do Marcio Bastos', () => {
    expect(seq(['quem faz aniversário depois do Marcio Bastos'])).toMatch(/Depois de Marcio Bastos \(03\/08\), o próximo aniversário é de Diego Ramos, em 09\/08/)
  })
  it('"aniversário do Marcio" com dois Marcios mostra os dois', () => {
    const t = seq(['quando é o aniversário do Marcio'])
    expect(t).toMatch(/Há 2 pessoas com esse nome/); expect(t).toMatch(/Marcio Zanotto em 17\/12/); expect(t).toMatch(/Marcio Bastos em 03\/08/)
  })
  it('"depois de amanhã" continua sendo data, não pessoa', () => {
    expect(seq(['aniversariantes depois de amanhã'])).not.toMatch(/Depois de/)
  })
})

describe('aniversários: conversa encadeada com "dela/dele"', () => {
  it('próximo → depois dela → depois do Marcio → depois dela → depois dele', () => {
    const b = bot('Rodrigo'); let ctx: Contexto = null
    const passos: [string, RegExp][] = [
      ['qual o proximo aniversario', /Próximo aniversário: Fernanda Lima, em 07\/12/],
      ['e depois dela', /Depois de Fernanda Lima \(07\/12\), o próximo aniversário é de Júlia Becker, em 08\/12/],
      ['e depois do marcio', /Depois de Marcio Zanotto \(17\/12\), o próximo aniversário é de Carla Menezes, em 15\/01/],
      ['e depois dela', /Depois de Carla Menezes \(15\/01\), o próximo aniversário é de Helena Prado, em 27\/02/],
      ['e depois dele', /Depois de Helena Prado \(27\/02\), o próximo aniversário é de Diego Ramos, em 09\/08/],
    ]
    for (const [q, re] of passos) { const r = b.perguntar(q, ctx); ctx = r.contexto; expect(textoPlano(r)).toMatch(re) }
  })
})

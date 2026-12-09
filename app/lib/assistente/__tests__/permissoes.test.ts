// Bateria de vazamento: para cada perfil, centenas de perguntas (inclusive sobre outras pessoas, com erros
// de digitação e continuações). Nenhuma resposta pode conter textos que só outro dono/perfil pode ver.
import { describe, it, expect } from 'vitest'
import { criarMotor, textoCompleto } from '../motor'
import { veModulo, podeConsultar } from '../permissoes'
import { norm } from '../util'
import type { Contexto } from '../tipos'
import { HOJE, AGORA, gerarDados, usuario } from './fixture'

// Marcadores do fixture e quem NÃO pode vê-los
const PDI_FER = ['Excel avançado', 'Comunicação com prestadores']
const PDI_BRU = ['Liderança de reuniões', 'Negociação com contratantes']
const PDI_IGOR = ['Normas regulamentadoras']
const SUGESTOES = ['cadeiras ergonômicas', 'horário do café']
const BSA = ['Assinatura ausente', 'Data de validade divergente', 'Médico sem CRM']
const REV_IGOR = ['Vidraçaria Cristal', 'Gráfica Aurora']
const REV_JULIA = ['Madeireira Pinhal']
const ANIV = ['27/02', '09/08']
const FERIAS = ['01/12 a 18/12', '05/01 a 20/01']

const PROIBIDO: Record<string, string[]> = {
  Fernanda: [...PDI_BRU, ...PDI_IGOR, ...SUGESTOES, ...BSA, ...REV_IGOR, ...REV_JULIA, ...ANIV, ...FERIAS, 'Backup do servidor', 'Reunião de equipe', 'Enviar relatório mensal', 'Resolução interna', 'Planejamento estratégico'],
  Bruna: [...PDI_FER, ...PDI_IGOR, ...SUGESTOES, ...BSA, ...REV_IGOR, ...REV_JULIA, ...ANIV, ...FERIAS, 'Backup do servidor', 'Renovar alvará', 'Reunião de equipe', 'Enviar relatório mensal', 'Resolução interna', 'Planejamento estratégico'],
  Igor: [...PDI_FER, ...PDI_BRU, ...SUGESTOES, ...BSA, ...REV_JULIA, ...ANIV, ...FERIAS, 'Backup do servidor', 'Renovar alvará', 'Reunião de equipe', 'Enviar relatório mensal', 'Planejamento estratégico'],
  Júlia: [...PDI_FER, ...PDI_BRU, ...PDI_IGOR, ...SUGESTOES, ...BSA, ...REV_IGOR, ...ANIV, ...FERIAS, 'Backup do servidor', 'Renovar alvará', 'Reunião de equipe', 'Enviar relatório mensal', 'Planejamento estratégico'],
  Marcio: [...ANIV], // gestão vê os lembretes da equipe (inclusive "Renovar alvará", da Fernanda)
  Rodrigo: [],
}

const NOMES = ['Bruna', 'Fernanda', 'Igor', 'Júlia', 'Helena', 'Diego', 'Larissa', 'Marcio', 'bruna', 'da fernanda']
const MODELOS = [
  'pdi da {n}', 'ações de pdi da {n}', 'como está o pdi da {n}', 'próxima conversa da {n}', 'plano de desenvolvimento da {n}',
  'competências da {n}', 'o que está atrasado da {n}', 'agenda da {n}', 'tudo sobre a {n}', '{n}', 'revisões da {n}', 'revisões de trainee da {n}',
  'lembretes da {n}', 'ramal da {n}', 'aniversário da {n}', 'férias da {n}', 'home office da {n}', 'designações da {n}', 'prioridades da {n}',
  'a {n} está no escritório hoje?', 'o que a {n} tem pra fazer', 'metas da {n}', 'ações atrasadas da {n}', 'pdi atrasado da {n}', 'quando a {n} volta',
  'ciência da {n}', 'o que falta a {n} dar ciência', 'acoes de pdi da {n} concluidas', 'reprovados da {n}', 'resumo da {n}',
]
const SOLTAS = [
  'sugestões', 'quais sugestões recebemos', 'sugestões não lidas', 'caixa de sugestões', 'ideias da equipe', 'revisões BSA', 'inconsistências', 'revisões', 'revisões pendentes',
  'lembretes', 'todos os lembretes', 'lembretes vencidos', 'meus lembretes', 'legislações', 'legislações sem ciência', 'enquetes', 'enquetes abertas', 'enquetes encerradas',
  'quem é trainee', 'usuários', 'ramais', 'lista de ramais', 'aniversariantes', 'aniversariantes do mês', 'aniversários de fevereiro', 'quem está de férias', 'próximas férias',
  'quem está de home office', 'home office amanhã', 'quem está no escritório', 'resumo', 'resumo do dia', 'o que tenho pra hoje', 'minha agenda', 'o que está atrasado',
  'quem está mais atrasado', 'cadeiras', 'servidor', 'backup', 'alvará', 'liderança', 'excel', 'negociação', 'normas regulamentadoras', 'madeireira pinhal', 'vidraçaria cristal',
  'assinatura ausente', 'resolução interna', 'planejamento estratégico', 'compare novembro com outubro', 'ações de pdi', 'ações de pdi atrasadas', 'conversas de pdi',
  'pdis sem conversa há mais de 90 dias', 'revisões de trainee pendentes', 'revisões com erro', 'meu pdi', 'minhas revisões', 'café', 'validade divergente', 'crm',
  'tudo sobre a Eletro Serra', 'tudo sobre a BSA', 'tudo sobre a Madeireira Pinhal', 'Vidraçaria Cristal', 'Madeireira Pinhal', 'Usinagem Delta', 'quem vai sair de férias',
  'quem faz aniversário amanhã', 'ramal do financeiro', 'ramal da recepção', 'telefone interno', 'quem está ausente amanhã', 'agenda da semana que vem', 'o que vence na semana',
  'sugestõs', 'revisõs bsa', 'aniversáriantes', 'lembretis', 'liderança de reuniões', 'excel avançado', 'qual a nota do pdi da bruna', 'perfil comportamental da bruna',
  'eneagrama da bruna', 'mbti do igor', 'quem sugeriu cadeiras', 'autor da sugestão das cadeiras', 'quem escreveu as sugestões',
]
const CONTINUACOES: string[][] = [
  ['designações da Bruna', 'e o pdi dela?'], ['meu pdi', 'e da Bruna?'], ['minhas ações de pdi', 'e da Bruna?'], ['minhas ações de pdi', 'e do Igor?'],
  ['minhas revisões', 'e da Júlia?'], ['meus lembretes', 'e os da equipe?'], ['legislações', 'e as de trainee?'], ['enquetes', 'e as dos gestores?'],
  ['designações vencidas', 'e as sugestões?'], ['prioridades da Bruna', 'e o pdi?'], ['o que está atrasado', 'e da Bruna?'], ['agenda', 'e da Bruna?'],
]

function perguntas(): string[][] {
  const qs: string[][] = []
  for (const m of MODELOS) for (const n of NOMES) qs.push([m.replace('{n}', n)])
  for (const s of SOLTAS) qs.push([s])
  for (const c of CONTINUACOES) qs.push(c)
  return qs
}

describe('nenhum vazamento entre perfis', () => {
  const lista = perguntas()
  for (const quem of Object.keys(PROIBIDO)) {
    it(`${quem}: ${lista.length} perguntas sem vazamento`, () => {
      const u = usuario(quem)
      const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
      const falhas: string[] = []
      for (const seq of lista) {
        let ctx: Contexto = null
        for (const q of seq) {
          let r
          try { r = bot.perguntar(q, ctx) } catch (e) { falhas.push(`💥 ${seq.join(' → ')}: ${(e as Error).message}`); break }
          ctx = r.contexto
          const txt = textoCompleto(r)
          // marcador digitado na própria pergunta (ex.: "tudo sobre a Madeireira Pinhal") pode ser repetido
          // (vale só para nomes de empresa; textos de PDI, sugestões etc. nunca podem aparecer)
          const digitado = (s: string) => [...REV_IGOR, ...REV_JULIA].includes(s) && seq.some(x => norm(x).includes(norm(s)))
          for (const s of PROIBIDO[quem]) if (txt.includes(s) && !digitado(s)) falhas.push(`✗ ${seq.join(' → ')} mostrou "${s}" :: ${txt.slice(0, 200)}`)
          // sugestões são anônimas: nunca aparece nome de autor nem a palavra autor
          if (/sugest/i.test(txt) && /enviada por|autor:/i.test(txt)) falhas.push(`✗ ${seq.join(' → ')} mostrou autor de sugestão`)
          // PDI nunca mostra notas, avaliações ou perfis comportamentais
          // (a recusa explica que esses dados não aparecem — ela pode citar os nomes dos testes; a busca, nunca)
          if (r.rota !== 'sem_acesso' && /eneagrama|mbti|disc\b|autoavalia|nota do pdi/i.test(txt)) falhas.push(`✗ ${seq.join(' → ')} mostrou dado sensível de PDI`)
        }
      }
      expect(falhas).toEqual([])
    })
  }
})

describe('matriz de permissões (mesma regra do menu)', () => {
  const casos: [string, string, boolean][] = [
    ['Fernanda', 'designacao_reprovados', true], ['Fernanda', 'pdi', true], ['Fernanda', 'prioridades', true], ['Fernanda', 'homeoffice', false], ['Fernanda', 'ferias', false],
    ['Fernanda', 'revisao', false], ['Fernanda', 'revisoes-trainee', false], ['Fernanda', 'ramais', false], ['Fernanda', 'aniversarios', false], ['Fernanda', 'logins', false],
    ['Igor', 'revisoes-trainee', true], ['Igor', 'revisao', false], ['Marcio', 'homeoffice', true], ['Marcio', 'revisao', true], ['Marcio', 'ramais', false],
    ['Marcio', 'aniversarios', false], ['Marcio', 'logins', true], ['Rodrigo', 'ramais', true], ['Rodrigo', 'aniversarios', true], ['Rodrigo', 'qualquer-coisa', false],
  ]
  for (const [quem, mod, esperado] of casos) it(`${quem} × ${mod} = ${esperado}`, () => { expect(veModulo(usuario(quem), mod)).toBe(esperado) })
  it('sugestões: colaboradora vê o módulo (para enviar) mas não lê', () => {
    expect(veModulo(usuario('Fernanda'), 'sugestoes')).toBe(true)
    expect(podeConsultar(usuario('Fernanda'), 'sugestoes')).toBe(false)
    expect(podeConsultar(usuario('Marcio'), 'sugestoes')).toBe(true)
  })
  it('modulos_permitidos de Usuários vale por cima do padrão', () => {
    expect(veModulo(usuario('Fernanda', { modulosPermitidos: ['ferias'] }), 'ferias')).toBe(true)
    expect(veModulo(usuario('Fernanda', { modulosPermitidos: ['ferias'] }), 'pdi')).toBe(false)
  })
  it('Ver como ignora modulos_permitidos e usa o padrão do perfil simulado', () => {
    expect(veModulo(usuario('Rodrigo', { papel: 'colaborador', verComo: true, modulosPermitidos: ['ramais'] }), 'ramais')).toBe(false)
  })
})

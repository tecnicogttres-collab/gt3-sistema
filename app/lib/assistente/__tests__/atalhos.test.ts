// Atalhos: cada resposta leva à tela certa (e só a telas que o perfil pode abrir).
import { describe, it, expect } from 'vitest'
import { criarMotor, textoPlano } from '../motor'
import { veModulo } from '../permissoes'
import { MODULES } from '../../modules'
import type { Contexto, Resposta } from '../tipos'
import { HOJE, AGORA, gerarDados, usuario } from './fixture'

function perguntar(quem: string, q: string | string[]): Resposta {
  const u = usuario(quem); const b = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
  let ctx: Contexto = null; let r!: Resposta
  for (const x of ([] as string[]).concat(q)) { r = b.perguntar(x, ctx); ctx = r.contexto }
  return r
}
const links = (r: Resposta) => [r.acao?.link, ...(r.linhas ?? []).map(l => l.link)].filter(Boolean) as string[]

describe('atalho direto para o registro', () => {
  const casos: [string, string, RegExp, RegExp?][] = [
    // [quem, pergunta, link esperado na ação principal, texto esperado]
    ['Fernanda', 'a empresa ABC tem workflow de PGR?', /^\/workflow-programas\?analise=wf1$/, /Sim\. 1 análise/],
    ['Fernanda', 'a ABC tem workflow de LTCAT?', /^\/workflow-programas\?analise=wf2$/, /Em análise/],
    ['Fernanda', 'a ABC tem análise de PCMSO?', /analise=wf1$/, /Sim\./],
    ['Fernanda', 'workflow da Transportes Silva', /analise=wf3$/, /reprovação/],
    ['Fernanda', 'análises de PGR reprovadas', /analise=wf3$/, /1 análise/],
    ['Fernanda', 'workflows em andamento', /analise=wf2$/, /1 análise/],
    ['Fernanda', 'workflow em análise', /analise=wf2$/, /1 análise/],
    ['Fernanda', 'tem análise de pcmso da Eletro Serra?', /analise=wf4$/, /Sim\./],
    ['Fernanda', 'workflow do cnpj 98765432', /analise=wf3$/],
    ['Fernanda', 'a Prato Feito tem workflow?', /^\/workflow-programas$/, /Não\./],
    ['Fernanda', 'designações da Construtora Alfa', /^\/designacao-reprovados\?d=d8$/, /1 designação/],
    ['Fernanda', 'designação vencida da Larissa', /^\/designacao-reprovados\?d=d5$/],
    ['Fernanda', 'designações aguardando ciência da Metalúrgica Caxias', /\?d=d3$/],
    ['Fernanda', 'designações de caxias', /\?d=d3$/],
    ['Fernanda', 'designações vencidas', /^\/designacao-reprovados$/, /4 designações/],
    ['Fernanda', 'observações de PGR inventário', /^\/observacoes\?cat=PGR%20%26%20PCMSO%20%26%20LTCAT&subtab=PGR%20%26%20PCMSO%20%26%20LTCAT&obs=o1$/],
    ['Fernanda', 'meus lembretes', /^\/lembretes\?highlight=l3$/],
    ['Fernanda', 'enquetes que não respondi', /^\/enquetes\?enquete=e1$/],
    ['Fernanda', 'retorno de NR 35', /^\/retorno-de-nr$/, /Reciclagem a cada 2 anos/],
    ['Fernanda', 'quais NRs pedem reciclagem', /^\/retorno-de-nr$/, /NR 35/],
    ['Marcio', 'pdi da Bruna', /./, /20\/12\/2026/],
    ['Rodrigo', 'qual o próximo aniversário esse mês', /^\/aniversarios$/, /Próximo aniversário: Fernanda Lima, em 07\/12 \(hoje\)/],
    ['Rodrigo', 'próximos aniversários', /^\/aniversarios$/, /Marcio Zanotto/],
    ['Rodrigo', 'quando é o aniversário do Marcio', /./, /17\/12/],
    ['Fernanda', 'tudo sobre a ABC', /analise=wf2$|analise=wf1$/, /Workflow/],
  ]
  for (const [quem, q, re, txt] of casos) it(`[${quem}] ${q}`, () => {
    const r = perguntar(quem, q)
    expect(r.acao?.link ?? '', textoPlano(r)).toMatch(re)
    if (txt) expect(textoPlano(r)).toMatch(txt)
  })

  it('PDI: gestão vai ao PDI da pessoa; colaborador ao próprio', () => {
    expect(links(perguntar('Marcio', 'ações de pdi da Bruna'))).toContain('/pdi/pdi-bru')
    expect(links(perguntar('Fernanda', 'minhas ações de pdi')).every(l => l === '/pdi')).toBe(true)
  })
  it('ficha da empresa: cada designação ativa tem o link do card', () => {
    const r = perguntar('Fernanda', 'tudo sobre a Prato Feito')
    expect(links(r)).toEqual(expect.arrayContaining(['/designacao-reprovados?d=d1', '/designacao-reprovados?d=d4']))
  })
  it('o que está atrasado: cada item leva ao registro', () => {
    const r = perguntar('Fernanda', 'o que está atrasado?')
    expect(links(r)).toEqual(expect.arrayContaining(['/designacao-reprovados?d=d2', '/pdi']))
    expect(links(r)).not.toContain('/lembretes?highlight=l1') // lembrete de outra pessoa não é da Fernanda
    expect(links(perguntar('Marcio', 'o que está atrasado?'))).toContain('/lembretes?highlight=l1')
  })
})

describe('todo link é de tela existente e permitida ao perfil', () => {
  const caminhos = MODULES.map(m => m.path)
  const moduloDoLink = (l: string) => MODULES.filter(m => l === m.path || l.startsWith(m.path + '?') || l.startsWith(m.path + '/')).sort((a, b) => b.path.length - a.path.length)[0]
  const PERGUNTAS = [
    'designações', 'designações vencidas', 'designações da Bruna', 'tudo sobre a Marcopolo', 'tudo sobre a ABC', 'workflow da ABC', 'análises reprovadas',
    'prioridades', 'lembretes', 'enquetes', 'legislações', 'sugestões', 'observações de PGR', 'retorno de NR 35', 'manuais', 'e-mails padrão',
    'questionários', 'quem é trainee', 'home office hoje', 'quem está de férias', 'ramais', 'aniversariantes', 'revisões BSA', 'revisões de trainee',
    'meu pdi', 'pdi da Bruna', 'ações de pdi', 'o que está atrasado', 'minha agenda', 'o que falta eu dar ciência', 'resumo do dia', 'contratantes',
    'quem está no escritório', 'telefone da Volare', 'eneagrama da Bruna', 'designações vencidas por responsável', 'próximas conversas de pdi',
  ]
  for (const quem of ['Fernanda', 'Bruna', 'Igor', 'Júlia', 'Marcio', 'Rodrigo']) {
    it(quem, () => {
      const u = usuario(quem); const falhas: string[] = []
      for (const q of PERGUNTAS) {
        const r = perguntar(quem, q)
        for (const l of links(r)) {
          const m = moduloDoLink(l)
          if (!l.startsWith('/') || !m || !caminhos.includes(m.path)) falhas.push(`${q}: link inválido ${l}`)
          else if (!veModulo(u, m.id)) falhas.push(`${q}: link para módulo sem acesso ${l}`)
        }
        // Home Office é respondido a todos; sem o módulo no menu, as linhas vêm sem atalho
        if (r.rota?.startsWith('mod:') && !(r.rota === 'mod:homeOffice' && !veModulo(u, 'homeoffice')) && !r.negado && (r.linhas ?? []).some(x => !x.link)) falhas.push(`${q}: linha sem atalho`)
      }
      expect(falhas).toEqual([])
    })
  }
})

describe('buscas interligadas (sugestões da mesma empresa/pessoa)', () => {
  it('designações de uma empresa sugerem o Workflow e a ficha dela, e a sugestão funciona', () => {
    const r = perguntar('Fernanda', 'designações da Prato Feito')
    expect(r.chips).toEqual(expect.arrayContaining(['Workflow da Prato Feito Alimentação', 'Tudo sobre a Prato Feito Alimentação']))
    expect(perguntar('Fernanda', 'Workflow da Prato Feito Alimentação').rota).toBe('mod:workflow')
    expect(perguntar('Fernanda', 'Tudo sobre a Prato Feito Alimentação').rota).toBe('ficha')
  })
  it('workflow de uma empresa sugere as designações dela', () => {
    expect(perguntar('Fernanda', 'workflow da ABC').chips).toContain('Designações da ABC Montagens')
  })
})

describe('Café (caso real: "quem faz o café essa semana")', () => {
  const casos: [string, string, RegExp][] = [
    ['Fernanda', 'quem faz o café essa semana', /Café da semana de 07\/12 a 11\/12: manhã Marcio Z, tarde Helena/],
    ['Fernanda', 'quem faz o café essa semana', /Helena \(férias/],
    ['Igor', 'quem faz o café de manhã', /manhã Marcio Z\./],
    ['Fernanda', 'quando é minha vez do café', /Sua próxima vez no café: semana de 14\/12 a 18\/12, turno da manhã/],
    ['Marcio', 'quando o Marcio faz café', /semana de 07\/12 a 11\/12, turno da manhã \(é esta semana\)/],
    ['Fernanda', 'quem faz o café no sábado', /fim de semana/],
    ['Fernanda', 'café de 04/01', /ainda não foi preenchida/],
  ]
  for (const [quem, q, re] of casos) it(`[${quem}] ${q}`, () => {
    const r = perguntar(quem, q); expect(r.rota).toBe('cafe'); expect(textoPlano(r)).toMatch(re); expect(r.acao?.link).toBe('/cafe')
  })
  it('a agenda pessoal mostra a semana de café', () => {
    expect(textoPlano(perguntar('Fernanda', 'minha agenda nos próximos 15 dias'))).toMatch(/Café \(manhã\)/)
  })
  it('empresa com "café" no nome não vira escala', () => {
    expect(perguntar('Fernanda', 'designações da Prato Feito').rota).toBe('mod:designacoes')
  })
})

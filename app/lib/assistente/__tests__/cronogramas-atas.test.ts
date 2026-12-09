// Cronogramas (prazo, término, progresso, etapa) e Atas internas/externas (tópicos em aberto, prazos, responsável, o que foi tratado,
// participantes). Dados: dadosRicos (3 cronogramas de 8 etapas; atas GT3 nº 29-40; atas de contratantes nº 10-21, cada uma com 2 tópicos).
// Data de referência: segunda-feira, 07/12/2026.
import { describe, it, expect } from 'vitest'
import { criarMotor, textoPlano } from '../motor'
import { HOJE, AGORA, dadosRicos, usuario } from './ricos'

function perguntar(quem: string, q: string) {
  const u = usuario(quem)
  const r = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: dadosRicos(u) }).perguntar(q, null)
  return { r, txt: textoPlano(r) }
}

// [quem, pergunta, rota esperada, deve conter, não deve conter]
const CASOS: [string, string, RegExp, string[], string[]?][] = [
  // ---- cronogramas: prazo / término
  ['Marcio', 'prazo do cronograma da Marcopolo', /cronograma_resumo/, ['05/01/2027', '3 de 8', 'Treinamento'], ['Volare', 'Tramontina']],
  ['Marcio', 'quando termina a implantação da Volare', /cronograma_resumo/, ['08/01/2027', 'Volare'], ['Marcopolo']],
  ['Marcio', 'qual o previsão de término do cronograma da Tramontina', /cronograma_resumo/, ['11/01/2027'], ['Volare']],
  ['Rodrigo', 'até quando vai o cronograma da Marcopolo?', /cronograma_resumo/, ['05/01/2027']],
  ['Marcio', 'prazo dos cronogramas', /cronograma_resumo/, ['3 cronogramas', 'Marcopolo', 'Volare', 'Tramontina', '05/01/2027', '08/01/2027', '11/01/2027']],
  // ---- cronogramas: etapa específica e etapa atual
  ['Marcio', 'qual o prazo da etapa Treinamento da Marcopolo', /cronograma_resumo/, ['08/12/2026', 'Treinamento'], ['Volare']],
  ['Marcio', 'quanto falta pro go-live da Volare', /cronograma_resumo/, ['01/01/2027', 'Go-live']],
  ['Marcio', 'prazo da etapa 7 da Volare', /cronograma_resumo/, ['Go-live', '01/01/2027']],
  ['Marcio', 'próxima etapa do cronograma da Tramontina', /cronograma_resumo/, ['Treinamento', '14/12/2026']],
  ['Marcio', 'em que etapa está a implantação da Marcopolo', /cronograma_resumo/, ['Treinamento']],
  // ---- cronogramas: a lista de etapas continua sendo do módulo
  ['Marcio', 'cronograma da Marcopolo', /mod:cronogramas/, ['Marcopolo']],
  ['Marcio', 'etapas pendentes da Marcopolo', /mod:cronogramas/, ['Marcopolo']],
  // ---- atas de contratantes (externas)
  ['Marcio', 'pendências da última ata da Marcopolo', /ata_topicos/, ['Ata 10', 'Prazo de integração', 'Liberação de CNPJ', 'Marcio Zanotto'], ['Ata 14', 'Volare', 'Fluxo do PGR']],
  ['Marcio', 'o que ficou decidido na ata da Volare', /ata_topicos/, ['Ata 11', 'Volare', 'Prazo de integração'], ['Marcopolo']],
  ['Marcio', 'prazos da ata da Randon', /ata_topicos/, ['Randon', 'Prazo de integração'], ['Marcopolo']],
  ['Marcio', 'o que foi falado sobre CNPJ nas atas de contratantes', /ata_topicos/, ['Liberação de CNPJ', 'Cadastro dos CNPJs'], ['Fluxo do PGR']],
  ['Marcio', 'quem participou da ata 12', /ata_topicos/, ['Ata 12', 'BSA', 'contato do cliente'], ['Ata 40']],
  // ---- atas GT3 (internas)
  ['Marcio', 'tópicos em aberto da ata interna', /ata_topicos/, ['Ata 40', 'Fluxo do PGR', 'Metas de produtividade'], ['Prazo de integração']],
  ['Marcio', 'o que sobre PGR foi tratado nas atas internas', /ata_topicos/, ['Fluxo do PGR', 'Helena Prado'], ['Metas de produtividade']],
  ['Marcio', 'o que o Diego ficou de responsável nas atas', /ata_topicos/, ['Metas de produtividade', 'Diego Ramos'], ['Larissa']],
  // ---- atas: prazos vencidos de todas as fontes
  ['Marcio', 'prazos vencidos das atas', /ata_topicos/, ['Metas de produtividade', 'Liberação de CNPJ', 'vencidos'], ['Fluxo do PGR']],
  // ---- listas e contagens de atas seguem no módulo
  ['Marcio', 'atas da Marcopolo', /mod:atasContratantes/, ['Marcopolo']],
  ['Marcio', 'atas aguardando validação', /mod:atas/, ['Atas']],
]

describe('cronogramas e atas', () => {
  for (const [quem, q, rota, tem, nao] of CASOS) {
    it(`[${quem}] ${q}`, () => {
      const { r, txt } = perguntar(quem, q)
      const falhas: string[] = []
      if (!rota.test(String(r.rota))) falhas.push(`rota ${r.rota}`)
      for (const x of tem) if (!txt.includes(x)) falhas.push(`sem “${x}”`)
      for (const x of nao ?? []) if (txt.includes(x)) falhas.push(`com “${x}”`)
      expect(falhas.join(' · ') + (falhas.length ? ` :: ${txt.slice(0, 300)}` : '')).toBe('')
    })
  }
  it('link de cada tópico leva à ata certa', () => {
    const { r } = perguntar('Marcio', 'pendências da última ata da Marcopolo')
    expect((r.depois ?? []).length + (r.linhas ?? []).length).toBeGreaterThan(0)
    expect((r.linhas ?? []).every(l => /^\/atas-contratantes\?ata=ac0$/.test(String(l.link)))).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { assinaturaMarcacao, calcularUsoIa, inferirOrigem, resumoUsoIa } from '../uso-ia'

const colado = { a: { status: 'ok' }, b: { status: 'nao' } }
const uso = { rastreada: true, coladoEm: '2026-12-22T12:00:00Z', itens: { a: assinaturaMarcacao(colado.a), b: assinaturaMarcacao(colado.b) } }

describe('uso de IA', () => {
  it('com Claude sem ajuste', () => {
    expect(calcularUsoIa(uso, colado, ['a', 'b'])).toEqual({ origem: 'claude', itensAlterados: 0 })
  })
  it('com Claude ajustado: conta item trocado e item desmarcado, não o preenchido à mão', () => {
    expect(calcularUsoIa(uso, { a: { status: 'nao' }, b: { status: '' }, c: { status: 'ok' } }, ['a', 'b', 'c']))
      .toEqual({ origem: 'claude', itensAlterados: 2 })
  })
  it('manual', () => {
    expect(calcularUsoIa({ rastreada: true }, colado, ['a'])).toEqual({ origem: 'manual', itensAlterados: null })
  })
  it('contratante trocada sem sobrar item do Claude volta para manual', () => {
    expect(calcularUsoIa(uso, colado, ['z']).origem).toBe('manual')
  })
  it('análise antiga sem colar nunca vira manual', () => {
    expect(calcularUsoIa(undefined, colado, ['a']).origem).toBeNull()
    expect(inferirOrigem({ respostas: colado })).toBe('nao_identificado')
    expect(inferirOrigem({ respostas: { a: { status: 'ok', claude: {} } } })).toBe('claude')
  })
  it('percentual ignora as não identificadas', () => {
    expect(resumoUsoIa([
      { origem: 'claude', itens_alterados: 2 }, { origem: 'manual', itens_alterados: null }, { origem: 'nao_identificado', itens_alterados: null },
    ])).toMatchObject({ total: 3, percentual: 50, comAjuste: 1 })
  })
})

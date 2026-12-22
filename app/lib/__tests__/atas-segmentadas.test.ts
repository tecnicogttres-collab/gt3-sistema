import { describe, expect, it } from 'vitest'
import { atasAteVoltar, celulaCsv, secoesDoTexto, contaveis, situacao, type Registro } from '../atas-segmentadas'

const r = (x: Partial<Registro>) => ({ id: 'a', tipo: 'Ação', concluida: false, prazo: null, sem_novidade: false, origem_id: null, ...x }) as Registro

describe('atas segmentadas', () => {
  it('situação da ação', () => {
    expect(situacao(r({ prazo: '2026-01-01' }), '2026-02-01')).toBe('Atrasada')
    expect(situacao(r({}), '2026-02-01')).toBe('Aberta')
    expect(situacao(r({ concluida: true }), '2026-02-01')).toBe('Concluída')
    expect(situacao(r({ tipo: 'Informe' }), '2026-02-01')).toBe('')
  })
  it('não conta "sem novidade" nem a ação que seguiu para outra ata', () => {
    const lista = [r({ id: '1' }), r({ id: '2', origem_id: '1' }), r({ id: '3', sem_novidade: true })]
    expect(contaveis(lista).map(x => x.id)).toEqual(['2'])
  })
  it('neutraliza fórmula no CSV', () => {
    expect(celulaCsv('=1+1')).toBe(`"'=1+1"`)
    expect(celulaCsv('diz "oi"')).toBe(`"diz ""oi"""`)
  })
})

describe('tópico a cada N atas', () => {
  const atas = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }))
  it('volta depois de N atas e fica pendente enquanto não for registrado', () => {
    const com = new Set(['b'])
    expect(atasAteVoltar(atas, com, 'c', 3)).toBe(2)
    expect(atasAteVoltar(atas, com, 'd', 3)).toBe(1)
    expect(atasAteVoltar(atas, com, 'e', 3)).toBe(0)
    expect(atasAteVoltar(atas, com, 'c', 1)).toBe(0)
    expect(atasAteVoltar(atas, new Set(), 'c', 3)).toBe(0)
  })
})

describe('leitura do texto livre', () => {
  it('separa seções e destaca o assunto, sem perder linhas', () => {
    const s = secoesDoTexto('Rotina do Portal: \n- Revisões do dia.\n\nContratantes: \nCSG - Resumo da reunião.\n- MP AR - SC - ok')
    expect(s.map(x => x.titulo)).toEqual(['Rotina do Portal', 'Contratantes'])
    expect(s[0].itens).toEqual([{ destaque: '', texto: 'Revisões do dia.' }])
    expect(s[1].itens).toEqual([{ destaque: 'CSG', texto: 'Resumo da reunião.' }, { destaque: 'MP AR - SC', texto: 'ok' }])
  })
  it('texto sem seção vira um bloco só', () => {
    expect(secoesDoTexto('Apenas uma frase.')).toEqual([{ titulo: '', itens: [{ destaque: '', texto: 'Apenas uma frase.' }] }])
  })
})

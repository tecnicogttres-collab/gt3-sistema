// Gerador combinatório (como no protótipo): módulo × período × enfeites × erros de digitação.
// Roda como gestor (vê quase todos os módulos) e confere a rota e o período interpretado.
// Também roda a tabela de verificação de datas da especificação.
import { describe, it, expect } from 'vitest'
import { criarMotor } from '../motor'
import { periodo } from '../periodo'
import { preparar, VOCAB_BASE } from '../linguagem'
import { HOJE, AGORA, gerarDados, usuario } from './fixture'

let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff }
const pick = <T,>(a: T[]): T => a[Math.floor(rnd() * a.length)]

const PER: [string, [string, string]][] = [
  ['hoje', ['2026-12-07', '2026-12-07']], ['amanhã', ['2026-12-08', '2026-12-08']], ['ontem', ['2026-12-06', '2026-12-06']], ['anteontem', ['2026-12-05', '2026-12-05']],
  ['esta semana', ['2026-12-07', '2026-12-13']], ['essa semana', ['2026-12-07', '2026-12-13']], ['semana que vem', ['2026-12-14', '2026-12-20']], ['na próxima semana', ['2026-12-14', '2026-12-20']],
  ['semana passada', ['2026-11-30', '2026-12-06']], ['semana retrasada', ['2026-11-23', '2026-11-29']], ['este mês', ['2026-12-01', '2026-12-31']], ['neste mês', ['2026-12-01', '2026-12-31']],
  ['mês passado', ['2026-11-01', '2026-11-30']], ['mês que vem', ['2027-01-01', '2027-01-31']], ['em outubro de 2026', ['2026-10-01', '2026-10-31']], ['entre 10 e 15', ['2026-12-10', '2026-12-15']],
  ['do dia 9 ao dia 11', ['2026-12-09', '2026-12-11']], ['de 01/11 a 15/11', ['2026-11-01', '2026-11-15']], ['nos próximos 30 dias', ['2026-12-07', '2027-01-06']], ['nos últimos 7 dias', ['2026-12-01', '2026-12-07']],
  ['este ano', ['2026-01-01', '2026-12-31']], ['no 3º trimestre', ['2026-07-01', '2026-09-30']], ['na primeira quinzena', ['2026-12-01', '2026-12-15']],
  ['na próxima sexta', ['2026-12-11', '2026-12-11']], ['segunda que vem', ['2026-12-14', '2026-12-14']], ['no fim de semana', ['2026-12-12', '2026-12-13']], ['até o fim do mês', ['2026-12-07', '2026-12-31']],
  ['daqui a 7 dias', ['2026-12-14', '2026-12-14']], ['no início do mês que vem', ['2027-01-01', '2027-01-10']], ['dia 18', ['2026-12-18', '2026-12-18']], ['em 10/12', ['2026-12-10', '2026-12-10']],
  ['nos próximos dez dias', ['2026-12-07', '2026-12-17']], ['na segunda quinzena de janeiro de 2027', ['2027-01-16', '2027-01-31']], ['de 2 a 6 de novembro', ['2026-11-02', '2026-11-06']],
  ['na sexta passada', ['2026-12-04', '2026-12-04']], ['até dia 20', ['2026-12-07', '2026-12-20']], ['hoje e amanhã', ['2026-12-07', '2026-12-08']], ['semana do dia 14', ['2026-12-14', '2026-12-20']],
]
const MODS: [string, RegExp][] = [
  ['designações', /mod:designacoes/], ['designações resolvidas', /mod:designacoes/], ['reprovados designados', /mod:designacoes/], ['designações aguardando ciência', /mod:designacoes/],
  ['reprovados', /mod:designacoes/], ['designações da Marcopolo', /mod:designacoes/], ['prioridades', /mod:prioridades/], ['lembretes', /mod:lembretes/],
  ['revisões BSA', /mod:revisoesBsa/], ['revisões de trainee', /mod:revisoesTrainee/], ['home office', /mod:homeOffice/], ['quem está de home office', /mod:homeOffice/],
  ['quem está de férias', /ferias/], ['quem está no escritório', /presenca/], ['o que vence', /agenda/], ['minha agenda', /agenda/], ['compromissos', /agenda/],
  ['observações atualizadas', /mod:observacoes/], ['manuais atualizados', /mod:manuais/], ['e-mails padrão atualizados', /mod:emails/], ['legislações publicadas', /mod:legislacoes/],
  ['sugestões recebidas', /mod:sugestoes/], ['enquetes', /mod:enquetes/], ['ações de PDI', /mod:pdi/], ['conversas de PDI', /pdi_conversas/], ['resumo', /resumo/],
  ['questionários criados', /mod:questionarios/],
]
const PRE = ['', '', '', 'por favor, ', 'vc pode me dizer ', 'me mostra ', 'quero saber ', 'oi, ', 'pode listar ', 'gostaria de ver ', 'me fala ', 'consegue me passar ', 'preciso saber ', 'me traz ', 'me passa a listagem de ']
const SUF = ['', '', '?', '?', ' por favor', ' pfv', ' rapidinho', ' hein']
function typo(s: string) {
  const ws = s.split(' '); const idx = ws.map((w, i) => [w, i] as [string, number]).filter(([w]) => w.length >= 6 && /^[a-zà-ú]+$/i.test(w)); if (!idx.length) return null
  const [w, i] = pick(idx); const k = 1 + Math.floor(rnd() * (w.length - 3)); ws[i] = w.slice(0, k) + w[k + 1] + w[k] + w.slice(k + 2); return ws.join(' ')
}
function gerar(semente: number, n: number) {
  seed = semente; const casos: { q: string; rota: RegExp; p: [string, string]; tip: boolean }[] = []
  for (let i = 0; i < n; i++) {
    const [m, rota] = pick(MODS), [pf, pr] = pick(PER)
    let mm = m, tip = false; if (rnd() < 0.25) { const tt = typo(m); if (tt) { mm = tt; tip = true } }
    const q = rnd() < 0.65 ? `${pick(PRE)}${mm} ${pf}${pick(SUF)}` : `${pick(PRE)}${pf}, ${mm}${pick(SUF)}`
    casos.push({ q, rota, p: pr, tip })
  }
  return casos
}

describe('gerador combinatório (gestor)', () => {
  const u = usuario('Marcio')
  for (const semente of [7, 99, 2024, 31337]) {
    it(`semente ${semente}: 420 perguntas`, () => {
      const bot = criarMotor({ hoje: HOJE, agora: AGORA, usuario: u, dados: gerarDados(u) })
      const falhas: string[] = []
      for (const c of gerar(semente, 420)) {
        let r; try { r = bot.perguntar(c.q, null) } catch (e) { falhas.push(`💥 ${c.q} :: ${(e as Error).message}`); continue }
        const pi = r.periodoInterpretado; const prob: string[] = []
        if (!c.rota.test(String(r.rota))) prob.push(`rota ${r.rota}`)
        if (!pi || pi.ini !== c.p[0] || pi.fim !== c.p[1]) prob.push(`período ${pi ? pi.ini + '→' + pi.fim : 'nenhum'} ≠ ${c.p.join('→')}`)
        if (prob.length) falhas.push(`✗ ${c.q} [${r.rota}] ${prob.join('; ')}${c.tip ? ' (com erro)' : ''}`)
      }
      expect(falhas).toEqual([])
    })
  }
})

describe('tabela de datas da especificação (hoje = 07/12/2026)', () => {
  const TAB: [string, string, string][] = [
    ['quem está de home office hoje', '2026-12-07', '2026-12-07'], ['quem está de home office na sexta', '2026-12-11', '2026-12-11'], ['na sexta passada', '2026-12-04', '2026-12-04'],
    ['segunda que vem', '2026-12-14', '2026-12-14'], ['no fim de semana', '2026-12-12', '2026-12-13'], ['esta semana', '2026-12-07', '2026-12-13'], ['semana que vem', '2026-12-14', '2026-12-20'],
    ['semana passada', '2026-11-30', '2026-12-06'], ['semana retrasada', '2026-11-23', '2026-11-29'], ['entre 10 e 15', '2026-12-10', '2026-12-15'], ['semana do dia 14', '2026-12-14', '2026-12-20'],
    ['até dia 20', '2026-12-07', '2026-12-20'], ['daqui a 7 dias', '2026-12-14', '2026-12-14'], ['nos próximos 30 dias', '2026-12-07', '2027-01-06'], ['na primeira quinzena', '2026-12-01', '2026-12-15'],
    ['no início do mês que vem', '2027-01-01', '2027-01-10'], ['na segunda quinzena de janeiro de 2027', '2027-01-16', '2027-01-31'], ['de 2 a 6 de novembro', '2026-11-02', '2026-11-06'],
  ]
  const vocab = new Set(VOCAB_BASE)
  for (const [frase, ini, fim] of TAB) it(frase, () => { const p = periodo(preparar(frase, vocab).t, HOJE); expect(p && [p.ini, p.fim]).toEqual([ini, fim]) })
})

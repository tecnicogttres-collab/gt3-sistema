// Leitor de períodos em português — portado do protótipo sem mudar a lógica (validado em milhares de casos).
import { MESES, MESES_TXT, MES_RE, NUM_PAL, ymd, br, brCurto, addD, fimMes, diasEntre } from './util'

export type Periodo = { ini: string; fim: string; rotulo: string; futuro: boolean; padrao?: boolean }

const lerNumero = (x: string): number | undefined => /^\d+$/.test(x) ? +x : NUM_PAL[x]
const ano2 = (a: string | undefined, ref: number) => { if (!a) return ref; const n = +a; return n < 100 ? 2000 + n : n }

export const RE_FUT = /\bvenc|proxim|agend|\bvai\b|\bvao\b|vamos|teremos|previs|futur|programad|a receber|a pagar|marcad|daqui|seguinte|que vem/
export const RE_PAS = /tratamos|tratou|resolvemos|resolveu|revisamos|revisou|avaliamos|avaliou|designamos|conferimos|conferiu|respondeu|responderam|faturamos|faturou|faturament|recebemos|recebeu|pagamos|pagou|gastamos|gastou|fizemos|\bfez\b|realizad|\bfoi\b|\bforam\b|tivemos|\bteve\b|fechamos|aprovad|vendemos|vendeu|cancelad|passad|visitamos|retrasad|ultim/

function anoDoMes(mi: number, t: string, hoje: Date) {
  const Y = hoje.getFullYear(), M0 = hoje.getMonth()
  // mês que acabou de passar (até 2 meses atrás) continua sendo deste ano, mesmo em pergunta sobre o futuro
  if (RE_FUT.test(t)) return (mi < M0 && M0 - mi > 2) ? Y + 1 : Y
  if (RE_PAS.test(t)) return (mi > M0 && mi - M0 > 2) ? Y - 1 : Y
  const frente = (mi - M0 + 12) % 12
  return (mi < M0 && frente >= 1 && frente <= 2) ? Y + 1 : Y
}

export function periodo(t: string, hoje: Date): Periodo | null {
  const H = ymd(hoje), Y = hoje.getFullYear(), M0 = hoje.getMonth()
  const P = (ini: Date, fim: Date, rotulo: string, futuro?: boolean): Periodo => ({ ini: ymd(ini), fim: ymd(fim), rotulo, futuro: !!futuro })
  let m: RegExpMatchArray | null
  m = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*(?:a|ate|e|-)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/)
  if (m) {
    let y1 = ano2(m[3], Y); const y2 = ano2(m[6], y1); if (!m[3]) y1 = m[6] ? y2 : y1
    const a = new Date(y1, +m[2] - 1, +m[1]); let b = new Date(y2, +m[5] - 1, +m[4])
    if (b < a && !m[6]) b = new Date(y2 + 1, +m[5] - 1, +m[4])
    return P(a, b, `${br(ymd(a))} a ${br(ymd(b))}`, ymd(a) >= H)
  }
  m = t.match(/\b(\d{1,2})\s*(?:-|a|ate|e|ao)\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/)
  if (m && +m[1] <= 31) { const y = ano2(m[4], Y); let a = new Date(y, +m[3] - 1, +m[1]); const b = new Date(y, +m[3] - 1, +m[2]); if (a > b) a = new Date(y, +m[3] - 2, +m[1]); return P(a, b, `${br(ymd(a))} a ${br(ymd(b))}`, ymd(a) >= H) }
  m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/)
  // dd/mm sem ano segue a mesma regra dos meses por extenso: em dezembro, "04/01" é janeiro do ano que vem
  if (m) { const d = new Date(m[3] ? ano2(m[3], Y) : anoDoMes(+m[2] - 1, t, hoje), +m[2] - 1, +m[1]); return P(d, d, br(ymd(d)), ymd(d) >= H) }
  const NAO_DIA = '(?!\\s*(?:dias?|semanas?|mes|meses|anos?|%|horas?|h\\b|reais|mil))'
  const DIA = `(?:o\\s+)?(?:dia\\s+)?(\\d{1,2})${NAO_DIA}`
  const fimDia = (y: number, mi: number, d: number) => new Date(y, mi, Math.min(d, fimMes(y, mi).getDate()))
  m = t.match(new RegExp(`(?:entre|de|do|desde|\\b)\\s*${DIA}(?:\\s+de\\s+(${MES_RE}))?\\s*(?:-|\\s(?:a|ate|e|ao)\\s)\\s*${DIA}(?:\\s+de\\s+(${MES_RE}))?(?:\\s+de\\s+(\\d{4}))?`))
  if (m && +m[1] >= 1 && +m[1] <= 31 && +m[3] >= 1 && +m[3] <= 31 && (/\b(entre|dia|do|de|desde)\b/.test(t.slice(0, (m.index ?? 0) + m[0].length)) || m[2] || m[4])) {
    const d1 = +m[1], d2 = +m[3]
    let m2: number | null = m[4] ? MESES.indexOf(m[4]) : m[2] ? MESES.indexOf(m[2]) : null
    let m1: number | null = m[2] ? MESES.indexOf(m[2]) : m2
    if (m1 === null) { m1 = M0; m2 = d2 < d1 ? M0 + 1 : M0 } else if (!m[2] && d1 > d2) m1 = (m2 as number) - 1
    const y1 = m[5] ? +m[5] : anoDoMes(((m1 % 12) + 12) % 12, t, hoje) + Math.floor(m1 / 12)
    const a = fimDia(y1, m1, d1), b = fimDia(y1 + ((m2 as number) < m1 ? 1 : 0), m2 as number, d2)
    return P(a, b, `${br(ymd(a))} a ${br(ymd(b))}`, ymd(a) >= H)
  }
  m = t.match(new RegExp(`\\bsemana do dia (\\d{1,2})(?:\\s+de\\s+(${MES_RE}))?`))
  if (m) { const mi = m[2] ? MESES.indexOf(m[2]) : M0; const d = fimDia(m[2] ? anoDoMes(mi, t, hoje) : Y, mi, +m[1]); const s0 = addD(d, -((d.getDay() + 6) % 7)); return P(s0, addD(s0, 6), `semana de ${br(ymd(s0))} a ${br(ymd(addD(s0, 6)))}`, ymd(s0) >= H) }
  m = t.match(new RegExp(`\\bate (?:o )?dia (\\d{1,2})(?:\\s+de\\s+(${MES_RE}))?`))
  if (m) { let mi = m[2] ? MESES.indexOf(m[2]) : M0; const y = m[2] ? anoDoMes(mi, t, hoje) : Y; if (!m[2] && +m[1] < hoje.getDate()) { mi++ } const b = fimDia(y, mi, +m[1]); return P(hoje, b, `hoje até ${br(ymd(b))}`, true) }
  m = t.match(new RegExp(`\\b(?:a partir d[oe]|desde o|depois do) dia (\\d{1,2})(?:\\s+de\\s+(${MES_RE}))?`))
  if (m) {
    const mi = m[2] ? MESES.indexOf(m[2]) : M0, y = m[2] ? anoDoMes(mi, t, hoje) : Y; const a = fimDia(y, mi, +m[1])
    return ymd(a) <= H ? P(a, hoje, `${br(ymd(a))} até hoje`) : P(a, fimMes(a.getFullYear(), a.getMonth()), `${br(ymd(a))} ao fim do mês`, true)
  }
  m = t.match(new RegExp(`(?:\\bdia\\s+(\\d{1,2})${NAO_DIA}(?:\\s+de\\s+(${MES_RE}))?|\\b(\\d{1,2})\\s+de\\s+(${MES_RE}))(?:\\s+de\\s+(\\d{4}))?`))
  if (m) {
    const d = +(m[1] || m[3]), mn = m[2] || m[4]
    if (d >= 1 && d <= 31) {
      let mi = mn ? MESES.indexOf(mn) : M0; const y = m[5] ? +m[5] : mn ? anoDoMes(mi, t, hoje) : Y
      if (!mn && RE_FUT.test(t) && d < hoje.getDate()) mi++
      const a = fimDia(y, mi, d); return P(a, a, br(ymd(a)), ymd(a) >= H)
    }
  }
  m = t.match(new RegExp(`(?:entre|de|desde|do mes de)\\s+(?:o mes de\\s+)?(${MES_RE})(?:\\s+de\\s+(\\d{4}))?\\s+(?:a|ate|e|ao)\\s+(?:o mes de\\s+)?(${MES_RE})(?:\\s+(?:de\\s+)?(\\d{4}))?`))
  if (m) {
    const m1 = MESES.indexOf(m[1]), m2 = MESES.indexOf(m[3])
    let y1 = m[2] ? +m[2] : m[4] ? +m[4] - (m1 > m2 ? 1 : 0) : Y; let y2 = m[4] ? +m[4] : y1 + (m1 > m2 ? 1 : 0)
    if (!m[2] && !m[4]) {
      const ini = ymd(new Date(y1, m1, 1)), fim = ymd(fimMes(y2, m2)), vira = m1 > m2
      if (RE_FUT.test(t)) { if (fim < H && diasEntre(fim, H) > 62) { y1++; y2++ } }
      else if (RE_PAS.test(t)) { if (ini > H || (vira && fim > H)) { y1--; y2-- } }
      else { const frente = (m1 - M0 + 12) % 12; if (m1 < M0 && frente >= 1 && frente <= 2) { y1++; y2++ } }
    }
    return P(new Date(y1, m1, 1), fimMes(y2, m2), `${MESES_TXT[m1]}/${y1} a ${MESES_TXT[m2]}/${y2}`, ymd(new Date(y1, m1, 1)) >= H)
  }
  // ---- relativos ----
  if (/depois de amanha/.test(t)) { const d = addD(hoje, 2); return P(d, d, `depois de amanhã (${br(ymd(d))})`, true) }
  if (/\banteontem\b/.test(t)) { const d = addD(hoje, -2); return P(d, d, `anteontem (${br(ymd(d))})`) }
  if (/hoje e amanha/.test(t)) return P(hoje, addD(hoje, 1), 'hoje e amanhã', true)
  if (/\bhoje\b/.test(t) && !/ate hoje|desde/.test(t)) return P(hoje, hoje, `hoje (${br(H)})`, true)
  if (/\bamanha\b/.test(t)) { const d = addD(hoje, 1); return P(d, d, `amanhã (${br(ymd(d))})`, true) }
  if (/\bontem\b/.test(t)) { const d = addD(hoje, -1); return P(d, d, `ontem (${br(ymd(d))})`) }
  // dias da semana: "sexta", "próxima terça", "quarta passada", "nesta segunda"
  m = t.match(/\b(proxim[ao]\s+|nest[ae]\s+|ness[ae]\s+|est[ae]\s+|ess[ae]\s+|ultim[ao]\s+|na\s+|no\s+)?(domingo|segunda|terca|quarta|quinta|sexta|sabado)(?:-?feira)?\b(?!\s+(?:quinzena|semana|vez|parcela|via))(\s+(?:que vem|passad[ao]|retrasad[ao]|seguinte))?/)
  if (m) {
    const DS = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'], wd = DS.indexOf(m[2]), pre = (m[1] || '') + (m[3] || ''), hd = hoje.getDay()
    const ate = (wd - hd + 7) % 7, desde = (hd - wd + 7) % 7; let d: Date
    if (/proxim|que vem|seguinte/.test(pre)) d = addD(hoje, ate || 7)
    else if (/retrasad/.test(pre)) d = addD(hoje, -(desde || 7) - 7)
    else if (/passad|ultim/.test(pre)) d = addD(hoje, -(desde || 7))
    else if (/est|ess|nest|ness/.test(pre)) d = addD(addD(hoje, -((hd + 6) % 7)), (wd + 6) % 7)
    else d = RE_PAS.test(t) ? addD(hoje, -desde) : addD(hoje, ate)
    const nome = ({ terca: 'terça', sabado: 'sábado' } as Record<string, string>)[m[2]] || m[2]
    if (/\bate\s*$/.test(t.slice(0, m.index)) && ymd(d) >= H) return P(hoje, d, `hoje até ${nome}${wd % 6 ? '-feira' : ''}, ${br(ymd(d))}`, true)
    return P(d, d, `${nome}${wd % 6 ? '-feira' : ''}, ${br(ymd(d))}`, ymd(d) >= H)
  }
  if (/fim de semana|final de semana/.test(t)) {
    const hd = hoje.getDay(); let a = hd === 0 ? addD(hoje, -1) : addD(hoje, 6 - hd)
    if (/passad|ultimo/.test(t)) a = addD(a, -7); else if (/que vem|proximo|seguinte/.test(t) && (hd === 6 || hd === 0)) a = addD(a, 7)
    return P(a, addD(a, 1), `fim de semana (${brCurto(ymd(a))} e ${brCurto(ymd(addD(a, 1)))})`, ymd(addD(a, 1)) >= H)
  }
  // "daqui a 10 dias", "em 10 dias", "dentro de 2 semanas"
  m = t.match(/\bdaqui a (\d+) (dias?|semanas?|mes|meses)\b/)
  if (m) { const n = +m[1], d = /^dia/.test(m[2]) ? addD(hoje, n) : /^sem/.test(m[2]) ? addD(hoje, n * 7) : new Date(Y, M0 + n, hoje.getDate()); return P(d, d, `daqui a ${n} ${m[2]} (${br(ymd(d))})`, true) }
  m = t.match(/\b(?:em|dentro de|nos|nas|para os|pros)\s+(?:proxim[oa]s\s+)?(\d+) (dias?|semanas?|mes|meses)\b/)
  if (m && !/\bha \d/.test(t)) { const n = +m[1], d = /^dia/.test(m[2]) ? addD(hoje, n) : /^sem/.test(m[2]) ? addD(hoje, n * 7) : new Date(Y, M0 + n, hoje.getDate()); return P(hoje, d, `próximos ${n} ${m[2]}`, true) }
  m = t.match(/\b(ultim[oa]s|proxim[oa]s)\s+(\d+|[a-z]+)\s+(dias?|semanas?|mes|meses|anos?)\b/)
  if (m && lerNumero(m[2])) {
    const n = lerNumero(m[2]) as number, fut = m[1].startsWith('prox')
    const dias = /^dia/.test(m[3]) ? n : /^sem/.test(m[3]) ? n * 7 : null
    if (dias) return fut ? P(hoje, addD(hoje, dias), `próximos ${n} ${m[3]}`, true) : P(addD(hoje, -dias + 1), hoje, `últimos ${n} ${m[3]}`)
    const meses = /^ano/.test(m[3]) ? n * 12 : n
    return fut ? P(hoje, new Date(Y, M0 + meses, hoje.getDate()), `próximos ${n} ${m[3]}`, true) : P(new Date(Y, M0 - meses, hoje.getDate() + 1), hoje, `últimos ${n} ${m[3]}`)
  }
  // quinzenas
  m = t.match(new RegExp(`\\b(primeira|1a|segunda|2a)\\s+quinzena(?:\\s+d[eo]\\s+(?:mes\\s+(?:de\\s+)?)?(${MES_RE}|mes que vem|proximo mes|mes passado))?(?:\\s+de\\s+(\\d{4}))?`))
  if (m) {
    let mi = M0, y = Y
    if (m[2]) { if (/que vem|proximo/.test(m[2])) mi = M0 + 1; else if (/passado/.test(m[2])) mi = M0 - 1; else { mi = MESES.indexOf(m[2]); y = m[3] ? +m[3] : anoDoMes(mi, t, hoje) } }
    const q2 = /^(segunda|2a)$/.test(m[1]); const a = new Date(y, mi, q2 ? 16 : 1), b = q2 ? fimMes(a.getFullYear(), a.getMonth()) : new Date(a.getFullYear(), a.getMonth(), 15)
    return P(a, b, `${q2 ? '2ª' : '1ª'} quinzena de ${MESES_TXT[a.getMonth()]}/${a.getFullYear()}`, ymd(a) >= H)
  }
  if (/proxima quinzena|quinzena que vem/.test(t)) return P(hoje, addD(hoje, 15), 'próxima quinzena', true)
  if (/ultima quinzena|quinzena passada/.test(t)) return P(addD(hoje, -14), hoje, 'última quinzena')
  if (/(est|ess|nest|ness)a quinzena|quinzena atual/.test(t)) { const q2 = hoje.getDate() > 15; return P(new Date(Y, M0, q2 ? 16 : 1), q2 ? fimMes(Y, M0) : new Date(Y, M0, 15), 'esta quinzena') }
  if (/proximos dias|nos proximos|em breve|essa reta|logo mais/.test(t)) return P(hoje, addD(hoje, 7), 'próximos 7 dias', true)
  if (/(ate o|ate) (fim|final) do mes|resto do mes|que falta do mes/.test(t)) return P(hoje, fimMes(Y, M0), 'até o fim do mês', true)
  if (/(ate o|ate) (fim|final) do ano|resto do ano|que falta do ano/.test(t)) return P(hoje, new Date(Y, 11, 31), 'até o fim do ano', true)
  // início / meio / final do mês
  m = t.match(new RegExp(`\\b(inicio|comeco|meio|metade|final|fim)\\s+d[eo]\\s+(?:mes\\s+(?:de\\s+)?)?(${MES_RE}|mes que vem|proximo mes|mes passado|mes)\\b`))
  if (m) {
    let mi = M0, y = Y
    if (/que vem|proximo/.test(m[2])) mi = M0 + 1; else if (/passado/.test(m[2])) mi = M0 - 1; else if (m[2] !== 'mes') { mi = MESES.indexOf(m[2]); y = anoDoMes(mi, t, hoje) }
    const parte: [number, number, string] = /inicio|comeco/.test(m[1]) ? [1, 10, 'início'] : /meio|metade/.test(m[1]) ? [11, 20, 'meio'] : [21, 31, 'final']
    const a = new Date(y, mi, parte[0]), b = fimDia(a.getFullYear(), a.getMonth(), parte[1])
    return P(a, b, `${parte[2]} de ${MESES_TXT[a.getMonth()]}/${a.getFullYear()} (${brCurto(ymd(a))} a ${brCurto(ymd(b))})`, ymd(a) >= H)
  }
  const seg = addD(hoje, -((hoje.getDay() + 6) % 7))
  if (/(est|ess)a semana e (a )?proxima/.test(t)) return P(seg, addD(seg, 13), 'esta semana e a próxima')
  if (/semana retrasada/.test(t)) return P(addD(seg, -14), addD(seg, -8), 'semana retrasada')
  if (/semana passada|ultima semana|semana anterior/.test(t)) return P(addD(seg, -7), addD(seg, -1), 'semana passada')
  if (/proxima semana|semana que vem|semana seguinte/.test(t)) return P(addD(seg, 7), addD(seg, 13), 'próxima semana', true)
  if (/(est|ess|nest|ness)a semana|da semana|semana atual|semana corrente|\b(para|na|pela) (a )?semana\b(?! (passada|que vem|retrasada|seguinte))/.test(t)) return P(seg, addD(seg, 6), 'esta semana')
  const mesRel = (k: number) => { const a = new Date(Y, M0 + k, 1); return P(a, fimMes(a.getFullYear(), a.getMonth()), `${MESES_TXT[a.getMonth()]}/${a.getFullYear()}`, k > 0) }
  if (/mes retrasado/.test(t)) return mesRel(-2)
  if (/mes passado|ultimo mes|mes anterior/.test(t)) return mesRel(-1)
  if (/proximo mes|mes que vem|mes seguinte/.test(t)) return mesRel(1)
  if (/(est|ess|nest|ness)e mes|mes atual|mes corrente|mes vigente|do mes\b|no mes\b/.test(t)) return mesRel(0)
  if (/acumulado|ate agora|ate hoje|ate o momento|desde o inicio do ano|\bytd\b|no ano ate/.test(t)) return P(new Date(Y, 0, 1), hoje, `acumulado de ${Y} (01/01 a ${brCurto(H)})`)
  if (/ano retrasado/.test(t)) return P(new Date(Y - 2, 0, 1), new Date(Y - 2, 11, 31), `ano de ${Y - 2}`)
  if (/ano passado|ultimo ano|ano anterior/.test(t)) return P(new Date(Y - 1, 0, 1), new Date(Y - 1, 11, 31), `ano de ${Y - 1}`)
  if (/proximo ano|ano que vem|ano seguinte/.test(t)) return P(new Date(Y + 1, 0, 1), new Date(Y + 1, 11, 31), `ano de ${Y + 1}`, true)
  m = t.match(/\b(1|2|primeiro|segundo)o?\s+semestre(?:\s+de\s+(\d{4}))?/)
  if (m) { const s = /^(1|primeiro)$/.test(m[1]) ? 0 : 1, y = m[2] ? +m[2] : Y; return P(new Date(y, s * 6, 1), fimMes(y, s * 6 + 5), `${s + 1}º semestre/${y}`, ymd(new Date(y, s * 6, 1)) > H) }
  const semRel = (k: number) => { const s0 = Math.floor(M0 / 6) * 6 + k * 6; const a = new Date(Y, s0, 1); return P(a, fimMes(a.getFullYear(), a.getMonth() + 5), `${a.getMonth() < 6 ? 1 : 2}º semestre/${a.getFullYear()}`, k > 0) }
  if (/semestre passado|ultimo semestre|semestre anterior/.test(t)) return semRel(-1)
  if (/proximo semestre|semestre que vem/.test(t)) return semRel(1)
  if (/(est|ess|nest|ness)e semestre|semestre atual|\b(do|no) semestre\b/.test(t)) return semRel(0)
  m = t.match(/\b(1|2|3|4|primeiro|segundo|terceiro|quarto)o?\s+trimestre(?:\s+de\s+(\d{4}))?/)
  if (m) { const q = ({ 1: 0, 2: 1, 3: 2, 4: 3, primeiro: 0, segundo: 1, terceiro: 2, quarto: 3 } as Record<string, number>)[m[1]], y = m[2] ? +m[2] : Y; return P(new Date(y, q * 3, 1), fimMes(y, q * 3 + 2), `${q + 1}º trimestre/${y}`, ymd(new Date(y, q * 3, 1)) > H) }
  const triRel = (k: number) => { const q0 = Math.floor(M0 / 3) * 3 + k * 3; const a = new Date(Y, q0, 1); return P(a, fimMes(a.getFullYear(), a.getMonth() + 2), `${Math.floor(a.getMonth() / 3) + 1}º trimestre/${a.getFullYear()}`, k > 0) }
  if (/trimestre passado|ultimo trimestre|trimestre anterior/.test(t)) return triRel(-1)
  if (/proximo trimestre|trimestre que vem/.test(t)) return triRel(1)
  if (/(est|ess|nest|ness)e trimestre|trimestre atual|\b(do|no) trimestre\b/.test(t)) return triRel(0)
  m = t.match(new RegExp(`\\bate (?:o )?(?:(?:fim|final) de |mes de )?(${MES_RE})(?:\\s+de\\s+(\\d{4}))?`))
  if (m) { const mi = MESES.indexOf(m[1]); const y = m[2] ? +m[2] : (mi < M0 ? Y + 1 : Y); return P(hoje, fimMes(y, mi), `hoje até o fim de ${MESES_TXT[mi]}/${y}`, true) }
  m = t.match(new RegExp(`desde\\s+(?:o mes de\\s+)?(${MES_RE})(?:\\s+de\\s+(\\d{4}))?`))
  if (m) { const mi = MESES.indexOf(m[1]); const y = m[2] ? +m[2] : (mi > M0 ? Y - 1 : Y); return P(new Date(y, mi, 1), hoje, `desde ${MESES_TXT[mi]}/${y}`) }
  m = t.match(new RegExp(`\\b(${MES_RE})(?:\\s+de\\s+(\\d{4})|\\s+(\\d{4}))?\\b`))
  if (m) { const mi = MESES.indexOf(m[1]), y = +(m[2] || m[3] || anoDoMes(mi, t, hoje)); return P(new Date(y, mi, 1), fimMes(y, mi), `${MESES_TXT[mi]}/${y}`, ymd(new Date(y, mi, 1)) > H) }
  if (/(est|ess|nest|ness)e ano|ano atual|ano corrente|\bdo ano\b|\bno ano\b|ano todo|ano inteiro|ano completo/.test(t)) return P(new Date(Y, 0, 1), new Date(Y, 11, 31), `ano de ${Y}`)
  m = t.match(/\b(20\d{2})\b/)
  if (m) return P(new Date(+m[1], 0, 1), new Date(+m[1], 11, 31), `ano de ${m[1]}`, +m[1] > Y)
  return null
}

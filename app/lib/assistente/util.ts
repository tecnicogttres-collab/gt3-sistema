// Utilidades do Assistente GT3 — portadas do protótipo (gt3-assistente-motor.js) sem mudar o comportamento.
// Datas sempre como string 'YYYY-MM-DD' ou Date local; nunca toISOString() para "hoje".

export const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const MESES_TXT = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
export const MES_RE = MESES.join('|')
export const NUM_PAL: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, sessenta: 60, noventa: 90, cento: 120 }

/** Minúsculas, sem acentos, sem pontuação (mantém / % -). */
export const norm = (s: unknown): string => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/(\d)\s*º/g, '$1o').replace(/[^a-z0-9/\s%-]/g, ' ').replace(/\s+/g, ' ').trim()
export const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }
export const br = (s: string) => { const [y, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}/${y}` }
export const brCurto = (s: string) => { const [, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}` }
export const addD = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const fimMes = (y: number, m: number) => new Date(y, m + 1, 0)
export const num = (v: number) => v.toLocaleString('pt-BR')
export const pct = (v: number) => (v * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%'
export const diasEntre = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 864e5)
export const plural = (n: number, s: string, p: string) => `${num(n)} ${n === 1 ? s : p}`
export const quando = (d: string, H: string) => {
  const n = diasEntre(H, d)
  return n === 0 ? 'hoje' : n === 1 ? 'amanhã' : n === -1 ? 'ontem' : n > 0 ? `em ${n} dias` : `há ${-n} dias`
}
export const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const capitalizar = (s: string) => s ? s[0].toUpperCase() + s.slice(1) : s

/** Data de hoje no fuso de São Paulo como Date local (meia-noite). */
export function hojeSaoPaulo(agora: Date = new Date()): Date {
  const s = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora)
  return parse(s)
}

/** Converte datas digitadas à mão ('31/03/2027', '2027-03-31', '03/2027', 'mar/2027') para YYYY-MM-DD; null se não der. */
export function lerDataLivre(s: string | null | undefined): string | null {
  if (!s) return null
  const t = String(s).trim()
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; return `${y}-${pad(+m[2])}-${pad(+m[1])}` }
  m = t.match(/^(\d{1,2})\/(\d{4})$/)
  if (m) return ymd(fimMes(+m[2], +m[1] - 1))
  const n = norm(t)
  m = n.match(new RegExp(`^(${MESES.map(x => x.slice(0, 3)).join('|')})[a-z]*\\s*(?:/|de)?\\s*(\\d{4})$`))
  if (m) { const mi = MESES.findIndex(x => x.startsWith(m![1])); return ymd(fimMes(+m[2], mi)) }
  return null
}

// Leitura do JSON de frases — usada pelo campo "Colar JSON" e pelo "Importar" de arquivo.

export type FraseNova = { texto: string; autor: string; fonte: string }
export type LeituraFrases = { novas: FraseNova[]; repetidas: number; invalidas: number }

// Compara frases ignorando maiúsculas, acentos, pontuação e espaços.
function chave(texto: string) {
  return texto.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '')
}

function campo(item: Record<string, unknown>, ...nomes: string[]): string {
  for (const n of nomes) {
    const v = item[n]
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return ''
}

// Aceita a lista pura ou dentro de "frases"/"quotes", com ou sem o texto e a
// cerca ``` que costumam vir junto na resposta do chat.
function extrairLista(bruto: string): unknown[] {
  const cerca = bruto.match(/```(?:json)?\s*([\s\S]*?)```/i)
  let s = (cerca ? cerca[1] : bruto).trim()
  if (!s.startsWith('[') && !s.startsWith('{')) {
    const ini = s.search(/[[{]/)
    const fim = Math.max(s.lastIndexOf(']'), s.lastIndexOf('}'))
    if (ini >= 0 && fim > ini) s = s.slice(ini, fim + 1)
  }
  let json: unknown
  try { json = JSON.parse(s) } catch { throw new Error('JSON incompleto ou mal formatado. Copie o bloco inteiro.') }
  if (Array.isArray(json)) return json
  const obj = json as { frases?: unknown; quotes?: unknown } | null
  const lista = obj?.frases ?? obj?.quotes
  if (Array.isArray(lista)) return lista
  throw new Error('Não encontrei a lista "frases" no JSON.')
}

export function lerFrasesJson(bruto: string, existentes: string[]): LeituraFrases {
  const vistas = new Set(existentes.map(chave))
  const res: LeituraFrases = { novas: [], repetidas: 0, invalidas: 0 }
  for (const bloco of extrairLista(bruto)) {
    const item = (bloco && typeof bloco === 'object' ? bloco : {}) as Record<string, unknown>
    const texto = campo(item, 'texto', 'frase', 'text')
    const k = chave(texto)
    if (!k) { res.invalidas++; continue }
    if (vistas.has(k)) { res.repetidas++; continue }
    vistas.add(k)
    res.novas.push({ texto, autor: campo(item, 'autor', 'author'), fonte: campo(item, 'fonte', 'source') })
  }
  return res
}

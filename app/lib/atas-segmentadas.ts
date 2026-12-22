// Atas GT3 segmentadas — tipos e regras puras (tabelas em sql/atas-segmentadas.sql).

export const TIPOS = ['Informe', 'Caso', 'Decisão', 'Ação'] as const
export const DESTINOS = ['Resolvemos', 'Influenciamos', 'Convivemos'] as const

export type Categoria = { id: string; nome: string; ordem: number; ativo: boolean }
export type TopicoFixo = { id: string; nome: string; categoria_id: string; ordem: number; ativo: boolean; a_cada?: number }
export type Opcao = { id: string; nome: string; ativo?: boolean }

/** Opções de uma lista de escolha: sem desligados, mas preservando o que já está gravado. */
export function paraEscolha(lista: Opcao[], atual = ''): Opcao[] {
  return lista.filter(o => o.ativo !== false || o.id === atual)
}

export type Registro = {
  id: string
  ata_id: string
  categoria_id: string
  topico_fixo_id: string | null
  nome_fixo: string | null
  autor_id: string | null
  quem_trouxe_id: string | null
  tipo: (typeof TIPOS)[number]
  contratante_id: string | null
  texto: string
  sem_novidade: boolean
  responsavel_id: string | null
  prazo: string | null
  destino: (typeof DESTINOS)[number] | null
  concluida: boolean
  origem_id: string | null
  criado_em: string
  editado_por?: string | null
  editado_em?: string | null
}

export type Situacao = '' | 'Aberta' | 'Atrasada' | 'Concluída'

export function situacao(r: Registro, hoje: string): Situacao {
  if (r.tipo !== 'Ação') return ''
  if (r.concluida) return 'Concluída'
  return r.prazo && r.prazo < hoje ? 'Atrasada' : 'Aberta'
}

/** Ids de ações que seguiram para outra ata: nos indicadores vale só a cópia mais nova. */
export function idsLevados(registros: Registro[]): Set<string> {
  return new Set(registros.map(r => r.origem_id).filter((id): id is string => !!id))
}

/** Registros que contam nos números: sem "Sem novidade" e sem ação contada em dobro. */
export function contaveis(registros: Registro[], levados = idsLevados(registros)): Registro[] {
  return registros.filter(r => !r.sem_novidade && !levados.has(r.id))
}

/** Célula de CSV, neutralizando fórmulas (=, +, -, @, tab) abertas no Excel. */
export function celulaCsv(valor: unknown): string {
  return '"' + String(valor ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"'
}

/**
 * Tópico "a cada N atas": quantas atas faltam para ele voltar (0 = entra nesta).
 * Conta a partir da última ata anterior em que teve registro; sem registro, continua pendente.
 */
export function atasAteVoltar(atasEmOrdem: { id: string }[], comRegistro: Set<string>, ataId: string, aCada = 1): number {
  const atual = atasEmOrdem.findIndex(a => a.id === ataId)
  for (let i = atual - 1; i >= 0; i--) {
    if (comRegistro.has(atasEmOrdem[i].id)) return Math.max(0, aCada - (atual - i))
  }
  return 0
}

export const hojeIso = () => new Date().toLocaleDateString('sv')
export const dataBr = (iso: string) => iso.split('-').reverse().join('/')

export type SecaoTexto = { titulo: string; itens: { destaque: string; texto: string }[] }

/**
 * Texto livre das atas no molde "Seção:" seguida de linhas "- Assunto - detalhe".
 * Só organiza para leitura; o texto gravado não muda.
 */
export function secoesDoTexto(conteudo: string): SecaoTexto[] {
  const secoes: SecaoTexto[] = []
  for (const bruta of conteudo.split(/\r?\n/)) {
    const linha = bruta.trim()
    if (!linha) continue
    if (!/^[-•*]/.test(linha) && linha.length <= 60 && linha.endsWith(':')) {
      secoes.push({ titulo: linha.slice(0, -1).trim(), itens: [] })
      continue
    }
    const limpa = linha.replace(/^[-•*]\s*/, '')
    // "CSG - resumo…": o trecho curto antes do traço vira destaque
    // "MP AR - SC - …": a sigla da unidade fica junto do destaque
    const m = limpa.match(/^(.{2,40}?(?: [-–] [A-Z]{2})?) [-–] (.+)$/)
    if (!secoes.length) secoes.push({ titulo: '', itens: [] })
    secoes[secoes.length - 1].itens.push(m ? { destaque: m[1], texto: m[2] } : { destaque: '', texto: limpa })
  }
  return secoes.filter(s => s.itens.length)
}

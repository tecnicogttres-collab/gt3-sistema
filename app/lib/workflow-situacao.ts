// Situação de uma análise do Workflow Programas (Aprovada, reprovação, restrição, orientativo, em análise).
// Usada pela tela do Workflow (statusAnalise) e pelo Assistente GT3, para os dois sempre concordarem.
// Regra: itens que valem para a análise = itens das contratantes selecionadas, do documento analisado
// (ou GERAL), respeitando as condições "só aparece se o item X estiver com o valor Y".

export type WfItem = { id: string; documento: string; critico: boolean; tipo?: string; condicaoItemId?: string; condicaoValor?: string }
export type WfContratante = { id: string; nome?: string; itens: { itemId: string }[] }
export type WfResposta = { status?: string; opcoesSelecionadas?: string[] }
export type WfDados = { contratanteIds: string[]; documentos?: string[]; respostas: Record<string, WfResposta | undefined> }
export type WfSituacao = { t: string; c: 'ok' | 'no' | 'na' | 'acc' | 'default'; k: 'analise' | 'reprovada' | 'restricao' | 'orientativo' | 'aprovada' }

/** Itens do checklist que valem para a análise (sem ordenação; a tela ordena à parte). */
export function itensAplicaveis(a: WfDados, contratantes: WfContratante[], itens: WfItem[]): WfItem[] {
  const getI = (id?: string) => itens.find(i => i.id === id)
  const docs = a.documentos?.length ? a.documentos : ['PGR', 'PCMSO']
  const vistos = new Map<string, WfItem>()
  for (const cid of a.contratanteIds ?? []) {
    const c = contratantes.find(x => x.id === cid)
    if (!c) continue
    for (const l of c.itens ?? []) { const i = getI(l.itemId); if (i && !vistos.has(i.id)) vistos.set(i.id, i) }
  }
  return [...vistos.values()]
    .filter(i => i.documento === 'GERAL' || docs.includes(i.documento))
    .filter(i => {
      if (!i.condicaoItemId || !i.condicaoValor || i.condicaoItemId === i.id) return true
      const cond = getI(i.condicaoItemId)
      if (cond?.tipo === 'opcoes') return (a.respostas[i.condicaoItemId]?.opcoesSelecionadas || []).includes(i.condicaoValor)
      return a.respostas[i.condicaoItemId]?.status === i.condicaoValor
    })
}

/** Mesmo cálculo de "Situação" do Banco de dados do Workflow. */
export function situacaoAnalise(a: WfDados, contratantes: WfContratante[], itens: WfItem[]): WfSituacao {
  const lista = itensAplicaveis(a, contratantes, itens)
  const st = (i: WfItem) => a.respostas[i.id]?.status
  const criticosNao = lista.filter(i => i.critico && st(i) === 'nao').length
  const restr = lista.filter(i => st(i) === 'restricao').length
  const orientativos = lista.filter(i => !i.critico && st(i) === 'nao').length
  const marc = lista.filter(i => st(i)).length
  if (!marc) return { t: 'Em análise', c: 'na', k: 'analise' }
  if (criticosNao) return { t: criticosNao + ' reprovação(ões)', c: 'no', k: 'reprovada' }
  if (restr || orientativos) {
    const t = [restr ? restr + ' restrição(ões)' : '', orientativos ? orientativos + ' orientativo(s)' : ''].filter(Boolean).join(' · ')
    return { t, c: restr ? 'acc' : 'default', k: restr ? 'restricao' : 'orientativo' }
  }
  return { t: 'Aprovada', c: 'ok', k: 'aprovada' }
}

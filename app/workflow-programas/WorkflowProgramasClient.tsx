'use client'

import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import { useUser, displayName } from '../components/UserContext'
import { baixarEml as emlBaixar, abrirNoOutlook } from '../lib/email-envio'
import { TEMPLATE_COPIA_PADRAO, aplicarTemplateObs, lerNomeCompleto, nomeParaAssinatura } from '../lib/obs-assinatura'
import ImportarRetornoModal, { PainelRetornoClaude, type ResultadoImportacao } from './ImportarRetornoModal'
import type { RetornoClaudeResumo } from './depara'
import PainelUsoIa, { SeloIa, ContadorIa, type LinhaUsoIa } from './UsoIa'
import { assinaturaMarcacao, calcularUsoIa, inferirOrigem, passaFiltroIa, ORIGEM_LABEL, type UsoIaDados, type UsoIaRegistro } from '../lib/uso-ia'
import { situacaoAnalise } from '../lib/workflow-situacao'
import { useSearchParams } from 'next/navigation'

// ─── Types ──────────────────────────────────────────────────────────────────

type StatusResp = 'ok' | 'nao' | 'na' | 'restricao' | ''
/** `claude`: marca "preenchido pelo Claude" (Importar retorno) com as páginas e a evidência —
 *  some assim que o analista mexe na bolinha/opção do item. */
type Resposta = { status: StatusResp; obs: string; opcoesSelecionadas?: string[]; textosLivres?: Record<string, string>; prazoRestricaoDias?: number; claude?: { paginas: number[]; evidencia: string } }
type DocKey = 'PGR' | 'PCMSO' | 'LTCAT' | 'GERAL'
type Escopo = 'base' | 'especifico'
type CategoriaTexto = 'abertura' | 'apontamento' | 'fechamento' | 'assinatura' | 'aprovacao' | 'restricao' | 'validade' | 'segmento'
type ChecklistItemTipo = 'status' | 'opcoes'
/** pedirTexto: pede um detalhe livre ao marcar (ex.: "qual página?") — sempre disponível como {{detalhe}}
 *  dentro de corpo, e também como {{variavelDetalhe}} se um nome próprio for definido. */
type ChecklistOpcao = { id: string; label: string; corpo: string; pedirTexto: boolean; placeholder: string; variavelDetalhe: string; padrao: boolean }

type ChecklistItem = {
  id: string; titulo: string; documento: DocKey; descricao: string
  escopo: Escopo; textoId: string; critico: boolean; textoReprovacaoId: string
  /** Texto de reprovação extra impresso logo abaixo do principal, na mesma linha do item
   *  (ex.: "Modelo aditivo" sob "Frente de serviço") — opcional. */
  textoReprovacaoComplementoId?: string
  /** Quais "bolinhas" de status este item aceita — padrão: ok/nao/na (só vale para tipo "status") */
  statusOptions: StatusResp[]
  /** Texto de e-mail usado quando marcado "Aprovado com restrição" */
  textoRestricaoId: string
  /** Texto de destaque no parecer quando marcado "Conforme" — opcional, só entra se preenchido */
  textoAprovadoId: string
  /** Só aparece no checklist se o item com este id estiver com o valor abaixo
   *  (status do item, ou id da opção marcada, se o item referenciado for tipo "opcoes") */
  condicaoItemId: string
  condicaoValor: string
  /** "status" = as bolinhas de sempre; "opcoes" = lista de opções de texto (única ou múltipla escolha) */
  tipo: ChecklistItemTipo
  multiplaEscolha: boolean
  opcoes: ChecklistOpcao[]
  /** Nome da variável {{...}} preenchida com o texto das opções marcadas (só tipo "opcoes") */
  variavel: string
  /** Só vale com multiplaEscolha: "ul" = lista com marcadores (padrão, ex.: Treinamentos);
   *  "linha" = opções juntadas em uma frase só, no formato "A", "A e B", "A, B e C". */
  formatoLista: 'ul' | 'linha'
}
/** `segmentos` só é usado quando categoria === 'segmento' — quais setores de atuação disparam este texto no parecer. */
type TextoEmail = { id: string; titulo: string; categoria: CategoriaTexto; corpo: string; segmentos?: string[] }
type TextoReprovacao = { id: string; titulo: string; documento: DocKey; escopo: Escopo; corpo: string }

/** Os 4 campos de texto de um ChecklistItem, usados pelo inspetor de "Itens de checklist". */
type InspectorCampo = 'textoAprovadoId' | 'textoId' | 'textoReprovacaoId' | 'textoRestricaoId'
const CAMPO_INFO: Record<InspectorCampo, { label: string; tone: 'ok' | 'laranja' | 'no' | 'dourado'; categoria?: 'aprovacao' | 'apontamento' | 'restricao' }> = {
  textoAprovadoId: { label: 'Aprovado', tone: 'ok', categoria: 'aprovacao' },
  textoId: { label: 'Não conforme', tone: 'laranja', categoria: 'apontamento' },
  textoReprovacaoId: { label: 'Reprovado', tone: 'no' },
  textoRestricaoId: { label: 'Aprovado com restrição', tone: 'dourado', categoria: 'restricao' },
}
type ItemLink = { itemId: string; textoId: string | null }
type Contratante = {
  id: string; nome: string; unidade: string; email: string
  aberturaId: string; fechamentoId: string; assinaturaId: string; aprovadoId: string
  obs: string; itens: ItemLink[]
}
type CatalogConfig = {
  responsavel: string; assunto: string
  aberturaId: string; fechamentoId: string; assinaturaId: string; aprovadoId: string
  /** Textos usados na observação automática de validade (categoria "validade") — vazio = nenhuma observação */
  validadeAnualId: string; validadePersonalizadaId: string; validadeBienalId: string
  prazoDias: number
  /** Chaves de CAMPOS_ANALISE que precisam estar preenchidas antes do checklist liberar em Nova análise. */
  camposObrigatorios: string[]
  /** Ordem dos blocos ao montar o parecer final (ver BlocoParecer) — editável em Configurações. */
  ordemBlocos: BlocoParecer[]
  /** true depois que os corpos de texto (plain-text com \n) foram migrados uma única vez para HTML — ver upgradeCatalog. */
  textosHtmlMigrados: boolean
  /** true depois que o texto "Modelo aditivo" foi criado e ligado ao item de frente de trabalho — ver upgradeCatalog. */
  modeloAditivoMigrado?: boolean
  /** true depois que o texto "Visão geral do cadastro — pendência" passou a usar {{pendenciacadastro}} — ver upgradeCatalog. */
  cadastroPendenciaMigrado?: boolean
  /** true depois que a opção "NR 34" foi criada em "Treinamentos" — ver upgradeCatalog. */
  nr34Migrado?: boolean
  /** true depois que as opções de "Local de assinatura" passaram a carregar a própria semântica
   *  ("capa ou em local de preferência" / "página X, onde é solicitado") — ver upgradeCatalog. */
  localAssinaturaMigrado?: boolean
  /** Setores de atuação disponíveis em "Setor(es) de atuação" (Nova análise) e no vínculo de
   *  textos de categoria "segmento" — editável em Textos → Segmento → "+ Novo segmento", em vez
   *  de fixo no código (ver SETORES_ATUACAO, usado só como valor inicial/seed). */
  segmentos: string[]
}

/** Cada "bloco" é um trecho do parecer final montado por `buildEmail`; a ordem deles é
 *  configurável em Configurações → Ordem do parecer (ver CatalogConfig.ordemBlocos). */
type BlocoParecer = 'aprovacao' | 'observacoes' | 'validade' | 'segmento' | 'assinatura'
const BLOCOS_PARECER_LABELS: Record<BlocoParecer, string> = {
  aprovacao: 'Texto de abertura (aprovação)',
  observacoes: 'Observações dos itens (restrições, orientativos, aprovados com texto)',
  validade: 'Observação automática de validade',
  segmento: 'Observações por setor de atuação (segmento)',
  assinatura: 'Assinatura (fechamento)',
}
const ORDEM_BLOCOS_PADRAO: BlocoParecer[] = ['aprovacao', 'observacoes', 'validade', 'segmento', 'assinatura']

/** Campos do cabeçalho de "Nova análise" que podem ser marcados como obrigatórios pelas Configurações. */
const CAMPOS_ANALISE: { key: 'empresa' | 'emailDestino' | 'data' | 'responsavel' | 'reincidencia' | 'setoresAtuacao'; label: string }[] = [
  { key: 'empresa', label: 'Empresa prestadora' },
  { key: 'emailDestino', label: 'E-mail de destino' },
  { key: 'data', label: 'Data da análise' },
  { key: 'responsavel', label: 'Analista' },
  { key: 'reincidencia', label: 'Reincidência' },
  { key: 'setoresAtuacao', label: 'Setor(es) de atuação' },
]

function campoAnaliseVazio(draft: AnaliseDados, key: string): boolean {
  const v = (draft as unknown as Record<string, unknown>)[key]
  if (Array.isArray(v)) return v.length === 0
  return typeof v === 'string' ? !v.trim() : !v
}
type Catalog = { contratantes: Contratante[]; itens: ChecklistItem[]; textos: TextoEmail[]; textosReprovacao: TextoReprovacao[]; config: CatalogConfig }

type ValidadeTipo = 'bienal' | 'anual' | 'personalizada' | 'na'
type ValidadeInfo = { tipo: ValidadeTipo; meses: number }
type DocValidavel = 'PGR' | 'PCMSO' | 'LTCAT'

type Reincidencia = '' | 'nova' | 'reincidente'

type AnaliseDados = {
  contratanteIds: string[]; documentos: DocKey[]
  empresa: string; cnpj: string; emailDestino: string
  data: string; prazo: string; responsavel: string
  reincidencia: Reincidencia; setoresAtuacao: string[]
  /** Empresa prestadora subcontratada por outra empresa (já cadastrada no banco), em vez de
   *  contratada direto por um dos Contratantes fixos — só metadado, não afeta o parecer. */
  subcontratada: boolean; empresaContratanteSub: string
  respostas: Record<string, Resposta>
  validades: Partial<Record<DocValidavel, ValidadeInfo>>
  /** Nova análise de empresa já aprovada que reaproveita o preenchimento de alguns documentos
   *  da anterior (ex.: só o PCMSO foi reanalisado, o PGR continua valendo) — só para exibição. */
  docsMantidos?: DocKey[]; dataAnaliseAnterior?: string
  /** Textos do último retorno do Claude importado (reprovações sugeridas, orientações, funções). */
  retornoClaude?: RetornoClaudeResumo
  usoIa?: UsoIaDados
}

/** Setores genéricos de atuação da empresa prestadora — usado no campo "Setor de atuação". */
const SETORES_ATUACAO = [
  'Transporte', 'Manutenção', 'Administrativo', 'Construção Civil', 'Logística / Armazenagem',
  'Elétrica', 'Metalurgia / Metalmecânica', 'Limpeza e Conservação', 'Segurança Patrimonial', 'Alimentação / Refeitório',
]

/** Item resolvido para uma análise: `textoLink` já considera override por contratante;
 *  `contratanteIds` marca de quais contratantes selecionadas na análise esse item veio. */
type ItemDaAnalise = ChecklistItem & { textoLink: string; contratanteIds: string[] }

/** Análises salvas antes do suporte a múltiplas contratantes tinham `contratanteId` (singular). */
function normalizeAnaliseDados(dados: AnaliseDados & { contratanteId?: string; setorAtuacao?: string }): AnaliseDados {
  const { contratanteId, setorAtuacao, ...resto } = dados
  return {
    ...resto,
    contratanteIds: Array.isArray(dados.contratanteIds) ? dados.contratanteIds : (contratanteId ? [contratanteId] : []),
    reincidencia: dados.reincidencia ?? '',
    setoresAtuacao: Array.isArray(dados.setoresAtuacao) ? dados.setoresAtuacao : (setorAtuacao ? [setorAtuacao] : []),
    subcontratada: dados.subcontratada ?? false,
    empresaContratanteSub: dados.empresaContratanteSub ?? '',
  }
}
type Anexo = { id: string; texto_id: string; name: string; filename: string; mime_type: string; size_bytes: number; created_at: string }

type AnaliseRow = {
  id: string; empresa: string; cnpj: string
  finalizada: boolean; data_final: string | null
  criado_por: string; criado_por_nome: string | null
  created_at: string; updated_at: string
  dados: AnaliseDados
  minha?: boolean
}

/** Prazo extra autorizado pela contratante para a empresa inserir os psicossociais no PGR/PCMSO
 *  (tabela workflow_programas_concessoes_psico). Encerrada sozinha (motivo 'checklist_aprovado')
 *  quando entra no banco uma análise nova da empresa com o psicossocial aprovado — ver
 *  analiseQueEncerraConcessao. */
type ConcessaoPsico = {
  id: string; empresa: string; cnpj: string
  contratante_id: string; contratante_nome: string; autorizado_por: string
  data_autorizacao: string; prazo_original: string; prazo_concedido: string; obs: string
  encerrada_em: string | null; encerrada_motivo: 'checklist_aprovado' | 'manual' | null; encerrada_analise_id: string | null
  criado_por: string | null; criado_por_nome: string | null; created_at: string
}
type ConcessaoDraft = Pick<ConcessaoPsico, 'empresa' | 'cnpj' | 'contratante_id' | 'autorizado_por' | 'data_autorizacao' | 'prazo_original' | 'prazo_concedido' | 'obs'> & { id?: string }

/** Prazo geral para inserir os psicossociais — 26/10 Grupo Marcopolo (inclui Volare), 29/10
 *  Jungheinrich. Nessas contratantes o "prazo original" da concessão é sempre este (campo
 *  travado no cadastro); nas demais ('' aqui) é digitado. */
function prazoPsicoPadrao(c?: Contratante): string {
  const nome = (c?.nome || '').toLowerCase()
  if (nome.includes('jung')) return '2026-10-29'
  if (nome.includes('marcopolo') || nome.includes('volare')) return '2026-10-26'
  return ''
}
function difDias(de: string, ate: string): number {
  return Math.round((Date.parse(ate) - Date.parse(de)) / 86400000)
}
function somaDias(data: string, n: number): string {
  const d = new Date(data + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10)
}
/** Mesma empresa: CNPJ igual (quando os dois têm) ou mesmo nome (ver normalizaEmpresa). */
function mesmaEmpresa(a: { empresa: string; cnpj: string }, b: { empresa: string; cnpj: string }): boolean {
  const ca = (a.cnpj || '').replace(/\D/g, ''), cb = (b.cnpj || '').replace(/\D/g, '')
  if (ca && cb) return ca === cb
  return normalizaEmpresa(a.empresa || '') === normalizaEmpresa(b.empresa || '')
}

/** 'config' = Visão geral das Configurações; 'padroes' = Padrões gerais (prazo, assunto, validade...). */
type View = 'analises' | 'nova' | 'banco' | 'usoia' | 'contratantes' | 'itens' | 'textos' | 'config' | 'padroes'
type TextosSub = 'hub' | 'aprovacao' | 'apontamento' | 'restricao' | 'reprovacao' | 'assinatura' | 'validade' | 'segmento'
type BancoAba = 'empresas' | 'relatorio' | 'psico' | 'concessoes'

const DOC_TYPES: DocKey[] = ['PGR', 'PCMSO', 'LTCAT']
const DOC_ORDER: DocKey[] = ['PGR', 'PCMSO', 'LTCAT', 'GERAL']

/** Ordena itens do catálogo por documento (PGR → PCMSO → LTCAT → GERAL) — usado em toda
 *  listagem de itens fora do checklist da análise (que já ordena assim por padrão). */
function ordenarPorDocumento<T extends { documento: DocKey }>(itens: T[]): T[] {
  return [...itens].sort((a, b) => DOC_ORDER.indexOf(a.documento) - DOC_ORDER.indexOf(b.documento))
}

/** Onde cada coisa do catálogo é usada — só leitura, para as telas de Configurações mostrarem
 *  as ligações (texto → itens/contratantes, item → contratantes, lista de opções → textos). */
type UsoTone = 'ok' | 'laranja' | 'no' | 'dourado' | 'default' | 'acc'
type Uso = { label: string; tone: UsoTone }
type UsosCatalogo = {
  /** Contratantes que exigem o item. */
  contratantesDoItem: (itemId: string) => Contratante[]
  /** Onde um texto (de e-mail ou de reprovação) é usado. */
  usosDoTexto: (textoId: string) => Uso[]
  /** Textos que usam a {{variavel}} de um item tipo "opcoes" (ex.: {{treinamentos}}). */
  textosComVariavel: (variavel: string) => { id: string; titulo: string; reprovacao: boolean }[]
  /** Itens tipo "opcoes" cuja {{variavel}} aparece no corpo informado. */
  listasNoCorpo: (corpo: string) => ChecklistItem[]
}

function mapearUsosInterno(catalog: Catalog | null): UsosCatalogo {
  const porItem = new Map<string, Contratante[]>()
  const porTexto = new Map<string, Uso[]>()
  const add = (id: string | null | undefined, uso: Uso) => {
    if (!id) return
    const l = porTexto.get(id) ?? []
    if (!l.some(u => u.label === uso.label)) l.push(uso)
    porTexto.set(id, l)
  }
  const nome = (c: Contratante) => c.nome + (c.unidade ? ' — ' + c.unidade : '')
  catalog?.itens.forEach(i => {
    add(i.textoAprovadoId, { label: `✓ ${i.titulo}`, tone: 'ok' })
    add(i.textoId, { label: `✕ ${i.titulo}`, tone: 'laranja' })
    add(i.textoRestricaoId, { label: `◐ ${i.titulo}`, tone: 'dourado' })
    add(i.textoReprovacaoId, { label: `🚫 ${i.titulo}`, tone: 'no' })
    add(i.textoReprovacaoComplementoId, { label: `🚫 ${i.titulo} (complemento)`, tone: 'no' })
  })
  catalog?.contratantes.forEach(c => {
    add(c.aprovadoId, { label: `Parecer · ${nome(c)}`, tone: 'default' })
    add(c.assinaturaId, { label: `Assinatura · ${nome(c)}`, tone: 'default' })
    for (const l of c.itens ?? []) {
      porItem.set(l.itemId, [...(porItem.get(l.itemId) ?? []), c])
      const item = catalog.itens.find(i => i.id === l.itemId)
      if (l.textoId) add(l.textoId, { label: `✕ ${item?.titulo ?? 'item'} · só ${nome(c)}`, tone: 'laranja' })
    }
  })
  if (catalog) {
    const cfg = catalog.config
    add(cfg.aprovadoId, { label: 'Padrão geral (parecer)', tone: 'default' })
    add(cfg.assinaturaId, { label: 'Padrão geral (assinatura)', tone: 'default' })
    add(cfg.validadeBienalId, { label: 'Validade bienal', tone: 'default' })
    add(cfg.validadeAnualId, { label: 'Validade anual', tone: 'default' })
    add(cfg.validadePersonalizadaId, { label: 'Validade personalizada', tone: 'default' })
    catalog.textos.filter(t => t.categoria === 'segmento').forEach(t => (t.segmentos ?? []).forEach(s => add(t.id, { label: s, tone: 'acc' })))
  }
  const listas = (catalog?.itens ?? []).filter(i => i.tipo === 'opcoes' && i.variavel)
  return {
    contratantesDoItem: id => porItem.get(id) ?? [],
    usosDoTexto: id => porTexto.get(id) ?? [],
    textosComVariavel: v => [
      ...(catalog?.textos ?? []).filter(t => (t.corpo ?? '').includes(`{{${v}}}`)).map(t => ({ id: t.id, titulo: t.titulo, reprovacao: false })),
      ...(catalog?.textosReprovacao ?? []).filter(r => (r.corpo ?? '').includes(`{{${v}}}`)).map(r => ({ id: r.id, titulo: r.titulo, reprovacao: true })),
    ],
    listasNoCorpo: corpo => listas.filter(i => (corpo ?? '').includes(`{{${i.variavel}}}`)),
  }
}

const USOS_VAZIO: UsosCatalogo = { contratantesDoItem: () => [], usosDoTexto: () => [], textosComVariavel: () => [], listasNoCorpo: () => [] }

/** Roda sempre que o módulo carrega (também para quem só usa Nova análise / Banco): um dado
 *  inesperado no catálogo nunca pode derrubar a tela — no pior caso, as Configurações ficam
 *  sem as indicações de uso. */
function mapearUsos(catalog: Catalog | null): UsosCatalogo {
  try {
    const usos = mapearUsosInterno(catalog)
    const seguro = <A extends unknown[], R>(fn: (...a: A) => R[]) => (...a: A): R[] => { try { return fn(...a) } catch { return [] } }
    return {
      contratantesDoItem: seguro(usos.contratantesDoItem), usosDoTexto: seguro(usos.usosDoTexto),
      textosComVariavel: seguro(usos.textosComVariavel), listasNoCorpo: seguro(usos.listasNoCorpo),
    }
  } catch (e) {
    console.error('Workflow Programas: falha ao mapear usos do catálogo', e)
    return USOS_VAZIO
  }
}

/** Chips de uso com limite — o resto vira "+N" (lista completa no title). */
function UsosChips({ usos, max = 4, vazio = 'sem uso' }: { usos: Uso[]; max?: number; vazio?: string }) {
  if (!usos.length) return <Tag tone="na">⚠ {vazio}</Tag>
  return (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }} title={usos.map(u => u.label).join('\n')}>
      {usos.slice(0, max).map(u => <Tag key={u.label} tone={u.tone}>{u.label}</Tag>)}
      {usos.length > max && <Tag>+{usos.length - max}</Tag>}
    </span>
  )
}

/** Efeito de marcar ✕ num item de bolinhas — a dúvida mais comum nas Configurações. */
function EfeitoTag({ item }: { item: ChecklistItem }) {
  if (item.tipo === 'opcoes') return <Tag tone="acc">lista de opções</Tag>
  return item.critico
    ? <span title="Marcado ✕, o e-mail vira Reprovação e usa o texto de reprovação"><Tag tone="no">🚫 Reprova o cadastro</Tag></span>
    : <span title="Marcado ✕, entra no parecer como ORIENTATIVO — o cadastro continua aprovado"><Tag tone="laranja">Só orienta</Tag></span>
}

/** Item do catálogo padrão que representa o "Aditivo de indicação de frente de trabalho" —
 *  a validade do documento (bienal/anual/personalizada) só é perguntada se este item não
 *  estiver marcado como não conforme. */
const FRENTE_TRABALHO_ITEM_ID = 'i_ger_frente'
const VALIDADE_TIPOS: { val: ValidadeTipo; label: string }[] = [
  { val: 'bienal', label: 'Bienal' }, { val: 'anual', label: 'Anual' }, { val: 'personalizada', label: 'Personalizada' }, { val: 'na', label: 'Não aplicável' },
]

const DEFAULT_STATUS_OPTIONS: StatusResp[] = ['ok', 'nao', 'na']

/** Psicossocial NR-01 geral (não crítico) x "Psicossociais Marcopolo" — ver ajustarObsPsicoMarcopolo. */
const PSICO_NAO_CRITICO_ID = 'i_pgr_psico'
const PSICO_MARCOPOLO_ID = 'e_mpo_psico'
/** PGR com item crítico reprovado: o PCMSO (quando analisado) ganha o próprio quadro de
 *  observação com este texto quando não tem reprovação própria — ver buildReprovacao. */
const OBS_AGUARDANDO_PGR = 'Aguardando aprovação do PGR.'

/** Lista "Treinamentos" (resposta de "Possui treinamentos específicos?") — sempre em ordem
 *  crescente de NR, não na ordem em que as opções foram cadastradas. */
const TREINAMENTOS_ITEM_ID = 'i_jqyxsqh'
const NR34_OPCAO = { id: 'op_nr34', label: 'NR 34', corpo: 'NR-34 (Condições e Meio Ambiente de Trabalho na Indústria da Construção, Reparação e Desmonte Naval)' }
/** "NR 10", "NR10 - SEP", "11 - Empilhadeira" → ordena pelo número; sem número (MOPP,
 *  Blaster...) vai pro fim, em ordem alfabética. */
function ordenarOpcoesTreinamento<T extends { label: string }>(opcoes: T[]): T[] {
  const num = (l: string) => { const m = l.match(/\d+/); return m ? parseInt(m[0], 10) : Infinity }
  return [...opcoes].sort((a, b) => num(a.label) - num(b.label) || a.label.localeCompare(b.label, 'pt-BR', { numeric: true, sensitivity: 'base' }))
}
const opcoesOrdenadas = <T extends { label: string }>(item: { id: string; opcoes: T[] }): T[] =>
  item.id === TREINAMENTOS_ITEM_ID ? ordenarOpcoesTreinamento(item.opcoes) : item.opcoes

const OBS_PSICO_SO_MARCOPOLO = 'Identificado que foi realizado o levantamento dos fatores de risco psicossociais para o Grupo Marcopolo. Contudo, seria interessante que esse levantamento também fosse realizado para a própria empresa, contemplando todas as suas atividades e funções, conforme a NR-01 — fica como orientação para as próximas revisões do PGR.'
const STATUS_LABELS: Record<Exclude<StatusResp, ''>, string> = {
  ok: 'Conforme', nao: 'Reprovação', na: 'Não aplicável', restricao: 'Aprovado com restrição',
}

// ─── Theme ────────────────────────────────────────────────────────────────────

const P = '#2A4F96', PS = '#E8EEF9'
const AC = '#D1AE6E', ASO = '#FBF4E6'
const CARD = '#ffffff', LINE = '#E2E8F2'
const TX = '#1B2432', MU = '#6B7A90'
const OK = '#1E9E6A', OKS = '#E6F6EF'
const NO = '#D64545', NOS = '#FCEBEB'
const NA = '#94A3B8', NAS = '#EEF1F5'
/** Laranja — texto "Não conforme" (orientativo). Dourado escuro — "Aprovado com restrição". */
const LARANJA = '#D9730D', LARANJAS = '#FDF0E4'
const DOURADO = '#9C6B0B', DOURADOS = '#FBF0DA'

// ─── Relatórios exportados (PDF / Excel / HTML) ─────────────────────────────
// Uma linha por (análise, item selecionado) com TODOS os campos; a RelatorioConfig escolhe
// colunas (e a ordem delas), agrupamento, ordenação e filtros. As três saídas partem das
// mesmas linhas/grupos, e o HTML leva os mesmos controles para mudar tudo ao vivo.

/** Resultado do item no relatório — separa a reprovação (item crítico) do "não conforme" de
 *  item não crítico (orientativo), que no resto da tela aparecem juntos como "Reprovação". */
type RelResultado = 'ok' | 'restr' | 'orient' | 'reprov' | 'na'
const REL_RESULTADOS: { k: RelResultado; label: string; bg: string; fg: string }[] = [
  { k: 'ok', label: 'Conforme', bg: OKS, fg: OK },
  { k: 'restr', label: 'Aprovado com restrição', bg: ASO, fg: '#8A6A22' },
  { k: 'orient', label: 'Não conforme (orientativo)', bg: LARANJAS, fg: LARANJA },
  { k: 'reprov', label: 'Reprovação', bg: NOS, fg: NO },
  { k: 'na', label: 'Não aplicável / não avaliado', bg: NAS, fg: '#54617A' },
]
/** Situação geral da análise — mesmas chaves de statusAnalise().k. */
type RelSituacao = 'aprovada' | 'restricao' | 'orientativo' | 'reprovada' | 'analise'
const REL_SITUACOES: { k: RelSituacao; label: string; bg: string; fg: string }[] = [
  { k: 'aprovada', label: 'Aprovada', bg: OKS, fg: OK },
  { k: 'restricao', label: 'Aprovada com restrição', bg: ASO, fg: '#8A6A22' },
  { k: 'orientativo', label: 'Com orientativo', bg: LARANJAS, fg: LARANJA },
  { k: 'reprovada', label: 'Reprovada', bg: NOS, fg: NO },
  { k: 'analise', label: 'Em análise', bg: NAS, fg: '#54617A' },
]

type RelColKey = 'empresa' | 'cnpj' | 'contratante' | 'documentos' | 'situacao' | 'analista' | 'data' | 'finalizada'
  | 'setores' | 'reincidencia' | 'item' | 'docItem' | 'critico' | 'resultado' | 'obs'
/** `peso` = largura relativa; as colunas visíveis são normalizadas para 100% e TODAS as tabelas
 *  do relatório usam as mesmas larguras (table-layout:fixed) — colunas alinhadas entre grupos. */
const REL_COLUNAS: { key: RelColKey; label: string; peso: number }[] = [
  { key: 'empresa', label: 'Empresa', peso: 18 },
  { key: 'cnpj', label: 'CNPJ', peso: 12 },
  { key: 'contratante', label: 'Contratante', peso: 15 },
  { key: 'documentos', label: 'Docs da análise', peso: 9 },
  { key: 'situacao', label: 'Situação da análise', peso: 12 },
  { key: 'analista', label: 'Analista', peso: 11 },
  { key: 'data', label: 'Data análise', peso: 9 },
  { key: 'finalizada', label: 'Finalizada em', peso: 9 },
  { key: 'setores', label: 'Setor(es) de atuação', peso: 13 },
  { key: 'reincidencia', label: 'Reincidência', peso: 9 },
  { key: 'item', label: 'Item', peso: 22 },
  { key: 'docItem', label: 'Documento', peso: 8 },
  { key: 'critico', label: 'Crítico', peso: 6 },
  { key: 'resultado', label: 'Resultado', peso: 13 },
  { key: 'obs', label: 'Observação', peso: 28 },
]
const REL_COL_LABEL = Object.fromEntries(REL_COLUNAS.map(c => [c.key, c.label])) as Record<RelColKey, string>

type RelAgrupar = 'nenhum' | 'empresa' | 'requisito' | 'contratante'
type RelOrdem = 'empresa' | 'data' | 'resultado' | 'item'
const REL_AGRUPAR_LABEL: Record<RelAgrupar, string> = { nenhum: 'Tabela única', empresa: 'Empresa', requisito: 'Requisito (item)', contratante: 'Contratante' }
const REL_ORDEM_LABEL: Record<RelOrdem, string> = { empresa: 'Empresa (A–Z)', data: 'Data de finalização (recentes)', resultado: 'Resultado (reprovações primeiro)', item: 'Item do checklist' }
/** Coluna que só repetiria o título do grupo — sai da tabela quando agrupado por ela. */
const REL_COL_DO_GRUPO: Partial<Record<RelAgrupar, RelColKey>> = { empresa: 'empresa', requisito: 'item', contratante: 'contratante' }

type RelatorioConfig = {
  titulo: string; agrupar: RelAgrupar; ordem: RelOrdem
  /** Colunas visíveis, na ordem em que aparecem. */
  colunas: RelColKey[]
  resultados: RelResultado[]; situacoes: RelSituacao[]
  somenteComObs: boolean
}
const RELATORIO_CFG_PADRAO: RelatorioConfig = {
  titulo: 'Relatório GT3 · Workflow Programas', agrupar: 'empresa', ordem: 'empresa',
  colunas: ['empresa', 'contratante', 'item', 'docItem', 'resultado', 'obs'],
  resultados: REL_RESULTADOS.map(r => r.k), situacoes: REL_SITUACOES.map(s => s.k), somenteComObs: false,
}
const RELATORIO_CFG_STORAGE = 'gt3-wp-relatorio-cfg'

type RelLinha = { v: Record<RelColKey, string>; res: RelResultado; sit: RelSituacao; contratantes: string[]; itemOrdem: number; dataOrd: string }
type RelGrupo = { titulo: string; linhas: RelLinha[] }

function relColunasVisiveis(cfg: RelatorioConfig): RelColKey[] {
  const doGrupo = REL_COL_DO_GRUPO[cfg.agrupar]
  const cols = cfg.colunas.filter(k => k !== doGrupo)
  return cols.length ? cols : cfg.colunas
}
function relLarguras(cols: RelColKey[]): string[] {
  const pesos = cols.map(k => REL_COLUNAS.find(c => c.key === k)?.peso ?? 10)
  const soma = pesos.reduce((a, b) => a + b, 0)
  return pesos.map(p => (p / soma * 100).toFixed(2) + '%')
}
function relFiltrar(linhas: RelLinha[], cfg: RelatorioConfig): RelLinha[] {
  return linhas.filter(l => cfg.resultados.includes(l.res) && cfg.situacoes.includes(l.sit) && (!cfg.somenteComObs || !!l.v.obs.trim()))
}
const REL_PESO_RESULTADO: Record<RelResultado, number> = { reprov: 0, orient: 1, restr: 2, ok: 3, na: 4 }
function relOrdenar(linhas: RelLinha[], ordem: RelOrdem): RelLinha[] {
  const cmpEmpresa = (a: RelLinha, b: RelLinha) => a.v.empresa.localeCompare(b.v.empresa, 'pt-BR')
  const cmpItem = (a: RelLinha, b: RelLinha) => a.itemOrdem - b.itemOrdem
  return [...linhas].sort((a, b) => {
    if (ordem === 'data') return b.dataOrd.localeCompare(a.dataOrd) || cmpEmpresa(a, b) || cmpItem(a, b)
    if (ordem === 'resultado') return REL_PESO_RESULTADO[a.res] - REL_PESO_RESULTADO[b.res] || cmpEmpresa(a, b) || cmpItem(a, b)
    if (ordem === 'item') return cmpItem(a, b) || cmpEmpresa(a, b)
    return cmpEmpresa(a, b) || cmpItem(a, b)
  })
}
/** Agrupa (já filtrado e ordenado). Por contratante, a análise que atende duas entra nas duas. */
function relAgrupar(linhas: RelLinha[], cfg: RelatorioConfig): RelGrupo[] {
  const ordenadas = relOrdenar(linhas, cfg.ordem)
  if (cfg.agrupar === 'nenhum') return ordenadas.length ? [{ titulo: '', linhas: ordenadas }] : []
  const mapa = new Map<string, RelGrupo & { ord: number | string }>()
  ordenadas.forEach(l => {
    const chaves: { k: string; titulo: string; ord: number | string }[] =
      cfg.agrupar === 'empresa' ? [{ k: l.v.empresa + '|' + l.v.cnpj, titulo: l.v.empresa + (l.v.cnpj ? ` — ${l.v.cnpj}` : ''), ord: l.v.empresa }]
      : cfg.agrupar === 'requisito' ? [{ k: l.v.item, titulo: `${l.v.item} (${l.v.docItem})`, ord: l.itemOrdem }]
      : (l.contratantes.length ? l.contratantes : ['(sem contratante)']).map(c => ({ k: c, titulo: c, ord: c }))
    chaves.forEach(ch => {
      const g = mapa.get(ch.k) ?? { titulo: ch.titulo, linhas: [], ord: ch.ord }
      g.linhas.push(l)
      mapa.set(ch.k, g)
    })
  })
  return Array.from(mapa.values())
    .sort((a, b) => (typeof a.ord === 'number' && typeof b.ord === 'number' ? a.ord - b.ord : String(a.ord).localeCompare(String(b.ord), 'pt-BR')))
    .map(({ titulo, linhas: ls }) => ({ titulo, linhas: ls }))
}
/** "8 conforme · 2 reprovação" — resumo por resultado, usado no cabeçalho de cada grupo. */
function relResumo(linhas: RelLinha[]): string {
  return REL_RESULTADOS
    .map(r => ({ r, n: linhas.filter(l => l.res === r.k).length }))
    .filter(x => x.n)
    .map(x => `${x.n} ${x.r.label.toLowerCase()}`)
    .join(' · ')
}
function relCorCelula(l: RelLinha, col: RelColKey): { bg: string; fg: string } | null {
  if (col === 'resultado') return REL_RESULTADOS.find(r => r.k === l.res) ?? null
  if (col === 'situacao') return REL_SITUACOES.find(s => s.k === l.sit) ?? null
  return null
}
/** Texto curto dos filtros aplicados — vai no subtítulo do PDF/Excel. */
function relDescricaoFiltros(cfg: RelatorioConfig): string {
  const partes: string[] = []
  if (cfg.resultados.length < REL_RESULTADOS.length) partes.push('Resultado: ' + REL_RESULTADOS.filter(r => cfg.resultados.includes(r.k)).map(r => r.label).join(', '))
  if (cfg.situacoes.length < REL_SITUACOES.length) partes.push('Situação: ' + REL_SITUACOES.filter(s => cfg.situacoes.includes(s.k)).map(s => s.label).join(', '))
  if (cfg.somenteComObs) partes.push('somente itens com observação')
  return partes.join(' · ')
}

type DotDef = { val: Exclude<StatusResp, ''>; label: string; symbol: string; on: string; onFg: string }
const ALL_DOTS: DotDef[] = [
  { val: 'ok', label: 'Conforme', symbol: '✓', on: OK, onFg: '#fff' },
  { val: 'nao', label: 'Reprovação — item crítico marcado assim vira reprovação; se não crítico, entra como orientativo no parecer', symbol: '✕', on: NO, onFg: '#fff' },
  { val: 'na', label: 'Não aplicável', symbol: '–', on: NA, onFg: '#fff' },
  { val: 'restricao', label: 'Aprovado com restrição — entra no parecer', symbol: '◐', on: AC, onFg: '#3A2E14' },
]

// ─── Helpers ──────────────────────────────────────────────────────────────────

function uid(p: string) { return p + '_' + Math.random().toString(36).slice(2, 9) }
function hoje() { return new Date().toISOString().slice(0, 10) }
function addDias(n: number) { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
function fmtD(s?: string | null) { return s ? s.split('-').reverse().join('/') : '' }
function aplicaVars(txt: string, ctx: Record<string, string>) {
  return (txt || '').replace(/\{\{(\w+)\}\}/g, (m, k) => (ctx[k] !== undefined ? ctx[k] : m))
}

/** Junta uma lista em português: "A", "A e B", "A, B e C" */
function joinDocs(itens: string[]): string {
  if (itens.length === 0) return ''
  if (itens.length === 1) return itens[0]
  if (itens.length === 2) return itens[0] + ' e ' + itens[1]
  return itens.slice(0, -1).join(', ') + ' e ' + itens[itens.length - 1]
}

/** Normaliza nome de empresa pra comparação de duplicidade — ignora diferenças de espaço
 *  (múltiplos espaços, espaço nas pontas) e de maiúsculas/minúsculas. */
function normalizaEmpresa(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Resultado de um item pra exibição no Banco/CSV. Itens de opções (ex.: Treinamentos) não
 *  têm `.status` — antes disso os relatórios liam só `.status` e mostravam "Não avaliado"
 *  pra qualquer item de opções, mesmo quando algo estava selecionado (ex.: NR-35 marcada). */
function resultadoItem(i: { tipo: string; opcoes: { id: string; label: string }[] }, r: Resposta | undefined): { tone: 'ok' | 'no' | 'na' | 'acc'; label: string } {
  if (i.tipo === 'opcoes') {
    const sel = r?.opcoesSelecionadas || []
    if (!sel.length) return { tone: 'na', label: 'Não avaliado' }
    return { tone: 'ok', label: sel.map(id => i.opcoes.find(o => o.id === id)?.label || id).join(', ') }
  }
  const map: Record<string, { tone: 'ok' | 'no' | 'na' | 'acc'; label: string }> = {
    ok: { tone: 'ok', label: 'Conforme' }, nao: { tone: 'no', label: 'Reprovação' },
    na: { tone: 'na', label: 'Não aplicável' }, restricao: { tone: 'acc', label: 'Aprovado com restrição' },
  }
  return map[r?.status || ''] || { tone: 'na', label: 'Não avaliado' }
}

/** Quantos itens do checklist visível ainda faltam ser marcados — itens de status (bolinha)
 *  sem resposta, E itens de opções (ex.: Treinamentos) sem nenhuma opção marcada, a não ser
 *  que tenham uma opção "padrão" configurada. Usado para travar Finalizar/Copiar/e-mail —
 *  antes um item de opções nunca contava aqui, o que deixava passar aprovação sem nada
 *  selecionado em "Treinamentos" (só a bolinha de "possui treinamentos?" era exigida). */
function contarItensSemMarcar(itens: ItemDaAnalise[], respostas: Record<string, Resposta>): number {
  let n = 0
  for (const i of itens) {
    if (i.tipo === 'opcoes') {
      const sel = respostas[i.id]?.opcoesSelecionadas
      if ((!sel || !sel.length) && !i.opcoes.some(o => o.padrao)) n++
    } else if (!respostas[i.id]?.status) {
      n++
    }
  }
  return n
}


// ─── Seed (base padrão GT3) ────────────────────────────────────────────────────

function seedCatalog(): Catalog {
  const T = (id: string, titulo: string, categoria: CategoriaTexto, corpo: string): TextoEmail => ({ id, titulo, categoria, corpo })
  const textos: TextoEmail[] = [
    T('t_abertura', 'Abertura padrão', 'abertura', 'Prezados, bom dia.\n\nRealizamos a análise da documentação de Saúde e Segurança do Trabalho da empresa {{empresa}} (CNPJ {{cnpj}}), referente à prestação de serviços para {{contratante}}.\n\nPara liberação do cadastro, seguem os apontamentos que precisam de ajuste ou complementação:'),
    T('t_fechamento', 'Fechamento padrão', 'fechamento', 'Solicitamos o reenvio dos documentos corrigidos até {{prazo}}, respondendo a este mesmo e-mail.\n\nEnquanto os apontamentos acima não forem sanados, a documentação permanece pendente e a liberação da frente de trabalho fica condicionada à regularização.'),
    T('t_aprovado', 'Documentação aprovada', 'aprovacao', 'Prezados, bom dia.\n\nInformamos que a documentação de SST da empresa {{empresa}} (CNPJ {{cnpj}}), referente à prestação de serviços para {{contratante}}, foi analisada em {{data}} e encontra-se APROVADA, sem apontamentos.\n\nLembramos que qualquer alteração de escopo, função ou frente de trabalho exige nova análise documental.'),
    T('t_assinatura', 'Assinatura GT3', 'assinatura', 'Atenciosamente,\n\n{{responsavel}}\nGT3 Consultoria — Gestão de Terceiros\nCaxias do Sul/RS'),
    T('t_pgr_val', 'PGR — validade vencida', 'apontamento', 'O PGR apresentado está com data de elaboração/revisão vencida. Conforme a NR-01, o inventário de riscos e o plano de ação devem ser revisados no prazo máximo de 2 anos (ou 3 anos, quando adotado sistema de gestão de SST certificado), e sempre que houver alteração nos riscos. Favor encaminhar o documento revisado e vigente.'),
    T('t_pgr_rt', 'PGR — responsável técnico', 'apontamento', 'O documento não apresenta identificação e assinatura legível do responsável técnico habilitado (nome, formação e registro no conselho de classe). Favor reenviar o PGR assinado pelo profissional legalmente habilitado.'),
    T('t_pgr_dados', 'Dados cadastrais divergentes', 'apontamento', 'Os dados cadastrais do documento (razão social, CNPJ e/ou endereço) divergem do cartão CNPJ da empresa. Favor corrigir a identificação no documento para que corresponda exatamente ao cadastro da prestadora.'),
    T('t_pgr_inv', 'Inventário de riscos incompleto', 'apontamento', 'O inventário de riscos não contempla todas as funções que serão utilizadas na frente de trabalho indicada. Favor complementar o inventário com as funções: (informar funções) — descrevendo perigos, fontes geradoras, medidas de controle existentes e nível de risco.'),
    T('t_pgr_psico', 'Riscos psicossociais não contemplados', 'apontamento', 'O inventário de riscos não contempla os fatores de risco psicossociais relacionados ao trabalho. Conforme a NR-01, o gerenciamento de riscos ocupacionais deve incluir a identificação e avaliação desses fatores, com as respectivas medidas de prevenção no plano de ação. Favor complementar o PGR.'),
    T('t_pgr_plano', 'Plano de ação sem prazos/responsáveis', 'apontamento', 'O plano de ação apresentado não contém medidas de prevenção com prazos definidos, responsáveis pela execução e forma de acompanhamento da eficácia. Favor complementar conforme item 1.5.5 da NR-01.'),
    T('t_pgr_quant', 'Avaliações quantitativas ausentes', 'apontamento', 'Não foram apresentadas as avaliações quantitativas dos agentes ambientais aplicáveis às atividades (ex.: ruído, calor, agentes químicos), nem a justificativa técnica para sua dispensa. Favor encaminhar os laudos/medições ou a justificativa do responsável técnico.'),
    T('t_pgr_epi', 'EPI/EPC sem especificação', 'apontamento', 'Os EPIs e EPCs não estão especificados por função, com indicação do Certificado de Aprovação (CA). Favor complementar o documento e anexar as fichas de entrega de EPI dos colaboradores indicados para a frente de trabalho.'),
    T('t_pcm_val', 'PCMSO — validade vencida', 'apontamento', 'O PCMSO apresentado está fora da vigência. Favor encaminhar o documento vigente, com data de elaboração e período de validade legíveis.'),
    T('t_pcm_med', 'PCMSO — médico coordenador', 'apontamento', 'O PCMSO não apresenta identificação e assinatura do médico coordenador, com CRM. Conforme a NR-07, o programa deve estar sob responsabilidade de médico do trabalho. Favor reenviar assinado.'),
    T('t_pcm_vinc', 'PCMSO desvinculado do PGR', 'apontamento', 'Os riscos descritos no PCMSO não correspondem aos riscos identificados no inventário do PGR. Conforme a NR-07, o PCMSO deve ser elaborado a partir do inventário de riscos do PGR. Favor compatibilizar os documentos.'),
    T('t_pcm_exames', 'Exames incompatíveis com os riscos', 'apontamento', 'Os exames complementares previstos não são compatíveis com os riscos ocupacionais das funções indicadas (ex.: audiometria para exposição a ruído, espirometria para agentes químicos, exames específicos para trabalho em altura). Favor revisar o quadro de exames por função.'),
    T('t_pcm_rel', 'Relatório analítico anual', 'apontamento', 'Não foi apresentado o relatório analítico anual do PCMSO referente ao último período. Favor encaminhar o relatório assinado pelo médico coordenador.'),
    T('t_lt_ass', 'LTCAT sem assinatura habilitada', 'apontamento', 'O LTCAT não apresenta assinatura de profissional habilitado (engenheiro de segurança do trabalho ou médico do trabalho) com o respectivo registro. Favor reenviar o laudo devidamente assinado.'),
    T('t_lt_ag', 'LTCAT — agentes nocivos', 'apontamento', 'O LTCAT não apresenta a caracterização dos agentes nocivos por função, com as respectivas intensidades/concentrações e conclusão quanto ao enquadramento para aposentadoria especial. Favor complementar.'),
    T('t_ger_frente', 'Aditivo de frente de trabalho', 'apontamento', 'Não foi recebido o Aditivo de Indicação de Frente de Trabalho preenchido e assinado pela empresa, com a identificação da unidade contratante e dos riscos da atividade. Favor preencher e encaminhar junto com a documentação corrigida.'),
    T('t_mpo_psico', 'Psicossociais — padrão Marcopolo', 'apontamento', 'Os fatores de risco psicossociais devem ser apresentados conforme orientação do SESMT da contratante: identificação dos fatores por função, metodologia de avaliação utilizada, classificação do nível de risco e plano de ação com medidas, prazos e responsáveis. O documento apresentado não atende a esse detalhamento. Favor complementar o PGR.'),
    T('t_mpo_495', 'Inventário no modelo MOD 495/11', 'apontamento', 'O inventário de riscos deve seguir o modelo MOD 495/11 exigido pela contratante, contemplando as categorias de risco por função e a classificação conforme a matriz adotada. Favor adequar e reenviar.'),
    T('t_mpo_trein', 'Treinamentos obrigatórios', 'apontamento', 'Não foram apresentados os certificados de treinamento exigidos para as atividades a serem executadas na unidade (ex.: NR-06, NR-11, NR-35, NR-33, integração), com carga horária, data e assinatura do instrutor responsável. Favor encaminhar os comprovantes dos colaboradores indicados.'),
    T('t_vol_croqui', 'Escopo e local de execução', 'apontamento', 'A documentação não deixa claro o local de execução dos serviços e o escopo das atividades dentro da unidade. Favor descrever no PGR as atividades efetivamente executadas na contratante e a área de atuação.'),
    T('t_validade_anual', 'Validade — Anual', 'validade', 'Identificado que {{documentosValidade}} {{verbo}} como {{adjetivo}}. A sugestão é rever com o elaborador, pois poderia ser bienal, conforme a Norma permite.'),
    T('t_validade_personalizada', 'Validade — Personalizada (até 23 meses)', 'validade', 'Identificado que {{documentosValidade}} {{verbo}} com validade personalizada de {{meses}} meses. A sugestão é rever com o elaborador, pois poderia ser bienal, conforme a Norma permite.'),
  ]

  const I = (id: string, titulo: string, documento: DocKey, descricao: string, escopo: Escopo, textoId: string, critico: boolean, textoReprovacaoId = ''): ChecklistItem => ({
    id, titulo, documento, descricao, escopo, textoId, critico, textoReprovacaoId, statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '',
    condicaoItemId: '', condicaoValor: '', tipo: 'status', multiplaEscolha: false, opcoes: [], variavel: '', formatoLista: 'ul',
  })
  const itens: ChecklistItem[] = [
    I('i_pgr_val', 'PGR dentro da validade', 'PGR', 'Revisão em até 2 anos (ou 3 com sistema de gestão certificado).', 'base', 't_pgr_val', true, 'r_pgr_validade'),
    I('i_pgr_rt', 'Assinatura do responsável técnico', 'PGR', 'Nome, formação e registro no conselho de classe.', 'base', 't_pgr_rt', true),
    I('i_pgr_dados', 'Dados cadastrais conforme cartão CNPJ', 'PGR', 'Razão social, CNPJ e endereço conferem.', 'base', 't_pgr_dados', false),
    I('i_pgr_inv', 'Inventário contempla todas as funções', 'PGR', 'Funções da frente de trabalho descritas com perigos e controles.', 'base', 't_pgr_inv', true),
    I('i_pgr_psico', 'Fatores de risco psicossociais (NR-01)', 'PGR', 'Identificação e medidas de prevenção no plano de ação.', 'base', 't_pgr_psico', false),
    I('i_pgr_plano', 'Plano de ação com prazos e responsáveis', 'PGR', 'Medidas, cronograma, responsáveis e verificação de eficácia.', 'base', 't_pgr_plano', false),
    I('i_pgr_quant', 'Avaliações quantitativas quando aplicável', 'PGR', 'Ruído, calor, agentes químicos — ou justificativa técnica.', 'base', 't_pgr_quant', false),
    I('i_pgr_epi', 'EPI/EPC especificados por função com CA', 'PGR', 'Inclui fichas de entrega dos colaboradores indicados.', 'base', 't_pgr_epi', false),
    I('i_pcm_val', 'PCMSO dentro da validade', 'PCMSO', 'Vigência legível e atual.', 'base', 't_pcm_val', true, 'r_pcm_validade'),
    I('i_pcm_med', 'Assinatura do médico coordenador (CRM)', 'PCMSO', 'Responsabilidade técnica conforme NR-07.', 'base', 't_pcm_med', true),
    I('i_pcm_vinc', 'PCMSO vinculado ao PGR', 'PCMSO', 'Riscos coincidentes entre os documentos.', 'base', 't_pcm_vinc', true),
    I('i_pcm_exames', 'Exames compatíveis com os riscos', 'PCMSO', 'Quadro de exames por função e periodicidade.', 'base', 't_pcm_exames', false),
    I('i_pcm_rel', 'Relatório analítico anual', 'PCMSO', 'Assinado pelo médico coordenador.', 'base', 't_pcm_rel', false),
    I('i_lt_ass', 'LTCAT assinado por profissional habilitado', 'LTCAT', 'Eng. de segurança ou médico do trabalho com registro.', 'base', 't_lt_ass', false),
    I('i_lt_ag', 'Agentes nocivos e enquadramento', 'LTCAT', 'Intensidades, concentrações e conclusão técnica.', 'base', 't_lt_ag', false),
    I('i_ger_frente', 'Aditivo de indicação de frente de trabalho', 'GERAL', 'Preenchido e assinado pela prestadora.', 'base', 't_ger_frente', false),
    I('e_mpo_psico', 'Psicossociais no padrão do SESMT da contratante', 'PGR', 'Metodologia, classificação e plano de ação específicos.', 'especifico', 't_mpo_psico', true),
    I('e_mpo_495', 'Inventário no modelo MOD 495/11', 'PGR', 'Categorias de risco conforme matriz da contratante.', 'especifico', 't_mpo_495', false),
    I('e_mpo_trein', 'Certificados de treinamento da atividade', 'GERAL', 'NR-06, NR-11, NR-35, NR-33 e integração.', 'especifico', 't_mpo_trein', false),
    I('e_vol_escopo', 'Escopo e local de execução descritos', 'GERAL', 'Atividades e área de atuação dentro da unidade.', 'especifico', 't_vol_croqui', false),
  ]

  const R = (id: string, titulo: string, documento: DocKey, escopo: Escopo, corpo: string): TextoReprovacao => ({ id, titulo, documento, escopo, corpo })
  const textosReprovacao: TextoReprovacao[] = [
    R('r_pgr_cnpj', 'Outro CNPJ', 'PGR', 'base', 'Favor rever: doc enviado refere-se a outro CNPJ - difere do cadastrado no Portal'),
    R('r_pgr_pagina', 'Página específica', 'PGR', 'base', 'Favor coletar assinatura do responsável da empresa (XX) na página XX, onde é solicitado, ou na capa. Pode ser assinado digitalmente. Anexar ao portal o PGR completo + a página assinada, unidos, em um único arquivo.\n\nCaso tenha dúvidas em como unir ou separar arquivos, sugerimos o uso do https://www.ilovepdf.com/pt'),
    R('r_pgr_capa', 'Capa', 'PGR', 'base', 'Favor coletar assinatura do responsável da empresa (XX)  na capa ou em local de preferência.  Pode ser assinado digitalmente. Anexar ao portal o PGR completo + a página assinada, unidos, em um único arquivo. \nCaso tenha dúvidas em como unir ou separar arquivos, sugerimos o uso do https://www.ilovepdf.com/pt'),
    R('r_pgr_frente', 'Frente de serviço', 'PGR', 'base', "Favor rever: não Identificado frente de serviço Marcopolo Ana Rech / São Cristóvão / Volare, conforme solicitado por e-mail no (s) dia (s) 21/03/24, 05/08/24  e 13/09/2024 a: 'XXXXX@XXXXX"),
    R('r_pgr_modelo_aditivo', 'Modelo aditivo', 'PGR', 'especifico', 'Caso queiras, podes utilizar o modelo de frente de trabalho fornecido pela {{contratante}}. Conseguirás encontrar na pasta de Contratantes > Download documentos > {{contratante}}.\nUnifique o mesmo com seu PGR e envie à GT3 em um único arquivo, em PDF.'),
    R('r_pgr_divporta', 'Diverge Portal', 'PGR', 'base', 'Favor rever: a (s) função (ões) XXXXXX não estão contempladas no PGR, conforme cadastro de colaborador no Portal. Necessário indicar função no PGR para que seja possível aprovar o mesmo'),
    R('r_pgr_divpcmso', 'Diverge PCMSO', 'PGR', 'base', 'Favor rever: a (s) função (ões) XXXXXX diferem em relação ao PCMSO. Funções devem estar consistentes entre ambos documentos'),
    R('r_pgr_plano', 'Plano de ação', 'PGR', 'base', 'Favor rever: não identificado plano de ação. Necessário enviar junto com o PGR (no mesmo arquivo).\nCaso tenha dúvidas em como unir ou separar arquivos, sugerimos o uso do https://www.ilovepdf.com/pt'),
    R('r_pgr_validade', 'Validade', 'PGR', 'base', 'Favor rever: doc anexado está vencido. Necessário anexar PGR vigente, atualizado e assinado pelo representante da sua empresa'),
    R('r_pcm_cnpj', 'Outro CNPJ', 'PCMSO', 'base', 'Favor rever: doc enviado refere-se a outro CNPJ - difere do cadastrado no Portal'),
    R('r_pcm_pagina', 'Página específica', 'PCMSO', 'base', 'Favor coletar assinatura do responsável da empresa (XX) na página XX, onde é solicitado, ou na capa. Pode ser assinado digitalmente. Anexar ao portal o PCMSO completo + a página assinada, unidos, em um único arquivo.\n\nCaso tenha dúvidas em como unir ou separar arquivos, sugerimos o uso do https://www.ilovepdf.com/pt'),
    R('r_pcm_capa', 'Capa', 'PCMSO', 'base', 'Favor coletar assinatura do responsável da empresa (XX)  na capa ou em local de preferência.  Pode ser assinado digitalmente. Anexar ao portal o PCMSO completo + a página assinada, unidos, em um único arquivo. \nCaso tenha dúvidas em como unir ou separar arquivos, sugerimos o uso do https://www.ilovepdf.com/pt'),
    R('r_pcm_60dias', 'Aprovado p/ 60 dias', 'PCMSO', 'base', 'Aprovado com restrição por 60 dias para revisão após a adequação do PGR com a indicação da frente de serviços Marcopolo Ana Rech / Marcopolo São Cristóvão / Volare, conforme NR 01 e e-mail orientativo encaminhado em XX/XX/XX, para xxxx@\nApós adequação, necessário anexar o PCMSO assinado pelo representante da empresa também'),
    R('r_pcm_divporta', 'Diverge Portal', 'PCMSO', 'base', 'Favor rever: a (s) função (ões) XXXXXX não estão contempladas no PCMSO, conforme cadastro de colaborador no Portal. Necessário indicar função no PCMSO para que seja possível aprovar o mesmo. Ou atualizar a função do colaborador no portal'),
    R('r_pcm_divpgr', 'Diverge PGR', 'PCMSO', 'base', 'Favor rever: a (s) função (ões) XXXXXX diferem em relação ao PGR. Funções devem estar consistentes entre ambos documentos'),
    R('r_pcm_vigencia', 'Vigência Cf PGR', 'PCMSO', 'base', 'Favor rever: PCMSO é anterior ao PGR. Necessário anexar doc com vigência igual ou mais recente em relação ao PGR, uma vez que o PCMSO é um doc embasado no PGR, com elaboração posterior ao PGR'),
    R('r_pcm_validade', 'Validade', 'PCMSO', 'base', 'Favor rever: doc anexado está vencido. Necessário anexar PCMSO vigente, atualizado e assinado pelo representante da sua empresa'),
    R('r_lt_cnpj', 'Outro CNPJ', 'LTCAT', 'base', 'Favor rever: doc enviado refere-se a outro CNPJ - difere do cadastrado no Portal'),
    R('r_lt_divporta', 'Diverge Portal', 'LTCAT', 'base', 'Favor rever: a (s) função (ões) XXXXXX não estão contempladas no LTCAT, conforme cadastro de colaborador no Portal. Necessário indicar função no LTCAT para que seja possível aprovar o mesmo'),
    R('r_lt_divpgr', 'Diverge PGR', 'LTCAT', 'base', 'Favor rever: a (s) função (ões) XXXXXX diferem em relação ao PGR. Funções devem estar consistentes entre ambos documentos'),
    R('r_lt_validade', 'Validade', 'LTCAT', 'base', 'Favor rever: doc anexado está vencido. Necessário anexar LTCAT vigente e atualizado conforme PGR de referência atual'),
    R('r_lt_anual', 'Anual', 'LTCAT', 'base', 'Periodicidade Anual. Poderia ser Bienal conforme Art 278 na IN 128 – INSS, em referência ao PGR (NR 01)'),
    R('r_pgr_esp_anual', 'Anual', 'PGR', 'especifico', 'Periodicidade anual, poderia ser bienal conforme orienta a NR01, a critério do seu elaborador'),
    R('r_pgr_esp_60frente', 'Aprovado p/ 60 dias - Frente', 'PGR', 'especifico', 'Aprovado com restrição por 60 dias para revisão e adequação do PGR com a indicação da frente de serviços Marcopolo Ana Rech / Marcopolo São Cristóvão / Volare, conforme NR 01 e e-mail orientativo encaminhado em XX/XX/XX, para xxxx@'),
    R('r_pgr_esp_60frenteassin', 'Aprovado p/ 60 dias frente + assinatura', 'PGR', 'especifico', 'Aprovado com restrição por 60 dias para revisão após a adequação do PGR com a indicação da frente de serviços Marcopolo Ana Rech / Marcopolo São Cristóvão / Volare, conforme NR 01 e e-mail orientativo encaminhado em XX/XX/XX, para xxxx@\n\nBem como, anexar assinado pela própria empresa. A assinatura pode ser em local específico designado no PGR ou na capa'),
    R('r_pgr_esp_planoalianca', 'Plano de ação Aliança', 'PGR', 'especifico', 'Considerado medidas de controle do inventário de riscos como plano de ação'),
    R('r_pcm_esp_anual', 'Anual', 'PCMSO', 'especifico', 'Periodicidade Anual. poderia ser Bienal conforme o PGR (NR 01), a critério do seu elaborador'),
    R('r_pcm_esp_ppra', 'Embasado no PPRA', 'PCMSO', 'especifico', 'Favor rever: doc enviado está embasado no PPRA (extinto em janeiro/22). Necessário que o embasamento esteja relacionada ao PGR vigente'),
  ]

  const base: ItemLink[] = itens.filter(i => i.escopo === 'base').map(i => ({ itemId: i.id, textoId: null }))
  const C = (id: string, nome: string, unidade: string, extras: string[]): Contratante => ({
    id, nome, unidade, email: '',
    aberturaId: 't_abertura', fechamentoId: 't_fechamento', assinaturaId: 't_assinatura', aprovadoId: 't_aprovado', obs: '',
    itens: [...base.map(x => ({ ...x })), ...extras.map(e => ({ itemId: e, textoId: null }))],
  })
  const contratantes: Contratante[] = [
    C('c_mpo_ar', 'Marcopolo', 'Ana Rech', ['e_mpo_psico', 'e_mpo_495', 'e_mpo_trein']),
    C('c_mpo_sc', 'Marcopolo', 'São Cristóvão', ['e_mpo_psico', 'e_mpo_495', 'e_mpo_trein']),
    C('c_volare', 'Volare', 'Caxias do Sul', ['e_mpo_psico', 'e_mpo_trein', 'e_vol_escopo']),
  ]
  contratantes[2].obs = 'Unidade exige descrição do local de execução no PGR.'

  return {
    contratantes,
    itens: itens.map(i => ({ ...i, opcoes: i.opcoes.map(o => ({ ...o, corpo: textoParaHtml(o.corpo) })) })),
    textos: textos.map(t => ({ ...t, corpo: textoParaHtml(t.corpo) })),
    textosReprovacao: textosReprovacao.map(r => ({ ...r, corpo: textoParaHtml(r.corpo) })),
    config: {
      responsavel: 'Rodrigo Balem',
      assunto: 'GT3 · Análise de documentação SST — {{empresa}} — {{contratante}}',
      aberturaId: 't_abertura', fechamentoId: 't_fechamento', assinaturaId: 't_assinatura', aprovadoId: 't_aprovado',
      validadeAnualId: 't_validade_anual', validadePersonalizadaId: 't_validade_personalizada', validadeBienalId: '',
      prazoDias: 7,
      camposObrigatorios: [],
      ordemBlocos: [...ORDEM_BLOCOS_PADRAO],
      textosHtmlMigrados: true,
      modeloAditivoMigrado: true,
      cadastroPendenciaMigrado: true,
      segmentos: [...SETORES_ATUACAO],
    },
  }
}

/** Preenche catálogos salvos antes da existência de "Textos de reprovação" (upgrade in-place). */
function upgradeCatalog(raw: Catalog): { catalog: Catalog; changed: boolean } {
  const idsAprovado = new Set([raw.config?.aprovadoId, ...raw.contratantes.map(c => c.aprovadoId)].filter(Boolean))
  const precisaUpgrade = !Array.isArray(raw.textosReprovacao)
    || raw.itens.some(i => typeof i.textoReprovacaoId !== 'string' || typeof i.textoAprovadoId !== 'string' || !Array.isArray(i.statusOptions) || typeof i.condicaoItemId !== 'string'
      || typeof i.tipo !== 'string' || !Array.isArray(i.opcoes) || i.opcoes.some(o => typeof o.pedirTexto !== 'boolean' || typeof o.variavelDetalhe !== 'string' || typeof o.padrao !== 'boolean'))
    || raw.textos.some(t => idsAprovado.has(t.id) && t.categoria !== 'aprovacao')
    || typeof raw.config.validadeAnualId !== 'string' || typeof raw.config.validadePersonalizadaId !== 'string' || typeof raw.config.validadeBienalId !== 'string'
    || !raw.config.aprovadoId || !raw.textos.some(t => t.id === raw.config.aprovadoId)
    || !Array.isArray(raw.config.camposObrigatorios)
    || !Array.isArray(raw.config.ordemBlocos)
    || !Array.isArray(raw.config.segmentos)
    || (raw.textosReprovacao ?? []).some(t => /^favor rever:?\s*/i.test(t.corpo))
    || !raw.config.textosHtmlMigrados
    || !raw.itens.some(i => i.id === 'i_reg_pgr')
    || raw.itens.some(i => (i.opcoes ?? []).some(o => ['op_2sg6d08', 'op_uuofk76', 'op_6rqa6iy'].includes(o.id) && !o.corpo?.trim()))
    || !raw.itens.some(i => i.id === 'i_ger_cadastro')
    || raw.itens.some(i => typeof i.formatoLista !== 'string')
    || !raw.config.modeloAditivoMigrado
    || !raw.config.cadastroPendenciaMigrado
    || !raw.config.nr34Migrado
    || !raw.config.localAssinaturaMigrado
  if (!precisaUpgrade) return { catalog: raw, changed: false }
  const seed = seedCatalog()
  // Migração única de corpo em texto puro (\n) para HTML — feita antes de qualquer outro ajuste
  // abaixo para que os demais passos (ex.: remoção de "Favor rever:") operem sempre em texto puro.
  const jaMigrado = !!raw.config.textosHtmlMigrados
  let textos = raw.textos.map(t => {
    let next = t
    if (idsAprovado.has(t.id) && t.categoria !== 'aprovacao') next = { ...next, categoria: 'aprovacao' as const }
    if (!jaMigrado) next = { ...next, corpo: textoParaHtml(next.corpo) }
    return next
  })
  const config = { ...raw.config }
  config.textosHtmlMigrados = true
  if (typeof config.validadeAnualId !== 'string') {
    const seedTexto = seed.textos.find(t => t.id === 't_validade_anual')!
    if (!textos.some(t => t.id === seedTexto.id)) textos = [...textos, seedTexto]
    config.validadeAnualId = seedTexto.id
  }
  if (typeof config.validadePersonalizadaId !== 'string') {
    const seedTexto = seed.textos.find(t => t.id === 't_validade_personalizada')!
    if (!textos.some(t => t.id === seedTexto.id)) textos = [...textos, seedTexto]
    config.validadePersonalizadaId = seedTexto.id
  }
  if (typeof config.validadeBienalId !== 'string') {
    config.validadeBienalId = ''
  }
  // Reconstrói o texto de aprovação padrão se o id configurado não existir mais em `textos`
  // (ex.: apagado sem querer) — sem ele, todo parecer 100% aprovado sai com abertura vazia.
  if (!config.aprovadoId || !textos.some(t => t.id === config.aprovadoId)) {
    const seedTexto = seed.textos.find(t => t.id === 't_aprovado')!
    if (!textos.some(t => t.id === seedTexto.id)) textos = [...textos, seedTexto]
    config.aprovadoId = seedTexto.id
  }
  if (!Array.isArray(config.camposObrigatorios)) config.camposObrigatorios = []
  if (!Array.isArray(config.ordemBlocos)) config.ordemBlocos = [...ORDEM_BLOCOS_PADRAO]
  if (!Array.isArray(config.segmentos)) config.segmentos = [...SETORES_ATUACAO]
  const defaultLink: Record<string, string> = { i_pgr_val: 'r_pgr_validade', i_pcm_val: 'r_pcm_validade' }
  const itens = raw.itens.map(i => {
    const legado = i as ChecklistItem & { condicaoStatus?: string }
    return {
      ...i,
      textoReprovacaoId: typeof i.textoReprovacaoId === 'string' ? i.textoReprovacaoId : (defaultLink[i.id] || ''),
      statusOptions: Array.isArray(i.statusOptions) && i.statusOptions.length ? i.statusOptions : [...DEFAULT_STATUS_OPTIONS],
      textoRestricaoId: typeof i.textoRestricaoId === 'string' ? i.textoRestricaoId : '',
      textoAprovadoId: typeof i.textoAprovadoId === 'string' ? i.textoAprovadoId : '',
      condicaoItemId: typeof i.condicaoItemId === 'string' ? i.condicaoItemId : '',
      condicaoValor: typeof i.condicaoValor === 'string' ? i.condicaoValor : (typeof legado.condicaoStatus === 'string' ? legado.condicaoStatus : ''),
      tipo: i.tipo === 'opcoes' ? 'opcoes' as const : 'status' as const,
      multiplaEscolha: !!i.multiplaEscolha,
      opcoes: (Array.isArray(i.opcoes) ? i.opcoes : []).map(o => ({
        ...o, pedirTexto: !!o.pedirTexto, placeholder: typeof o.placeholder === 'string' ? o.placeholder : '',
        variavelDetalhe: typeof o.variavelDetalhe === 'string' ? o.variavelDetalhe : '',
        padrao: !!o.padrao,
        corpo: jaMigrado ? o.corpo : textoParaHtml(o.corpo),
      })),
      variavel: typeof i.variavel === 'string' ? i.variavel : '',
      formatoLista: i.formatoLista === 'linha' ? 'linha' as const : 'ul' as const,
    }
  })
  // Remove o prefixo "Favor rever:" de cada texto individual — `buildReprovacao` já antepõe
  // "Favor rever o(s) seguinte(s) item(ns):" automaticamente, então o texto por item não precisa repetir.
  const textosReprovacaoBase = Array.isArray(raw.textosReprovacao) && raw.textosReprovacao.length ? raw.textosReprovacao : seed.textosReprovacao
  const textosReprovacao = textosReprovacaoBase.map(t => {
    const semPrefixo = t.corpo.replace(/^favor rever:?\s*/i, '')
    return { ...t, corpo: jaMigrado ? semPrefixo : textoParaHtml(semPrefixo) }
  })
  // Opções de NR-11 em "Treinamentos" cadastradas só com rótulo, sem texto — por isso não
  // apareciam no parecer quando marcadas (a variável {{treinamentos}} pula opção sem corpo).
  const NR11_TEXTOS: Record<string, string> = {
    op_2sg6d08: 'NR-11 (Transporte, Movimentação, Armazenagem e Manuseio de Materiais) — Operador de Empilhadeira',
    op_uuofk76: 'NR-11 (Transporte, Movimentação, Armazenagem e Manuseio de Materiais) — Operador de Ponte Rolante',
    op_6rqa6iy: 'NR-11 (Transporte, Movimentação, Armazenagem e Manuseio de Materiais) — Operador de Guincho',
  }
  const itensComNr11 = itens.map(i => (
    i.opcoes.some(o => NR11_TEXTOS[o.id] && !o.corpo.trim())
      ? { ...i, opcoes: i.opcoes.map(o => (NR11_TEXTOS[o.id] && !o.corpo.trim() ? { ...o, corpo: NR11_TEXTOS[o.id] } : o)) }
      : i
  ))
  // "Registro do elaborador" (CREA/CRM/MTE) — cria o item e a escolha de tipo por documento
  // (PGR/PCMSO/LTCAT) e religa os "ART" e "Comprov. Especializ. Med do Trabalho" já existentes
  // como derivadas: CREA libera o ART daquele documento, CRM libera o Comprov., MTE não libera nada.
  // Migração única — depois disso os itens ficam editáveis normalmente em Itens de checklist.
  let itensFinal = itensComNr11
  let contratantesFinal = raw.contratantes
  if (!itensComNr11.some(i => i.id === 'i_reg_pgr')) {
    const regs: { doc: DocKey; regId: string; opcoesId: string; creaOp: string; crmOp: string; mteOp: string; artId?: string; comprovIds: string[] }[] = [
      { doc: 'PGR', regId: 'i_reg_pgr', opcoesId: 'i_reg_opcoes_pgr', creaOp: 'op_reg_crea_pgr', crmOp: 'op_reg_crm_pgr', mteOp: 'op_reg_mte_pgr', artId: 'i_63m78g2', comprovIds: ['i_a2cfzsv'] },
      { doc: 'PCMSO', regId: 'i_reg_pcm', opcoesId: 'i_reg_opcoes_pcm', creaOp: 'op_reg_crea_pcm', crmOp: 'op_reg_crm_pcm', mteOp: 'op_reg_mte_pcm', comprovIds: ['i_54r3k9j'] },
      { doc: 'LTCAT', regId: 'i_reg_lt', opcoesId: 'i_reg_opcoes_lt', creaOp: 'op_reg_crea_lt', crmOp: 'op_reg_crm_lt', mteOp: 'op_reg_mte_lt', artId: 'i_fyar37f', comprovIds: ['i_bpw8qvt'] },
    ]
    const novos: ChecklistItem[] = []
    regs.forEach(r => {
      novos.push({
        id: r.regId, titulo: 'Registro do elaborador', documento: r.doc,
        descricao: 'Tipo de registro profissional de quem elaborou o documento — define se pede ART (CREA) ou certificado de especialização médica (CRM).',
        escopo: 'especifico', textoId: '', critico: false,
        textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '',
        condicaoItemId: '', condicaoValor: '', tipo: 'status', multiplaEscolha: false, opcoes: [], variavel: '', formatoLista: 'ul',
      })
      novos.push({
        id: r.opcoesId, titulo: 'Tipo de registro do elaborador', documento: r.doc, descricao: '',
        escopo: 'especifico', textoId: '', critico: false,
        textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '',
        condicaoItemId: r.regId, condicaoValor: 'ok', tipo: 'opcoes', multiplaEscolha: false, variavel: 'registrodoelaborador', formatoLista: 'ul',
        opcoes: [
          { id: r.creaOp, label: 'CREA', corpo: 'CREA', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
          { id: r.crmOp, label: 'CRM', corpo: 'CRM', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
          { id: r.mteOp, label: 'MTE', corpo: 'MTE', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
        ],
      })
    })
    itensFinal = [...itensComNr11, ...novos].map(i => {
      const r = regs.find(x => x.artId === i.id || x.comprovIds.includes(i.id))
      if (!r) return i
      return { ...i, condicaoItemId: r.opcoesId, condicaoValor: i.id === r.artId ? r.creaOp : r.crmOp }
    })
    contratantesFinal = raw.contratantes.map(c => {
      const temAlgum = (ids: (string | undefined)[]) => ids.some(id => id && c.itens.some(l => l.itemId === id))
      let extras: ItemLink[] = []
      regs.forEach(r => {
        if (temAlgum([r.artId, ...r.comprovIds])) extras = [...extras, { itemId: r.regId, textoId: null }, { itemId: r.opcoesId, textoId: null }]
      })
      if (!extras.length) return c
      return { ...c, itens: [...c.itens, ...extras.filter(e => !c.itens.some(l => l.itemId === e.itemId))] }
    })
  }
  // "Visão geral do cadastro da empresa" — item informativo dentro de "Geral": quando marcado
  // "não conforme", libera a escolha (múltipla) de qual(is) frente(s) do cadastro da empresa
  // está(ão) pendente(s) — Pessoas / Empresas / Cadastro de Pessoas — e a observação do
  // parecer se adapta sozinha à escolha via {{itemescolhido}} (ver ctxDe). Diferente do
  // "Registro do elaborador", entra automaticamente em TODA contratante (existente e futura),
  // já que não é uma exigência específica de nenhuma delas — por isso `escopo: 'base'`.
  let itensComCadastro = itensFinal
  let contratantesComCadastro = contratantesFinal
  if (!itensComCadastro.some(i => i.id === 'i_ger_cadastro')) {
    const textoObsId = 't_ger_cadastro_pendente'
    if (!textos.some(t => t.id === textoObsId)) {
      textos = [...textos, {
        id: textoObsId, titulo: 'Visão geral do cadastro — pendência', categoria: 'apontamento' as const,
        corpo: textoParaHtml('Analisando o atual contexto geral do cadastro da empresa, foi identificado que há {{pendenciacadastro}}.'),
      }]
    }
    const itemStatus: ChecklistItem = {
      id: 'i_ger_cadastro', titulo: 'Visão geral do cadastro da empresa', documento: 'GERAL',
      descricao: 'Situação do cadastro da própria empresa prestadora (à parte do PGR/PCMSO/LTCAT).',
      escopo: 'base', textoId: textoObsId, critico: false,
      textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '',
      condicaoItemId: '', condicaoValor: '', tipo: 'status', multiplaEscolha: false, opcoes: [], variavel: '', formatoLista: 'ul',
    }
    const itemOpcoes: ChecklistItem = {
      id: 'i_ger_cadastro_opcoes', titulo: 'Frente(s) do cadastro pendente(s)', documento: 'GERAL', descricao: '',
      escopo: 'base', textoId: '', critico: false,
      textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '',
      condicaoItemId: 'i_ger_cadastro', condicaoValor: 'nao', tipo: 'opcoes', multiplaEscolha: true, variavel: 'itemescolhido', formatoLista: 'linha',
      opcoes: [
        { id: 'op_cad_pessoas', label: 'Pessoas', corpo: 'Pessoas', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
        { id: 'op_cad_empresas', label: 'Empresas', corpo: 'Empresas', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
        { id: 'op_cad_pessoascad', label: 'Cadastro de Pessoas', corpo: 'Cadastro de Pessoas', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false },
      ],
    }
    itensComCadastro = [...itensComCadastro, itemStatus, itemOpcoes]
    contratantesComCadastro = contratantesFinal.map(c => {
      const extras: ItemLink[] = [{ itemId: itemStatus.id, textoId: null }, { itemId: itemOpcoes.id, textoId: null }]
      return { ...c, itens: [...c.itens, ...extras.filter(e => !c.itens.some(l => l.itemId === e.itemId))] }
    })
  }
  // "Modelo aditivo" — orientação para usar o modelo de frente de trabalho da contratante (Grupo
  // Marcopolo), impressa logo abaixo da reprovação do item "Aditivo de indicação de frente de
  // trabalho" quando ele é marcado X. Migração única: depois fica editável/removível normalmente.
  let textosReprovacaoFinal = textosReprovacao
  if (!config.modeloAditivoMigrado) {
    config.modeloAditivoMigrado = true
    const modelo = seed.textosReprovacao.find(t => t.id === 'r_pgr_modelo_aditivo')!
    if (!textosReprovacaoFinal.some(t => t.id === modelo.id)) textosReprovacaoFinal = [...textosReprovacaoFinal, modelo]
    itensComCadastro = itensComCadastro.map(i => (
      i.id === 'i_8b8o2wy' && !i.textoReprovacaoComplementoId ? { ...i, textoReprovacaoComplementoId: modelo.id } : i
    ))
  }
  // "Visão geral do cadastro — pendência": "Cadastro de Pessoas" não é documento a enviar, é algo
  // a cadastrar — o texto passa a usar {{pendenciacadastro}} (ver ctxDe), que monta a frase certa
  // para cada escolha. Migração única: só troca o trecho se ele ainda estiver no formato antigo.
  if (!config.cadastroPendenciaMigrado) {
    config.cadastroPendenciaMigrado = true
    textos = textos.map(t => t.id === 't_ger_cadastro_pendente'
      ? { ...t, corpo: t.corpo.replace('documento(s) de {{itemescolhido}} pendente(s) de envio', '{{pendenciacadastro}}') }
      : t)
  }
  // NR 34 na lista de "Treinamentos". Migração única: depois fica editável/removível normalmente.
  if (!config.nr34Migrado) {
    config.nr34Migrado = true
    itensComCadastro = itensComCadastro.map(i => (
      i.id === TREINAMENTOS_ITEM_ID && !i.opcoes.some(o => /^NR\s*-?\s*34\b/i.test(o.label.trim()))
        ? { ...i, opcoes: [...i.opcoes, { ...NR34_OPCAO, pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false }] }
        : i
    ))
  }
  // "Local de assinatura": o texto do item dizia "na {{localdeassinatura}}, onde é solicitado" —
  // com "Capa" virava "na capa, onde é solicitado". Agora cada opção carrega a própria frase:
  // Capa → "capa ou em local de preferência"; Página específica → "página X, onde é solicitado".
  // Migração única: só troca o que ainda estiver no formato antigo.
  if (!config.localAssinaturaMigrado) {
    config.localAssinaturaMigrado = true
    const semOndeSolicitado = (corpo: string) => corpo.replace(/\{\{localdeassinatura\}\},\s*onde é solicitado/g, '{{localdeassinatura}}')
    textos = textos.map(t => ({ ...t, corpo: semOndeSolicitado(t.corpo) }))
    textosReprovacaoFinal = textosReprovacaoFinal.map(t => ({ ...t, corpo: semOndeSolicitado(t.corpo) }))
    itensComCadastro = itensComCadastro.map(i => i.tipo !== 'opcoes' || i.variavel !== 'localdeassinatura' ? i : {
      ...i,
      opcoes: i.opcoes.map(o => {
        if (o.corpo.trim().toLowerCase() === 'capa') return { ...o, label: 'Capa ou local de preferência', corpo: 'capa ou em local de preferência' }
        if (o.corpo.trim() === 'página {{detalhe}}') return { ...o, corpo: 'página {{detalhe}}, onde é solicitado' }
        return o
      }),
    })
  }
  return { catalog: { ...raw, itens: itensComCadastro, contratantes: contratantesComCadastro, textos, textosReprovacao: textosReprovacaoFinal, config }, changed: true }
}

// ─── Small UI atoms ─────────────────────────────────────────────────────────────

function Tag({ children, tone = 'default' }: { children: React.ReactNode; tone?: 'default' | 'acc' | 'ok' | 'no' | 'na' | 'laranja' | 'dourado' }) {
  const map: Record<string, { bg: string; fg: string }> = {
    default: { bg: PS, fg: P }, acc: { bg: ASO, fg: '#8A6A22' },
    ok: { bg: OKS, fg: OK }, no: { bg: NOS, fg: NO }, na: { bg: NAS, fg: '#54617A' },
    laranja: { bg: LARANJAS, fg: LARANJA }, dourado: { bg: DOURADOS, fg: DOURADO },
  }
  const c = map[tone]
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 99, fontSize: 11, fontWeight: 600, background: c.bg, color: c.fg }}>
      {children}
    </span>
  )
}

/** Marca discreta de resposta preenchida pelo "Colar retorno do Claude" — páginas no rótulo,
 *  evidência ao passar o mouse. */
function TagClaude({ r }: { r?: Resposta }) {
  if (!r?.claude) return null
  const pags = r.claude.paginas
  return (
    <span title={r.claude.evidencia || 'Preenchido pelo Claude'} style={{ display: 'inline-block', padding: '1px 7px', borderRadius: 99, fontSize: 10.5, fontWeight: 500, background: '#F1F3F8', color: MU, border: `1px dashed ${LINE}` }}>
      🤖 Claude{pags.length ? ` · p. ${pags.slice(0, 6).join(', ')}${pags.length > 6 ? '…' : ''}` : ''}
    </span>
  )
}

function Btn({ children, onClick, variant = 'default', small = false, disabled = false, title }: {
  children: React.ReactNode; onClick?: () => void; variant?: 'default' | 'pri' | 'acc' | 'gho' | 'danger'; small?: boolean; disabled?: boolean; title?: string
}) {
  const styles: Record<string, React.CSSProperties> = {
    default: { background: '#fff', border: `1px solid ${LINE}`, color: TX },
    pri: { background: P, border: `1px solid ${P}`, color: '#fff' },
    acc: { background: AC, border: `1px solid ${AC}`, color: '#3A2E14', fontWeight: 600 },
    gho: { background: 'transparent', border: '1px solid transparent', color: MU },
    danger: { background: NO, border: `1px solid ${NO}`, color: '#fff', fontWeight: 600 },
  }
  return (
    <button onClick={onClick} disabled={disabled} title={title} style={{
      ...styles[variant], padding: small ? '5px 10px' : '8px 14px', borderRadius: 8, cursor: disabled ? 'not-allowed' : 'pointer',
      fontSize: small ? 12 : 13, display: 'inline-flex', alignItems: 'center', gap: 7, fontFamily: 'inherit',
      opacity: disabled ? 0.55 : 1, whiteSpace: 'nowrap',
    }}>
      {children}
    </button>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, marginBottom: 5, fontWeight: 600 }}>{label}</label>
      {children}
    </div>
  )
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '9px 11px', border: `1px solid ${LINE}`, borderRadius: 8, background: '#fff',
  outline: 'none', fontFamily: 'inherit', fontSize: 13, color: TX, boxSizing: 'border-box',
}

function Card({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 10, boxShadow: '0 1px 2px rgba(27,36,50,.06), 0 4px 16px rgba(27,36,50,.06)', ...style }}>{children}</div>
}

/** Painel que abre ao clicar numa linha dos relatórios do Banco (por item / psicossociais):
 *  uma coluna por resultado, na mesma ordem das colunas da tabela. Grupo vazio não aparece;
 *  cada empresa numa linha, com a nota (ex.: "NR-01 geral: orientativo") menor, embaixo. */
type EmpresaNota = { empresa: string; nota?: string }
function PainelEmpresas({ grupos }: { grupos: { titulo: string; tone: 'ok' | 'no' | 'acc' | 'default'; empresas: EmpresaNota[] }[] }) {
  const comEmpresas = grupos.filter(g => g.empresas.length)
  return (
    <div style={{ background: '#FAFCFE', borderTop: `1px solid ${LINE}`, padding: '12px 14px' }}>
      {!comEmpresas.length ? <span style={{ color: MU, fontSize: 12.5 }}>Nenhuma empresa nesta linha.</span> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, alignItems: 'start' }}>
          {comEmpresas.map(g => (
            <div key={g.titulo} style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                <Tag tone={g.tone}>{g.empresas.length}</Tag>
                <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: MU, fontWeight: 600 }}>{g.titulo}</span>
              </div>
              <div style={{ maxHeight: 280, overflowY: 'auto', paddingRight: 4 }}>
                {g.empresas.map((e, i) => (
                  <div key={i} style={{ padding: '4px 0', borderBottom: i < g.empresas.length - 1 ? `1px dashed ${LINE}` : 'none', fontSize: 12.5, lineHeight: 1.35 }}>
                    <div style={{ color: TX }}>{e.empresa || '(sem nome)'}</div>
                    {e.nota && <div style={{ color: MU, fontSize: 11 }}>{e.nota}</div>}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function Empty({ title, sub }: { title: string; sub: string }) {
  return (
    <Card style={{ textAlign: 'center', padding: '44px 20px', color: MU }}>
      <b style={{ display: 'block', color: TX, marginBottom: 4, fontSize: 15 }}>{title}</b>{sub}
    </Card>
  )
}

// ─── Rich text ────────────────────────────────────────────────────────────────
// Editor de texto formatado (negrito, grifado, etc.) usado em todo campo de texto do módulo —
// mesmo padrão de app/atas/AtasEditor.tsx (contentEditable + execCommand), com a paleta deste módulo.

const HILITE_COLORS = ['#FEF08A', '#BBF7D0', '#BFDBFE', '#FBCFE8', '#FED7AA', 'transparent']
const FONT_COLORS = [TX, NO, P, OK, LARANJA, DOURADO, '#7C3AED', '#DB2777']

function RichTextEditor({ value, onChange, placeholder, minRows = 3, resizable = false, locked = false, lockedMessage }: {
  value: string
  onChange: (html: string) => void
  placeholder?: string
  minRows?: number
  resizable?: boolean
  /** Trava edição, seleção e cópia (mouse e teclado) — usado no parecer final enquanto
   *  o checklist não estiver 100% marcado, pra ninguém copiar/enviar algo incompleto. */
  locked?: boolean
  lockedMessage?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const focused = useRef(false)
  const [colorPicker, setColorPicker] = useState<null | 'fore' | 'hilite'>(null)

  useEffect(() => {
    if (!ref.current) return
    if (!focused.current && ref.current.innerHTML !== value) ref.current.innerHTML = value
  }, [value])

  const execCmd = (cmd: string, val?: string) => {
    ref.current?.focus()
    try { document.execCommand('styleWithCSS', false, 'true') } catch {}
    document.execCommand(cmd, false, val)
    onChange(ref.current?.innerHTML ?? '')
  }

  const toolbarBtns = [
    { label: 'N', title: 'Negrito', cmd: 'bold', style: { fontWeight: 800 } },
    { label: 'I', title: 'Itálico', cmd: 'italic', style: { fontStyle: 'italic' } },
    { label: 'S', title: 'Sublinhado', cmd: 'underline', style: { textDecoration: 'underline' } },
    { label: 'T', title: 'Tachado', cmd: 'strikeThrough', style: { textDecoration: 'line-through' } },
  ]
  const btnBase: React.CSSProperties = { width: 24, height: 22, border: 'none', borderRadius: 4, background: 'transparent', cursor: 'pointer', fontSize: 12, color: P, display: 'flex', alignItems: 'center', justifyContent: 'center' }

  const bloquear = (e: React.SyntheticEvent) => { e.preventDefault(); e.stopPropagation() }

  return (
    <div style={{ border: `1px solid ${locked ? NO : LINE}`, borderRadius: 8, overflow: 'hidden', background: '#fff' }}>
      {locked ? (
        <div style={{ padding: '7px 11px', background: NOS, color: NO, fontSize: 12, fontWeight: 600, borderBottom: `1px solid ${LINE}` }}>
          🔒 {lockedMessage || 'Campo bloqueado até o checklist estar 100% marcado'}
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2, padding: '3px 6px', borderBottom: `1px solid ${LINE}`, background: PS, position: 'relative' }}>
          {toolbarBtns.map(btn => (
            <button key={btn.cmd} title={btn.title} onMouseDown={e => { e.preventDefault(); execCmd(btn.cmd) }} style={{ ...btnBase, ...btn.style }}>{btn.label}</button>
          ))}
          <div style={{ width: 1, height: 14, background: LINE, margin: '0 3px' }} />
          <button title="Lista" onMouseDown={e => { e.preventDefault(); execCmd('insertUnorderedList') }} style={btnBase}>≡</button>
          <div style={{ width: 1, height: 14, background: LINE, margin: '0 3px' }} />
          <button title="Cor da letra" onMouseDown={e => { e.preventDefault(); setColorPicker(p => p === 'fore' ? null : 'fore') }} style={{ ...btnBase, flexDirection: 'column', gap: 0, lineHeight: 1 }}>
            <span style={{ fontWeight: 700 }}>A</span>
            <span style={{ width: 14, height: 3, background: NO, borderRadius: 1 }} />
          </button>
          <button title="Grifar (realce)" onMouseDown={e => { e.preventDefault(); setColorPicker(p => p === 'hilite' ? null : 'hilite') }} style={{ ...btnBase, background: '#FEF08A55' }}>🖍</button>
          {colorPicker && (
            <div style={{ position: 'absolute', top: 28, left: colorPicker === 'fore' ? 96 : 124, zIndex: 30, background: '#fff', border: `1px solid ${LINE}`, borderRadius: 8, padding: 8, display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5, boxShadow: '0 4px 16px rgba(0,0,0,0.12)', width: 132 }}>
              {(colorPicker === 'fore' ? FONT_COLORS : HILITE_COLORS).map(c => (
                <button
                  key={c}
                  onMouseDown={e => {
                    e.preventDefault()
                    if (colorPicker === 'fore') execCmd('foreColor', c)
                    else execCmd('hiliteColor', c === 'transparent' ? '#ffffff00' : c)
                    setColorPicker(null)
                  }}
                  title={c === 'transparent' ? 'Remover realce' : c}
                  style={{ width: 24, height: 24, borderRadius: 5, border: '1px solid rgba(0,0,0,0.12)', background: c === 'transparent' ? 'repeating-linear-gradient(45deg,#fff,#fff 4px,#eee 4px,#eee 8px)' : c, cursor: 'pointer' }}
                />
              ))}
            </div>
          )}
        </div>
      )}
      <div
        ref={ref}
        contentEditable={!locked}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onFocus={() => { focused.current = true }}
        onBlur={() => { focused.current = false; setColorPicker(null) }}
        onInput={() => onChange(ref.current?.innerHTML ?? '')}
        onCopy={locked ? bloquear : undefined}
        onCut={locked ? bloquear : undefined}
        onContextMenu={locked ? bloquear : undefined}
        onDragStart={locked ? bloquear : undefined}
        style={{
          minHeight: minRows * 22, maxHeight: resizable ? 500 : undefined, padding: '8px 11px', fontSize: 13, fontFamily: 'inherit', color: TX, outline: 'none',
          lineHeight: 1.6, overflowWrap: 'break-word', resize: resizable ? 'vertical' : 'none', overflow: resizable ? 'auto' : 'visible',
          userSelect: locked ? 'none' : 'text', WebkitUserSelect: locked ? 'none' : 'text',
          background: locked ? '#FAFAFA' : undefined, cursor: locked ? 'not-allowed' : 'text',
        }}
      />
    </div>
  )
}

/** Escapa um valor antes de injetá-lo em corpo HTML (ex.: via aplicaVars) — evita que
 *  &/</> em um nome de empresa, e-mail etc. corrompa a marcação ao redor. */
function escapeHtml(s: string): string {
  return (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Converte um corpo de texto puro (\n como quebra de linha) para HTML equivalente —
 *  migração única de dados antigos para o formato usado pelo RichTextEditor (ver upgradeCatalog). */
function textoParaHtml(corpo: string): string {
  return escapeHtml(corpo).replace(/\n/g, '<br>')
}

/** Junta blocos de HTML já prontos (corpo de textos, observações etc.) com um espaçador visual —
 *  substitui o antigo join('\n\n') de texto puro, que não produz quebra visível em HTML. */
function htmlJoinBlocos(partes: string[]): string {
  return partes.filter(Boolean).join('<div style="height:12px"></div>')
}

/** Une textos de segmento sem repetir o que eles têm em comum (ex.: Transporte + Manutenção
 *  começam com o mesmo "Considerações:" e os mesmos tópicos): o primeiro texto entra inteiro;
 *  dos seguintes, só entram os tópicos (<li>) e trechos fora de lista que ainda não apareceram,
 *  comparando pelo texto (ignora formatação, espaços e maiúsculas). Tópicos novos vão para a
 *  última lista já montada, a menos que venham depois de um trecho novo fora de lista. */
function mesclarHtmlSegmentos(htmls: string[]): string {
  const partes = htmls.filter(h => h.trim())
  if (partes.length <= 1 || typeof document === 'undefined') return htmlJoinBlocos(partes)
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
  const ehLista = (n: Node): n is HTMLUListElement | HTMLOListElement => n.nodeName === 'UL' || n.nodeName === 'OL'
  const out = document.createElement('div')
  out.innerHTML = partes[0]
  const vistos = new Set(Array.from(out.querySelectorAll('li')).map(li => norm(li.textContent || '')))
  partes.slice(1).forEach(html => {
    const tmp = document.createElement('div')
    tmp.innerHTML = html
    let listaDestino: Element | null = null
    let trecho: Node[] = []
    const fecharTrecho = () => {
      const txt = norm(trecho.map(n => n.textContent || '').join(' '))
      if (txt && !norm(out.textContent || '').includes(txt)) {
        out.appendChild(document.createElement('br'))
        trecho.forEach(n => out.appendChild(n))
        listaDestino = null // tópicos que vierem depois pertencem a este trecho novo
      }
      trecho = []
    }
    Array.from(tmp.childNodes).forEach(n => {
      if (!ehLista(n)) { trecho.push(n); return }
      fecharTrecho()
      const novos = Array.from(n.children).filter(li => {
        const t = norm(li.textContent || '')
        if (!t || vistos.has(t)) return false
        vistos.add(t)
        return true
      })
      if (!novos.length) return
      if (!listaDestino) {
        const listas = out.querySelectorAll('ul, ol')
        listaDestino = listas[listas.length - 1] ?? null
        if (!listaDestino || out.lastElementChild !== listaDestino) {
          listaDestino = document.createElement(n.nodeName.toLowerCase())
          out.appendChild(listaDestino)
        }
      }
      novos.forEach(li => listaDestino!.appendChild(li))
    })
    fecharTrecho()
  })
  return out.innerHTML
}

/** Converte HTML (de um corpo formatado) para texto puro — usado nos canais que não
 *  suportam formatação (mailto, CSV/relatórios) e como fallback text/plain ao copiar. */
function htmlToPlainText(html: string): string {
  // innerText num elemento fora da página não gera quebra por <div>/<p> (vira texto corrido:
  // "Favor rever:1 - ...2 - ..."), então as quebras são marcadas antes de tirar as tags.
  const marcado = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
  let texto: string
  if (typeof document === 'undefined') texto = marcado.replace(/<[^>]+>/g, '')
  else {
    const div = document.createElement('div')
    div.innerHTML = marcado
    texto = div.textContent ?? ''
  }
  return texto.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function WorkflowProgramasClient() {
  const { profile } = useUser()
  const [loading, setLoading] = useState(true)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [analises, setAnalises] = useState<AnaliseRow[]>([])
  const [anexos, setAnexos] = useState<Anexo[]>([])
  const [view, setView] = useState<View>('analises')
  const [textosSub, setTextosSub] = useState<TextosSub>('hub')
  const [toast, setToast] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // draft análise
  const [draftId, setDraftId] = useState<string | null>(null)
  const [draft, setDraft] = useState<AnaliseDados | null>(null)
  const [emailEditado, setEmailEditado] = useState(false)
  const [emailOverride, setEmailOverride] = useState('')

  // Modelo "{{data}} {{hora}} - {{observacao}} - {{nome}}" do módulo de Observações, usado
  // nos quadros de reprovação (um por documento).
  const [obsTemplate, setObsTemplate] = useState(TEMPLATE_COPIA_PADRAO)
  const [obsNomes, setObsNomes] = useState<string[]>([])
  const [obsNomeCompleto, setObsNomeCompleto] = useState(false)
  useEffect(() => {
    setObsNomeCompleto(lerNomeCompleto())
    fetch('/api/observacoes/copy-config').then(r => r.ok ? r.json() : null).then(d => { if (d?.template) setObsTemplate(d.template) }).catch(() => {})
    fetch('/api/observacoes/usuarios').then(r => r.ok ? r.json() : []).then((data: { nome: string | null }[]) => {
      setObsNomes((Array.isArray(data) ? data : []).map(u => u.nome).filter((n): n is string => !!n))
    }).catch(() => {})
  }, [])
  const obsAssinatura = useMemo(
    () => obsNomeCompleto ? displayName(profile, '').trim().replace(/\s+/g, ' ') : nomeParaAssinatura(displayName(profile, ''), obsNomes),
    [profile, obsNomes, obsNomeCompleto],
  )

  // banco
  const [bancoAba, setBancoAba] = useState<BancoAba>('empresas')
  const [bancoQ, setBancoQ] = useState('')
  const [bancoContratante, setBancoContratante] = useState('')
  const [bancoStatus, setBancoStatus] = useState('')
  const [bancoIa, setBancoIa] = useState('')
  const [usoIaRegistros, setUsoIaRegistros] = useState<UsoIaRegistro[]>([])
  // O Banco recalcula centenas de análises a cada troca de aba: guarda o resultado por objeto
  // de dados (sempre substituído, nunca alterado no lugar) e zera quando o catálogo muda.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cacheAnalises = useMemo(() => ({ itens: new WeakMap<AnaliseDados, ItemDaAnalise[]>(), situacao: new WeakMap<AnaliseDados, ReturnType<typeof situacaoAnalise>>() }), [catalog])
  const [bancoDe, setBancoDe] = useState('')
  const [bancoAte, setBancoAte] = useState('')
  const [bancoAberto, setBancoAberto] = useState<string | null>(null)
  const [bancoItem, setBancoItem] = useState<string | null>(null)

  // concessões de prazo extra para os psicossociais (aba do Banco)
  const [concessoes, setConcessoes] = useState<ConcessaoPsico[]>([])
  const [modalConcessao, setModalConcessao] = useState<ConcessaoDraft | null>(null)
  /** Avisos das concessões encerradas sozinhas nesta sessão — ficam no topo até fechar. */
  const [avisosEncerradas, setAvisosEncerradas] = useState<{ id: string; texto: string }[]>([])
  const encerrandoRef = useRef(new Set<string>())

  // modals
  const [dupEmpresa, setDupEmpresa] = useState<AnaliseRow | null>(null)
  // Modal de empresa aprovada: documentos cuja análise anterior será mantida na nova.
  const [manterDocs, setManterDocs] = useState<DocKey[]>([])
  const [modalContratante, setModalContratante] = useState<Contratante | null>(null)
  const [modalContratanteNovo, setModalContratanteNovo] = useState(false)
  const [modalItemEdit, setModalItemEdit] = useState<ChecklistItem | null>(null)
  const [modalItemNovo, setModalItemNovo] = useState(false)
  /** Contratantes marcadas no modal do item (em quais checklists ele entra). */
  const [modalItemContrs, setModalItemContrs] = useState<string[]>([])
  /** Modal "Exportar checklists" (tela Itens de checklist). */
  const [exportChk, setExportChk] = useState<{ ids: string[]; formato: 'xlsx' | 'md' } | null>(null)
  const [modalTextoEdit, setModalTextoEdit] = useState<TextoEmail | null>(null)
  const [modalTextoNovo, setModalTextoNovo] = useState(false)
  const [modalReprovacaoEdit, setModalReprovacaoEdit] = useState<TextoReprovacao | null>(null)
  const [modalReprovacaoNovo, setModalReprovacaoNovo] = useState(false)
  const [modalRelatorio, setModalRelatorio] = useState(false)
  const [relatorioItensSel, setRelatorioItensSel] = useState<Set<string>>(new Set())
  const [relatorioCfg, setRelatorioCfg] = useState<RelatorioConfig>(RELATORIO_CFG_PADRAO)

  // "+ Novo segmento" (Textos → Segmento) — cria o setor de atuação e já pergunta se quer
  // manter o mesmo texto padrão de outro segmento já existente, ou escrever um texto próprio.
  const [modalNovoSegmento, setModalNovoSegmento] = useState(false)
  // "+ Novo segmento" aberto de dentro da Nova análise: o segmento criado já fica marcado nela.
  const [novoSegmentoDaAnalise, setNovoSegmentoDaAnalise] = useState(false)
  // "+ Novo treinamento" (Nova análise) — cria a opção em "Treinamentos" e já marca na análise.
  const [modalNovoTreinamento, setModalNovoTreinamento] = useState(false)
  const [novoTreinamentoLabel, setNovoTreinamentoLabel] = useState('')
  const [novoTreinamentoCorpo, setNovoTreinamentoCorpo] = useState('')
  // "✚ Adicionar opção" das Configurações — acrescenta uma opção a qualquer lista (ex.: Treinamentos)
  // sem abrir o formulário inteiro do item e sem marcar nada em análise aberta.
  const [novaOpcaoItemId, setNovaOpcaoItemId] = useState<string | null>(null)
  const [novaOpcaoLabel, setNovaOpcaoLabel] = useState('')
  const [novaOpcaoCorpo, setNovaOpcaoCorpo] = useState('')
  // Incrementado a cada análise nova — VAnalise põe o cursor em "Empresa prestadora".
  const [focoEmpresa, setFocoEmpresa] = useState(0)
  const [novoSegmentoNome, setNovoSegmentoNome] = useState('')
  const [novoSegmentoBaseId, setNovoSegmentoBaseId] = useState('')

  // inspetor de texto (painel lateral aberto a partir de "Itens de checklist")
  const [inspecionar, setInspecionar] = useState<{ item: ChecklistItem; campo: InspectorCampo } | null>(null)
  const [pendingLink, setPendingLink] = useState<{ itemId: string; campo: InspectorCampo } | null>(null)

  function showToast(m: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(m)
    toastTimer.current = setTimeout(() => setToast(''), 2400)
  }

  // ── load ──
  useEffect(() => {
    let alive = true
    async function load() {
      const [cfgRes, listRes, anexosRes, concessoesRes, usoRes] = await Promise.all([
        fetch('/api/workflow-programas/config').then(r => r.json()).catch(() => ({ dados: null })),
        fetch('/api/workflow-programas').then(r => r.json()).catch(() => []),
        fetch('/api/workflow-programas/anexos').then(r => r.json()).catch(() => []),
        fetch('/api/workflow-programas/concessoes').then(r => r.json()).catch(() => []),
        fetch('/api/workflow-programas/uso-ia').then(r => r.json()).catch(() => []),
      ])
      if (!alive) return
      let cat: Catalog | null = cfgRes?.dados ?? null
      let precisaSalvar = false
      if (!cat) {
        cat = seedCatalog()
        precisaSalvar = true
      } else {
        const upgraded = upgradeCatalog(cat)
        cat = upgraded.catalog
        precisaSalvar = upgraded.changed
      }
      if (precisaSalvar) {
        fetch('/api/workflow-programas/config', {
          method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dados: cat }),
        })
          .then(res => { if (!res.ok && alive) showToast('Falha ao salvar atualização automática do catálogo — tente recarregar a página') })
          .catch(() => { if (alive) showToast('Falha ao salvar atualização automática do catálogo — tente recarregar a página') })
      }
      setCatalog(cat)
      const listaAnalises: AnaliseRow[] = Array.isArray(listRes) ? listRes : []
      setAnalises(listaAnalises.map(a => ({ ...a, dados: normalizeAnaliseDados(a.dados) })))
      setAnexos(Array.isArray(anexosRes) ? anexosRes : [])
      setConcessoes(Array.isArray(concessoesRes) ? concessoesRes : [])
      setUsoIaRegistros(Array.isArray(usoRes) ? usoRes : [])
      setLoading(false)
    }
    load()
    return () => { alive = false }
  }, [])

  // Link direto para uma análise (/workflow-programas?analise=<id>), usado pelo Assistente GT3:
  // finalizada → abre no Banco de dados (sem filtros) e rola até ela; em andamento → abre o preenchimento.
  const searchParams = useSearchParams()
  const linkAnalise = searchParams.get('analise')
  const linkAnaliseFeito = useRef<string | null>(null)
  useEffect(() => {
    if (!linkAnalise) { linkAnaliseFeito.current = null; return }
    if (loading || linkAnaliseFeito.current === linkAnalise) return
    const row = analises.find(a => a.id === linkAnalise)
    if (!row) return
    linkAnaliseFeito.current = linkAnalise
    const t = window.setTimeout(() => {
      if (row.finalizada) {
        setView('banco'); setBancoAba('empresas'); setBancoQ(''); setBancoContratante(''); setBancoStatus(''); setBancoIa(''); setBancoDe(''); setBancoAte('')
        setBancoAberto(row.id)
        window.setTimeout(() => document.querySelector(`[data-analise="${CSS.escape(row.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120)
      } else {
        setDraftId(row.id); setDraft(JSON.parse(JSON.stringify(row.dados))); setEmailEditado(false); setView('nova')
      }
      // limpa o ?analise= para o mesmo link funcionar de novo
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }, 0)
    return () => window.clearTimeout(t)
  }, [linkAnalise, loading, analises])

  function persistCatalog(next: Catalog) {
    setCatalog(next)
    fetch('/api/workflow-programas/config', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dados: next }),
    })
      .then(res => { if (!res.ok) showToast('Falha ao salvar — tente novamente') })
      .catch(() => showToast('Falha ao salvar — tente novamente'))
  }

  // ── getters ──
  const getC = (id?: string) => catalog?.contratantes.find(c => c.id === id)
  const getI = (id?: string) => catalog?.itens.find(i => i.id === id)
  const getT = (id?: string | null) => (id ? catalog?.textos.find(t => t.id === id) : undefined)
  const getR = (id?: string | null) => (id ? catalog?.textosReprovacao.find(r => r.id === id) : undefined)
  const nomeC = (c?: Contratante) => (c ? c.nome + (c.unidade ? ' — ' + c.unidade : '') : '')
  const usosCatalogo = useMemo(() => mapearUsos(catalog), [catalog])

  /** Une os itens de todas as contratantes selecionadas na análise. `contratanteIds` no
   *  retorno marca de quais dessas contratantes cada item veio — item.contratanteIds.length
   *  igual a a.contratanteIds.length = comum a todas; menor = específico de algumas. O
   *  override de texto (textoLink) fica com a primeira contratante (na ordem selecionada)
   *  que define aquele item. */
  function itensDaAnalise(a: AnaliseDados): ItemDaAnalise[] {
    let itens = cacheAnalises.itens.get(a)
    if (!itens) cacheAnalises.itens.set(a, itens = calcularItensDaAnalise(a))
    return itens
  }
  function calcularItensDaAnalise(a: AnaliseDados): ItemDaAnalise[] {
    if (!catalog) return []
    const docs = a.documentos?.length ? a.documentos : (['PGR', 'PCMSO'] as DocKey[])
    const map = new Map<string, { item: ChecklistItem; textoLink: string; contratanteIds: string[] }>()
    a.contratanteIds.forEach(cid => {
      const c = getC(cid)
      if (!c) return
      c.itens.forEach(l => {
        const i = getI(l.itemId)
        if (!i) return
        const atual = map.get(i.id)
        if (atual) atual.contratanteIds.push(cid)
        else map.set(i.id, { item: i, textoLink: l.textoId || i.textoId, contratanteIds: [cid] })
      })
    })
    const itensFiltrados = Array.from(map.values())
      .map(({ item, textoLink, contratanteIds }) => ({ ...item, textoLink, contratanteIds }))
      .filter((i): i is ItemDaAnalise => i.documento === 'GERAL' || docs.includes(i.documento))
      .filter(i => {
        if (!i.condicaoItemId || !i.condicaoValor || i.condicaoItemId === i.id) return true
        const condItem = getI(i.condicaoItemId)
        if (condItem?.tipo === 'opcoes') return (a.respostas[i.condicaoItemId]?.opcoesSelecionadas || []).includes(i.condicaoValor)
        return a.respostas[i.condicaoItemId]?.status === i.condicaoValor
      })
    // A ordem dos itens em "Nova análise" segue a posição deles em catalog.itens (dentro do
    // mesmo documento) — a mesma ordem editável em "Itens de checklist", com as setas de mover.
    // Um item condicionado a outro (ex.: lista de treinamentos que só aparece quando "possui
    // treinamentos" é respondido) sempre renderiza logo abaixo do item que o libera — de forma
    // recursiva, então cadeias com mais de um nível (ex.: Registro do elaborador → CREA/CRM/MTE
    // → ART → assinatura do ART) também ficam agrupadas em sequência, mesmo que os itens não
    // estejam fisicamente próximos em catalog.itens.
    const ordemOriginal = new Map(catalog.itens.map((i, idx) => [i.id, idx]))
    const condicaoPorId = new Map(catalog.itens.map(i => [i.id, { condicaoItemId: i.condicaoItemId, condicaoValor: i.condicaoValor }]))
    const ordemEfetivaCache = new Map<string, number>()
    const ordemEfetivaPorId = (id: string, visitados: Set<string> = new Set()): number => {
      const cache = ordemEfetivaCache.get(id)
      if (cache !== undefined) return cache
      const propria = ordemOriginal.get(id) ?? 0
      const cond = condicaoPorId.get(id)
      if (cond?.condicaoItemId && cond.condicaoValor && cond.condicaoItemId !== id && ordemOriginal.has(cond.condicaoItemId) && !visitados.has(id)) {
        visitados.add(id)
        const val = ordemEfetivaPorId(cond.condicaoItemId, visitados) + 0.5 + propria / 100000
        ordemEfetivaCache.set(id, val)
        return val
      }
      ordemEfetivaCache.set(id, propria)
      return propria
    }
    return itensFiltrados.sort((x, y) => {
      const porDocumento = DOC_ORDER.indexOf(x.documento) - DOC_ORDER.indexOf(y.documento)
      if (porDocumento !== 0) return porDocumento
      return ordemEfetivaPorId(x.id) - ordemEfetivaPorId(y.id)
    })
  }

  /** Nomes das contratantes selecionadas, unidos em português ("A", "A e B", "A, B e C"). */
  function nomesContratantes(ids: string[]): string {
    return joinDocs(ids.map(id => nomeC(getC(id))).filter(Boolean))
  }

  function opcoesEfetivasDe(i: ChecklistItem, a: AnaliseDados): ChecklistOpcao[] {
    const sel = a.respostas[i.id]?.opcoesSelecionadas || []
    return sel.length ? opcoesOrdenadas(i).filter(o => sel.includes(o.id)) : opcoesOrdenadas(i).filter(o => o.padrao)
  }

  /** Valor de {{variavel}} de um item tipo "opcoes", conforme as opções marcadas na análise. */
  function valorVariavelOpcoes(i: ChecklistItem, a: AnaliseDados): string {
    const livres = a.respostas[i.id]?.textosLivres || {}
    const partesOpcoes = opcoesEfetivasDe(i, a)
      .map(o => {
        // Detalhe pedido mas não preenchido (ex.: número da página) vira "XX" em vez de sumir
        // e deixar a frase quebrada ("na página , onde é solicitado").
        const valor = livres[o.id]?.trim() || (o.pedirTexto ? 'XX' : '')
        const varsDetalhe: Record<string, string> = { detalhe: valor }
        if (o.variavelDetalhe && o.variavelDetalhe !== 'detalhe') varsDetalhe[o.variavelDetalhe] = valor
        return aplicaVars(o.corpo, varsDetalhe)
      })
      .filter(Boolean)
    // Múltipla escolha (ex.: treinamentos) entra como lista de tópicos por padrão; com
    // formatoLista "linha" (ex.: frentes do cadastro pendentes) entra numa frase só, no
    // formato "A", "A e B", "A, B e C" — pensado para observações tipo "há pendência de
    // {{itemescolhido}}". Escolha única (ex.: local de assinatura) sempre entra inline.
    return !i.multiplaEscolha
      ? partesOpcoes.join(', ')
      : i.formatoLista === 'linha'
        ? joinDocs(partesOpcoes)
        : '<ul>' + partesOpcoes.map(p => `<li>${p}</li>`).join('') + '</ul>'
  }

  function ctxDe(a: AnaliseDados, itens?: ChecklistItem[]) {
    const c = getC(a.contratanteIds[0])
    const vars: Record<string, string> = {}
    itens?.forEach(i => {
      if (i.tipo !== 'opcoes' || !i.variavel) return
      const opcoesEfetivas = opcoesEfetivasDe(i, a)
      vars[i.variavel] = valorVariavelOpcoes(i, a)
      // Frentes do cadastro: Pessoas/Empresas são documentos pendentes de ENVIO; opções
      // "Cadastro de …" são algo a CADASTRAR — cada grupo ganha a sua frase em {{pendenciacadastro}}.
      if (i.id === 'i_ger_cadastro_opcoes') {
        const ehCadastro = (o: ChecklistOpcao) => o.id === 'op_cad_pessoascad' || /^cadastro/i.test(o.label.trim())
        const envio = opcoesEfetivas.filter(o => !ehCadastro(o)).map(o => o.corpo).filter(Boolean)
        const cadastro = opcoesEfetivas.filter(ehCadastro).map(o => o.corpo).filter(Boolean)
        const frases: string[] = []
        if (envio.length) frases.push(`documento(s) de ${joinDocs(envio)} pendente(s) de envio`)
        if (cadastro.length) frases.push(`${joinDocs(cadastro)} ${cadastro.length > 1 ? 'pendentes' : 'pendente'} de realização`)
        vars.pendenciacadastro = frases.join(' e ')
      }
    })
    return {
      empresa: a.empresa || '[EMPRESA]', cnpj: a.cnpj || '[CNPJ]',
      contratante: nomesContratantes(a.contratanteIds) || '[CONTRATANTE]', prazo: fmtD(a.prazo) || '[PRAZO]',
      data: fmtD(a.data), responsavel: a.responsavel || catalog?.config.responsavel || '',
      unidade: c?.unidade || '',
      documentos: joinDocs(a.documentos || []),
      reincidencia: a.reincidencia === 'reincidente' ? 'Reincidente' : a.reincidencia === 'nova' ? 'Nova' : '',
      setoratuacao: joinDocs(a.setoresAtuacao || []),
      email: a.emailDestino || '',
      ...vars,
    }
  }

  /** {{contratante}} dentro do bloco de texto de um item específico de uma só contratante
   *  passa a ser o nome dela, não a lista agregada da análise inteira. */
  function ctxParaItem(ctx: Record<string, string>, item: { id: string; contratanteIds: string[] }, a: AnaliseDados): Record<string, string> {
    let next = ctx
    if (item.contratanteIds.length === 1) {
      const nome = nomeC(getC(item.contratanteIds[0]))
      if (nome) next = { ...next, contratante: nome }
    }
    const r = a.respostas[item.id]
    // Itens "opcoes" condicionados a este item (ex.: "Local de assinatura - reprovação PGR") têm
    // prioridade sobre a variável global: PGR, PCMSO e LTCAT usam o mesmo {{localdeassinatura}},
    // e sem isso o texto do PGR saía com a página/capa marcada no PCMSO (a última sobrescrevia).
    catalog?.itens.forEach(x => {
      if (x.tipo !== 'opcoes' || !x.variavel || x.condicaoItemId !== item.id || !x.condicaoValor) return
      if (r?.status !== x.condicaoValor) return
      next = { ...next, [x.variavel]: valorVariavelOpcoes(x, a) }
    })
    if (r?.status === 'restricao') {
      next = { ...next, prazorestricao: String(r.prazoRestricaoDias || 60) }
    }
    return next
  }

  /** Observação automática de validade — usa os textos configurados (categoria "validade") por tipo. */
  function buildValidadeObservacao(a: AnaliseDados, baseCtx: Record<string, string>): string {
    if (!catalog) return ''
    const anualBucket = (a.documentos || []).filter((d): d is DocValidavel => a.validades?.[d as DocValidavel]?.tipo === 'anual')
    const persBucket = (a.documentos || []).filter((d): d is DocValidavel => {
      const v = a.validades?.[d as DocValidavel]
      return v?.tipo === 'personalizada' && v.meses <= 23
    })
    const bienalBucket = (a.documentos || []).filter((d): d is DocValidavel => a.validades?.[d as DocValidavel]?.tipo === 'bienal')
    const partes: string[] = []
    if (bienalBucket.length) {
      const t = getT(catalog.config.validadeBienalId)
      if (t) {
        const txt = aplicaVars(t.corpo, {
          ...baseCtx,
          documentosValidade: joinDocs(bienalBucket.map(d => 'o ' + d)),
          verbo: bienalBucket.length > 1 ? 'estão' : 'está',
          adjetivo: bienalBucket.length > 1 ? 'bienais' : 'bienal',
        })
        if (txt.trim()) partes.push(txt)
      }
    }
    if (anualBucket.length) {
      const t = getT(catalog.config.validadeAnualId)
      if (t) {
        const txt = aplicaVars(t.corpo, {
          ...baseCtx,
          documentosValidade: joinDocs(anualBucket.map(d => 'o ' + d)),
          verbo: anualBucket.length > 1 ? 'estão' : 'está',
          adjetivo: anualBucket.length > 1 ? 'anuais' : 'anual',
        })
        if (txt.trim()) partes.push(txt)
      }
    }
    if (persBucket.length) {
      const t = getT(catalog.config.validadePersonalizadaId)
      if (t) {
        const meses = Array.from(new Set(persBucket.map(d => a.validades[d]!.meses))).join('/')
        const txt = aplicaVars(t.corpo, {
          ...baseCtx,
          documentosValidade: joinDocs(persBucket.map(d => 'o ' + d)),
          verbo: persBucket.length > 1 ? 'estão' : 'está',
          meses,
        })
        if (txt.trim()) partes.push(txt)
      }
    }
    return htmlJoinBlocos(partes)
  }

  /** Observações automáticas por setor de atuação da empresa (categoria "segmento") — entram
   *  no parecer sempre que a análise tiver algum dos setores vinculados àquele texto. Com mais
   *  de um texto (ex.: Transporte + Manutenção), o que eles têm em comum entra uma vez só. */
  function buildSegmentoObservacoes(a: AnaliseDados, baseCtx: Record<string, string>): string {
    if (!catalog || !a.setoresAtuacao?.length) return ''
    const partes: string[] = []
    catalog.textos
      .filter(t => t.categoria === 'segmento' && (t.segmentos ?? []).some(s => a.setoresAtuacao.includes(s)))
      .forEach(t => {
        const txt = aplicaVars(t.corpo, baseCtx)
        if (txt.trim()) partes.push(txt)
      })
    return mesclarHtmlSegmentos(partes)
  }

  /** Parecer — só para aprovado / aprovado com restrição. Não conforme não-crítico entra como orientativo (não bloqueia). */
  function buildEmail(a: AnaliseDados) {
    const c = getC(a.contratanteIds[0])
    const itens = itensDaAnalise(a)
    const ctx = ctxDe(a, itens)
    const restricoes = itens.filter(i => a.respostas[i.id]?.status === 'restricao')
    const orientativos = itens.filter(i => !i.critico && a.respostas[i.id]?.status === 'nao')
    const aprovados = itens.filter(i => a.respostas[i.id]?.status === 'ok' && i.textoAprovadoId)
    const observacoesBase = itens.filter(i => {
      const s = a.respostas[i.id]?.status
      return s === 'restricao' || (!i.critico && s === 'nao') || (s === 'ok' && !!i.textoAprovadoId)
    })
    // Itens aprovados com restrição entram agrupados (juntos), igual à reprovação: um campo só
    // — "ITEM(NS) APROVADO(S) COM RESTRIÇÃO - N DIA(S)", já com o prazo no próprio título — seguido
    // da lista numerada "1 - texto", "2 - texto" (em vez de um cabeçalho por item, espalhado entre
    // orientativos/aprovados). Quando há 2+ restrições, todas usam um prazo só: o menor prazo
    // marcado entre elas (não o prazo individual de cada uma). Como o prazo já sai no título, os
    // textos de restrição do catálogo não devem repetir "por N dias" no corpo (redundante).
    // Vale tanto para texto vindo da Biblioteca quanto para observação livre digitada no item —
    // qualquer item marcado "restricao" entra nesse padrão.
    const restantes = observacoesBase.filter(i => a.respostas[i.id]?.status !== 'restricao')
    const prazoRestricaoComum = restricoes.length
      ? Math.min(...restricoes.map(i => a.respostas[i.id]?.prazoRestricaoDias || 60))
      : undefined
    const marcados = itens.filter(i => a.respostas[i.id]?.status)
    const blocos: Record<BlocoParecer, () => string> = {
      aprovacao: () => aplicaVars(getT(c?.aprovadoId || catalog?.config.aprovadoId)?.corpo || '', ctx),
      observacoes: () => {
        const partes: string[] = []
        // Item sem texto vinculado e sem observação digitada não tem nada a dizer no parecer —
        // fica de fora (em vez de imprimir o aviso "sem texto vinculado — cadastre…" ao cliente).
        const restricoesComTexto = restricoes.filter(i => getT(i.textoRestricaoId) || a.respostas[i.id]?.obs)
        const restantesComTexto = restantes.filter(i => {
          const status = a.respostas[i.id]?.status
          return (status === 'ok' ? getT(i.textoAprovadoId) : getT(i.textoLink)) || a.respostas[i.id]?.obs
        })
        if (restricoesComTexto.length) {
          const plural = restricoesComTexto.length > 1
          const itensHtml = restricoesComTexto.map((i, n) => {
            const t = getT(i.textoRestricaoId)
            const obs = a.respostas[i.id]?.obs
            const ctxItem = { ...ctxParaItem(ctx, i, a), prazorestricao: String(prazoRestricaoComum) }
            let linha = `${n + 1} - ${t ? aplicaVars(t.corpo, ctxItem) : ''}`
            if (obs) linha += `${t ? '<br>' : ''}Observação: ${obs}`
            return `<div>${linha}</div>`
          }).join('')
          const diasLabel = prazoRestricaoComum === 1 ? '1 DIA' : `${prazoRestricaoComum} DIAS`
          const titulo = `${plural ? 'ITENS APROVADOS' : 'ITEM APROVADO'} COM RESTRIÇÃO - ${diasLabel}`
          partes.push(
            `<div style="font-weight:700;margin-bottom:4px">${titulo}</div>${itensHtml}`
          )
        }
        if (restantesComTexto.length) {
          partes.push(htmlJoinBlocos(restantesComTexto.map((i, n) => {
            const status = a.respostas[i.id]?.status
            const obs = a.respostas[i.id]?.obs
            // Psicossocial NR-01 X com o "Psicossociais Marcopolo" OK: o levantamento existe (só
            // para o Grupo Marcopolo), então o texto padrão ("não contempla… favor complementar")
            // contradiria a observação — sai só a observação, como orientação.
            const soMarcopolo = i.id === PSICO_NAO_CRITICO_ID && status === 'nao'
              && a.respostas[PSICO_MARCOPOLO_ID]?.status === 'ok' && !!obs?.trim()
            const t = soMarcopolo ? undefined : status === 'ok' ? getT(i.textoAprovadoId) : getT(i.textoLink)
            // Item com título em forma de pergunta ("Possui treinamentos específicos?") não leva
            // "— APROVADO" no fim: o texto de aprovado já responde a pergunta.
            const tag = status === 'ok' ? (i.titulo.trim().endsWith('?') ? '' : ' — APROVADO') : ' — ORIENTATIVO'
            let bloco = `<div style="font-weight:700;margin-bottom:4px">${restricoesComTexto.length + n + 1}) ${i.documento} — ${i.titulo.toUpperCase()}${tag}</div>` +
              (t ? aplicaVars(t.corpo, ctxParaItem(ctx, i, a)) : '')
            if (soMarcopolo) bloco += obs
            else if (obs) bloco += `<div style="margin-top:4px">Observação: ${obs}</div>`
            return bloco
          })))
        }
        return htmlJoinBlocos(partes)
      },
      validade: () => buildValidadeObservacao(a, ctx),
      segmento: () => buildSegmentoObservacoes(a, ctx),
      assinatura: () => aplicaVars(getT(c?.assinaturaId || catalog?.config.assinaturaId)?.corpo || '', ctx),
    }
    const ordem = catalog?.config.ordemBlocos?.length ? catalog.config.ordemBlocos : ORDEM_BLOCOS_PADRAO
    const partes = ordem.map(k => blocos[k]())
    return {
      assunto: aplicaVars(catalog?.config.assunto || '', ctx),
      corpo: htmlJoinBlocos(partes),
      restricoes: restricoes.length, orientativos: orientativos.length, aprovados: aprovados.length, criticos: 0, total: itens.length, marcados: marcados.length,
    }
  }

  /** Reprovação — só item crítico marcado como não conforme entra aqui. */
  function buildReprovacao(a: AnaliseDados, criticosReprovados: ItemDaAnalise[]) {
    const ctx = ctxDe(a, itensDaAnalise(a))
    // Um quadro por documento (PGR, PCMSO, LTCAT...), cada um no modelo do módulo de
    // Observações: "{{data}} {{hora}} - {{observacao}} - {{nome}}".
    // PGR reprovado (item crítico) com PCMSO na análise: o PCMSO também sai como reprovação,
    // com "Aguardando aprovação do PGR" — só quando o PCMSO não tem item crítico próprio; com
    // reprovação própria, o quadro do PCMSO sai só com os itens dele.
    // Com o PGR todo conforme nos críticos, o PCMSO segue só com o que tiver de seu.
    const aguardaPgr = a.documentos.includes('PCMSO') && criticosReprovados.some(i => i.documento === 'PGR')
    const docs = DOC_ORDER.filter(d => criticosReprovados.some(i => i.documento === d) || (d === 'PCMSO' && aguardaPgr))
    const quadros = docs.map(doc => {
      // Itens do mesmo documento com o mesmo texto de reprovação (ex.: "faltou frente de serviço"
      // em Marcopolo Ana Rech, São Cristóvão e Volare) viram UMA linha só, com as contratantes
      // separadas por vírgula — em vez de uma observação por contratante.
      const entradas: { item: ItemDaAnalise; contratanteIds: string[] }[] = []
      criticosReprovados.filter(i => i.documento === doc).forEach(i => {
        const igual = i.textoReprovacaoId ? entradas.find(e => e.item.textoReprovacaoId === i.textoReprovacaoId) : undefined
        if (igual) i.contratanteIds.forEach(cid => { if (!igual.contratanteIds.includes(cid)) igual.contratanteIds.push(cid) })
        else entradas.push({ item: i, contratanteIds: [...i.contratanteIds] })
      })
      const linhas = entradas.map(({ item, contratanteIds }, n) => {
        const t = getR(item.textoReprovacaoId)
        const comp = getR(item.textoReprovacaoComplementoId)
        const ctxItem = { ...ctxParaItem(ctx, item, a), contratante: contratanteIds.map(cid => nomeC(getC(cid))).filter(Boolean).join(', ') || ctx.contratante }
        return `${entradas.length > 1 ? `${n + 1} - ` : ''}${aplicaVars(t ? t.corpo : '(sem texto de reprovação vinculado — cadastre em Textos de reprovação)', ctxItem)}${comp ? `<br>${aplicaVars(comp.corpo, ctxItem)}` : ''}`
      }).join('<br>')
      // Cada item em linha própria com <br> (não <div>): ao colar no Portal (texto puro) a lista
      // continua em tópicos, e o " - {{nome}}" do modelo fica no fim da última linha.
      const partes = entradas.length ? [`Favor rever ${entradas.length > 1 ? 'os seguintes itens' : 'o seguinte item'}:<br>${linhas}`] : []
      if (doc === 'PCMSO' && aguardaPgr && !entradas.length) partes.push(OBS_AGUARDANDO_PGR)
      const observacao = partes.join('<br>')
      return { doc, html: aplicarTemplateObs(obsTemplate, observacao, obsAssinatura) }
    })
    const corpo = htmlJoinBlocos(quadros.map(q => `<div style="border:1px solid #C9D3E3;border-radius:6px;padding:8px 10px"><div style="font-weight:700;margin-bottom:4px">${q.doc}</div>${q.html}</div>`))
    return {
      assunto: 'GT3 · Reprovação de cadastro — ' + ctx.empresa + ' — ' + ctx.contratante,
      corpo, quadros,
      restricoes: 0, orientativos: 0, aprovados: 0, criticos: criticosReprovados.length, total: criticosReprovados.length, marcados: criticosReprovados.length,
    }
  }

  const criticosReprovados = useMemo(
    () => (draft ? itensDaAnalise(draft).filter(i => i.critico && draft.respostas[i.id]?.status === 'nao') : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, catalog],
  )
  const modoReprovacao = criticosReprovados.length > 0
  const criticosRestritos = useMemo(
    () => (draft ? itensDaAnalise(draft).filter(i => i.critico && draft.respostas[i.id]?.status === 'restricao') : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, catalog],
  )
  const modoRestricaoCritica = !modoReprovacao && criticosRestritos.length > 0
  const emailBuiltNormal = useMemo(() => (draft ? buildEmail(draft) : null), [draft, catalog]) // eslint-disable-line react-hooks/exhaustive-deps
  const reprovacaoBuilt = useMemo(
    () => (draft && modoReprovacao ? buildReprovacao(draft, criticosReprovados) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, catalog, modoReprovacao, criticosReprovados, obsTemplate, obsAssinatura],
  )
  const emailBuilt = modoReprovacao ? reprovacaoBuilt : emailBuiltNormal
  const emailCorpo = emailEditado ? emailOverride : (emailBuilt?.corpo ?? '')

  // ── análise: navegação / CRUD ──
  function novaAnalise() {
    if (!catalog) return
    setDraftId(null)
    setDraft({
      contratanteIds: [],
      documentos: ['PGR', 'PCMSO'],
      empresa: '', cnpj: '', emailDestino: '',
      data: hoje(), prazo: addDias(catalog.config.prazoDias || 7),
      responsavel: displayName(profile, catalog.config.responsavel || ''),
      reincidencia: '', setoresAtuacao: [],
      subcontratada: false, empresaContratanteSub: '',
      respostas: {},
      validades: {},
      usoIa: { ciclo: crypto.randomUUID(), rastreada: true },
    })
    setEmailEditado(false)
    setFocoEmpresa(n => n + 1)
  }

  /** Guarda a análise aberta em "Em andamento" (rascunho, sem trocar de tela) — usado ao
   *  clicar em "Nova análise" com uma análise já preenchida aberta. */
  async function arquivarRascunho(d: AnaliseDados, id: string | null) {
    const body = { empresa: d.empresa, cnpj: d.cnpj, finalizada: false, dados: d }
    try {
      if (id) {
        const res = await fetch(`/api/workflow-programas/${id}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        })
        if (!res.ok) throw new Error()
        const updated: AnaliseRow = await res.json()
        setAnalises(prev => prev.map(a => (a.id === id ? updated : a)))
      } else {
        const res = await fetch('/api/workflow-programas', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        })
        if (!res.ok) throw new Error()
        const created: AnaliseRow = await res.json()
        setAnalises(prev => [created, ...prev])
      }
      showToast(`Análise de ${d.empresa} guardada em "Em andamento"`)
    } catch {
      showToast('Não foi possível guardar o rascunho anterior')
    }
  }

  function go(v: View) {
    // "Nova análise" sempre começa do zero: se havia uma análise preenchida aberta, ela vai
    // para "Em andamento" (rascunho) em vez de continuar ocupando a tela.
    if (v === 'nova') {
      if (draft?.empresa.trim()) { arquivarRascunho(draft, draftId); novaAnalise() }
      else if (!draft) novaAnalise()
    }
    if (v === 'textos') setTextosSub('hub')
    setView(v)
  }

  // Abre direto em "Nova análise" ao entrar no módulo — assim que o catálogo carrega
  // (novaAnalise() depende dele). Só na entrada: não mexe mais depois que a pessoa navega.
  const abriuEmNovaAnalise = useRef(false)
  useEffect(() => {
    if (abriuEmNovaAnalise.current || !catalog) return
    abriuEmNovaAnalise.current = true
    novaAnalise()
    setView('nova')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog])

  /** Ao sair do campo "Empresa prestadora" numa análise nova (ainda sem draftId), avisa se
   *  já existe empresa com o mesmo nome no banco (ignorando espaço e maiúscula/minúscula) —
   *  pra não ficar a mesma empresa duplicada no banco de dados. */
  function verificarEmpresaDuplicada(nome: string) {
    if (draftId || !nome.trim()) return
    const alvo = normalizaEmpresa(nome)
    // Rascunho (em andamento, de qualquer usuário) tem prioridade sobre o registro finalizado.
    const mesmas = analises.filter(a => normalizaEmpresa(a.empresa) === alvo)
    const achado = mesmas.find(a => !a.finalizada) ?? mesmas[0]
    if (achado) { setManterDocs([]); setDupEmpresa(achado) }
  }

  /** Nova análise de empresa já aprovada: sempre "Reincidente". `manter` = documentos cuja
   *  análise anterior continua valendo (ex.: só o PCMSO foi reenviado) — as respostas e a
   *  validade deles vêm da análise antiga, junto com contratantes/setores/e-mail (sem os
   *  contratantes, os itens desses documentos nem apareceriam no checklist). */
  function substituirEmpresaDuplicada(manter: DocKey[] = []) {
    if (!dupEmpresa || !catalog) return
    const antiga = dupEmpresa.dados
    const respostas: Record<string, Resposta> = {}
    const validades: Partial<Record<DocValidavel, ValidadeInfo>> = {}
    if (manter.length) {
      Object.entries(antiga.respostas || {}).forEach(([id, r]) => {
        const item = getI(id)
        if (item && manter.includes(item.documento)) respostas[id] = JSON.parse(JSON.stringify(r))
      })
      manter.forEach(d => {
        const v = antiga.validades?.[d as DocValidavel]
        if (v) validades[d as DocValidavel] = { ...v }
      })
    }
    setDraftId(dupEmpresa.id)
    setDraft({
      contratanteIds: manter.length ? [...(antiga.contratanteIds || [])] : [],
      documentos: manter.length && antiga.documentos?.length ? [...antiga.documentos] : ['PGR', 'PCMSO'],
      empresa: dupEmpresa.empresa, cnpj: dupEmpresa.cnpj, emailDestino: manter.length ? antiga.emailDestino || '' : '',
      data: hoje(), prazo: addDias(catalog.config.prazoDias || 7),
      responsavel: displayName(profile, catalog.config.responsavel || ''),
      reincidencia: 'reincidente', setoresAtuacao: manter.length ? [...(antiga.setoresAtuacao || [])] : [],
      subcontratada: manter.length ? !!antiga.subcontratada : false, empresaContratanteSub: manter.length ? antiga.empresaContratanteSub || '' : '',
      respostas,
      validades,
      usoIa: { ciclo: crypto.randomUUID(), rastreada: true },
      ...(manter.length ? { docsMantidos: manter, dataAnaliseAnterior: antiga.data || '' } : {}),
    })
    setEmailEditado(false)
    setDupEmpresa(null)
    showToast(manter.length
      ? `Nova análise (reincidente) — ${joinDocs(manter.map(d => d === 'GERAL' ? 'itens gerais' : d))} mantido(s) da análise anterior`
      : 'Preenchimento reiniciado (reincidente) — vai substituir o registro anterior dessa empresa ao salvar')
  }

  function abrirAnalise(row: AnaliseRow) {
    setDraftId(row.id)
    setDraft(JSON.parse(JSON.stringify(row.dados)))
    setEmailEditado(false)
    setView('nova')
  }

  async function delAnalise(id: string) {
    if (!confirm('Excluir este acompanhamento?')) return
    const res = await fetch(`/api/workflow-programas/${id}`, { method: 'DELETE' })
    if (res.ok) setAnalises(prev => prev.filter(a => a.id !== id))
    else showToast('Sem permissão para excluir')
  }

  async function descartarAnalise() {
    if (!confirm('Descartar esta análise? Todo o preenchimento será perdido.')) return
    if (!confirm('Tem certeza mesmo? Essa ação não pode ser desfeita.')) return
    if (draftId) {
      const res = await fetch(`/api/workflow-programas/${draftId}`, { method: 'DELETE' })
      if (res.ok) setAnalises(prev => prev.filter(a => a.id !== draftId))
      else { showToast('Sem permissão para excluir'); return }
    }
    novaAnalise()
    showToast('Análise descartada')
  }

  async function salvarAnalise() {
    if (!draft || !draft.empresa.trim()) { showToast('Informe a empresa prestadora'); return }
    if (draftId) {
      const res = await fetch(`/api/workflow-programas/${draftId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresa: draft.empresa, cnpj: draft.cnpj, finalizada: false, dados: draft }),
      })
      const updated: AnaliseRow = await res.json()
      setAnalises(prev => prev.map(a => (a.id === draftId ? updated : a)))
    } else {
      const res = await fetch('/api/workflow-programas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresa: draft.empresa, cnpj: draft.cnpj, dados: draft }),
      })
      const created: AnaliseRow = await res.json()
      setAnalises(prev => [created, ...prev])
      setDraftId(created.id)
    }
    showToast('Rascunho salvo')
    setView('analises')
  }

  async function finalizarAnalise() {
    if (!draft || !draft.empresa.trim()) { showToast('Informe a empresa prestadora'); return }
    const itens = itensDaAnalise(draft)
    const semMarcar = contarItensSemMarcar(itens, draft.respostas)
    const criticoReprovado = itens.some(i => i.tipo !== 'opcoes' && i.critico && draft.respostas[i.id]?.status === 'nao')
    if (semMarcar && !criticoReprovado) {
      showToast(`Faltam ${semMarcar} item(ns) sem marcação — não é possível finalizar.`)
      return
    }
    const dataFinal = hoje()
    const usoIa = calcularUsoIa(draft.usoIa, draft.respostas, itens.map(i => i.id))
    let row: AnaliseRow & { usoIaRegistro?: UsoIaRegistro; usoIaErro?: string }
    if (draftId) {
      const res = await fetch(`/api/workflow-programas/${draftId}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresa: draft.empresa, cnpj: draft.cnpj, finalizada: true, data_final: dataFinal, dados: draft, usoIa }),
      })
      if (!res.ok) { showToast('Não foi possível finalizar — tente novamente'); return }
      row = await res.json()
      setAnalises(prev => prev.map(a => (a.id === draftId ? row : a)))
    } else {
      const res = await fetch('/api/workflow-programas', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ empresa: draft.empresa, cnpj: draft.cnpj, dados: draft }),
      })
      if (!res.ok) { showToast('Não foi possível finalizar — tente novamente'); return }
      const created: AnaliseRow = await res.json()
      const res2 = await fetch(`/api/workflow-programas/${created.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ finalizada: true, data_final: dataFinal, usoIa }),
      })
      // O registro já foi criado: guarda o id para uma nova tentativa não duplicar.
      if (!res2.ok) { setDraftId(created.id); setAnalises(prev => [created, ...prev]); showToast('Não foi possível finalizar — tente novamente'); return }
      row = await res2.json()
      setAnalises(prev => [row, ...prev])
    }
    const registro = row.usoIaRegistro
    if (registro) setUsoIaRegistros(prev => [...prev.filter(r => r.ciclo !== registro.ciclo), registro])
    showToast(row.usoIaErro ? 'Análise finalizada, mas o registro de uso de IA falhou' : 'Análise finalizada e enviada ao banco de dados')
    novaAnalise()
    setView('nova')
  }

  function limparRespostas() {
    if (!confirm('Limpar todas as respostas desta análise?')) return
    setDraft(prev => (prev ? { ...prev, respostas: {}, usoIa: { ciclo: prev.usoIa?.ciclo, rastreada: true } } : prev))
    setEmailEditado(false)
  }

  function toggleDoc(d: DocKey) {
    setDraft(prev => {
      if (!prev) return prev
      let docs = prev.documentos.includes(d) ? prev.documentos.filter(x => x !== d) : [...prev.documentos, d]
      docs = docs.sort((x, y) => DOC_ORDER.indexOf(x) - DOC_ORDER.indexOf(y))
      if (!docs.length) { showToast('Selecione ao menos um documento'); docs = [d] }
      return { ...prev, documentos: docs }
    })
    setEmailEditado(false)
  }

  function toggleContratante(id: string) {
    setDraft(prev => {
      if (!prev) return prev
      const ids = prev.contratanteIds.includes(id) ? prev.contratanteIds.filter(x => x !== id) : [...prev.contratanteIds, id]
      return { ...prev, contratanteIds: ids }
    })
    setEmailEditado(false)
  }

  function toggleSetorAtuacao(setor: string) {
    setDraft(prev => {
      if (!prev) return prev
      const setores = prev.setoresAtuacao.includes(setor) ? prev.setoresAtuacao.filter(x => x !== setor) : [...prev.setoresAtuacao, setor]
      return { ...prev, setoresAtuacao: setores }
    })
    setEmailEditado(false)
  }

  /** Um item condicionado só "conta" resposta se a condição dele (e a de quem ele depende,
   *  recursivamente) ainda for válida com as respostas atuais. */
  function condicaoAindaValida(item: ChecklistItem, respostas: Record<string, Resposta>): boolean {
    if (!item.condicaoItemId || !item.condicaoValor || item.condicaoItemId === item.id) return true
    const condItem = getI(item.condicaoItemId)
    if (!condItem) return true
    if (!condicaoAindaValida(condItem, respostas)) return false
    return condItem.tipo === 'opcoes'
      ? (respostas[item.condicaoItemId]?.opcoesSelecionadas || []).includes(item.condicaoValor)
      : respostas[item.condicaoItemId]?.status === item.condicaoValor
  }
  /** Descarta respostas de itens que deixaram de valer (ex.: trocar de CREA pra CRM some com
   *  o ART e a assinatura do ART deve sumir junto, não ficar pedida com base em resposta velha). */
  function limparRespostasOrfas(respostas: Record<string, Resposta>): Record<string, Resposta> {
    if (!catalog) return respostas
    let atual = respostas
    for (let iter = 0; iter < 8; iter++) {
      const orfaos = Object.keys(atual).filter(id => {
        const item = getI(id)
        return item ? !condicaoAindaValida(item, atual) : false
      })
      if (!orfaos.length) break
      const next = { ...atual }
      orfaos.forEach(id => { delete next[id] })
      atual = next
    }
    return atual
  }

  function toggleDot(itemId: string, val: StatusResp) {
    setDraft(prev => {
      if (!prev) return prev
      const cur = prev.respostas[itemId]?.status
      const status: StatusResp = cur === val ? '' : val
      const { claude: _preenchidoPeloClaude, ...anterior } = prev.respostas[itemId] || { status: '' as StatusResp, obs: '' }
      void _preenchidoPeloClaude
      const respostas = ajustarObsPsicoMarcopolo(limparRespostasOrfas({ ...prev.respostas, [itemId]: { ...anterior, status, obs: anterior.obs || '' } }))
      return { ...prev, respostas }
    })
    setEmailEditado(false)
  }

  /** Psicossocial NR-01 (não crítico) marcado X, mas o "Psicossociais Marcopolo" marcado OK: a
   *  empresa fez o levantamento só para o Grupo Marcopolo — a observação do não crítico já vem
   *  preenchida explicando isso (vai como orientativo). Só preenche se estiver vazia, e só
   *  apaga se ainda for exatamente o texto automático (não mexe no que o analista digitou). */
  function ajustarObsPsicoMarcopolo(respostas: Record<string, Resposta>): Record<string, Resposta> {
    const nc = respostas[PSICO_NAO_CRITICO_ID]
    if (!nc) return respostas
    const obsAtual = (nc.obs || '').trim()
    const aplica = nc.status === 'nao' && respostas[PSICO_MARCOPOLO_ID]?.status === 'ok'
    if (aplica && !obsAtual) return { ...respostas, [PSICO_NAO_CRITICO_ID]: { ...nc, obs: OBS_PSICO_SO_MARCOPOLO } }
    if (!aplica && obsAtual === OBS_PSICO_SO_MARCOPOLO) return { ...respostas, [PSICO_NAO_CRITICO_ID]: { ...nc, obs: '' } }
    return respostas
  }

  function setObs(itemId: string, obs: string) {
    setDraft(prev => {
      if (!prev) return prev
      return { ...prev, respostas: { ...prev.respostas, [itemId]: { ...prev.respostas[itemId], status: prev.respostas[itemId]?.status || '', obs } } }
    })
    setEmailEditado(false)
  }

  function setPrazoRestricao(itemId: string, dias: number) {
    setDraft(prev => {
      if (!prev) return prev
      const r = prev.respostas[itemId]
      return { ...prev, respostas: { ...prev.respostas, [itemId]: { ...r, status: r?.status || '', obs: r?.obs || '', prazoRestricaoDias: dias } } }
    })
    setEmailEditado(false)
  }

  function setOpcao(itemId: string, opcaoId: string, multipla: boolean) {
    setDraft(prev => {
      if (!prev) return prev
      const r = prev.respostas[itemId]
      const atual = r?.opcoesSelecionadas || []
      const marcado = atual.includes(opcaoId)
      const next = multipla
        ? (marcado ? atual.filter(id => id !== opcaoId) : [...atual, opcaoId])
        : (marcado ? [] : [opcaoId])
      const respostas = limparRespostasOrfas({ ...prev.respostas, [itemId]: { status: r?.status || '', obs: r?.obs || '', opcoesSelecionadas: next, textosLivres: r?.textosLivres } })
      return { ...prev, respostas }
    })
    setEmailEditado(false)
  }

  /** Importar retorno do Claude: entra pelo mesmo caminho da marcação manual (setDraft +
   *  limparRespostasOrfas), então salvar/finalizar seguem iguais. */
  function aplicarRetornoClaude(r: ResultadoImportacao) {
    setDraft(prev => {
      if (!prev) return prev
      const respostas = ajustarObsPsicoMarcopolo(limparRespostasOrfas({ ...prev.respostas, ...(r.respostas as Record<string, Resposta>) }))
      // Foto das marcações como ficaram ao colar — base da contagem de ajustes.
      const itens = { ...prev.usoIa?.itens }
      Object.keys(r.respostas).forEach(id => { if (respostas[id]) itens[id] = assinaturaMarcacao(respostas[id]) })
      return { ...prev, respostas, retornoClaude: r.resumo, usoIa: { ...prev.usoIa, coladoEm: r.resumo.importadoEm, itens } }
    })
    setEmailEditado(false)
    showToast(`${r.preenchidos} ite${r.preenchidos === 1 ? 'm preenchido' : 'ns preenchidos'}, ${r.reprovacoes} reprovaç${r.reprovacoes === 1 ? 'ão' : 'ões'}, ${r.pendentes} pendente(s)`)
    if (r.focoItemId) {
      const id = r.focoItemId
      setTimeout(() => {
        const el = document.getElementById('wf-item-' + id)
        if (!el) return
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.animate?.([{ outline: `3px solid ${AC}` }, { outline: '3px solid transparent' }], { duration: 1800 })
      }, 150)
    }
  }

  function setOpcaoTexto(itemId: string, opcaoId: string, texto: string) {
    setDraft(prev => {
      if (!prev) return prev
      const r = prev.respostas[itemId]
      return {
        ...prev,
        respostas: {
          ...prev.respostas,
          [itemId]: { status: r?.status || '', obs: r?.obs || '', opcoesSelecionadas: r?.opcoesSelecionadas, textosLivres: { ...r?.textosLivres, [opcaoId]: texto } },
        },
      }
    })
    setEmailEditado(false)
  }

  function setDraftField<K extends keyof AnaliseDados>(k: K, v: AnaliseDados[K]) {
    setDraft(prev => (prev ? { ...prev, [k]: v } : prev))
    setEmailEditado(false)
  }

  function setValidade(doc: DocValidavel, patch: Partial<ValidadeInfo>) {
    setDraft(prev => {
      if (!prev) return prev
      const atual = prev.validades?.[doc] ?? { tipo: 'bienal' as ValidadeTipo, meses: 24 }
      return { ...prev, validades: { ...prev.validades, [doc]: { ...atual, ...patch } } }
    })
    setEmailEditado(false)
  }

  /** .eml e "abrir no e-mail" saem pelo módulo compartilhado (app/lib/email-envio.ts), que já
   *  anexa a assinatura do usuário logado. */
  async function baixarEml() {
    if (!draft || !emailBuilt) return
    await emlBaixar({ to: draft.emailDestino, assunto: emailBuilt.assunto, corpoHtml: emailCorpo, nomeArquivo: 'SST - ' + (draft.empresa || 'empresa') })
    showToast('Arquivo .eml gerado')
  }

  async function abrirMailto() {
    if (!draft || !emailBuilt) return
    await abrirNoOutlook({ to: draft.emailDestino, assunto: emailBuilt.assunto, corpoHtml: emailCorpo })
  }

  /** Copia com formatação (text/html) e um fallback em texto puro (text/plain) — é o que faz
   *  negrito/grifado sobreviverem ao colar num cliente de e-mail. */
  async function copiarQuadro(doc: string, html: string) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([htmlToPlainText(html)], { type: 'text/plain' }),
        }),
      ])
    } catch {
      await navigator.clipboard.writeText(htmlToPlainText(html))
    }
    showToast(`Observação de ${doc} copiada`)
  }

  async function copiarParecer() {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([emailCorpo], { type: 'text/html' }),
          'text/plain': new Blob([htmlToPlainText(emailCorpo)], { type: 'text/plain' }),
        }),
      ])
    } catch {
      await navigator.clipboard.writeText(htmlToPlainText(emailCorpo))
    }
    showToast('E-mail copiado')
  }

  // ── banco de dados ──
  // Situação da análise: função compartilhada com o Assistente GT3 (app/lib/workflow-situacao.ts).
  function statusAnalise(row: AnaliseRow): { t: string; c: 'ok' | 'no' | 'na' | 'acc' | 'default'; k: string } {
    if (!catalog) return { t: 'Em análise', c: 'na', k: 'analise' }
    let s = cacheAnalises.situacao.get(row.dados)
    if (!s) cacheAnalises.situacao.set(row.dados, s = situacaoAnalise(row.dados, catalog.contratantes, catalog.itens))
    return s
  }

  const finalizadas = useMemo(() => analises.filter(a => a.finalizada), [analises])
  const emAndamento = useMemo(() => analises.filter(a => !a.finalizada), [analises])
  /** Nomes de empresas já cadastradas no banco — usado como sugestão de busca no campo
   *  "Empresa contratante" quando a prestadora é marcada como subcontratada. */
  const empresasBanco = useMemo(() => Array.from(new Set(analises.map(a => a.empresa).filter(Boolean))).sort(), [analises])

  const usoPorCiclo = useMemo(() => new Map(usoIaRegistros.map(r => [r.ciclo, r])), [usoIaRegistros])
  /** Registro da análise atual; sem registro, vale só o indício que houver nos dados. */
  function usoDaAnalise(a: AnaliseRow): UsoIaRegistro {
    return usoPorCiclo.get(a.dados.usoIa?.ciclo ?? a.id) ?? {
      ciclo: a.dados.usoIa?.ciclo ?? a.id, analise_id: a.id, origem: inferirOrigem(a.dados), colado_em: null, itens_alterados: null,
      finalizado_por_nome: null, finalizado_em: null, data_final: a.data_final || a.dados.data, contratante_ids: a.dados.contratanteIds, retroativo: true,
    }
  }
  /** Painel: todas as linhas gravadas (inclui análises substituídas por reanálise) mais as
   *  finalizadas que ainda não têm registro. */
  function linhasUsoIa(): LinhaUsoIa[] {
    const porId = new Map(analises.map(a => [a.id, a]))
    const semRegistro = finalizadas.filter(a => !usoPorCiclo.has(a.dados.usoIa?.ciclo ?? a.id)).map(usoDaAnalise)
    return [...usoIaRegistros.filter(r => porId.has(r.analise_id)), ...semRegistro].map(r => {
      const criou = porId.get(r.analise_id)?.criado_por_nome
      return { ...r, avaliador: r.finalizado_por_nome || (criou ? `${criou} (criou)` : 'Sem nome') }
    })
  }

  const bancoFiltrado = useMemo(() => {
    const q = bancoQ.toLowerCase()
    return finalizadas.filter(a => {
      const d = a.data_final || a.dados.data
      if (q && !((a.empresa || '') + ' ' + (a.cnpj || '')).toLowerCase().includes(q)) return false
      if (bancoContratante && !a.dados.contratanteIds.includes(bancoContratante)) return false
      if (bancoStatus && statusAnalise(a).k !== bancoStatus) return false
      if (!passaFiltroIa(bancoIa, usoDaAnalise(a))) return false
      if (bancoDe && (d || '') < bancoDe) return false
      if (bancoAte && (d || '') > bancoAte) return false
      return true
    }).sort((x, y) => ((y.data_final || y.dados.data) || '').localeCompare((x.data_final || x.dados.data) || ''))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalizadas, bancoQ, bancoContratante, bancoStatus, bancoDe, bancoAte, catalog, bancoIa, usoPorCiclo])

  async function bDel(id: string, nome: string) {
    if (!confirm(`Excluir definitivamente o registro de "${nome || 'sem nome'}"? Todos os dados desta análise serão apagados.`)) return
    const res = await fetch(`/api/workflow-programas/${id}`, { method: 'DELETE' })
    if (res.ok) { setAnalises(prev => prev.filter(a => a.id !== id)); setBancoAberto(null); showToast('Registro excluído') }
    else showToast('Sem permissão para excluir')
  }

  async function bDelFiltro() {
    if (!bancoFiltrado.length) { showToast('Nenhum registro no filtro atual'); return }
    if (!confirm(`Excluir ${bancoFiltrado.length} registro(s)? A ação apaga tudo e não pode ser desfeita.`)) return
    const ids = bancoFiltrado.map(a => a.id)
    await Promise.all(ids.map(id => fetch(`/api/workflow-programas/${id}`, { method: 'DELETE' })))
    setAnalises(prev => prev.filter(a => !ids.includes(a.id)))
    setBancoAberto(null)
    showToast(`${ids.length} registro(s) excluído(s)`)
  }

  async function bReabrir(row: AnaliseRow) {
    const res = await fetch(`/api/workflow-programas/${row.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ finalizada: false }),
    })
    const updated: AnaliseRow = await res.json()
    setAnalises(prev => prev.map(a => (a.id === row.id ? updated : a)))
    setDraftId(row.id)
    setDraft(JSON.parse(JSON.stringify(row.dados)))
    setEmailEditado(false)
    showToast('Análise reaberta')
    setView('nova')
  }

  function relatorioItens(lista: AnaliseRow[]) {
    if (!catalog) return []
    return catalog.itens.map(i => {
      let ok = 0, nao = 0, na = 0, restr = 0
      const empresasNao: string[] = [], empresasOk: string[] = []
      lista.forEach(a => {
        const r = a.dados.respostas[i.id]?.status
        if (!r) return
        if (!itensDaAnalise(a.dados).some(x => x.id === i.id)) return
        if (r === 'ok') { ok++; empresasOk.push(a.empresa) }
        else if (r === 'nao') { nao++; empresasNao.push(a.empresa) }
        else if (r === 'restricao') restr++
        else na++
      })
      return { i, ok, nao, na, restr, tot: ok + nao, empresasNao, empresasOk }
    }).filter(l => l.tot + l.na + l.restr > 0).sort((a, b) => b.nao - a.nao)
  }

  // Casa pelo TÍTULO, não pelo id — itens criados depois pela tela de "Itens de checklist"
  // ganham um id aleatório (uid()), então só o título ainda diz que é psicossocial. Restrito
  // a documento PGR — a "Avaliação Psicossocial" do PCMSO é outro exame, não entra aqui.
  function itensPsicossociaisPgr(): ChecklistItem[] {
    if (!catalog) return []
    return catalog.itens.filter(i => i.titulo.toLowerCase().includes('psico') && i.documento === 'PGR')
  }

  /** Situação psicossocial de cada EMPRESA prestadora em cada CONTRATANTE — uma entrada por
   *  par (empresa, contratante), sempre da análise mais recente que avaliou o psicossocial
   *  daquela contratante. Base da aba "Psicossociais por contratante" e dos cartões do topo.
   *
   *  - Mesma empresa em várias análises (reprovada e depois aprovada, p.ex.): vale só a
   *    última — empresa identificada pelo CNPJ (ou pelo nome, sem CNPJ).
   *  - Contratante com mais de um item psicossocial (Marcopolo Ana Rech / São Cristóvão /
   *    Volare têm o "NR-01" geral E o "Psicossociais Marcopolo"): a empresa conta 1x. Quem
   *    decide é o item ESPECÍFICO da contratante; o geral só entra se o específico não foi
   *    avaliado (ou ficou N/A). Quando o geral diverge, isso aparece como nota embaixo do
   *    nome da empresa na lista expandida — não muda a contagem.
   *  - Análise que atende duas contratantes ao mesmo tempo conta 1x em CADA uma delas. */
  type PsicoKind = 'ok' | 'restr' | 'orientativo' | 'nao' | 'na'

  /** Resultado psicossocial de UMA análise para UMA contratante (null = não avaliado ali).
   *  `itensPsicoA` = itens psicossociais da análise (itensDaAnalise ∩ itensPsicossociaisPgr). */
  function psicoNaContratante(a: AnaliseRow, cid: string, itensPsicoA: ChecklistItem[]): { kind: PsicoKind; nota: string } | null {
    const c = getC(cid)
    if (!c) return null
    const kindDe = (i: ChecklistItem, r: StatusResp): PsicoKind =>
      r === 'ok' ? 'ok' : r === 'restricao' ? 'restr' : r === 'nao' ? (i.critico ? 'nao' : 'orientativo') : 'na'
    const KIND_LABEL: Record<PsicoKind, string> = { ok: 'conforme', restr: 'restrição', orientativo: 'orientativo', nao: 'reprovação', na: 'N/A' }
    const avaliados = itensPsicoA
      .filter(i => c.itens.some(l => l.itemId === i.id) && a.dados.respostas[i.id]?.status)
      .map(i => ({ i, kind: kindDe(i, a.dados.respostas[i.id]!.status as StatusResp) }))
    if (!avaliados.length) return null
    const validos = avaliados.filter(x => x.kind !== 'na')
    const decisor = validos.find(x => x.i.escopo === 'especifico') ?? validos[0]
    const kind: PsicoKind = decisor?.kind ?? 'na'
    const nota = decisor
      ? validos.filter(x => x !== decisor && x.kind !== kind).map(x => `${x.i.escopo === 'especifico' ? x.i.titulo : 'NR-01 geral'}: ${KIND_LABEL[x.kind]}`).join('; ')
      : ''
    return { kind, nota }
  }

  function psicoSituacoes(lista: AnaliseRow[]) {
    if (!catalog) return []
    const idsPsico = new Set(itensPsicossociaisPgr().map(i => i.id))
    if (!idsPsico.size) return []

    type Sit = { empKey: string; empresa: string; cid: string; kind: PsicoKind; nota: string; data: string; upd: string }
    const ultima = new Map<string, Sit>()
    lista.forEach(a => {
      const itensA = itensDaAnalise(a.dados).filter(i => idsPsico.has(i.id))
      if (!itensA.length) return
      const empKey = (a.cnpj || '').replace(/\D/g, '') || (a.empresa || '').trim().toUpperCase()
      const data = a.data_final || a.dados.data || ''
      a.dados.contratanteIds.forEach(cid => {
        // Com uma contratante filtrada, só ela entra — filtrar Jungheinrich não pode trazer a
        // linha de Marcopolo só porque a mesma análise atende as duas.
        if (bancoContratante && cid !== bancoContratante) return
        const r = psicoNaContratante(a, cid, itensA)
        if (!r) return
        const { kind, nota } = r
        const k = empKey + '|' + cid
        const atual = ultima.get(k)
        if (atual && (atual.data > data || (atual.data === data && atual.upd >= a.updated_at))) return
        ultima.set(k, { empKey, empresa: a.empresa, cid, kind, nota, data, upd: a.updated_at })
      })
    })
    return Array.from(ultima.values())
  }

  /** Tabela por contratante da aba Psicossociais — cada empresa conta 1x por contratante,
   *  pelo último status (ver `psicoSituacoes`). */
  function relatorioPsicossocial(lista: AnaliseRow[]) {
    if (!catalog) return []
    type Bucket = { ok: number; nao: number; orientativo: number; na: number; restr: number; empresasNao: EmpresaNota[]; empresasOrientativo: EmpresaNota[]; empresasOk: EmpresaNota[]; empresasRestr: EmpresaNota[] }
    const novoBucket = (): Bucket => ({ ok: 0, nao: 0, orientativo: 0, na: 0, restr: 0, empresasNao: [], empresasOrientativo: [], empresasOk: [], empresasRestr: [] })
    const porContratante = new Map<string, Bucket>()
    psicoSituacoes(lista).forEach(s => {
      const b = porContratante.get(s.cid) ?? novoBucket()
      const nome: EmpresaNota = { empresa: s.empresa, nota: s.nota }
      if (s.kind === 'ok') { b.ok++; b.empresasOk.push(nome) }
      else if (s.kind === 'nao') { b.nao++; b.empresasNao.push(nome) }
      else if (s.kind === 'orientativo') { b.orientativo++; b.empresasOrientativo.push(nome) }
      else if (s.kind === 'restr') { b.restr++; b.empresasRestr.push(nome) }
      else b.na++
      porContratante.set(s.cid, b)
    })
    return catalog.contratantes.flatMap(c => {
      const b = porContratante.get(c.id)
      if (!b) return []
      const tot = b.ok + b.nao + b.orientativo + b.restr + b.na
      if (!tot) return []
      return [{ c, ...b, tot }]
    }).sort((a, b) => b.nao - a.nao)
  }

  /** Os 6 cartões de resumo da aba Psicossociais — por EMPRESA, não por contratante: cada
   *  empresa conta 1x, pelo status da análise mais recente dela. Se essa análise atende
   *  mais de uma contratante com resultados diferentes, vale o pior (reprovação > restrição >
   *  orientativo > conforme). Por isso o topo pode ser menor que a soma da tabela: a mesma
   *  empresa aparece em cada contratante que atende. O 6º cartão vira "Não aplicável". */
  function psicoStats(lista: AnaliseRow[]) {
    const peso: Record<PsicoKind, number> = { na: 0, ok: 1, orientativo: 2, restr: 3, nao: 4 }
    const porEmpresa = new Map<string, { data: string; upd: string; kind: PsicoKind }>()
    psicoSituacoes(lista).forEach(s => {
      const atual = porEmpresa.get(s.empKey)
      const maisNova = !atual || s.data > atual.data || (s.data === atual.data && s.upd > atual.upd)
      const mesma = atual && s.data === atual.data && s.upd === atual.upd
      if (maisNova) porEmpresa.set(s.empKey, { data: s.data, upd: s.upd, kind: s.kind })
      else if (mesma && peso[s.kind] > peso[atual.kind]) atual.kind = s.kind
    })
    const conta = (k: PsicoKind) => Array.from(porEmpresa.values()).filter(e => e.kind === k).length
    const apr = conta('ok'), comRestricao = conta('restr'), comOrientativo = conta('orientativo'), reprovadas = conta('nao')
    return { tot: apr + comRestricao + comOrientativo + reprovadas, apr, comRestricao, comOrientativo, reprovadas, naoAplicavel: conta('na') }
  }

  // ── Concessões de prazo extra (psicossociais) ──

  const nomeContratanteConcessao = (c: ConcessaoPsico) => nomeC(getC(c.contratante_id)) || c.contratante_nome || '(contratante removida)'

  /** Análise que tira a empresa da concessão: finalizada a partir do dia da autorização, da mesma
   *  empresa e contratante, sem reprovação, e com o psicossocial daquela contratante conforme ou
   *  aprovado com restrição (mesma regra da aba Psicossociais — ver psicoNaContratante). */
  function analiseQueEncerraConcessao(c: ConcessaoPsico): AnaliseRow | undefined {
    const idsPsico = new Set(itensPsicossociaisPgr().map(i => i.id))
    return finalizadas
      .filter(a => {
        const data = a.data_final || a.dados.data || ''
        if (data < c.data_autorizacao || !mesmaEmpresa(a, c) || !a.dados.contratanteIds.includes(c.contratante_id)) return false
        if (statusAnalise(a).k === 'reprovada') return false
        const p = psicoNaContratante(a, c.contratante_id, itensDaAnalise(a.dados).filter(i => idsPsico.has(i.id)))
        return p?.kind === 'ok' || p?.kind === 'restr'
      })
      .sort((x, y) => (x.data_final || x.dados.data || '').localeCompare(y.data_final || y.dados.data || ''))[0]
  }

  // Encerramento automático — roda ao carregar e sempre que uma análise é finalizada (finalizadas
  // muda). Grava no banco e deixa um aviso no topo do módulo explicando por que saiu da lista.
  useEffect(() => {
    if (!catalog) return
    const aEncerrar = concessoes.flatMap(c => {
      if (c.encerrada_em || encerrandoRef.current.has(c.id)) return []
      const a = analiseQueEncerraConcessao(c)
      return a ? [{ c, a }] : []
    })
    if (!aEncerrar.length) return
    aEncerrar.forEach(({ c }) => encerrandoRef.current.add(c.id))
    Promise.all(aEncerrar.map(({ c, a }) =>
      fetch(`/api/workflow-programas/concessoes/${c.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ encerrada_em: new Date().toISOString(), encerrada_motivo: 'checklist_aprovado', encerrada_analise_id: a.id }),
      }).then(r => (r.ok ? r.json() as Promise<ConcessaoPsico> : null)).catch(() => null),
    )).then(rows => {
      const salvos = rows.filter((r): r is ConcessaoPsico => !!r)
      if (!salvos.length) return
      setConcessoes(prev => prev.map(c => salvos.find(r => r.id === c.id) ?? c))
      setAvisosEncerradas(prev => [...prev, ...aEncerrar.filter(x => salvos.some(r => r.id === x.c.id)).map(({ c, a }) => ({
        id: c.id,
        texto: `${c.empresa} — ${nomeContratanteConcessao(c)}: saiu da concessão de prazo dos psicossociais (prazo concedido até ${fmtD(c.prazo_concedido)}) porque o novo checklist, finalizado em ${fmtD(a.data_final || a.dados.data)}, foi aprovado com o psicossocial em conformidade.`,
      }))])
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [concessoes, finalizadas, catalog])

  function novaConcessao() {
    setModalConcessao({ empresa: '', cnpj: '', contratante_id: '', autorizado_por: '', data_autorizacao: hoje(), prazo_original: '', prazo_concedido: '', obs: '' })
  }
  function editarConcessao(c: ConcessaoPsico) {
    const { id, empresa, cnpj, contratante_id, autorizado_por, data_autorizacao, prazo_original, prazo_concedido, obs } = c
    setModalConcessao({ id, empresa, cnpj, contratante_id, autorizado_por, data_autorizacao, prazo_original: prazoPsicoPadrao(getC(contratante_id)) || prazo_original, prazo_concedido, obs })
  }
  async function salvarConcessao() {
    if (!modalConcessao) return
    const d = { ...modalConcessao, prazo_original: prazoPsicoPadrao(getC(modalConcessao.contratante_id)) || modalConcessao.prazo_original }
    if (!d.empresa.trim()) { showToast('Informe a empresa terceira'); return }
    if (!d.contratante_id) { showToast('Selecione a contratante que autorizou'); return }
    if (!d.data_autorizacao) { showToast('Informe o dia da autorização'); return }
    if (!d.prazo_original || !d.prazo_concedido) { showToast('Informe o prazo original e o prazo concedido'); return }
    if (d.prazo_concedido <= d.prazo_original) { showToast('O prazo concedido precisa ser depois do prazo original'); return }
    const body = JSON.stringify({ ...d, empresa: d.empresa.trim(), contratante_nome: nomeC(getC(d.contratante_id)) })
    const res = d.id
      ? await fetch(`/api/workflow-programas/concessoes/${d.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body })
      : await fetch('/api/workflow-programas/concessoes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
    if (!res.ok) {
      const err = await res.json().catch(() => null)
      showToast(err?.error ? `Não foi possível salvar: ${err.error}` : 'Não foi possível salvar a concessão')
      return
    }
    const row: ConcessaoPsico = await res.json()
    setConcessoes(prev => (d.id ? prev.map(c => (c.id === row.id ? row : c)) : [row, ...prev]))
    setModalConcessao(null)
    showToast(d.id ? 'Concessão atualizada' : 'Concessão registrada')
  }
  async function alterarEncerramento(c: ConcessaoPsico, encerrar: boolean) {
    if (encerrar && !confirm(`Encerrar manualmente a concessão de ${c.empresa}?`)) return
    const res = await fetch(`/api/workflow-programas/concessoes/${c.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encerrar
        ? { encerrada_em: new Date().toISOString(), encerrada_motivo: 'manual', encerrada_analise_id: null }
        : { encerrada_em: null, encerrada_motivo: null, encerrada_analise_id: null }),
    })
    if (!res.ok) { showToast('Não foi possível alterar a concessão'); return }
    const row: ConcessaoPsico = await res.json()
    // Reativada: deixa o encerramento automático avaliar de novo.
    if (!encerrar) encerrandoRef.current.delete(c.id)
    setConcessoes(prev => prev.map(x => (x.id === row.id ? row : x)))
    showToast(encerrar ? 'Concessão encerrada' : 'Concessão reativada')
  }
  async function excluirConcessao(c: ConcessaoPsico) {
    if (!confirm(`Excluir definitivamente a concessão de ${c.empresa}?`)) return
    const res = await fetch(`/api/workflow-programas/concessoes/${c.id}`, { method: 'DELETE' })
    if (!res.ok) { showToast('Sem permissão para excluir'); return }
    setConcessoes(prev => prev.filter(x => x.id !== c.id))
    showToast('Concessão excluída')
  }

  function exportarCsv() {
    const lista = bancoFiltrado
    const linhas: string[][] = [['Empresa', 'CNPJ', 'Contratante', 'Documentos', 'Data análise', 'Finalizada', 'Item', 'Documento', 'Resultado', 'Observação', 'Uso de IA', 'Itens ajustados']]
    lista.forEach(a => {
      const nomesC = nomesContratantes(a.dados.contratanteIds)
      const uso = usoDaAnalise(a)
      itensDaAnalise(a.dados).forEach(i => {
        const r = a.dados.respostas[i.id]
        linhas.push([
          a.empresa, a.cnpj, nomesC, (a.dados.documentos || []).join(' '), fmtD(a.dados.data), fmtD(a.data_final || a.dados.data),
          i.titulo, i.documento, resultadoItem(i, r).label, r?.obs ? htmlToPlainText(r.obs) : '',
          ORIGEM_LABEL[uso.origem].replace(/^\S+ /, ''), uso.itens_alterados === null ? '' : String(uso.itens_alterados),
        ])
      })
    })
    const csv = '﻿' + linhas.map(l => l.map(v => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(';')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    const el = document.createElement('a')
    el.href = url; el.download = 'gt3-banco-pgr-pcmso.csv'; el.click(); URL.revokeObjectURL(url)
    showToast('CSV exportado')
  }

  // ── Relatórios (PDF / Excel / HTML) sobre itens específicos ──
  // Só os itens marcados no modal "Gerar relatórios", sobre o mesmo filtro do Banco
  // (bancoFiltrado). Colunas, agrupamento, ordem e filtros vêm da RelatorioConfig.

  function montarLinhasRelatorio(lista: AnaliseRow[], itemIds: Set<string>): RelLinha[] {
    if (!catalog) return []
    const ordemItem = new Map(ordenarPorDocumento(catalog.itens).map((i, n) => [i.id, n]))
    const sitLabel = Object.fromEntries(REL_SITUACOES.map(s => [s.k, s.label])) as Record<RelSituacao, string>
    const linhas: RelLinha[] = []
    lista.forEach(a => {
      const sit = statusAnalise(a).k as RelSituacao
      const contratantes = a.dados.contratanteIds.map(id => nomeC(getC(id))).filter(Boolean)
      itensDaAnalise(a.dados).filter(i => itemIds.has(i.id)).forEach(i => {
        const r = a.dados.respostas[i.id]
        const base = resultadoItem(i, r)
        const res: RelResultado = i.tipo === 'opcoes'
          ? (base.tone === 'ok' ? 'ok' : 'na')
          : r?.status === 'ok' ? 'ok' : r?.status === 'restricao' ? 'restr' : r?.status === 'nao' ? (i.critico ? 'reprov' : 'orient') : 'na'
        linhas.push({
          res, sit, contratantes,
          itemOrdem: ordemItem.get(i.id) ?? 9999,
          dataOrd: a.data_final || a.dados.data || '',
          v: {
            empresa: a.empresa || '(sem nome)', cnpj: a.cnpj || '', contratante: contratantes.join(', '),
            documentos: (a.dados.documentos || []).join(' '), situacao: sitLabel[sit] ?? '', analista: a.dados.responsavel || '',
            data: fmtD(a.dados.data), finalizada: fmtD(a.data_final || a.dados.data),
            setores: (a.dados.setoresAtuacao || []).join(', '),
            reincidencia: a.dados.reincidencia === 'nova' ? 'Nova' : a.dados.reincidencia === 'reincidente' ? 'Reincidente' : '',
            item: i.titulo, docItem: i.documento, critico: i.critico ? 'Sim' : 'Não',
            resultado: res === 'orient' ? 'Não conforme (orientativo)' : base.label,
            obs: r?.obs ? htmlToPlainText(r.obs) : '',
          },
        })
      })
    })
    return linhas
  }

  /** Quantas linhas o relatório terá com esta seleção/config — prévia no rodapé do modal. */
  function contarLinhasRelatorio(itemIds: Set<string>, cfg: RelatorioConfig): number {
    return relFiltrar(montarLinhasRelatorio(bancoFiltrado, itemIds), cfg).length
  }

  function abrirRelatorioModal() {
    // Configuração e itens da última vez ficam guardados neste navegador.
    let salvo: { cfg?: Partial<RelatorioConfig>; itens?: string[] } = {}
    try { salvo = JSON.parse(localStorage.getItem(RELATORIO_CFG_STORAGE) || '{}') } catch { /* sem storage */ }
    const idsValidos = new Set(catalog?.itens.map(i => i.id) ?? [])
    setRelatorioCfg({ ...RELATORIO_CFG_PADRAO, ...(salvo.cfg ?? {}) })
    setRelatorioItensSel(new Set((salvo.itens ?? []).filter(id => idsValidos.has(id))))
    setModalRelatorio(true)
  }
  function lembrarRelatorio(itemIds: Set<string>, cfg: RelatorioConfig) {
    try { localStorage.setItem(RELATORIO_CFG_STORAGE, JSON.stringify({ cfg, itens: Array.from(itemIds) })) } catch { /* sem storage */ }
  }

  function prepararRelatorio(lista: AnaliseRow[], itemIds: Set<string>, cfg: RelatorioConfig) {
    const linhas = relFiltrar(montarLinhasRelatorio(lista, itemIds), cfg)
    if (!linhas.length) { showToast('Nenhuma linha com os itens e filtros escolhidos'); return null }
    return { linhas, grupos: relAgrupar(linhas, cfg), cols: relColunasVisiveis(cfg) }
  }
  const nomeArquivoRelatorio = (cfg: RelatorioConfig) =>
    (cfg.titulo.trim() || 'Relatório Workflow Programas').replace(/[\\/:*?"<>|]/g, '-').slice(0, 120)

  /** O título da config vira o título da impressão — é o nome sugerido ao salvar o PDF. */
  function exportarRelatorioPdf(lista: AnaliseRow[], itemIds: Set<string>, cfg: RelatorioConfig) {
    const prep = prepararRelatorio(lista, itemIds, cfg)
    if (!prep) return
    const { linhas, grupos, cols } = prep
    const titulo = cfg.titulo.trim() || RELATORIO_CFG_PADRAO.titulo
    const colgroupHtml = `<colgroup>${relLarguras(cols).map(w => `<col style="width:${w}">`).join('')}</colgroup>`
    const theadHtml = `<thead><tr>${cols.map(c => `<th>${escapeHtml(REL_COL_LABEL[c])}</th>`).join('')}</tr></thead>`
    const celula = (l: RelLinha, c: RelColKey) => {
      const cor = relCorCelula(l, c)
      return cor && l.v[c]
        ? `<td><span class="badge" style="background:${cor.bg};color:${cor.fg}">${escapeHtml(l.v[c])}</span></td>`
        : `<td>${escapeHtml(l.v[c])}</td>`
    }
    const gruposHtml = grupos.map(g => `<div class="grupo">
        ${g.titulo ? `<div class="grupo-titulo">${escapeHtml(g.titulo)}</div><div class="grupo-meta">${g.linhas.length} linha(s) · ${escapeHtml(relResumo(g.linhas))}</div>` : ''}
        <table>${colgroupHtml}${theadHtml}<tbody>${g.linhas.map(l => '<tr>' + cols.map(c => celula(l, c)).join('') + '</tr>').join('')}</tbody></table>
      </div>`).join('')
    const filtros = relDescricaoFiltros(cfg)
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(titulo)}</title><style>
      @page { size: landscape; margin: 12mm; }
      body{ font-family: Arial, Helvetica, sans-serif; color: #1B2432; }
      h1{ font-size: 15px; margin: 0 0 2px; }
      p.sub{ font-size: 10.5px; color: #6B7A90; margin: 0 0 4px; }
      .resumo{ font-size: 10.5px; margin: 0 0 14px; }
      .grupo{ margin-bottom: 14px; }
      .grupo-titulo{ font-size: 12.5px; font-weight: 700; color: #1E3A70; background: #E8EEF9; padding: 5px 8px; border-radius: 4px 4px 0 0; page-break-after: avoid; }
      .grupo-meta{ font-size: 9.5px; color: #6B7A90; padding: 3px 8px; border: 1px solid #E8EEF9; border-top: none; page-break-after: avoid; }
      table{ width: 100%; border-collapse: collapse; font-size: 9.5px; margin-top: 2px; table-layout: fixed; }
      thead{ display: table-header-group; }
      tr{ page-break-inside: avoid; }
      th, td{ border: 1px solid #B9C2D0; padding: 4px 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
      th{ background: #F4F6FA; font-weight: 700; color: #1E3A70; }
      tr:nth-child(even) td{ background: #FAFBFD; }
      .badge{ display: inline-block; padding: 1px 7px; border-radius: 99px; font-weight: 700; }
    </style></head><body>
      <h1>${escapeHtml(titulo)}</h1>
      <p class="sub">${linhas.length} linha(s)${cfg.agrupar !== 'nenhum' ? ` em ${grupos.length} grupo(s) por ${escapeHtml(REL_AGRUPAR_LABEL[cfg.agrupar].toLowerCase())}` : ''} · gerado em ${new Date().toLocaleString('pt-BR')}${filtros ? ' · ' + escapeHtml(filtros) : ''}</p>
      <p class="resumo">${escapeHtml(relResumo(linhas))}</p>
      ${gruposHtml}
    </body></html>`
    // Impressão via iframe isolado (mesmo padrão de app/atas-contratantes/AtasContratantesClient.tsx
    // printAtaPdf) — sai limpo, sem a interface do app, sem depender de bloqueador de pop-up.
    const iframe = document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
    document.body.appendChild(iframe)
    const doc = iframe.contentWindow?.document
    if (!doc) { document.body.removeChild(iframe); return }
    doc.open(); doc.write(html); doc.close()
    const trigger = () => {
      const win = iframe.contentWindow
      if (!win) return
      // Alguns navegadores sugerem o nome do PDF pelo título da página principal, não do iframe.
      const tituloOriginal = document.title
      document.title = titulo
      win.focus(); win.print()
      document.title = tituloOriginal
      setTimeout(() => { if (iframe.parentNode) document.body.removeChild(iframe) }, 1500)
    }
    if (doc.readyState === 'complete') setTimeout(trigger, 150)
    else iframe.onload = () => setTimeout(trigger, 150)
  }

  /** Aba "Dados": tabela única com autofiltro do Excel (filtra por qualquer coluna lá dentro).
   *  Com agrupamento escolhido, uma 2ª aba repete os dados em seções, como no PDF. */
  async function exportarRelatorioExcel(lista: AnaliseRow[], itemIds: Set<string>, cfg: RelatorioConfig) {
    const prep = prepararRelatorio(lista, itemIds, cfg)
    if (!prep) return
    const { linhas, grupos, cols } = prep
    const { Workbook } = await import('exceljs')
    const wb = new Workbook()
    wb.creator = 'GT3 Sistema'
    wb.created = new Date()
    const bordaFina = { style: 'thin' as const, color: { argb: 'FFB9C2D0' } }
    const borda = { top: bordaFina, left: bordaFina, bottom: bordaFina, right: bordaFina }
    const argb = (hex: string) => 'FF' + hex.replace('#', '').toUpperCase()
    const larguraExcel = (c: RelColKey) => Math.max(10, Math.round((REL_COLUNAS.find(x => x.key === c)?.peso ?? 10) * 2))
    const titulo = cfg.titulo.trim() || RELATORIO_CFG_PADRAO.titulo
    const filtros = relDescricaoFiltros(cfg)

    function cabecalho(ws: import('exceljs').Worksheet, colsAba: RelColKey[], linha: number) {
      colsAba.forEach((c, idx) => {
        const cell = ws.getCell(linha, idx + 1)
        cell.value = REL_COL_LABEL[c]
        cell.font = { bold: true, color: { argb: 'FF1E3A70' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF9' } }
        cell.border = borda
        cell.alignment = { vertical: 'middle', wrapText: true }
      })
    }
    function escreverLinha(ws: import('exceljs').Worksheet, colsAba: RelColKey[], l: RelLinha, linha: number) {
      colsAba.forEach((c, idx) => {
        const cell = ws.getCell(linha, idx + 1)
        cell.value = l.v[c]
        cell.alignment = { vertical: 'top', wrapText: true }
        cell.border = borda
        const cor = relCorCelula(l, c)
        if (cor) {
          cell.font = { bold: true, color: { argb: argb(cor.fg) } }
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(cor.bg) } }
        }
      })
    }
    function topo(ws: import('exceljs').Worksheet, numCols: number) {
      const t = ws.getCell(1, 1)
      t.value = titulo
      ws.mergeCells(1, 1, 1, Math.max(numCols, 1))
      t.font = { bold: true, size: 13, color: { argb: 'FF1E3A70' } }
      const s = ws.getCell(2, 1)
      s.value = `${linhas.length} linha(s) · ${relResumo(linhas)} · gerado em ${new Date().toLocaleString('pt-BR')}${filtros ? ' · ' + filtros : ''}`
      ws.mergeCells(2, 1, 2, Math.max(numCols, 1))
      s.font = { italic: true, size: 9, color: { argb: 'FF6B7A90' } }
    }

    // Aba de dados: todas as colunas escolhidas (inclusive a do agrupamento), uma linha por item.
    const colsDados = cfg.colunas.length ? cfg.colunas : cols
    const wsDados = wb.addWorksheet('Dados')
    colsDados.forEach((c, idx) => { wsDados.getColumn(idx + 1).width = larguraExcel(c) })
    topo(wsDados, colsDados.length)
    cabecalho(wsDados, colsDados, 4)
    relOrdenar(linhas, cfg.ordem).forEach((l, n) => escreverLinha(wsDados, colsDados, l, 5 + n))
    wsDados.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + linhas.length, column: colsDados.length } }
    wsDados.views = [{ state: 'frozen', ySplit: 4 }]

    if (cfg.agrupar !== 'nenhum') {
      const ws = wb.addWorksheet(`Por ${REL_AGRUPAR_LABEL[cfg.agrupar].replace(/[[\]:*?/\\]/g, '-')}`.slice(0, 31))
      cols.forEach((c, idx) => { ws.getColumn(idx + 1).width = larguraExcel(c) })
      topo(ws, cols.length)
      let rowNum = 4
      grupos.forEach(g => {
        const tituloCell = ws.getCell(rowNum, 1)
        tituloCell.value = `${g.titulo}   (${g.linhas.length} · ${relResumo(g.linhas)})`
        ws.mergeCells(rowNum, 1, rowNum, cols.length)
        tituloCell.font = { bold: true, size: 11, color: { argb: 'FF1E3A70' } }
        tituloCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF9' } }
        rowNum++
        cabecalho(ws, cols, rowNum)
        rowNum++
        g.linhas.forEach(l => { escreverLinha(ws, cols, l, rowNum); rowNum++ })
        rowNum++ // linha em branco separando o próximo grupo
      })
    }

    const buf = await wb.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const el = document.createElement('a')
    el.href = url; el.download = `${nomeArquivoRelatorio(cfg)}.xlsx`; el.click(); URL.revokeObjectURL(url)
    showToast('Excel exportado')
  }

  /** HTML autocontido (sem dependências externas). Leva TODAS as linhas dos itens escolhidos,
   *  e a config vira só o estado inicial: lá dentro dá para filtrar (resultado, situação,
   *  empresa, contratante, item, documento, texto livre), reagrupar, reordenar (inclusive
   *  clicando no cabeçalho), mostrar/ocultar colunas, recolher grupos e baixar o CSV filtrado. */
  function exportarRelatorioHtml(lista: AnaliseRow[], itemIds: Set<string>, cfg: RelatorioConfig) {
    const todas = montarLinhasRelatorio(lista, itemIds)
    if (!relFiltrar(todas, cfg).length) { showToast('Nenhuma linha com os itens e filtros escolhidos'); return }
    const titulo = cfg.titulo.trim() || RELATORIO_CFG_PADRAO.titulo
    // Escapa "</script" — sem isso, uma observação com esse trecho literal fecharia a tag
    // <script> mais cedo e quebraria o HTML gerado.
    const json = (v: unknown) => JSON.stringify(v).replace(/<\/script/gi, '<\\/script')
    const dados = {
      linhas: todas.map(l => ({ v: l.v, r: l.res, s: l.sit, c: l.contratantes, o: l.itemOrdem, d: l.dataOrd })),
      colunas: REL_COLUNAS, resultados: REL_RESULTADOS, situacoes: REL_SITUACOES,
      agrupar: REL_AGRUPAR_LABEL, ordem: REL_ORDEM_LABEL, colDoGrupo: REL_COL_DO_GRUPO,
      cfg: { ...cfg, colunas: cfg.colunas.length ? cfg.colunas : RELATORIO_CFG_PADRAO.colunas },
    }
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(titulo)}</title><style>
*{box-sizing:border-box}
body{margin:0;font-family:"Segoe UI",Arial,sans-serif;background:#F4F6FA;color:#1B2432;font-size:13px}
header{padding:20px 24px 6px} h1{font-size:19px;margin:0 0 3px} .sub{color:#6B7A90;font-size:12.5px}
.painel{position:sticky;top:0;z-index:20;background:#F4F6FA;padding:10px 24px 12px;border-bottom:1px solid #E2E8F2}
.cards{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.card{border:1.5px solid transparent;border-radius:10px;padding:7px 12px;cursor:pointer;min-width:120px;user-select:none;background:#fff;box-shadow:0 1px 2px rgba(27,36,50,.06)}
.card b{display:block;font-size:19px;line-height:1.15} .card span{font-size:11px;text-transform:uppercase;letter-spacing:.04em}
.card.off{opacity:.38}
.linha{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px;align-items:end}
.campo label{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.05em;color:#6B7A90;font-weight:600;margin-bottom:3px}
.campo input,.campo select{width:100%;padding:6px 8px;border:1px solid #D5DDEA;border-radius:7px;font:inherit;font-size:12.5px;background:#fff}
.chips{display:flex;gap:5px;flex-wrap:wrap}
.chip{border:1px solid #D5DDEA;background:#fff;border-radius:99px;padding:3px 10px;font-size:11.5px;cursor:pointer;font-weight:600;user-select:none}
.acoes{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:10px}
.btn{border:1px solid #D5DDEA;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;font:inherit;font-size:12.5px}
.btn:hover{background:#E8EEF9} .contador{margin-left:auto;color:#6B7A90;font-size:12.5px}
.colmenu{position:relative;display:inline-block}
.colmenu .lista{position:absolute;top:110%;left:0;background:#fff;border:1px solid #D5DDEA;border-radius:8px;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:30;min-width:230px;max-height:340px;overflow:auto}
.colmenu .lista div{display:flex;align-items:center;gap:6px;padding:3px 4px;font-size:12.5px}
.colmenu .lista button{border:none;background:none;cursor:pointer;color:#6B7A90;padding:0 3px}
main{padding:14px 24px 40px}
details.grupo{margin-bottom:14px;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 1px 3px rgba(27,36,50,.08)}
details.grupo>summary{cursor:pointer;list-style:none;padding:9px 14px;background:#E8EEF9;color:#1E3A70;font-weight:700;font-size:13.5px;display:flex;gap:10px;align-items:baseline}
details.grupo>summary::-webkit-details-marker{display:none}
details.grupo>summary .meta{font-weight:400;font-size:11.5px;color:#6B7A90}
details.grupo>summary:before{content:"▾";color:#6B7A90} details.grupo:not([open])>summary:before{content:"▸"}
.tabela-unica{background:#fff;border-radius:10px;box-shadow:0 1px 3px rgba(27,36,50,.08);overflow:hidden}
table{width:100%;border-collapse:collapse;table-layout:fixed}
th,td{border-bottom:1px solid #E2E8F2;border-right:1px solid #EEF1F6;padding:7px 9px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
th{background:#F7F9FC;color:#1E3A70;font-size:11px;text-transform:uppercase;letter-spacing:.04em;cursor:pointer;user-select:none;white-space:normal}
th .seta{color:#9AA7BA;margin-left:3px} th.ord .seta{color:#2A4F96}
tbody tr:nth-child(even){background:#FAFBFD} tbody tr:hover{background:#F1F5FC}
.badge{display:inline-block;padding:2px 9px;border-radius:99px;font-weight:700;font-size:11.5px}
.vazio{padding:40px;text-align:center;color:#6B7A90}
@media (max-width:900px){.linha{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media print{.painel{display:none} body{background:#fff} details.grupo{box-shadow:none;border:1px solid #E2E8F2} th{cursor:default}}
</style></head><body>
<header><h1 id="titulo"></h1><div class="sub" id="sub"></div></header>
<div class="painel">
  <div class="cards" id="cards"></div>
  <div class="linha">
    <div class="campo"><label>Buscar</label><input id="fBusca" placeholder="Qualquer texto…"></div>
    <div class="campo"><label>Empresa</label><select id="fEmpresa"></select></div>
    <div class="campo"><label>Contratante</label><select id="fContratante"></select></div>
    <div class="campo"><label>Item</label><select id="fItem"></select></div>
    <div class="campo"><label>Documento</label><select id="fDoc"></select></div>
    <div class="campo"><label>Observação</label><select id="fObs"><option value="">Todas as linhas</option><option value="com">Só com observação</option><option value="sem">Só sem observação</option></select></div>
  </div>
  <div class="linha" style="margin-top:8px">
    <div class="campo" style="grid-column:span 3"><label>Situação da análise</label><div class="chips" id="fSit"></div></div>
    <div class="campo"><label>Agrupar por</label><select id="fAgrupar"></select></div>
    <div class="campo"><label>Ordenar por</label><select id="fOrdem"></select></div>
    <div class="campo"><label>Colunas</label><div class="colmenu"><button class="btn" id="btnCols" style="width:100%">Escolher colunas ▾</button><div class="lista" id="listaCols" hidden></div></div></div>
  </div>
  <div class="acoes">
    <button class="btn" id="btnLimpar">Limpar filtros</button>
    <button class="btn" id="btnAbrir">Expandir grupos</button>
    <button class="btn" id="btnFechar">Recolher grupos</button>
    <button class="btn" id="btnCsv">⬇ CSV do que está na tela</button>
    <button class="btn" id="btnImprimir">🖨 Imprimir / PDF</button>
    <span class="contador" id="contador"></span>
  </div>
</div>
<main id="conteudo"></main>
<script>
var D = ${json(dados)};
var TITULO = ${json(titulo)};
var GERADO = ${json(new Date().toLocaleString('pt-BR'))};
var st = {
  busca: '', empresa: '', contratante: '', item: '', doc: '', obs: D.cfg.somenteComObs ? 'com' : '',
  res: D.cfg.resultados.slice(), sit: D.cfg.situacoes.slice(),
  agrupar: D.cfg.agrupar, ordem: D.cfg.ordem, cols: D.cfg.colunas.slice(), sortCol: null, sortDir: 1
};
var INICIAL = JSON.parse(JSON.stringify(st));
function $(id){ return document.getElementById(id); }
function el(tag, attrs, txt){ var e = document.createElement(tag); if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]); if (txt != null) e.textContent = txt; return e; }
function achar(lista, k){ for (var i = 0; i < lista.length; i++) if (lista[i].k === k) return lista[i]; return null; }
function colDef(k){ for (var i = 0; i < D.colunas.length; i++) if (D.colunas[i].key === k) return D.colunas[i]; return null; }
function unicos(fn){ var m = {}; D.linhas.forEach(function(l){ fn(l).forEach(function(v){ if (v) m[v] = 1; }); }); return Object.keys(m).sort(function(a, b){ return a.localeCompare(b, 'pt-BR'); }); }
function opcoes(sel, vals, todos){ sel.innerHTML = ''; sel.appendChild(el('option', { value: '' }, todos)); vals.forEach(function(v){ sel.appendChild(el('option', { value: v }, v)); }); }

$('titulo').textContent = TITULO;
opcoes($('fEmpresa'), unicos(function(l){ return [l.v.empresa]; }), 'Todas');
opcoes($('fContratante'), unicos(function(l){ return l.c; }), 'Todas');
var itensOrd = {}; D.linhas.forEach(function(l){ itensOrd[l.v.item] = l.o; });
opcoes($('fItem'), Object.keys(itensOrd).sort(function(a, b){ return itensOrd[a] - itensOrd[b]; }), 'Todos');
opcoes($('fDoc'), unicos(function(l){ return [l.v.docItem]; }), 'Todos');
Object.keys(D.agrupar).forEach(function(k){ $('fAgrupar').appendChild(el('option', { value: k }, D.agrupar[k])); });
Object.keys(D.ordem).forEach(function(k){ $('fOrdem').appendChild(el('option', { value: k }, D.ordem[k])); });

function filtradasSem(ignorar){
  var q = st.busca.toLowerCase();
  return D.linhas.filter(function(l){
    if (ignorar !== 'res' && st.res.indexOf(l.r) === -1) return false;
    if (st.sit.indexOf(l.s) === -1) return false;
    if (st.empresa && l.v.empresa !== st.empresa) return false;
    if (st.contratante && l.c.indexOf(st.contratante) === -1) return false;
    if (st.item && l.v.item !== st.item) return false;
    if (st.doc && l.v.docItem !== st.doc) return false;
    if (st.obs === 'com' && !l.v.obs.trim()) return false;
    if (st.obs === 'sem' && l.v.obs.trim()) return false;
    if (q) { var achou = false; for (var k in l.v) if (String(l.v[k]).toLowerCase().indexOf(q) !== -1) { achou = true; break; } if (!achou) return false; }
    return true;
  });
}
var PESO_RES = { reprov: 0, orient: 1, restr: 2, ok: 3, na: 4 };
function ordenar(ls){
  return ls.slice().sort(function(a, b){
    if (st.sortCol) {
      var x = st.sortCol === 'resultado' ? PESO_RES[a.r] - PESO_RES[b.r] : st.sortCol === 'data' || st.sortCol === 'finalizada' ? a.d.localeCompare(b.d) : String(a.v[st.sortCol]).localeCompare(String(b.v[st.sortCol]), 'pt-BR');
      if (x) return x * st.sortDir;
    }
    var e = a.v.empresa.localeCompare(b.v.empresa, 'pt-BR'), i = a.o - b.o;
    if (st.ordem === 'data') return b.d.localeCompare(a.d) || e || i;
    if (st.ordem === 'resultado') return PESO_RES[a.r] - PESO_RES[b.r] || e || i;
    if (st.ordem === 'item') return i || e;
    return e || i;
  });
}
function agrupar(ls){
  if (st.agrupar === 'nenhum') return [{ t: '', ls: ls }];
  var mapa = {}, ordem = [];
  ls.forEach(function(l){
    var chaves = st.agrupar === 'empresa' ? [[l.v.empresa + '|' + l.v.cnpj, l.v.empresa + (l.v.cnpj ? ' — ' + l.v.cnpj : ''), l.v.empresa]]
      : st.agrupar === 'requisito' ? [[l.v.item, l.v.item + ' (' + l.v.docItem + ')', l.o]]
      : (l.c.length ? l.c : ['(sem contratante)']).map(function(c){ return [c, c, c]; });
    chaves.forEach(function(ch){
      if (!mapa[ch[0]]) { mapa[ch[0]] = { t: ch[1], ls: [], ord: ch[2] }; ordem.push(mapa[ch[0]]); }
      mapa[ch[0]].ls.push(l);
    });
  });
  return ordem.sort(function(a, b){ return typeof a.ord === 'number' ? a.ord - b.ord : String(a.ord).localeCompare(String(b.ord), 'pt-BR'); });
}
function resumo(ls){
  return D.resultados.map(function(r){ var n = ls.filter(function(l){ return l.r === r.k; }).length; return n ? n + ' ' + r.label.toLowerCase() : ''; }).filter(Boolean).join(' · ');
}
function colsVisiveis(){
  var g = D.colDoGrupo[st.agrupar];
  var c = st.cols.filter(function(k){ return k !== g; });
  return c.length ? c : st.cols;
}
function larguras(cols){
  var pesos = cols.map(function(k){ var d = colDef(k); return d ? d.peso : 10; });
  var soma = pesos.reduce(function(a, b){ return a + b; }, 0);
  return pesos.map(function(p){ return (p / soma * 100).toFixed(2) + '%'; });
}
function celula(l, k){
  var td = el('td'), cor = k === 'resultado' ? achar(D.resultados, l.r) : k === 'situacao' ? achar(D.situacoes, l.s) : null;
  if (cor && l.v[k]) { var b = el('span', { class: 'badge' }, l.v[k]); b.style.background = cor.bg; b.style.color = cor.fg; td.appendChild(b); }
  else td.textContent = l.v[k];
  return td;
}
function tabela(ls, cols, ws){
  var t = el('table'), cg = el('colgroup');
  ws.forEach(function(w){ var c = el('col'); c.style.width = w; cg.appendChild(c); });
  t.appendChild(cg);
  var tr = el('tr');
  cols.forEach(function(k){
    var th = el('th', null, colDef(k).label);
    var seta = el('span', { class: 'seta' }, st.sortCol === k ? (st.sortDir > 0 ? '▲' : '▼') : '↕');
    if (st.sortCol === k) th.className = 'ord';
    th.appendChild(seta);
    th.title = 'Ordenar por esta coluna';
    th.onclick = function(){ if (st.sortCol === k) { if (st.sortDir > 0) st.sortDir = -1; else st.sortCol = null; } else { st.sortCol = k; st.sortDir = 1; } render(); };
    tr.appendChild(th);
  });
  var th = el('thead'); th.appendChild(tr); t.appendChild(th);
  var tb = el('tbody');
  ls.forEach(function(l){ var r = el('tr'); cols.forEach(function(k){ r.appendChild(celula(l, k)); }); tb.appendChild(r); });
  t.appendChild(tb);
  return t;
}
function cards(){
  var base = filtradasSem('res'), wrap = $('cards');
  wrap.innerHTML = '';
  D.resultados.forEach(function(r){
    var n = base.filter(function(l){ return l.r === r.k; }).length;
    var c = el('div', { class: 'card' + (st.res.indexOf(r.k) === -1 ? ' off' : ''), title: 'Clique para mostrar/ocultar' });
    c.style.borderColor = r.fg + '55'; c.style.background = r.bg;
    var b = el('b', null, String(n)); b.style.color = r.fg;
    var s = el('span', null, r.label); s.style.color = r.fg;
    c.appendChild(b); c.appendChild(s);
    c.onclick = function(){ var i = st.res.indexOf(r.k); if (i === -1) st.res.push(r.k); else st.res.splice(i, 1); render(); };
    wrap.appendChild(c);
  });
}
function chipsSit(){
  var wrap = $('fSit'); wrap.innerHTML = '';
  D.situacoes.forEach(function(s){
    var on = st.sit.indexOf(s.k) !== -1;
    var c = el('span', { class: 'chip' }, s.label);
    c.style.background = on ? s.bg : '#fff'; c.style.color = on ? s.fg : '#9AA7BA'; c.style.borderColor = on ? s.fg + '55' : '#D5DDEA';
    c.onclick = function(){ var i = st.sit.indexOf(s.k); if (i === -1) st.sit.push(s.k); else st.sit.splice(i, 1); render(); };
    wrap.appendChild(c);
  });
}
function listaCols(){
  var wrap = $('listaCols'); wrap.innerHTML = '';
  var ordem = st.cols.concat(D.colunas.map(function(c){ return c.key; }).filter(function(k){ return st.cols.indexOf(k) === -1; }));
  ordem.forEach(function(k){
    var on = st.cols.indexOf(k) !== -1, linha = el('div');
    var cb = el('input', { type: 'checkbox' }); cb.checked = on;
    cb.onchange = function(){ if (cb.checked) st.cols.push(k); else if (st.cols.length > 1) st.cols.splice(st.cols.indexOf(k), 1); else cb.checked = true; render(); listaCols(); };
    linha.appendChild(cb); linha.appendChild(el('span', { style: 'flex:1' }, colDef(k).label));
    if (on) {
      var up = el('button', { title: 'Mover para a esquerda' }, '◀'), dn = el('button', { title: 'Mover para a direita' }, '▶');
      up.onclick = function(){ var i = st.cols.indexOf(k); if (i > 0) { st.cols.splice(i, 1); st.cols.splice(i - 1, 0, k); render(); listaCols(); } };
      dn.onclick = function(){ var i = st.cols.indexOf(k); if (i < st.cols.length - 1) { st.cols.splice(i, 1); st.cols.splice(i + 1, 0, k); render(); listaCols(); } };
      linha.appendChild(up); linha.appendChild(dn);
    }
    wrap.appendChild(linha);
  });
}
var ULTIMAS = [];
function render(){
  cards(); chipsSit();
  [['fBusca', 'busca'], ['fEmpresa', 'empresa'], ['fContratante', 'contratante'], ['fItem', 'item'], ['fDoc', 'doc'], ['fObs', 'obs'], ['fAgrupar', 'agrupar'], ['fOrdem', 'ordem']].forEach(function(p){
    if ($(p[0]).value !== st[p[1]]) $(p[0]).value = st[p[1]];
  });
  var ls = ordenar(filtradasSem());
  ULTIMAS = ls;
  var grupos = agrupar(ls), cols = colsVisiveis(), ws = larguras(cols), main = $('conteudo');
  main.innerHTML = '';
  if (!ls.length) main.appendChild(el('div', { class: 'vazio' }, 'Nenhuma linha corresponde aos filtros.'));
  else if (st.agrupar === 'nenhum') { var box = el('div', { class: 'tabela-unica' }); box.appendChild(tabela(ls, cols, ws)); main.appendChild(box); }
  else grupos.forEach(function(g){
    var d = el('details', { class: 'grupo', open: '' }), s = el('summary');
    s.appendChild(el('span', null, g.t)); s.appendChild(el('span', { class: 'meta' }, g.ls.length + ' linha(s) · ' + resumo(g.ls)));
    d.appendChild(s); d.appendChild(tabela(g.ls, cols, ws)); main.appendChild(d);
  });
  $('contador').textContent = ls.length + ' de ' + D.linhas.length + ' linha(s)' + (st.agrupar !== 'nenhum' && ls.length ? ' em ' + grupos.length + ' grupo(s)' : '');
  $('sub').textContent = 'Gerado em ' + GERADO + ' · ' + resumo(ls);
}
$('fBusca').oninput = function(){ st.busca = this.value; render(); };
[['fEmpresa', 'empresa'], ['fContratante', 'contratante'], ['fItem', 'item'], ['fDoc', 'doc'], ['fObs', 'obs'], ['fAgrupar', 'agrupar'], ['fOrdem', 'ordem']].forEach(function(p){
  $(p[0]).onchange = function(){ st[p[1]] = this.value; if (p[1] === 'ordem') st.sortCol = null; render(); };
});
$('btnCols').onclick = function(e){ e.stopPropagation(); var l = $('listaCols'); l.hidden = !l.hidden; if (!l.hidden) listaCols(); };
$('listaCols').onclick = function(e){ e.stopPropagation(); };
document.addEventListener('click', function(){ $('listaCols').hidden = true; });
$('btnLimpar').onclick = function(){ var cols = st.cols, ag = st.agrupar, ord = st.ordem; st = JSON.parse(JSON.stringify(INICIAL)); st.res = D.resultados.map(function(r){ return r.k; }); st.sit = D.situacoes.map(function(s){ return s.k; }); st.obs = ''; st.cols = cols; st.agrupar = ag; st.ordem = ord; render(); };
$('btnAbrir').onclick = function(){ document.querySelectorAll('details.grupo').forEach(function(d){ d.open = true; }); };
$('btnFechar').onclick = function(){ document.querySelectorAll('details.grupo').forEach(function(d){ d.open = false; }); };
$('btnImprimir').onclick = function(){ document.querySelectorAll('details.grupo').forEach(function(d){ d.open = true; }); window.print(); };
$('btnCsv').onclick = function(){
  var cols = st.cols;
  var linhas = [cols.map(function(k){ return colDef(k).label; })].concat(ULTIMAS.map(function(l){ return cols.map(function(k){ return l.v[k]; }); }));
  var csv = '\\ufeff' + linhas.map(function(r){ return r.map(function(v){ return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(';'); }).join('\\r\\n');
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = TITULO.replace(/[\\\\/:*?"<>|]/g, '-') + '.csv'; a.click();
};
render();
</script>
</body></html>`
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
    const el = document.createElement('a')
    el.href = url; el.download = `${nomeArquivoRelatorio(cfg)}.html`; el.click(); URL.revokeObjectURL(url)
    showToast('HTML interativo exportado')
  }

  /** Excel com o checklist que cada contratante vê em "Nova análise" — uma aba por contratante.
   *  Sem `ids`, exporta todas as cadastradas. */
  async function exportarChecklistContratantes(ids?: string[]) {
    if (!catalog) return
    const lista = ids ? catalog.contratantes.filter(c => ids.includes(c.id)) : catalog.contratantes
    if (!lista.length) { showToast('Nenhuma contratante cadastrada'); return }
    const { Workbook } = await import('exceljs')
    const wb = new Workbook()
    wb.creator = 'GT3 Sistema'
    wb.created = new Date()
    const bordaFina = { style: 'thin' as const, color: { argb: 'FFB9C2D0' } }
    const colunas = ['Documento', 'Item', 'Descrição', 'Crítico', 'Escopo', 'Aparece quando', 'Respostas possíveis', 'Texto não conforme', 'Texto de reprovação']
    const larguras = [12, 40, 44, 9, 12, 34, 36, 32, 32]
    const ordemCatalogo = new Map(catalog.itens.map((i, idx) => [i.id, idx]))
    const rotuloValor = (pai: ChecklistItem, valor: string) =>
      pai.tipo === 'opcoes' ? (pai.opcoes.find(o => o.id === valor)?.label || valor) : (STATUS_LABELS[valor as Exclude<StatusResp, ''>] || valor)
    const nomesAbas = new Set<string>()
    lista.forEach(c => {
      // Nome de aba: até 31 caracteres, sem []:*?/\ e único no arquivo.
      const base = nomeC(c).replace(/[[\]:*?/\\]/g, '-').slice(0, 31) || 'Contratante'
      let nomeAba = base
      for (let n = 2; nomesAbas.has(nomeAba.toLowerCase()); n++) nomeAba = `${base.slice(0, 27)} (${n})`
      nomesAbas.add(nomeAba.toLowerCase())
      const ws = wb.addWorksheet(nomeAba)
      larguras.forEach((w, idx) => { ws.getColumn(idx + 1).width = w })

      const titulo = ws.getCell(1, 1)
      titulo.value = `Checklist — ${nomeC(c)}`
      ws.mergeCells(1, 1, 1, colunas.length)
      titulo.font = { bold: true, size: 12, color: { argb: 'FF1E3A70' } }
      titulo.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF9' } }
      const meta = ws.getCell(2, 1)
      meta.value = `${c.itens.length} item(ns) vinculado(s)${c.obs ? '   ·   ' + c.obs : ''}   ·   gerado em ${new Date().toLocaleString('pt-BR')}`
      ws.mergeCells(2, 1, 2, colunas.length)
      meta.font = { italic: true, size: 9, color: { argb: 'FF6B7A90' } }
      colunas.forEach((h, idx) => {
        const cell = ws.getCell(3, idx + 1)
        cell.value = h
        cell.font = { bold: true, color: { argb: 'FF1E3A70' } }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF9' } }
        cell.border = { top: bordaFina, left: bordaFina, bottom: bordaFina, right: bordaFina }
      })

      const itens = c.itens
        .map(l => ({ item: getI(l.itemId), textoLink: l.textoId }))
        .filter((x): x is { item: ChecklistItem; textoLink: string | null } => !!x.item)
        .sort((x, y) => DOC_ORDER.indexOf(x.item.documento) - DOC_ORDER.indexOf(y.item.documento)
          || (ordemCatalogo.get(x.item.id) ?? 0) - (ordemCatalogo.get(y.item.id) ?? 0))
      itens.forEach(({ item: i, textoLink }, n) => {
        const pai = i.condicaoItemId && i.condicaoValor ? getI(i.condicaoItemId) : undefined
        const respostas = i.tipo === 'opcoes'
          ? i.opcoes.map(o => o.label + (o.padrao ? ' (padrão)' : '')).join(', ') + (i.multiplaEscolha ? ' — múltipla escolha' : '')
          : (i.statusOptions?.length ? i.statusOptions : DEFAULT_STATUS_OPTIONS).map(s => STATUS_LABELS[s as Exclude<StatusResp, ''>]).filter(Boolean).join(', ')
        const valores = [
          i.documento, i.titulo, i.descricao,
          i.critico ? 'Sim' : 'Não', i.escopo === 'especifico' ? 'Específico' : 'Base',
          pai ? `"${pai.titulo}" = ${rotuloValor(pai, i.condicaoValor)}` : 'Sempre',
          respostas,
          getT(textoLink || i.textoId)?.titulo || '',
          getR(i.textoReprovacaoId)?.titulo || '',
        ]
        valores.forEach((v, idx) => {
          const cell = ws.getCell(4 + n, idx + 1)
          cell.value = v
          cell.alignment = { vertical: 'top', wrapText: true }
          cell.border = { top: bordaFina, left: bordaFina, bottom: bordaFina, right: bordaFina }
          if (idx === 3 && i.critico) cell.font = { bold: true, color: { argb: 'FFD64545' } }
        })
      })
      ws.views = [{ state: 'frozen', ySplit: 3 }]
    })
    const buf = await wb.xlsx.writeBuffer()
    const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    const el = document.createElement('a')
    const nomeArquivo = lista.length === 1 ? `Checklist ${nomeC(lista[0]).replace(/[\\/:*?"<>|]/g, '-')}` : 'Checklist contratantes'
    el.href = url; el.download = `${nomeArquivo}.xlsx`; el.click(); URL.revokeObjectURL(url)
    showToast('Checklist exportado')
  }

  /** Checklists em Markdown — feito para colar/anexar numa conversa com o Claude e atualizar a
   *  base de avaliação: cada item com critério, se reprova/orienta, condição, respostas e o texto
   *  completo que entra no parecer. */
  function exportarChecklistMarkdown(ids: string[]) {
    if (!catalog) return
    const lista = catalog.contratantes.filter(c => ids.includes(c.id))
    if (!lista.length) { showToast('Marque ao menos uma contratante'); return }
    const ordemCatalogo = new Map(catalog.itens.map((i, idx) => [i.id, idx]))
    const plano = (html?: string) => htmlToPlainText(html || '').replace(/\n/g, '\n  > ')
    const rotuloValor = (pai: ChecklistItem, valor: string) =>
      pai.tipo === 'opcoes' ? (pai.opcoes.find(o => o.id === valor)?.label || valor) : (STATUS_LABELS[valor as Exclude<StatusResp, ''>] || valor)
    const linhas: string[] = [
      '# Checklists de avaliação — Workflow Programas (GT3)',
      '',
      `Gerado em ${new Date().toLocaleString('pt-BR')} · ${lista.length} contratante(s).`,
      '',
      'Como ler: cada contratante tem os itens verificados na análise dos programas (PGR, PCMSO, LTCAT e itens gerais).',
      '"Reprova" = marcar ✕ reprova o cadastro; "Orienta" = o cadastro segue aprovado e o texto entra como orientativo.',
      '',
    ]
    lista.forEach(c => {
      linhas.push(`## ${nomeC(c)}`, '')
      if (c.obs) linhas.push(`Observação da contratante: ${c.obs}`, '')
      const itens = c.itens
        .map(l => ({ item: getI(l.itemId), textoLink: l.textoId }))
        .filter((x): x is { item: ChecklistItem; textoLink: string | null } => !!x.item)
        .sort((x, y) => DOC_ORDER.indexOf(x.item.documento) - DOC_ORDER.indexOf(y.item.documento)
          || (ordemCatalogo.get(x.item.id) ?? 0) - (ordemCatalogo.get(y.item.id) ?? 0))
      DOC_ORDER.forEach(doc => {
        const doDoc = itens.filter(x => x.item.documento === doc)
        if (!doDoc.length) return
        linhas.push(`### ${doc === 'GERAL' ? 'Itens gerais' : doc}`, '')
        doDoc.forEach(({ item: i, textoLink }, n) => {
          const pai = i.condicaoItemId && i.condicaoValor ? getI(i.condicaoItemId) : undefined
          linhas.push(`${n + 1}. **${i.titulo}**`)
          if (i.descricao) linhas.push(`   - Critério: ${i.descricao}`)
          if (i.tipo === 'opcoes') {
            linhas.push(`   - Tipo: lista de opções${i.multiplaEscolha ? ' (múltipla escolha)' : ''} → variável {{${i.variavel}}}`)
            i.opcoes.forEach(o => linhas.push(`   - Opção "${o.label}"${o.padrao ? ' (padrão)' : ''}: ${plano(o.corpo)}`))
          } else {
            linhas.push(`   - Ao marcar ✕: ${i.critico ? 'Reprova o cadastro' : 'Orienta (não reprova)'}`)
            const resp = (i.statusOptions?.length ? i.statusOptions : DEFAULT_STATUS_OPTIONS).map(st => STATUS_LABELS[st as Exclude<StatusResp, ''>]).filter(Boolean).join(', ')
            linhas.push(`   - Respostas possíveis: ${resp}`)
          }
          linhas.push(`   - Escopo: ${i.escopo === 'especifico' ? 'Específico desta(s) contratante(s)' : 'Base (todas)'}`)
          if (pai) linhas.push(`   - Só aparece quando: "${pai.titulo}" = ${rotuloValor(pai, i.condicaoValor)}`)
          const tOri = getT(textoLink || i.textoId)
          if (tOri) linhas.push(`   - Texto orientativo — ${tOri.titulo}:\n  > ${plano(tOri.corpo)}`)
          const tRep = getR(i.textoReprovacaoId)
          if (tRep) linhas.push(`   - Texto de reprovação — ${tRep.titulo}:\n  > ${plano(tRep.corpo)}`)
          const tRes = getT(i.textoRestricaoId)
          if (tRes) linhas.push(`   - Texto de aprovação com restrição — ${tRes.titulo}:\n  > ${plano(tRes.corpo)}`)
          const tApr = getT(i.textoAprovadoId)
          if (tApr) linhas.push(`   - Texto quando conforme — ${tApr.titulo}:\n  > ${plano(tApr.corpo)}`)
        })
        linhas.push('')
      })
    })
    const blob = new Blob([linhas.join('\n')], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const el = document.createElement('a')
    const nomeArquivo = lista.length === 1 ? `Checklist ${nomeC(lista[0]).replace(/[\\/:*?"<>|]/g, '-')}` : 'Checklists contratantes'
    el.href = url; el.download = `${nomeArquivo}.md`; el.click(); URL.revokeObjectURL(url)
    showToast('Checklist exportado em texto (.md)')
  }

  // ── catálogo: contratantes ──
  function novaContratanteModal() {
    if (!catalog) return
    setModalContratanteNovo(true)
    setModalContratante({
      id: uid('c'), nome: '', unidade: '', email: '', obs: '',
      aberturaId: catalog.config.aberturaId, fechamentoId: catalog.config.fechamentoId,
      assinaturaId: catalog.config.assinaturaId, aprovadoId: catalog.config.aprovadoId,
      itens: catalog.itens.filter(i => i.escopo === 'base').map(i => ({ itemId: i.id, textoId: null })),
    })
  }
  function editarContratanteModal(c: Contratante) {
    setModalContratanteNovo(false)
    setModalContratante(JSON.parse(JSON.stringify(c)))
  }
  function salvarContratanteModal() {
    if (!catalog || !modalContratante) return
    if (!modalContratante.nome.trim()) { showToast('Informe o nome da contratante'); return }
    const next = { ...catalog }
    if (modalContratanteNovo) next.contratantes = [...catalog.contratantes, modalContratante]
    else next.contratantes = catalog.contratantes.map(c => (c.id === modalContratante.id ? modalContratante : c))
    persistCatalog(next)
    setModalContratante(null)
    showToast('Contratante salva')
  }
  function delContratante(id: string) {
    if (!catalog || !confirm('Excluir contratante?')) return
    persistCatalog({ ...catalog, contratantes: catalog.contratantes.filter(c => c.id !== id) })
  }
  function criarItemInline(titulo: string, documento: DocKey, textoId: string) {
    if (!catalog || !modalContratante) return
    const novo: ChecklistItem = {
      id: uid('i'), titulo, documento, descricao: 'Exigência específica da contratante.', escopo: 'especifico', textoId, critico: false,
      textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '', condicaoItemId: '', condicaoValor: '',
      tipo: 'status', multiplaEscolha: false, opcoes: [], variavel: '', formatoLista: 'ul',
    }
    const nextCatalog = { ...catalog, itens: [...catalog.itens, novo] }
    setCatalog(nextCatalog)
    fetch('/api/workflow-programas/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dados: nextCatalog }) }).catch(() => {})
    setModalContratante(prev => (prev ? { ...prev, itens: [...prev.itens, { itemId: novo.id, textoId: null }] } : prev))
    showToast('Item criado e vinculado')
  }

  // ── catálogo: itens ──
  function novoItemModal() {
    setModalItemNovo(true)
    // Escopo padrão é Base: já vem marcado em todas as contratantes
    setModalItemContrs(catalog ? catalog.contratantes.map(c => c.id) : [])
    setModalItemEdit({
      id: uid('i'), titulo: '', documento: 'PGR', descricao: '', escopo: 'base', textoId: '', critico: false,
      textoReprovacaoId: '', statusOptions: [...DEFAULT_STATUS_OPTIONS], textoRestricaoId: '', textoAprovadoId: '', condicaoItemId: '', condicaoValor: '',
      tipo: 'status', multiplaEscolha: false, opcoes: [], variavel: '', formatoLista: 'ul',
    })
  }
  function editarItemModal(i: ChecklistItem) {
    setModalItemNovo(false)
    setModalItemEdit({ ...i })
    setModalItemContrs(catalog ? catalog.contratantes.filter(c => c.itens.some(l => l.itemId === i.id)).map(c => c.id) : [])
  }
  function salvarItemModal() {
    if (!catalog || !modalItemEdit) return
    if (!modalItemEdit.titulo.trim()) { showToast('Informe o título do item'); return }
    if (modalItemEdit.condicaoItemId && !modalItemEdit.condicaoValor) { showToast('Selecione o valor exigido da condição'); return }
    if (modalItemEdit.tipo === 'opcoes') {
      if (!modalItemEdit.variavel.trim()) { showToast('Informe o nome da variável'); return }
      if (!modalItemEdit.opcoes.length || modalItemEdit.opcoes.some(o => !o.label.trim())) { showToast('Cadastre ao menos uma opção com rótulo'); return }
      // Opção sem texto não aparece em lugar nenhum do parecer quando marcada — sem esse
      // aviso, é fácil cadastrar só o rótulo e esquecer do corpo (foi o que aconteceu com
      // as opções de NR-11 em "Treinamentos").
      const semTexto = modalItemEdit.opcoes.find(o => !htmlToPlainText(o.corpo).trim())
      if (semTexto) { showToast(`A opção "${semTexto.label}" está sem texto — sem isso ela não aparece no parecer quando marcada`); return }
    }
    const next = { ...catalog }
    if (modalItemNovo) next.itens = [...catalog.itens, modalItemEdit]
    else next.itens = catalog.itens.map(i => (i.id === modalItemEdit.id ? modalItemEdit : i))
    // Entra/sai dos checklists conforme as contratantes marcadas no próprio modal
    const marcadas = new Set(modalItemContrs)
    next.contratantes = catalog.contratantes.map(c => {
      const tem = c.itens.some(l => l.itemId === modalItemEdit.id)
      if (marcadas.has(c.id) && !tem) return { ...c, itens: [...c.itens, { itemId: modalItemEdit.id, textoId: null }] }
      if (!marcadas.has(c.id) && tem) return { ...c, itens: c.itens.filter(l => l.itemId !== modalItemEdit.id) }
      return c
    })
    persistCatalog(next)
    setModalItemEdit(null)
    showToast(`Item salvo · em ${marcadas.size} checklist(s)`)
  }
  function delItem(id: string) {
    if (!catalog || !confirm('Excluir item? Ele sairá de todas as contratantes.')) return
    persistCatalog({
      ...catalog,
      itens: catalog.itens.filter(i => i.id !== id),
      contratantes: catalog.contratantes.map(c => ({ ...c, itens: c.itens.filter(l => l.itemId !== id) })),
    })
  }
  /** Reordena um item dentro do seu documento em `catalog.itens` — essa ordem é o que
   *  define a sequência dos itens em "Nova análise" (ver `itensDaAnalise`). */
  function moverItem(id: string, dir: -1 | 1) {
    if (!catalog) return
    const item = catalog.itens.find(i => i.id === id)
    if (!item) return
    const doDoc = catalog.itens.map((it, idx) => ({ it, idx })).filter(x => x.it.documento === item.documento)
    const pos = doDoc.findIndex(x => x.it.id === id)
    const alvo = pos + dir
    if (alvo < 0 || alvo >= doDoc.length) return
    const reordenado = [...doDoc]
    ;[reordenado[pos], reordenado[alvo]] = [reordenado[alvo], reordenado[pos]]
    const nextItens = [...catalog.itens]
    doDoc.forEach((slot, i) => { nextItens[slot.idx] = reordenado[i].it })
    persistCatalog({ ...catalog, itens: nextItens })
  }

  // ── catálogo: textos ──
  const CATS: Record<CategoriaTexto, string> = { aprovacao: 'Aprovação', abertura: 'Abertura', apontamento: 'Apontamento', fechamento: 'Fechamento', assinatura: 'Assinatura', restricao: 'Restrição', validade: 'Validade', segmento: 'Segmento' }
  function novoTextoModal(categoriaPadrao: CategoriaTexto = 'apontamento') { setModalTextoNovo(true); setModalTextoEdit({ id: uid('t'), titulo: '', categoria: categoriaPadrao, corpo: '' }) }

  /** Abre "+ Novo segmento" já sugerindo, como padrão a manter, o texto de segmento com mais
   *  setores vinculados (o "padrão da casa") — ex.: hoje é "Considerações - gerais". */
  function abrirNovoSegmento(daAnalise = false) {
    if (!catalog) return
    setNovoSegmentoDaAnalise(daAnalise)
    const textosSegmento = catalog.textos.filter(t => t.categoria === 'segmento')
    const maisUsado = [...textosSegmento].sort((a, b) => (b.segmentos?.length ?? 0) - (a.segmentos?.length ?? 0))[0]
    setNovoSegmentoNome('')
    setNovoSegmentoBaseId(maisUsado?.id ?? '')
    setModalNovoSegmento(true)
  }

  function confirmarNovoSegmento() {
    if (!catalog) return
    const nome = novoSegmentoNome.trim()
    if (!nome) { showToast('Informe o nome do segmento'); return }
    const segmentosAtuais = catalog.config.segmentos ?? [...SETORES_ATUACAO]
    if (segmentosAtuais.some(s => s.toLowerCase() === nome.toLowerCase())) { showToast('Já existe um segmento com esse nome'); return }
    const nextConfig = { ...catalog.config, segmentos: [...segmentosAtuais, nome] }
    if (novoSegmentoDaAnalise && draft && !draft.setoresAtuacao.includes(nome)) toggleSetorAtuacao(nome)
    if (novoSegmentoBaseId) {
      // Mantém o padrão de escrita: só adiciona o novo segmento à lista do texto escolhido.
      const nextTextos = catalog.textos.map(t => t.id === novoSegmentoBaseId ? { ...t, segmentos: [...(t.segmentos ?? []), nome] } : t)
      persistCatalog({ ...catalog, config: nextConfig, textos: nextTextos })
      setModalNovoSegmento(false)
      showToast(`Segmento "${nome}" criado e vinculado ao texto padrão`)
    } else {
      // Texto próprio: cria o segmento e já abre o editor de texto pra escrever do zero.
      persistCatalog({ ...catalog, config: nextConfig })
      setModalNovoSegmento(false)
      setModalTextoNovo(true)
      setModalTextoEdit({ id: uid('t'), titulo: nome, categoria: 'segmento', corpo: '', segmentos: [nome] })
    }
  }
  function abrirNovaOpcao(itemId: string) {
    setNovaOpcaoLabel('')
    setNovaOpcaoCorpo('')
    setNovaOpcaoItemId(itemId)
  }

  function confirmarNovaOpcao() {
    if (!catalog || !novaOpcaoItemId) return
    const item = catalog.itens.find(i => i.id === novaOpcaoItemId)
    if (!item) return
    const label = novaOpcaoLabel.trim()
    if (!label) { showToast('Informe o nome da opção'); return }
    if (item.opcoes.some(o => o.label.trim().toLowerCase() === label.toLowerCase())) { showToast(`Já existe "${label}" em ${item.titulo}`); return }
    const opcao: ChecklistOpcao = {
      id: uid('op'), label, corpo: textoParaHtml(novaOpcaoCorpo.trim() || label),
      pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false,
    }
    persistCatalog({ ...catalog, itens: catalog.itens.map(i => (i.id === item.id ? { ...i, opcoes: [...i.opcoes, opcao] } : i)) })
    setNovaOpcaoItemId(null)
    showToast(`"${label}" adicionado em ${item.titulo}`)
  }

  function abrirNovoTreinamento() {
    setNovoTreinamentoLabel('')
    setNovoTreinamentoCorpo('')
    setModalNovoTreinamento(true)
  }

  function confirmarNovoTreinamento() {
    if (!catalog) return
    const item = catalog.itens.find(i => i.id === TREINAMENTOS_ITEM_ID)
    if (!item) { showToast('Item "Treinamentos" não encontrado no catálogo'); return }
    const label = novoTreinamentoLabel.trim()
    if (!label) { showToast('Informe o nome do treinamento'); return }
    if (item.opcoes.some(o => o.label.trim().toLowerCase() === label.toLowerCase())) { showToast('Já existe um treinamento com esse nome'); return }
    const opcao: ChecklistOpcao = {
      id: uid('op'), label, corpo: textoParaHtml(novoTreinamentoCorpo.trim() || label),
      pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false,
    }
    persistCatalog({ ...catalog, itens: catalog.itens.map(i => (i.id === item.id ? { ...i, opcoes: [...i.opcoes, opcao] } : i)) })
    if (draft) setOpcao(item.id, opcao.id, true)
    setModalNovoTreinamento(false)
    showToast(`Treinamento "${label}" criado e marcado nesta análise`)
  }
  function editarTextoModal(t: TextoEmail) { setModalTextoNovo(false); setModalTextoEdit({ ...t }) }
  function salvarTextoModal() {
    if (!catalog || !modalTextoEdit) return
    if (!modalTextoEdit.titulo.trim()) { showToast('Informe o título'); return }
    const next = { ...catalog }
    next.textos = modalTextoNovo ? [...catalog.textos, modalTextoEdit] : catalog.textos.map(t => (t.id === modalTextoEdit.id ? modalTextoEdit : t))
    if (pendingLink && pendingLink.campo !== 'textoReprovacaoId') {
      next.itens = catalog.itens.map(i => (i.id === pendingLink.itemId ? { ...i, [pendingLink.campo]: modalTextoEdit.id } : i))
    }
    persistCatalog(next)
    setModalTextoEdit(null)
    showToast(pendingLink ? 'Texto criado e vinculado ao item' : 'Texto salvo')
    setPendingLink(null)
  }
  function delTexto(id: string) {
    if (!catalog || !confirm('Excluir texto?')) return
    persistCatalog({ ...catalog, textos: catalog.textos.filter(t => t.id !== id) })
    const orfaos = anexos.filter(a => a.texto_id === id)
    orfaos.forEach(a => { fetch(`/api/workflow-programas/anexos/${a.id}`, { method: 'DELETE' }).catch(() => {}) })
    if (orfaos.length) setAnexos(prev => prev.filter(a => a.texto_id !== id))
  }

  // ── anexos dos pareceres (textos) ──
  async function uploadAnexo(textoId: string, file: File) {
    const form = new FormData()
    form.append('file', file)
    form.append('texto_id', textoId)
    let res: Response
    try {
      res = await fetch('/api/workflow-programas/anexos', { method: 'POST', body: form })
    } catch {
      showToast('Erro de conexão ao enviar anexo')
      return
    }
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      showToast(body?.error ? `Erro ao enviar anexo: ${body.error}` : `Erro ao enviar anexo (${res.status})`)
      return
    }
    const created: Anexo = await res.json()
    setAnexos(prev => [...prev, created])
    showToast('Anexo adicionado')
  }
  async function delAnexo(id: string) {
    if (!confirm('Excluir este anexo?')) return
    const res = await fetch(`/api/workflow-programas/anexos/${id}`, { method: 'DELETE' })
    if (!res.ok) { showToast('Erro ao excluir anexo'); return }
    setAnexos(prev => prev.filter(a => a.id !== id))
  }
  async function baixarAnexo(id: string) {
    const res = await fetch(`/api/workflow-programas/anexos/${id}/url`)
    if (!res.ok) { showToast('Erro ao baixar anexo'); return }
    const { url } = await res.json()
    window.open(url, '_blank')
  }

  // ── catálogo: textos de reprovação ──
  function novoReprovacaoModal(documentoPadrao: DocKey = 'PGR') { setModalReprovacaoNovo(true); setModalReprovacaoEdit({ id: uid('r'), titulo: '', documento: documentoPadrao === 'GERAL' ? 'PGR' : documentoPadrao, escopo: 'base', corpo: '' }) }
  function editarReprovacaoModal(r: TextoReprovacao) { setModalReprovacaoNovo(false); setModalReprovacaoEdit({ ...r }) }
  function salvarReprovacaoModal() {
    if (!catalog || !modalReprovacaoEdit) return
    if (!modalReprovacaoEdit.titulo.trim()) { showToast('Informe o título'); return }
    const next = { ...catalog }
    next.textosReprovacao = modalReprovacaoNovo
      ? [...catalog.textosReprovacao, modalReprovacaoEdit]
      : catalog.textosReprovacao.map(r => (r.id === modalReprovacaoEdit.id ? modalReprovacaoEdit : r))
    if (pendingLink && pendingLink.campo === 'textoReprovacaoId') {
      next.itens = catalog.itens.map(i => (i.id === pendingLink.itemId ? { ...i, textoReprovacaoId: modalReprovacaoEdit.id } : i))
    }
    persistCatalog(next)
    setModalReprovacaoEdit(null)
    showToast(pendingLink ? 'Texto criado e vinculado ao item' : 'Texto de reprovação salvo')
    setPendingLink(null)
  }
  function delReprovacao(id: string) {
    if (!catalog || !confirm('Excluir texto de reprovação? Itens críticos vinculados a ele ficarão sem texto.')) return
    persistCatalog({
      ...catalog,
      textosReprovacao: catalog.textosReprovacao.filter(r => r.id !== id),
      itens: catalog.itens.map(i => (i.textoReprovacaoId === id ? { ...i, textoReprovacaoId: '' } : i)),
    })
  }

  // ── inspetor de texto (a partir de "Itens de checklist") ──
  function abrirTexto(item: ChecklistItem, campo: InspectorCampo) {
    const id = item[campo]
    if (id) { setInspecionar({ item, campo }); return }
    setPendingLink({ itemId: item.id, campo })
    if (campo === 'textoReprovacaoId') {
      setTextosSub('reprovacao')
      setView('textos')
      novoReprovacaoModal(item.documento)
    } else {
      setTextosSub(CAMPO_INFO[campo].categoria!)
      setView('textos')
      novoTextoModal(CAMPO_INFO[campo].categoria!)
    }
  }
  function abrirDoInspector() {
    if (!inspecionar) return
    const { item, campo } = inspecionar
    if (campo === 'textoReprovacaoId') {
      const r = getR(item.textoReprovacaoId)
      setTextosSub('reprovacao')
      setView('textos')
      if (r) editarReprovacaoModal(r)
    } else {
      const t = getT(item[campo])
      setTextosSub(CAMPO_INFO[campo].categoria!)
      setView('textos')
      if (t) editarTextoModal(t)
    }
    setInspecionar(null)
  }

  // ── config ──
  function salvarConfig(patch: Partial<CatalogConfig>) {
    if (!catalog) return
    persistCatalog({ ...catalog, config: { ...catalog.config, ...patch } })
    showToast('Padrões salvos')
  }

  // ─────────────────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────────────────

  if (loading || !catalog) return <div style={{ padding: 40, textAlign: 'center', color: MU }}>Carregando…</div>

  // Tela inicial só com o que é produtivo no dia a dia — Contratantes/Itens/Textos/
  // Configurações viraram um grupo à parte, acessado pela engrenagem no canto.
  const MENU_PRINCIPAL: { k: View; t: string; i: string }[] = [
    { k: 'analises', t: 'Em andamento', i: '📋' },
    { k: 'nova', t: 'Nova análise', i: '✚' },
    { k: 'banco', t: 'Banco de dados', i: '🗄️' },
    ...(['admin', 'gestor'].includes(profile?.papel ?? '') ? [{ k: 'usoia' as View, t: 'Uso de IA', i: '🤖' }] : []),
  ]
  const MENU_CONFIG: { k: View; t: string; i: string }[] = [
    { k: 'config', t: 'Visão geral', i: '🧭' },
    { k: 'itens', t: 'Itens de checklist', i: '☑️' },
    { k: 'contratantes', t: 'Contratantes', i: '🏭' },
    { k: 'textos', t: 'Textos', i: '✉️' },
    { k: 'padroes', t: 'Padrões gerais', i: '⚙️' },
  ]
  const dentroDaConfig = (['config', 'padroes', 'contratantes', 'itens', 'textos'] as View[]).includes(view)

  return (
    <div style={{ height: '100%', display: 'flex', flexDirection: 'column', fontFamily: 'inherit', color: TX }}>
      <style>{`
        [contenteditable]:empty:before { content: attr(data-placeholder); color: #adb5bd; pointer-events: none; display: block; }
        [contenteditable] ul { margin: 4px 0; padding-left: 20px; }
        [contenteditable] li { margin: 2px 0; }
      `}</style>
      {toast && (
        <div style={{ position: 'fixed', bottom: 24, right: 24, zIndex: 1100, background: TX, color: '#fff', padding: '11px 20px', borderRadius: 8, fontSize: 13.5, boxShadow: '0 4px 16px rgba(0,0,0,.2)' }}>
          {toast}
        </div>
      )}

      {/* Cabeçalho + sub-nav: fora da área que rola — em vez de tentar "grudar" no topo de um
          scroll que pertence a outro componente (main, do AppShell/TabContentCache), o próprio
          módulo passa a ter sua área de rolagem interna (o div logo abaixo, flex:1+overflow:auto).
          Isso tira qualquer ambiguidade sobre "sticky relativo a quê". */}
      <div style={{ flexShrink: 0, background: '#F4F6FA', borderBottom: `1px solid ${LINE}` }}>
        <div style={{ maxWidth: 1400, margin: '0 auto', padding: '24px 28px 18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
            <div>
              <h1 style={{ margin: '0 0 3px', fontSize: 21, fontWeight: 700 }}>Workflow Programas</h1>
              <p style={{ margin: 0, color: MU, fontSize: 13 }}>Acompanhamento de análise documental PGR / PCMSO / LTCAT por contratante.</p>
            </div>
            <button onClick={() => go('config')} title="Configurações — Contratantes, Itens de checklist, Textos e Padrões"
              style={{
                flexShrink: 0, width: 38, height: 38, borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: 16,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                background: dentroDaConfig ? P : '#fff', color: dentroDaConfig ? '#fff' : TX,
                boxShadow: dentroDaConfig ? 'none' : `inset 0 0 0 1px ${LINE}`,
              }}>
              ⚙️
            </button>
          </div>

          {/* sub-nav — só o produtivo do dia a dia */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
            {MENU_PRINCIPAL.map(m => (
              <button key={m.k} onClick={() => go(m.k)} style={{
                border: 'none', cursor: 'pointer', padding: '7px 13px', borderRadius: 8, fontSize: 13, fontFamily: 'inherit',
                background: view === m.k ? P : '#fff', color: view === m.k ? '#fff' : TX,
                fontWeight: view === m.k ? 600 : 400, boxShadow: view === m.k ? 'none' : `inset 0 0 0 1px ${LINE}`,
              }}>
                <span style={{ marginRight: 6 }}>{m.i}</span>{m.t}
              </button>
            ))}
          </div>

          {/* sub-nav interno de Configurações — só aparece quando você entra por lá */}
          {dentroDaConfig && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 10, paddingTop: 10, borderTop: `1px solid ${LINE}` }}>
              <span style={{ fontSize: 10.5, letterSpacing: '.1em', color: MU, textTransform: 'uppercase', padding: '0 8px 0 0' }}>Configurações</span>
              {MENU_CONFIG.map(m => (
                <button key={m.k} onClick={() => go(m.k)} style={{
                  border: 'none', cursor: 'pointer', padding: '6px 12px', borderRadius: 8, fontSize: 12.5, fontFamily: 'inherit',
                  background: view === m.k ? P : '#fff', color: view === m.k ? '#fff' : TX,
                  fontWeight: view === m.k ? 600 : 400, boxShadow: view === m.k ? 'none' : `inset 0 0 0 1px ${LINE}`,
                }}>
                  <span style={{ marginRight: 5 }}>{m.i}</span>{m.t}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Área de rolagem do módulo — tudo que segue rola aqui dentro; o cabeçalho acima fica parado. */}
      <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
      <div style={{ maxWidth: 1400, margin: '0 auto', padding: '20px 28px 60px' }}>
      {avisosEncerradas.map(av => (
        <div key={av.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, background: OKS, border: `1px solid ${OK}`, borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: 13, color: TX }}>
          <span style={{ fontSize: 15 }}>✅</span>
          <div style={{ flex: 1 }}>
            <b style={{ color: OK }}>Concessão de prazo encerrada automaticamente</b>
            <div>{av.texto}</div>
          </div>
          <button onClick={() => setAvisosEncerradas(prev => prev.filter(x => x.id !== av.id))} title="Fechar aviso"
            style={{ background: 'none', border: 0, fontSize: 18, cursor: 'pointer', color: MU, lineHeight: 1 }}>×</button>
        </div>
      ))}
      {view === 'analises' && (
        <VAnalises lista={emAndamento} nomesContratantes={nomesContratantes} statusAnalise={statusAnalise} onNova={() => go('nova')} onAbrir={abrirAnalise} onDel={delAnalise} />
      )}

      {view === 'nova' && draft && (
        <VAnalise
          draft={draft} draftId={draftId} catalog={catalog} emailCorpo={emailCorpo} emailBuilt={emailBuilt} modoReprovacao={modoReprovacao} modoRestricaoCritica={modoRestricaoCritica}
          itensDaAnalise={itensDaAnalise} getT={getT} getR={getR} nomeC={nomeC} nomesContratantes={nomesContratantes} anexos={anexos} empresasBanco={empresasBanco}
          concessoesDaEmpresa={draft.empresa.trim() ? concessoes.filter(c => !c.encerrada_em && mesmaEmpresa(draft, c)) : []}
          nomeContratanteConcessao={nomeContratanteConcessao}
          focoEmpresa={focoEmpresa} onNovoSegmento={() => abrirNovoSegmento(true)} onNovoTreinamento={abrirNovoTreinamento}
          onField={setDraftField} onEmpresaBlur={verificarEmpresaDuplicada} onToggleDoc={toggleDoc} onToggleContratante={toggleContratante} onToggleSetor={toggleSetorAtuacao} onDot={toggleDot} onObs={setObs} onPrazoRestricao={setPrazoRestricao} onOpcao={setOpcao} onOpcaoTexto={setOpcaoTexto} onValidade={setValidade}
          onLimpar={limparRespostas} onSalvar={salvarAnalise} onFinalizar={finalizarAnalise} onDescartar={descartarAnalise}
          onEmailChange={(v) => { setEmailOverride(v); setEmailEditado(true) }}
          onCopiar={copiarParecer}
          quadros={modoReprovacao ? (reprovacaoBuilt?.quadros ?? []) : []} onCopiarQuadro={copiarQuadro}
          onCopiarAssunto={() => { navigator.clipboard.writeText(emailBuilt?.assunto || ''); showToast('Assunto copiado') }}
          onEml={baixarEml} onMailto={abrirMailto}
          onRegerar={() => { setEmailEditado(false); showToast('E-mail regerado') }}
          onBaixarAnexo={baixarAnexo}
          onAplicarRetorno={aplicarRetornoClaude}
          onCopiarTexto={(t, rotulo) => { navigator.clipboard.writeText(t); showToast(rotulo + ' copiado') }}
        />
      )}

      {view === 'usoia' && (
        <PainelUsoIa linhas={linhasUsoIa()} contratantes={catalog.contratantes.map(c => ({ id: c.id, nome: nomeC(c) }))} />
      )}

      {view === 'banco' && (
        <VBanco
          ia={bancoIa} setIa={setBancoIa} usoDaAnalise={usoDaAnalise}
          aba={bancoAba} setAba={setBancoAba} q={bancoQ} setQ={setBancoQ}
          contratante={bancoContratante} setContratante={setBancoContratante}
          status={bancoStatus} setStatus={setBancoStatus} de={bancoDe} setDe={setBancoDe} ate={bancoAte} setAte={setBancoAte}
          aberto={bancoAberto} setAberto={setBancoAberto} itemAberto={bancoItem} setItemAberto={setBancoItem}
          lista={bancoFiltrado} catalog={catalog} nomeC={nomeC} nomesContratantes={nomesContratantes} itensDaAnalise={itensDaAnalise}
          statusAnalise={statusAnalise} relatorioItens={relatorioItens} relatorioPsico={relatorioPsicossocial} psicoStats={psicoStats}
          onLimparFiltros={() => { setBancoQ(''); setBancoContratante(''); setBancoStatus(''); setBancoIa(''); setBancoDe(''); setBancoAte('') }}
          onDelFiltro={bDelFiltro} onExportCsv={exportarCsv} onGerarRelatorio={abrirRelatorioModal} onDel={bDel} onReabrir={bReabrir}
          totalConcessoesAtivas={concessoes.filter(c => !c.encerrada_em).length}
          concessoesView={
            <VConcessoes
              lista={concessoes} analises={finalizadas} nomeContratante={nomeContratanteConcessao}
              onNova={novaConcessao} onEditar={editarConcessao} onEncerrar={c => alterarEncerramento(c, true)}
              onReativar={c => alterarEncerramento(c, false)} onDel={excluirConcessao}
            />
          }
        />
      )}

      {view === 'config' && (
        <VConfigHome
          catalog={catalog} usos={usosCatalogo} onIr={go} onAbrirTextos={k => { setTextosSub(k); setView('textos') }}
          onEditarItem={editarItemModal} onEditarTexto={editarTextoModal} onEditarReprovacao={editarReprovacaoModal}
          onNovaOpcao={abrirNovaOpcao}
        />
      )}

      {view === 'contratantes' && (
        <VContratantes catalog={catalog} getI={getI} getT={getT} onNovo={novaContratanteModal} onEditar={editarContratanteModal} onDel={delContratante} onExportar={exportarChecklistContratantes} />
      )}

      {view === 'itens' && (
        <VItens catalog={catalog} usos={usosCatalogo} getT={getT} getR={getR} onNovo={novoItemModal} onExportar={() => setExportChk({ ids: catalog.contratantes.map(c => c.id), formato: 'md' })} onEditar={editarItemModal} onDel={delItem} onMover={moverItem} onAbrirTexto={abrirTexto} onNovaOpcao={abrirNovaOpcao} />
      )}

      {view === 'textos' && textosSub === 'hub' && (
        <VTextosHub catalog={catalog} usos={usosCatalogo} onAbrir={setTextosSub} />
      )}
      {view === 'textos' && textosSub !== 'hub' && (
        <div>
          <Btn small variant="gho" onClick={() => setTextosSub('hub')}>← Textos</Btn>
          <div style={{ marginTop: 10 }}>
            <BannerTextos sub={textosSub} />
            {textosSub === 'aprovacao' && (
              <VTextos catalog={catalog} usos={usosCatalogo} CATS={{ aprovacao: 'Aprovação' }} onNovo={() => novoTextoModal('aprovacao')} onEditar={editarTextoModal} onDel={delTexto} />
            )}
            {textosSub === 'apontamento' && (
              <VTextos catalog={catalog} usos={usosCatalogo} CATS={{ apontamento: 'Orientativo (apontamento)' }} onNovo={() => novoTextoModal('apontamento')} onEditar={editarTextoModal} onDel={delTexto} />
            )}
            {textosSub === 'restricao' && (
              <VTextos catalog={catalog} usos={usosCatalogo} CATS={{ restricao: 'Aprovação com restrição' }} onNovo={() => novoTextoModal('restricao')} onEditar={editarTextoModal} onDel={delTexto} />
            )}
            {textosSub === 'reprovacao' && (
              <VReprovacao catalog={catalog} usos={usosCatalogo} onNovo={() => novoReprovacaoModal()} onEditar={editarReprovacaoModal} onDel={delReprovacao} />
            )}
            {textosSub === 'assinatura' && (
              <VTextos
                catalog={catalog} usos={usosCatalogo}
                CATS={{ assinatura: 'Assinatura', abertura: 'Abertura (não entra no parecer atual)', fechamento: 'Fechamento (não entra no parecer atual)' }}
                onNovo={() => novoTextoModal('assinatura')} onEditar={editarTextoModal} onDel={delTexto}
              />
            )}
            {textosSub === 'validade' && (
              <VTextos catalog={catalog} usos={usosCatalogo} CATS={{ validade: 'Validade' }} onNovo={() => novoTextoModal('validade')} onEditar={editarTextoModal} onDel={delTexto} />
            )}
            {textosSub === 'segmento' && (
              <VTextos catalog={catalog} usos={usosCatalogo} CATS={{ segmento: 'Segmento' }} onNovo={() => abrirNovoSegmento()} onEditar={editarTextoModal} onDel={delTexto} novoLabel="✚ Novo segmento" />
            )}
          </div>
        </div>
      )}

      {view === 'padroes' && (
        <VConfig config={catalog.config} textos={catalog.textos} onSalvar={salvarConfig} />
      )}
      </div>
      </div>

      {/* ── Modal: Empresa já cadastrada no banco (aprovada = verde, reprovada = vermelho) ── */}
      {dupEmpresa && (() => {
        const st = statusAnalise(dupEmpresa)
        const tipo: 'reprovado' | 'aprovado' | 'andamento' = !dupEmpresa.finalizada ? 'andamento' : st.k === 'reprovada' ? 'reprovado' : 'aprovado'
        const cor = tipo === 'reprovado' ? NO : tipo === 'aprovado' ? OK : P
        const corSuave = tipo === 'reprovado' ? NOS : tipo === 'aprovado' ? OKS : '#EAF0FB'
        const rotulo = tipo === 'reprovado' ? 'WORKFLOW REPROVADO' : tipo === 'aprovado' ? 'WORKFLOW APROVADO' : 'RASCUNHO EM ANDAMENTO'
        const icone = tipo === 'reprovado' ? '✖' : tipo === 'aprovado' ? '✔' : '⏳'
        const idsItens = () => new Set(itensDaAnalise(dupEmpresa.dados).map(i => i.id))
        const continuarExistente = () => {
          abrirAnalise(dupEmpresa); setDupEmpresa(null)
          showToast((tipo === 'andamento' ? 'Continuando o rascunho de ' : 'Partindo da análise existente de ') + dupEmpresa.empresa)
        }
        const novaSobrescrevendo = () => { substituirEmpresaDuplicada(manterDocs) }
        const pdfEAntiga = () => {
          exportarRelatorioPdf([dupEmpresa], idsItens(), {
            ...RELATORIO_CFG_PADRAO, titulo: `Análise ${dupEmpresa.empresa}`, agrupar: 'nenhum', ordem: 'item',
            colunas: ['item', 'docItem', 'resultado', 'obs'],
          })
          substituirEmpresaDuplicada(manterDocs)
        }
        // Documentos da análise antiga que têm algum item respondido — só esses dá pra manter.
        const docsAntigos = DOC_ORDER.filter(d => Object.keys(dupEmpresa.dados?.respostas || {}).some(id => getI(id)?.documento === d))
        return (
          <div
            onClick={e => { if (e.target === e.currentTarget) setDupEmpresa(null) }}
            className="gt3-overlay-fade"
            style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          >
            <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 500, overflow: 'hidden', border: `2px solid ${cor}`, boxShadow: `0 12px 40px ${cor}40` }}>
              <div style={{ background: cor, color: '#fff', padding: '12px 22px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 18, fontWeight: 800 }}>{icone}</span>
                <span style={{ fontSize: 14, fontWeight: 800, letterSpacing: '.6px' }}>{rotulo}</span>
                <span style={{ marginLeft: 'auto', fontSize: 11.5, opacity: .9 }}>{st.t}</span>
              </div>
              <div style={{ padding: 22 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: TX, marginBottom: 4 }}>
                  {tipo === 'andamento' ? 'Já há um rascunho salvo para esta empresa' : 'Já há um workflow cadastrado para esta empresa'}
                </div>
                <div style={{ fontSize: 12.5, color: MU, marginBottom: 14 }}>
                  <b style={{ color: TX }}>{dupEmpresa.empresa}</b> · criado em {new Date(dupEmpresa.created_at).toLocaleDateString('pt-BR')}
                  {dupEmpresa.finalizada
                    ? ` · finalizado em ${new Date((dupEmpresa.data_final || dupEmpresa.updated_at) + (dupEmpresa.data_final ? 'T12:00:00' : '')).toLocaleDateString('pt-BR')}`
                    : ` · salvo em ${new Date(dupEmpresa.updated_at).toLocaleDateString('pt-BR')}${dupEmpresa.criado_por_nome ? ' por ' + dupEmpresa.criado_por_nome : ''}`}
                </div>
                <div style={{ background: corSuave, border: `1px solid ${cor}55`, borderLeft: `5px solid ${cor}`, borderRadius: 8, padding: '12px 14px', fontSize: 13, color: TX, lineHeight: 1.6, marginBottom: 18 }}>
                  {tipo === 'reprovado' && (<>
                    <b style={{ color: NO }}>Análise reprovada.</b> Partiremos <b>de uma análise existente</b>: o preenchimento anterior será aberto para você continuar de onde parou.
                  </>)}
                  {tipo === 'aprovado' && (<>
                    <b style={{ color: OK }}>Análise aprovada.</b> Partiremos de uma <b>nova análise</b> (já marcada como <b>reincidente</b>), <b>sobrescrevendo a anterior</b>: ela será eliminada das estatísticas e do banco de dados.
                    Se precisar do registro antigo, escolha <i>“OK e gerar PDF da avaliação antiga”</i>.
                  </>)}
                  {tipo === 'andamento' && (<>
                    Há um <b>rascunho em andamento</b> desta empresa. <b>Continuar a partir desse?</b> O preenchimento salvo será aberto para você seguir de onde parou.
                  </>)}
                </div>
                {tipo === 'aprovado' && docsAntigos.length > 0 && (
                  <div style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: '10px 14px', marginBottom: 18 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 700, color: TX, marginBottom: 2 }}>Manter a análise anterior de:</div>
                    <div style={{ fontSize: 11.5, color: MU, marginBottom: 8 }}>
                      Ex.: reanálise só do PCMSO — marque o PGR para ele continuar com o preenchimento antigo, sem precisar refazer.
                    </div>
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                      {docsAntigos.map(d => (
                        <label key={d} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                          <input type="checkbox" checked={manterDocs.includes(d)}
                            onChange={() => setManterDocs(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d])} />
                          {d === 'GERAL' ? 'Itens gerais' : d}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <Btn variant="gho" onClick={() => setDupEmpresa(null)}>Cancelar</Btn>
                  {tipo === 'aprovado' ? (<>
                    <Btn variant="pri" onClick={novaSobrescrevendo}>OK</Btn>
                    <Btn variant="acc" onClick={pdfEAntiga} title="Baixa/imprime o PDF da avaliação antiga e depois inicia a nova">OK e gerar PDF da avaliação antiga</Btn>
                  </>) : (
                    <Btn variant="pri" onClick={continuarExistente}>OK</Btn>
                  )}
                </div>
              </div>
            </div>
          </div>
        )
      })()}

      {/* ── Modal: Contratante ── */}
      {modalContratante && (
        <ContratanteModal
          draft={modalContratante} catalog={catalog} novo={modalContratanteNovo}
          onChange={setModalContratante} onSave={salvarContratanteModal} onClose={() => setModalContratante(null)}
          onCriarItem={criarItemInline}
        />
      )}

      {/* ── Modal: Exportar checklists ── */}
      {exportChk && catalog && (
        <ModalShell title="Exportar checklists" saveLabel="⬇ Exportar" onClose={() => setExportChk(null)}
          onSave={() => {
            if (!exportChk.ids.length) { showToast('Marque ao menos uma contratante'); return }
            if (exportChk.formato === 'md') exportarChecklistMarkdown(exportChk.ids)
            else void exportarChecklistContratantes(exportChk.ids)
            setExportChk(null)
          }}>
          <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>Sai com os itens como estão agora no catálogo (já com o que você acabou de incluir).</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 16 }}>
            <OpcaoCard ativo={exportChk.formato === 'md'} cor={P} fundo={PS} titulo="Texto para o Claude (.md)"
              desc="Um arquivo só, com o critério, se reprova ou orienta e o texto completo de cada item. Ideal para anexar e atualizar a base de avaliação."
              onClick={() => setExportChk(x => x && { ...x, formato: 'md' })} />
            <OpcaoCard ativo={exportChk.formato === 'xlsx'} cor={OK} fundo={OKS} titulo="Planilha (Excel)"
              desc="Uma aba por contratante, como o botão de Contratantes."
              onClick={() => setExportChk(x => x && { ...x, formato: 'xlsx' })} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <b style={{ fontSize: 13 }}>Contratantes ({exportChk.ids.length} de {catalog.contratantes.length})</b>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => setExportChk(x => x && { ...x, ids: catalog.contratantes.map(c => c.id) })} style={{ fontSize: 11.5, border: 'none', background: 'none', color: P, cursor: 'pointer', textDecoration: 'underline' }}>Todas</button>
              <button type="button" onClick={() => setExportChk(x => x && { ...x, ids: [] })} style={{ fontSize: 11.5, border: 'none', background: 'none', color: MU, cursor: 'pointer', textDecoration: 'underline' }}>Nenhuma</button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 4, border: `1px solid ${LINE}`, borderRadius: 8, padding: 8, maxHeight: 260, overflow: 'auto' }}>
            {[...catalog.contratantes].sort((a, b) => nomeC(a).localeCompare(nomeC(b), 'pt-BR')).map(c => {
              const on = exportChk.ids.includes(c.id)
              return (
                <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer', padding: '3px 6px', borderRadius: 6, background: on ? PS : 'transparent' }}>
                  <input type="checkbox" checked={on} onChange={() => setExportChk(x => x && { ...x, ids: on ? x.ids.filter(i => i !== c.id) : [...x.ids, c.id] })} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nomeC(c)}</span>
                </label>
              )
            })}
          </div>
        </ModalShell>
      )}

      {/* ── Modal: Item ── */}
      {modalItemEdit && (
        <ItemModal draft={modalItemEdit} catalog={catalog} usos={usosCatalogo} novo={modalItemNovo} contrsSel={modalItemContrs} onContrsSel={setModalItemContrs} onChange={setModalItemEdit} onSave={salvarItemModal} onClose={() => setModalItemEdit(null)} />
      )}

      {/* ── Modal: Texto ── */}
      {modalTextoEdit && (
        <TextoModal
          draft={modalTextoEdit} novo={modalTextoNovo} CATS={CATS} segmentosDisponiveis={catalog.config.segmentos ?? SETORES_ATUACAO}
          onChange={setModalTextoEdit} onSave={salvarTextoModal} onClose={() => { setModalTextoEdit(null); setPendingLink(null) }}
          anexos={anexos.filter(a => a.texto_id === modalTextoEdit.id)} onUpload={uploadAnexo} onDelAnexo={delAnexo} onBaixarAnexo={baixarAnexo}
        />
      )}

      {modalNovoSegmento && catalog && (() => {
        const textosSegmento = catalog.textos.filter(t => t.categoria === 'segmento')
        return (
          <ModalShell title="Novo segmento" saveLabel="Criar segmento" onClose={() => setModalNovoSegmento(false)} onSave={confirmarNovoSegmento}>
            <Field label="Nome do segmento">
              <input style={inputStyle} value={novoSegmentoNome} onChange={e => setNovoSegmentoNome(e.target.value)} placeholder="Ex.: Vinícolas" autoFocus />
            </Field>
            <div style={{ marginTop: 14 }}>
              <label style={{ fontSize: 11, textTransform: 'uppercase', color: MU, fontWeight: 600, display: 'block', marginBottom: 8 }}>
                Texto do parecer para este segmento
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {textosSegmento.map(t => (
                  <label key={t.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: 'pointer' }}>
                    <input type="radio" name="baseSegmento" checked={novoSegmentoBaseId === t.id} onChange={() => setNovoSegmentoBaseId(t.id)} style={{ marginTop: 3 }} />
                    <span>Manter o padrão de escrita de <b>{t.titulo}</b> <span style={{ color: MU }}>({(t.segmentos ?? []).length} segmento(s) já usam este texto)</span></span>
                  </label>
                ))}
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
                  <input type="radio" name="baseSegmento" checked={novoSegmentoBaseId === ''} onChange={() => setNovoSegmentoBaseId('')} />
                  Escrever um texto próprio para este segmento
                </label>
              </div>
            </div>
          </ModalShell>
        )
      })()}

      {modalNovoTreinamento && (
        <ModalShell title="Novo treinamento" saveLabel="Criar treinamento" onClose={() => setModalNovoTreinamento(false)} onSave={confirmarNovoTreinamento}>
          <Field label="Nome (botão na análise)">
            <input style={inputStyle} value={novoTreinamentoLabel} onChange={e => setNovoTreinamentoLabel(e.target.value)} placeholder="Ex.: NR 13" autoFocus />
          </Field>
          <div style={{ marginTop: 12 }}>
            <Field label="Texto no parecer ({{treinamentos}})">
              <input style={inputStyle} value={novoTreinamentoCorpo} onChange={e => setNovoTreinamentoCorpo(e.target.value)} placeholder="Ex.: NR-13 (Caldeiras, Vasos de Pressão, Tubulações e Tanques Metálicos de Armazenamento)" />
            </Field>
            <div style={{ fontSize: 11.5, color: MU, marginTop: 4 }}>Em branco, usa o próprio nome. Depois dá pra editar em Itens → Treinamentos.</div>
          </div>
        </ModalShell>
      )}

      {novaOpcaoItemId && (() => {
        const item = catalog.itens.find(i => i.id === novaOpcaoItemId)
        if (!item) return null
        const ehTreinamento = item.id === TREINAMENTOS_ITEM_ID
        const existentes = opcoesOrdenadas(item)
        return (
          <ModalShell title={`Adicionar em "${item.titulo}"`} saveLabel="Adicionar" onClose={() => setNovaOpcaoItemId(null)} onSave={confirmarNovaOpcao}>
            <Field label="Nome (botão que aparece na análise)">
              <input style={inputStyle} value={novaOpcaoLabel} onChange={e => setNovaOpcaoLabel(e.target.value)} placeholder={ehTreinamento ? 'Ex.: NR 13' : 'Ex.: nova opção'} autoFocus
                onKeyDown={e => { if (e.key === 'Enter') confirmarNovaOpcao() }} />
            </Field>
            <div style={{ marginTop: 12 }}>
              <Field label={`Texto que entra no parecer${item.variavel ? ` (no lugar de {{${item.variavel}}})` : ''}`}>
                <input style={inputStyle} value={novaOpcaoCorpo} onChange={e => setNovaOpcaoCorpo(e.target.value)}
                  placeholder={ehTreinamento ? 'Ex.: NR-13 (Caldeiras, Vasos de Pressão, Tubulações e Tanques Metálicos de Armazenamento)' : 'Em branco, usa o próprio nome'} />
              </Field>
              <div style={{ fontSize: 11.5, color: MU, marginTop: 4 }}>
                Em branco, usa o próprio nome.{ehTreinamento ? ' A lista fica sempre em ordem de NR.' : ''} Para detalhes (pedir número de página etc.), use Editar no item.
              </div>
            </div>
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, fontWeight: 600, marginBottom: 6 }}>Já cadastrados ({existentes.length})</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, maxHeight: 140, overflowY: 'auto' }}>
                {existentes.map(o => <Tag key={o.id} tone={o.label.trim().toLowerCase() === novaOpcaoLabel.trim().toLowerCase() && novaOpcaoLabel.trim() ? 'no' : 'default'}>{o.label || '(sem nome)'}</Tag>)}
              </div>
            </div>
          </ModalShell>
        )
      })()}

      {modalReprovacaoEdit && (
        <ReprovacaoModal draft={modalReprovacaoEdit} novo={modalReprovacaoNovo} onChange={setModalReprovacaoEdit} onSave={salvarReprovacaoModal} onClose={() => { setModalReprovacaoEdit(null); setPendingLink(null) }} />
      )}

      {inspecionar && (
        <InspectorPanel
          item={inspecionar.item} campo={inspecionar.campo}
          texto={inspecionar.campo === 'textoReprovacaoId' ? getR(inspecionar.item.textoReprovacaoId) : getT(inspecionar.item[inspecionar.campo])}
          onAbrir={abrirDoInspector} onClose={() => setInspecionar(null)}
        />
      )}

      {modalConcessao && (
        <ConcessaoModal
          draft={modalConcessao} catalog={catalog} nomeC={nomeC} analises={finalizadas} empresasBanco={empresasBanco}
          onChange={setModalConcessao} onSave={salvarConcessao} onClose={() => setModalConcessao(null)}
        />
      )}

      {/* ── Modal: Gerar relatórios (PDF/Excel/HTML) sobre itens selecionados ── */}
      {modalRelatorio && catalog && (
        <RelatorioModal
          catalog={catalog} selecionados={relatorioItensSel} onChange={setRelatorioItensSel}
          totalNaLista={bancoFiltrado.length}
          cfg={relatorioCfg} onCfgChange={setRelatorioCfg}
          contarLinhas={() => contarLinhasRelatorio(relatorioItensSel, relatorioCfg)}
          onClose={() => setModalRelatorio(false)}
          onPdf={() => { lembrarRelatorio(relatorioItensSel, relatorioCfg); exportarRelatorioPdf(bancoFiltrado, relatorioItensSel, relatorioCfg) }}
          onExcel={() => { lembrarRelatorio(relatorioItensSel, relatorioCfg); exportarRelatorioExcel(bancoFiltrado, relatorioItensSel, relatorioCfg) }}
          onHtml={() => { lembrarRelatorio(relatorioItensSel, relatorioCfg); exportarRelatorioHtml(bancoFiltrado, relatorioItensSel, relatorioCfg) }}
        />
      )}
    </div>
  )
}

// ─── Modal shell ────────────────────────────────────────────────────────────

function ModalShell({ title, onClose, onSave, saveLabel = 'Salvar', children, wide = false }: {
  title: string; onClose: () => void; onSave: () => void; saveLabel?: string; children: React.ReactNode; wide?: boolean
}) {
  return (
    <div className="gt3-overlay-fade" style={{ position: 'fixed', inset: 0, background: 'rgba(20,28,42,.55)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 16px', overflow: 'auto', zIndex: 9999 }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: wide ? 900 : 640, boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
        <div style={{ padding: '16px 20px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <b style={{ fontSize: 16 }}>{title}</b>
          <button onClick={onClose} className="gt3-close-btn" style={{ background: 'none', border: 0, fontSize: 22, cursor: 'pointer', color: MU, lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: '18px 20px', maxHeight: '66vh', overflow: 'auto' }}>{children}</div>
        <div style={{ padding: '14px 20px', borderTop: `1px solid ${LINE}`, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <Btn onClick={onClose}>Cancelar</Btn>
          <Btn variant="pri" onClick={onSave}>{saveLabel}</Btn>
        </div>
      </div>
    </div>
  )
}

// ─── View: Em andamento ─────────────────────────────────────────────────────

function VAnalises({ lista, nomesContratantes, statusAnalise, onNova, onAbrir, onDel }: {
  lista: AnaliseRow[]; nomesContratantes: (ids: string[]) => string
  statusAnalise: (r: AnaliseRow) => { t: string; c: 'ok' | 'no' | 'na' | 'acc' | 'default'; k: string }
  onNova: () => void; onAbrir: (r: AnaliseRow) => void; onDel: (id: string) => void
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 13, color: MU }}>Análises em andamento — as finalizadas ficam no Banco de dados.</div>
        <Btn variant="pri" onClick={onNova}>✚ Nova análise</Btn>
      </div>
      {!lista.length ? (
        <Empty title="Nenhuma análise em andamento" sub="Crie uma nova para começar o checklist." />
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: 'linear-gradient(to bottom, #FAFCFE, #F5F8FC)' }}>
                  {['Empresa prestadora', 'Contratante', 'Documentos', 'Análise', 'Situação', ''].map((h, i) => (
                    <th key={i} style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.9px', color: 'var(--text-mute)', textAlign: 'left', padding: '9px 10px', borderBottom: '1px solid var(--border-soft)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lista.slice().sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '')).map(a => {
                  const s = statusAnalise(a)
                  return (
                    <tr key={a.id} className="gt3-table-row-hover">
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                        <b>{a.empresa || '(sem nome)'}</b>
                        <div style={{ color: MU, fontSize: 12 }}>{a.cnpj}</div>
                      </td>
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>{nomesContratantes(a.dados.contratanteIds)}</td>
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                        {(a.dados.documentos || []).map(d => <span key={d} style={{ marginRight: 4 }}><Tag>{d}</Tag></span>)}
                      </td>
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                        {fmtD(a.dados.data)}<div style={{ color: MU, fontSize: 12 }}>prazo {fmtD(a.dados.prazo)}</div>
                      </td>
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone={s.c}>{s.t}</Tag></td>
                      <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)', textAlign: 'right' }}>
                        <Btn small onClick={() => onAbrir(a)}>Abrir</Btn>{' '}
                        <Btn small variant="gho" onClick={() => onDel(a.id)}>Excluir</Btn>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}

// ─── View: Nova análise (checklist + e-mail) ────────────────────────────────

function VAnalise({ draft, draftId, catalog, emailCorpo, emailBuilt, modoReprovacao, modoRestricaoCritica, itensDaAnalise, getT, getR, nomeC, nomesContratantes, anexos, empresasBanco, concessoesDaEmpresa, nomeContratanteConcessao, focoEmpresa, onNovoSegmento, onNovoTreinamento, onField, onEmpresaBlur, onToggleDoc, onToggleContratante, onToggleSetor, onDot, onObs, onPrazoRestricao, onOpcao, onOpcaoTexto, onValidade, onLimpar, onSalvar, onFinalizar, onDescartar, onEmailChange, onCopiar, quadros, onCopiarQuadro, onCopiarAssunto, onEml, onMailto, onRegerar, onBaixarAnexo, onAplicarRetorno, onCopiarTexto }: {
  quadros: { doc: string; html: string }[]; onCopiarQuadro: (doc: string, html: string) => void
  draft: AnaliseDados; draftId: string | null; catalog: Catalog
  emailCorpo: string; emailBuilt: { assunto: string; corpo: string; restricoes: number; orientativos: number; aprovados: number; criticos: number; total: number; marcados: number } | null; modoReprovacao: boolean; modoRestricaoCritica: boolean
  itensDaAnalise: (a: AnaliseDados) => ItemDaAnalise[]
  getT: (id?: string | null) => TextoEmail | undefined; getR: (id?: string | null) => TextoReprovacao | undefined; nomeC: (c?: Contratante) => string
  nomesContratantes: (ids: string[]) => string
  anexos: Anexo[]
  empresasBanco: string[]
  /** Concessões de prazo psicossocial ainda ativas da empresa digitada — aviso abaixo do nome. */
  concessoesDaEmpresa: ConcessaoPsico[]; nomeContratanteConcessao: (c: ConcessaoPsico) => string
  focoEmpresa: number; onNovoSegmento: () => void; onNovoTreinamento: () => void
  onField: <K extends keyof AnaliseDados>(k: K, v: AnaliseDados[K]) => void
  onEmpresaBlur: (nome: string) => void
  onToggleDoc: (d: DocKey) => void; onToggleContratante: (id: string) => void; onToggleSetor: (setor: string) => void
  onDot: (itemId: string, val: StatusResp) => void; onObs: (itemId: string, obs: string) => void
  onPrazoRestricao: (itemId: string, dias: number) => void
  onOpcao: (itemId: string, opcaoId: string, multipla: boolean) => void
  onOpcaoTexto: (itemId: string, opcaoId: string, texto: string) => void
  onValidade: (doc: DocValidavel, patch: Partial<ValidadeInfo>) => void
  onLimpar: () => void; onSalvar: () => void; onFinalizar: () => void; onDescartar: () => void
  onEmailChange: (v: string) => void; onCopiar: () => void; onCopiarAssunto: () => void; onEml: () => void; onMailto: () => void; onRegerar: () => void
  onBaixarAnexo: (id: string) => void
  onAplicarRetorno: (r: ResultadoImportacao) => void; onCopiarTexto: (texto: string, rotulo: string) => void
}) {
  // Mede a própria barra de ações (também congelada) pra empilhar o painel do parecer
  // logo abaixo dela — sem isso o painel (sticky com offset fixo) ficaria por baixo do
  // cabeçalho do módulo + desta barra, cortado, quando as duas travam no topo do scroll.
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [toolbarH, setToolbarH] = useState(0)
  const [setoresAbertos, setSetoresAbertos] = useState(false)
  const [importarAberto, setImportarAberto] = useState(false)
  // Análise nova abre com o cursor em "Empresa prestadora" (e não lá embaixo, nas contratantes).
  const empresaRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (draftId || draft.empresa) return
    const el = empresaRef.current
    if (!el) return
    el.scrollIntoView({ block: 'center' })
    el.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focoEmpresa])
  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const medir = () => setToolbarH(el.offsetHeight)
    medir()
    const ro = new ResizeObserver(medir)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const itens = itensDaAnalise(draft)
  const itensStatus = itens.filter(i => i.tipo !== 'opcoes')
  const grupos = DOC_ORDER.filter(d => itens.some(i => i.documento === d))
  const pgrReprovado = itens.some(i => i.documento === 'PGR' && i.critico && draft.respostas[i.id]?.status === 'nao')
  const pcmsoReprovado = itens.some(i => i.documento === 'PCMSO' && i.critico && draft.respostas[i.id]?.status === 'nao')
  const segmentosDisponiveis = catalog.config.segmentos ?? SETORES_ATUACAO
  const camposFaltando = (catalog.config.camposObrigatorios ?? []).filter(key => campoAnaliseVazio(draft, key))
  const campoObrigatorioVazio = (key: string) => (catalog.config.camposObrigatorios ?? []).includes(key) && campoAnaliseVazio(draft, key)
  const redStyle = (vazio: boolean): React.CSSProperties => (vazio ? { border: `1px solid ${NO}`, background: NOS } : {})
  const semMarcar = contarItensSemMarcar(itens, draft.respostas)
  const podeFinalizarOuCopiar = semMarcar === 0 || modoReprovacao
  const ok = itensStatus.filter(i => draft.respostas[i.id]?.status === 'ok').length
  const restr = itensStatus.filter(i => draft.respostas[i.id]?.status === 'restricao').length
  const na = itensStatus.filter(i => draft.respostas[i.id]?.status === 'na').length
  const textoIdsRelevantes = new Set<string>()
  itens.forEach(i => {
    const s = draft.respostas[i.id]?.status
    if (s === 'nao' && i.textoLink) textoIdsRelevantes.add(i.textoLink)
    else if (s === 'restricao' && i.textoRestricaoId) textoIdsRelevantes.add(i.textoRestricaoId)
  })
  const anexosSugeridos = anexos.filter(a => textoIdsRelevantes.has(a.texto_id))
  const apl = itensStatus.length - na
  const pct = apl ? Math.round((ok + restr) / apl * 100) : 0

  return (
    <div>
      <div ref={toolbarRef} style={{
        position: 'sticky', top: 0, zIndex: 5, background: '#F4F6FA',
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12,
        paddingTop: 4, paddingBottom: 14, flexWrap: 'wrap',
      }}>
        <div style={{ fontSize: 13, color: MU }}>Marque cada item — item crítico marcado como reprovação já reprova o cadastro; os demais entram como orientativo ou restrição no parecer.</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Btn variant="gho" onClick={onLimpar}>Limpar respostas</Btn>
          <Btn onClick={onSalvar}>💾 Salvar rascunho</Btn>
          <Btn variant="danger" onClick={onDescartar}>🗑 Descartar análise</Btn>
          <Btn variant="acc" disabled={!podeFinalizarOuCopiar} onClick={onFinalizar} title={podeFinalizarOuCopiar ? undefined : `Faltam ${semMarcar} item(ns) sem marcação`}>✔ Finalizar análise</Btn>
          <div style={{ flexBasis: '100%', textAlign: 'right', fontSize: 11.5, color: MU }}>Ao finalizar, confirmo que conferi a análise.</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 430px', gap: 16, alignItems: 'start' }}>
        <div>
          <Card style={{ padding: '16px 18px', marginBottom: 14 }}>
            <Field label="Empresa prestadora">
              <input ref={empresaRef} style={{ ...inputStyle, ...redStyle(campoObrigatorioVazio('empresa')) }} value={draft.empresa}
                onChange={e => onField('empresa', e.target.value)} onBlur={e => onEmpresaBlur(e.target.value)} placeholder="Razão social" />
            </Field>
            {concessoesDaEmpresa.map(c => {
              const vencida = c.prazo_concedido < hoje()
              return (
                <div key={c.id} style={{ marginTop: 10, background: vencida ? NOS : DOURADOS, border: `1px solid ${vencida ? NO : DOURADO}`, borderRadius: 8, padding: '8px 12px', fontSize: 12.5, color: TX }}>
                  <b style={{ color: vencida ? NO : DOURADO }}>⏳ Concessão de prazo dos psicossociais {vencida ? '— prazo vencido' : 'ativa'}</b>
                  <div>
                    {nomeContratanteConcessao(c)} autorizou em {fmtD(c.data_autorizacao)}{c.autorizado_por ? ` (${c.autorizado_por})` : ''} prazo até <b>{fmtD(c.prazo_concedido)}</b> — {difDias(c.prazo_original, c.prazo_concedido)} dia(s) além de {fmtD(c.prazo_original)}.
                  </div>
                  <div style={{ color: MU, marginTop: 2 }}>
                    {draft.contratanteIds.includes(c.contratante_id)
                      ? 'Se esta análise for finalizada sem reprovação e com o psicossocial conforme (ou com restrição), a empresa sai da concessão automaticamente.'
                      : 'Selecione essa contratante abaixo para que a aprovação desta análise encerre a concessão.'}
                  </div>
                </div>
              )
            })}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginTop: 12 }}>
              <Field label="E-mail de destino — separe vários com ;">
                <input style={{ ...inputStyle, ...redStyle(campoObrigatorioVazio('emailDestino')) }} type="text" value={draft.emailDestino} onChange={e => onField('emailDestino', e.target.value)} placeholder="contato@empresa.com.br;financeiro@empresa.com.br" />
              </Field>
              <Field label="Data da análise"><input style={{ ...inputStyle, ...redStyle(campoObrigatorioVazio('data')) }} type="date" value={draft.data} onChange={e => onField('data', e.target.value)} /></Field>
              <Field label="Analista"><input style={{ ...inputStyle, ...redStyle(campoObrigatorioVazio('responsavel')) }} value={draft.responsavel} onChange={e => onField('responsavel', e.target.value)} /></Field>
              <Field label="Reincidência">
                <select style={{ ...inputStyle, ...redStyle(campoObrigatorioVazio('reincidencia')) }} value={draft.reincidencia} onChange={e => onField('reincidencia', e.target.value as Reincidencia)}>
                  <option value="">— Selecione —</option>
                  <option value="nova">Nova</option>
                  <option value="reincidente">Reincidente</option>
                </select>
              </Field>
            </div>
            <div style={{ marginTop: 12 }}>
              <Field label="Setor(es) de atuação">
                <button
                  type="button"
                  onClick={() => setSetoresAbertos(v => !v)}
                  style={{
                    width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10,
                    padding: '9px 12px', borderRadius: 8, border: `1px solid ${LINE}`, background: '#fff', cursor: 'pointer',
                    fontSize: 12.5, color: draft.setoresAtuacao.length ? TX : MU, fontFamily: 'inherit', textAlign: 'left',
                    ...redStyle(campoObrigatorioVazio('setoresAtuacao')),
                  }}
                >
                  <span>{draft.setoresAtuacao.length ? draft.setoresAtuacao.join(', ') : 'Nenhum selecionado — clique para escolher'}</span>
                  <span style={{ color: MU, fontSize: 11, flexShrink: 0 }}>{setoresAbertos ? '▲ recolher' : '▼ expandir'}</span>
                </button>
                {setoresAbertos && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', padding: '9px 12px', marginTop: 6, borderRadius: 8, border: `1px solid ${LINE}`, background: '#FBFCFE' }}>
                    {segmentosDisponiveis.map(s => (
                      <label key={s} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: TX, cursor: 'pointer' }}>
                        <input type="checkbox" checked={draft.setoresAtuacao.includes(s)} onChange={() => onToggleSetor(s)} />
                        {s}
                      </label>
                    ))}
                    <button type="button" onClick={onNovoSegmento} style={{
                      border: `1px dashed ${P}`, background: '#fff', color: P, borderRadius: 99, padding: '2px 10px',
                      fontSize: 12, cursor: 'pointer', fontFamily: 'inherit',
                    }}>✚ Novo segmento</button>
                  </div>
                )}
              </Field>
            </div>
            <div style={{ marginTop: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: TX, cursor: 'pointer' }}>
                <input type="checkbox" checked={draft.subcontratada} onChange={e => onField('subcontratada', e.target.checked)} />
                Empresa subcontratada (contratada por outra empresa, não direto pela contratante)
              </label>
              {draft.subcontratada && (
                <div style={{ marginTop: 8 }}>
                  <Field label="Empresa contratante — busca no banco">
                    <input style={inputStyle} list="lista-empresas-banco" value={draft.empresaContratanteSub}
                      onChange={e => onField('empresaContratanteSub', e.target.value)} placeholder="Nome da empresa que subcontratou" />
                    <datalist id="lista-empresas-banco">
                      {empresasBanco.map(nome => <option key={nome} value={nome} />)}
                    </datalist>
                  </Field>
                </div>
              )}
            </div>
            <div style={{ height: 1, background: LINE, margin: '14px 0' }} />
            <label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, marginBottom: 5, fontWeight: 600 }}>
              Contratante(s) {draft.contratanteIds.length > 1 && <span style={{ fontWeight: 400, textTransform: 'none', color: MU }}>— itens específicos de cada uma ficam separados no checklist</span>}
            </label>
            {catalog.contratantes.length === 0 ? (
              <span style={{ color: MU, fontSize: 12.5 }}>Cadastre uma contratante primeiro.</span>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {catalog.contratantes.map(c => {
                  const sel = draft.contratanteIds.includes(c.id)
                  return (
                    <button key={c.id} onClick={() => onToggleContratante(c.id)} style={{
                      border: `1px solid ${P}`, background: sel ? P : '#fff', color: sel ? '#fff' : P,
                      padding: '6px 14px', borderRadius: 99, cursor: 'pointer', fontSize: 12.5, fontWeight: sel ? 600 : 400, fontFamily: 'inherit',
                    }}>{nomeC(c)}</button>
                  )
                })}
              </div>
            )}
            {draft.contratanteIds.length > 0 && (
              <div style={{ fontSize: 11.5, color: MU, marginTop: 6 }}>
                {'{{contratante}}'} nos textos gerais do parecer: <b>{nomesContratantes(draft.contratanteIds)}</b>
              </div>
            )}
            <div style={{ height: 1, background: LINE, margin: '14px 0' }} />
            <label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, marginBottom: 5, fontWeight: 600 }}>Documentos analisados</label>
            <div style={{ display: 'inline-flex', border: `1px solid ${P}`, borderRadius: 9, overflow: 'hidden' }}>
              {DOC_TYPES.map((d, i) => (
                <button key={d} onClick={() => onToggleDoc(d)} style={{
                  border: 0, background: draft.documentos.includes(d) ? P : '#fff', color: draft.documentos.includes(d) ? '#fff' : P,
                  padding: '8px 20px', cursor: 'pointer', fontSize: 13, fontWeight: draft.documentos.includes(d) ? 600 : 400,
                  borderRight: i < DOC_TYPES.length - 1 ? `1px solid ${P}` : 'none', fontFamily: 'inherit',
                }}>{d}</button>
              ))}
            </div>
            <span style={{ color: MU, fontSize: 12, marginLeft: 10 }}>Itens gerais entram sempre.</span>
            <div style={{ height: 1, background: LINE, margin: '14px 0' }} />
            <div style={{ height: 7, background: LINE, borderRadius: 99, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: pct + '%', background: OK, transition: 'width .25s' }} />
            </div>
            <div style={{ color: MU, fontSize: 12, marginTop: 6 }}>
              {ok} de {apl} itens conformes ({pct}%){restr ? ' · ' + restr + ' com restrição' : ''} · {na} não aplicáveis
            </div>
          </Card>

          {(() => {
            // "Colar retorno" só libera junto com o checklist: contratante (tipo de checklist)
            // escolhida e campos obrigatórios preenchidos — antes disso não há onde casar os itens.
            const motivoTrava = !draft.contratanteIds.length ? 'Selecione a contratante (tipo de checklist) acima'
              : camposFaltando.length ? 'Preencha os campos obrigatórios acima'
                : !itens.length ? 'Nenhum item de checklist vinculado' : ''
            return (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '0 0 12px' }}>
                <Btn variant="acc" disabled={!!motivoTrava} onClick={() => setImportarAberto(true)}
                  title={motivoTrava || 'Colar o JSON devolvido pelo Claude e preencher as bolinhas automaticamente'}>
                  🤖 Colar retorno do Claude
                </Btn>
                {motivoTrava && <span style={{ fontSize: 12, color: MU }}>🔒 {motivoTrava} para liberar.</span>}
              </div>
            )
          })()}
          {draft.retornoClaude && draft.contratanteIds.length > 0 && (
            <PainelRetornoClaude resumo={draft.retornoClaude} onCopiar={onCopiarTexto} onRemover={() => onField('retornoClaude', undefined)} />
          )}
          {importarAberto && (
            <ImportarRetornoModal
              respostasAtuais={draft.respostas}
              itensVisiveis={respostas => itensDaAnalise({ ...draft, respostas: respostas as Record<string, Resposta> })}
              cnpjAnalise={draft.cnpj}
              checklistsAnalise={draft.contratanteIds.map(id => nomeC(catalog.contratantes.find(c => c.id === id))).filter(Boolean)}
              onAplicar={r => { setImportarAberto(false); onAplicarRetorno(r) }}
              onClose={() => setImportarAberto(false)}
            />
          )}

          {!draft.contratanteIds.length ? (
            <Empty title="Selecione ao menos uma contratante" sub="O checklist libera assim que uma contratante for indicada acima." />
          ) : camposFaltando.length > 0 ? (
            <Empty
              title="Preencha os campos obrigatórios"
              sub={'Faltam: ' + camposFaltando.map(k => CAMPOS_ANALISE.find(c => c.key === k)?.label || k).join(', ') + ' (destacados em vermelho acima).'}
            />
          ) : !itens.length ? (
            <Empty title="Nenhum item vinculado" sub="Cadastre a contratante e selecione os itens de checklist aplicáveis." />
          ) : grupos.map(d => {
            const g = itens.filter(i => i.documento === d)
            const gStatus = g.filter(i => i.tipo !== 'opcoes')
            const okG = gStatus.filter(i => draft.respostas[i.id]?.status === 'ok').length
            const multi = draft.contratanteIds.length > 1
            const comuns = multi ? g.filter(i => i.contratanteIds.length === draft.contratanteIds.length) : g
            const especificos = multi
              ? draft.contratanteIds
                .map(cid => ({
                  contratanteId: cid,
                  nome: nomeC(catalog.contratantes.find(c => c.id === cid)),
                  itens: g.filter(i => i.contratanteIds.length < draft.contratanteIds.length && i.contratanteIds.includes(cid)),
                }))
                .filter(eg => eg.itens.length > 0)
              : []
            const subheader = (texto: string) => (
              <div style={{ padding: '8px 14px', background: '#FBFCFE', borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
                <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: MU, fontWeight: 600 }}>{texto}</span>
              </div>
            )
            const renderItem = (i: ItemDaAnalise, idx: number, arr: ItemDaAnalise[]) => {
                  if (i.tipo === 'opcoes') {
                    const respondido = draft.respostas[i.id]?.opcoesSelecionadas
                    const selecionadas = respondido && respondido.length ? respondido : i.opcoes.filter(o => o.padrao).map(o => o.id)
                    // Segue restrição/reprovação: item que só aparece quando o item-condição foi
                    // marcado "Aprovado com restrição" ou "Reprovação" — usa a mesma cor da
                    // bolinha que disparou (dourada ou vermelha), em vez do azul padrão, pra
                    // deixar visualmente claro que os dois estão vinculados.
                    const condItemPai = catalog.itens.find(x => x.id === i.condicaoItemId)
                    const seguindoRestricao = i.condicaoValor === 'restricao' && condItemPai?.tipo !== 'opcoes'
                    const seguindoReprovacao = i.condicaoValor === 'nao' && condItemPai?.tipo !== 'opcoes'
                    const corSel = seguindoRestricao ? AC : seguindoReprovacao ? NO : P
                    const corTxtSel = seguindoRestricao ? '#3A2E14' : '#fff'
                    const bgDerivado = seguindoRestricao ? ASO : seguindoReprovacao ? NOS : undefined
                    return (
                      <div key={i.id} id={'wf-item-' + i.id} style={{ padding: '12px 14px', borderBottom: idx < arr.length - 1 ? '1px solid #F0F3F8' : undefined, background: bgDerivado, boxShadow: bgDerivado ? `inset 4px 0 0 ${corSel}` : undefined }}>
                        <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          {i.titulo}
                          <TagClaude r={draft.respostas[i.id]} />
                          {seguindoRestricao && <Tag tone="acc">◐ segue aprovado com restrição</Tag>}
                          {seguindoReprovacao && <Tag tone="no">✕ segue reprovação</Tag>}
                          {multi && i.contratanteIds.length < draft.contratanteIds.length ? (
                            <Tag tone="acc">{i.contratanteIds.map(cid => nomeC(catalog.contratantes.find(c => c.id === cid))).join(', ')}</Tag>
                          ) : i.escopo === 'especifico' ? (
                            <Tag tone="acc">exigência da contratante</Tag>
                          ) : null}
                          <Tag>{'{{' + (i.variavel || '?') + '}}'}</Tag>
                        </div>
                        <div style={{ fontSize: 12.5, color: MU, marginTop: 2 }}>{i.descricao}</div>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                          {opcoesOrdenadas(i).map(o => {
                            const sel = selecionadas.includes(o.id)
                            return (
                              <button key={o.id} onClick={() => onOpcao(i.id, o.id, i.multiplaEscolha)} style={{
                                padding: '6px 13px', borderRadius: 99, border: `1.5px solid ${sel ? corSel : LINE}`,
                                background: sel ? corSel : '#fff', color: sel ? corTxtSel : TX, fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit', fontWeight: sel ? 600 : 400,
                              }}>{o.label || '(sem rótulo)'}</button>
                            )
                          })}
                          {!i.opcoes.length && <span style={{ fontSize: 12, color: MU }}>Nenhuma opção cadastrada neste item.</span>}
                          {i.id === TREINAMENTOS_ITEM_ID && (
                            <button onClick={onNovoTreinamento} style={{
                              padding: '6px 13px', borderRadius: 99, border: `1.5px dashed ${P}`, background: '#fff', color: P,
                              fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit',
                            }}>✚ Novo treinamento</button>
                          )}
                        </div>
                        {opcoesOrdenadas(i).filter(o => o.pedirTexto && selecionadas.includes(o.id)).map(o => (
                          <input key={o.id} style={{ ...inputStyle, marginTop: 8, fontSize: 12.5, padding: '6px 9px' }}
                            placeholder={o.placeholder || `Detalhe de "${o.label}"`}
                            value={draft.respostas[i.id]?.textosLivres?.[o.id] || ''}
                            onChange={e => onOpcaoTexto(i.id, o.id, e.target.value)} />
                        ))}
                      </div>
                    )
                  }
                  const r = draft.respostas[i.id] || { status: '' as StatusResp, obs: '' }
                  const t = getT(i.textoLink)
                  const tRestr = getT(i.textoRestricaoId)
                  const tAprov = getT(i.textoAprovadoId)
                  // O "✕"/"◐" deste item abriu um campo adicional (ex.: Assinatura → página/capa):
                  // os dois ficam com o mesmo destaque, em vez de só o adicional.
                  const abriuAdicional = (r.status === 'nao' || r.status === 'restricao')
                    && itens.some(x => x.tipo === 'opcoes' && x.condicaoItemId === i.id && x.condicaoValor === r.status)
                  const corVinculo = abriuAdicional ? (r.status === 'restricao' ? AC : NO) : undefined
                  const bg = abriuAdicional ? (r.status === 'restricao' ? ASO : NOS)
                    : r.status === 'nao' ? '#FEF8F8' : r.status === 'ok' ? '#F8FDFA' : r.status === 'restricao' ? ASO : undefined
                  const opcoesStatus = i.statusOptions?.length ? i.statusOptions : DEFAULT_STATUS_OPTIONS
                  const dots = ALL_DOTS.filter(dd => opcoesStatus.includes(dd.val))
                  return (
                    <div key={i.id} id={'wf-item-' + i.id} style={{ display: 'flex', gap: 14, padding: '12px 14px', borderBottom: idx < arr.length - 1 && !abriuAdicional ? '1px solid #F0F3F8' : undefined, alignItems: 'flex-start', background: bg, boxShadow: corVinculo ? `inset 4px 0 0 ${corVinculo}` : undefined }}>
                      <div style={{ display: 'flex', gap: 6, paddingTop: 2 }}>
                        {dots.map(dd => {
                          const on = r.status === dd.val
                          const glow = dd.val === 'ok' ? OKS : dd.val === 'nao' ? NOS : dd.val === 'restricao' ? ASO : NAS
                          return (
                            <button key={dd.val} title={dd.label} onClick={() => onDot(i.id, dd.val)} style={{
                              width: 26, height: 26, borderRadius: '50%', border: `2px solid ${on ? dd.on : P}`, background: on ? dd.on : '#fff',
                              cursor: 'pointer', display: 'grid', placeItems: 'center', fontSize: 13, fontWeight: 800, color: on ? dd.onFg : '#A8B7D2',
                              boxShadow: on ? `0 0 0 3px ${glow}` : '0 1px 2px rgba(42,79,150,.14)',
                            }}>{dd.symbol}</button>
                          )
                        })}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          {i.titulo}
                          {i.critico && <Tag tone="no">crítico</Tag>}
                          <TagClaude r={r} />
                          {multi && i.contratanteIds.length < draft.contratanteIds.length ? (
                            <Tag tone="acc">{i.contratanteIds.map(cid => nomeC(catalog.contratantes.find(c => c.id === cid))).join(', ')}</Tag>
                          ) : i.escopo === 'especifico' ? (
                            <Tag tone="acc">exigência da contratante</Tag>
                          ) : null}
                          {opcoesStatus.includes('nao') && !t && <Tag tone="no">sem texto vinculado</Tag>}
                          {opcoesStatus.includes('restricao') && !tRestr && <Tag tone="acc">sem texto de restrição</Tag>}
                        </div>
                        <div style={{ fontSize: 12.5, color: MU, marginTop: 2 }}>{i.descricao}</div>
                        {r.status === 'ok' && !!i.textoAprovadoId && (
                          <div style={{ marginTop: 6, fontSize: 12, color: OK }}>
                            ✅ Destaque no parecer: {tAprov?.titulo}
                          </div>
                        )}
                        {r.status === 'nao' && i.critico && (
                          <div style={{ marginTop: 6, fontSize: 12, color: NO }}>
                            🚫 Reprovação: {getR(i.textoReprovacaoId)?.titulo || 'sem texto de reprovação vinculado — cadastre em Textos de reprovação'}
                          </div>
                        )}
                        {r.status === 'nao' && !i.critico && (
                          <div style={{ marginTop: 6, fontSize: 12, color: MU }}>
                            📝 Orientativo no parecer: {t?.titulo || 'sem texto vinculado — cadastre na Biblioteca de textos'}
                          </div>
                        )}
                        {r.status === 'restricao' && (
                          <div style={{ marginTop: 6, fontSize: 12, color: '#8A6A22' }}>
                            ◐ Restrição: {tRestr?.titulo || 'sem texto de restrição vinculado — cadastre um texto de categoria Restrição'}
                          </div>
                        )}
                        {r.status === 'restricao' && (
                          <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 11.5, color: MU }}>Prazo da restrição ({'{{prazorestricao}}'}):</span>
                            {[30, 60, 90].map(dias => {
                              const sel = (r.prazoRestricaoDias || 60) === dias
                              return (
                                <button key={dias} onClick={() => onPrazoRestricao(i.id, dias)} style={{
                                  padding: '3px 12px', borderRadius: 99, border: `1.5px solid ${sel ? AC : LINE}`,
                                  background: sel ? ASO : '#fff', color: sel ? '#8A6A22' : MU, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', fontWeight: sel ? 700 : 400,
                                }}>{dias} dias</button>
                              )
                            })}
                          </div>
                        )}
                        {(r.status === 'nao' || r.status === 'restricao') && (
                          <div style={{ marginTop: 8 }}>
                            <RichTextEditor value={r.obs} minRows={1} placeholder="Observação específica (entra no e-mail abaixo do texto padrão)"
                              onChange={v => onObs(i.id, v)} />
                          </div>
                        )}
                      </div>
                    </div>
                  )
            }
            return (
              <div key={d} style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: 'hidden', marginBottom: 12, background: '#fff' }}>
                <div style={{ background: '#F7F9FD', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${LINE}` }}>
                  <b style={{ fontSize: 13, letterSpacing: '.02em' }}>{d}</b>
                  <span style={{ color: MU, fontSize: 12 }}>{okG}/{gStatus.length} conformes</span>
                </div>
                {d === 'PCMSO' && pgrReprovado && !pcmsoReprovado && (
                  <div style={{ padding: '8px 14px', background: NOS, borderBottom: `1px solid ${LINE}`, fontSize: 12.5, color: NO }}>
                    🚫 PGR com item crítico reprovado — o PCMSO também sai como reprovação: <b>{OBS_AGUARDANDO_PGR}</b> (quadro &quot;Copiar PCMSO&quot; no parecer)
                  </div>
                )}
                {draft.docsMantidos?.includes(d) && (
                  <div style={{ padding: '8px 14px', background: OKS, borderBottom: `1px solid ${LINE}`, fontSize: 12.5, color: OK }}>
                    📌 {d === 'GERAL' ? 'Itens gerais mantidos' : `${d} mantido`} da análise anterior{draft.dataAnaliseAnterior ? ` (${fmtD(draft.dataAnaliseAnterior)})` : ''} — o preenchimento abaixo veio de lá; altere só se precisar.
                  </div>
                )}
                {!multi ? (
                  comuns.map((i, idx) => renderItem(i, idx, comuns))
                ) : (
                  <>
                    {comuns.length > 0 && (
                      <>
                        {subheader('Comuns')}
                        {comuns.map((i, idx) => renderItem(i, idx, comuns))}
                      </>
                    )}
                    {especificos.map(eg => (
                      <div key={eg.contratanteId}>
                        {subheader('Específicos — ' + eg.nome)}
                        {eg.itens.map((i, idx) => renderItem(i, idx, eg.itens))}
                      </div>
                    ))}
                  </>
                )}
                {(d === 'PGR' || d === 'PCMSO' || d === 'LTCAT') && draft.respostas[FRENTE_TRABALHO_ITEM_ID]?.status !== 'nao' && (
                  <div style={{ padding: '10px 14px', background: '#F7F9FD', borderTop: `1px solid ${LINE}` }}>
                    <span style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', color: MU, fontWeight: 600 }}>Validade do {d}</span>
                    <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      {VALIDADE_TIPOS.map(vt => {
                        const on = draft.validades?.[d]?.tipo === vt.val
                        return (
                          <button key={vt.val} onClick={() => onValidade(d, vt.val === 'anual' ? { tipo: 'anual', meses: 12 } : vt.val === 'bienal' ? { tipo: 'bienal', meses: 24 } : vt.val === 'na' ? { tipo: 'na', meses: 0 } : { tipo: 'personalizada', meses: draft.validades?.[d]?.meses ?? 12 })}
                            style={{
                              border: `1px solid ${on ? P : LINE}`, background: on ? P : '#fff', color: on ? '#fff' : TX,
                              borderRadius: 7, padding: '5px 12px', fontSize: 12.5, cursor: 'pointer', fontFamily: 'inherit',
                            }}>
                            {vt.label}
                          </button>
                        )
                      })}
                      {draft.validades?.[d]?.tipo === 'personalizada' && (
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: MU }}>
                          <input type="number" min={1} max={36} value={draft.validades[d]!.meses}
                            onChange={e => onValidade(d, { meses: Math.min(36, Math.max(1, parseInt(e.target.value) || 1)) })}
                            style={{ ...inputStyle, width: 64, padding: '5px 8px' }} /> meses
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        <div style={{ position: 'sticky', top: toolbarH + 16, zIndex: 4 }}>
        {!draft.contratanteIds.length ? (
          <Card style={{ padding: '32px 20px', textAlign: 'center', color: MU }}>
            <b style={{ display: 'block', color: TX, marginBottom: 4, fontSize: 15 }}>E-mail bloqueado</b>
            Selecione ao menos uma contratante para liberar a montagem do e-mail.
          </Card>
        ) : camposFaltando.length > 0 ? (
          <Card style={{ padding: '32px 20px', textAlign: 'center', color: MU }}>
            <b style={{ display: 'block', color: TX, marginBottom: 4, fontSize: 15 }}>E-mail bloqueado</b>
            Preencha os campos obrigatórios destacados em vermelho acima.
          </Card>
        ) : (
        <>
          <div style={{ background: modoReprovacao ? NO : modoRestricaoCritica ? AC : P, color: modoRestricaoCritica && !modoReprovacao ? '#3A2E14' : '#fff', padding: '12px 16px', borderRadius: '10px 10px 0 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <b style={{ fontSize: 13.5 }}>{modoReprovacao ? '🚫 Reprovação em construção' : modoRestricaoCritica ? '◐ Parecer com restrição crítica' : '✉️ Parecer em construção'}</b>
            <span style={{ fontSize: 12 }}>
              {modoReprovacao
                ? (emailBuilt ? emailBuilt.criticos + ' item(ns) crítico(s)' : '')
                : (emailBuilt
                  ? ([
                      emailBuilt.restricoes ? emailBuilt.restricoes + ' restrição(ões)' : '',
                      emailBuilt.orientativos ? emailBuilt.orientativos + ' orientativo(s)' : '',
                      emailBuilt.aprovados ? emailBuilt.aprovados + ' destaque(s)' : '',
                    ].filter(Boolean).join(' · ') || (emailBuilt.marcados ? 'Aprovado sem observações' : 'Nada avaliado'))
                  : '')}
            </span>
          </div>
          {modoReprovacao && (
            <div style={{ background: NOS, color: NO, fontSize: 12, padding: '8px 16px', borderLeft: `1px solid ${LINE}`, borderRight: `1px solid ${LINE}` }}>
              Item(ns) crítico(s) reprovado(s) — cadastro não pode ser liberado enquanto não forem corrigidos.
            </div>
          )}
          {!modoReprovacao && modoRestricaoCritica && (
            <div style={{ background: ASO, color: '#8A6A22', fontSize: 12, padding: '8px 16px', borderLeft: `1px solid ${LINE}`, borderRight: `1px solid ${LINE}` }}>
              Item(ns) crítico(s) aprovado(s) com restrição — o parecer já contempla o prazo indicado no checklist.
            </div>
          )}
          <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderTop: 0, borderRadius: '0 0 10px 10px' }}>
            <div style={{ padding: '12px 12px 0' }}>
              <Field label="Assunto">
                <div style={{ display: 'flex', gap: 6 }}>
                  <input style={{ ...inputStyle, background: '#F7F9FD', flex: 1 }} readOnly value={emailBuilt?.assunto || ''} />
                  <Btn small title="Copiar assunto" onClick={onCopiarAssunto}>📋</Btn>
                </div>
              </Field>
            </div>
            <div style={{ padding: '12px 12px 0' }}><label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, marginBottom: 5, fontWeight: 600 }}>Corpo</label></div>
            <div style={{ padding: '0 12px 12px' }}>
              <RichTextEditor value={emailCorpo} onChange={onEmailChange} minRows={15} resizable
                locked={!podeFinalizarOuCopiar}
                lockedMessage={`Faltam ${semMarcar} item(ns) sem marcação — edição e cópia liberam quando o checklist estiver completo`} />
            </div>
            <div style={{ display: 'flex', gap: 8, padding: 12, borderTop: `1px solid ${LINE}`, flexWrap: 'wrap', alignItems: 'center' }}>
              {quadros.map(q => (
                <Btn key={q.doc} variant="pri" small disabled={!podeFinalizarOuCopiar} onClick={() => onCopiarQuadro(q.doc, q.html)} title={`Copiar só a observação de ${q.doc}`}>📋 Copiar {q.doc}</Btn>
              ))}
              <Btn variant={quadros.length ? 'default' : 'pri'} small disabled={!podeFinalizarOuCopiar} onClick={onCopiar} title={podeFinalizarOuCopiar ? undefined : `Faltam ${semMarcar} item(ns) sem marcação`}>📋 Copiar {quadros.length ? 'tudo' : ''}</Btn>
              <Btn variant="acc" small disabled={!podeFinalizarOuCopiar} onClick={onEml} title={podeFinalizarOuCopiar ? undefined : `Faltam ${semMarcar} item(ns) sem marcação`}>⬇️ Baixe o e-mail pronto</Btn>
              <Btn small disabled={!podeFinalizarOuCopiar} onClick={onMailto} title={podeFinalizarOuCopiar ? undefined : `Faltam ${semMarcar} item(ns) sem marcação`}>↗ Abrir no e-mail</Btn>
              <Btn variant="gho" small onClick={onRegerar}>↻ Regerar</Btn>
              {!podeFinalizarOuCopiar && (
                <span style={{ fontSize: 11.5, color: NO }}>⚠ Faltam {semMarcar} item(ns) sem marcação para liberar cópia/envio.</span>
              )}
            </div>
            {anexosSugeridos.length > 0 && (
              <div style={{ padding: 12, borderTop: `1px solid ${LINE}`, background: '#F7F9FD' }}>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.04em', color: MU, fontWeight: 600, marginBottom: 6 }}>
                  📎 Anexos sugeridos — lembre de anexar ao enviar
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {anexosSugeridos.map(a => (
                    <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                      <Btn small onClick={() => onBaixarAnexo(a.id)}>Baixar</Btn>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </>
        )}
        </div>
      </div>
    </div>
  )
}

// ─── View: Banco de dados ───────────────────────────────────────────────────

function VBanco({ aba, setAba, q, setQ, contratante, setContratante, status, setStatus, de, setDe, ate, setAte, aberto, setAberto, itemAberto, setItemAberto, lista, catalog, nomeC, nomesContratantes, itensDaAnalise, statusAnalise, relatorioItens, relatorioPsico, psicoStats, onLimparFiltros, onDelFiltro, onExportCsv, onGerarRelatorio, onDel, onReabrir, totalConcessoesAtivas, concessoesView, ia, setIa, usoDaAnalise }: {
  ia: string; setIa: (v: string) => void; usoDaAnalise: (a: AnaliseRow) => UsoIaRegistro
  aba: BancoAba; setAba: (v: BancoAba) => void
  totalConcessoesAtivas: number; concessoesView: React.ReactNode
  q: string; setQ: (v: string) => void; contratante: string; setContratante: (v: string) => void
  status: string; setStatus: (v: string) => void; de: string; setDe: (v: string) => void; ate: string; setAte: (v: string) => void
  aberto: string | null; setAberto: (v: string | null) => void; itemAberto: string | null; setItemAberto: (v: string | null) => void
  lista: AnaliseRow[]; catalog: Catalog; nomeC: (c?: Contratante) => string; nomesContratantes: (ids: string[]) => string
  itensDaAnalise: (a: AnaliseDados) => ItemDaAnalise[]
  statusAnalise: (r: AnaliseRow) => { t: string; c: 'ok' | 'no' | 'na' | 'acc' | 'default'; k: string }
  relatorioItens: (l: AnaliseRow[]) => { i: ChecklistItem; ok: number; nao: number; na: number; restr: number; tot: number; empresasNao: string[]; empresasOk: string[] }[]
  relatorioPsico: (l: AnaliseRow[]) => { c: Contratante; ok: number; nao: number; orientativo: number; na: number; restr: number; tot: number; empresasNao: EmpresaNota[]; empresasOrientativo: EmpresaNota[]; empresasOk: EmpresaNota[]; empresasRestr: EmpresaNota[] }[]
  psicoStats: (l: AnaliseRow[]) => { tot: number; apr: number; comRestricao: number; comOrientativo: number; reprovadas: number; naoAplicavel: number }
  onLimparFiltros: () => void; onDelFiltro: () => void; onExportCsv: () => void; onGerarRelatorio: () => void; onDel: (id: string, nome: string) => void; onReabrir: (r: AnaliseRow) => void
}) {
  // Na aba de Psicossociais os 6 cartões do topo passam a valer só pros itens
  // psicossociais do PGR, em vez do status geral da análise inteira — e o 6º cartão
  // (sextoLabel/sextoValor) muda de "Reprovações geradas" pra "Não aplicável", já que
  // aqui cada empresa conta 1x pelo último status (ver psicoStats).
  const psico = aba === 'psico' ? psicoStats(lista) : null
  const [limite, setLimite] = useState(50)
  // A análise aberta (ex.: link do Assistente) precisa estar desenhada, mesmo além do limite.
  const visiveis = lista.slice(0, Math.max(limite, lista.findIndex(a => a.id === aberto) + 1))
  const { tot, apr, comRestricao, comOrientativo, reprovadas, sextoLabel, sextoValor } = psico
    ? { ...psico, sextoLabel: 'Não aplicável', sextoValor: psico.naoAplicavel }
    : {
        tot: lista.length,
        apr: lista.filter(a => statusAnalise(a).k === 'aprovada').length,
        comRestricao: lista.filter(a => statusAnalise(a).k === 'restricao').length,
        comOrientativo: lista.filter(a => statusAnalise(a).k === 'orientativo').length,
        reprovadas: lista.filter(a => statusAnalise(a).k === 'reprovada').length,
        sextoLabel: 'Reprovações geradas',
        sextoValor: lista.reduce((n, a) => n + itensDaAnalise(a.dados).filter(i => i.critico && a.dados.respostas[i.id]?.status === 'nao').length, 0),
      }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ fontSize: 13, color: MU }}>Histórico das análises finalizadas.</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn variant={aba === 'empresas' ? 'pri' : 'default'} onClick={() => setAba('empresas')}>🏢 Empresas</Btn>
          <Btn variant={aba === 'relatorio' ? 'pri' : 'default'} onClick={() => setAba('relatorio')}>📊 Relatório por item</Btn>
          <Btn variant={aba === 'psico' ? 'pri' : 'default'} onClick={() => setAba('psico')}>🧠 Psicossociais por contratante</Btn>
          <Btn variant={aba === 'concessoes' ? 'pri' : 'default'} onClick={() => setAba('concessoes')}>⏳ Concessões de prazo{totalConcessoesAtivas ? ` (${totalConcessoesAtivas})` : ''}</Btn>
        </div>
      </div>

      {aba === 'concessoes' ? concessoesView : (<>

      <Card style={{ padding: '16px 18px', marginBottom: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>
          <Field label="Buscar empresa / CNPJ"><input style={inputStyle} value={q} onChange={e => setQ(e.target.value)} placeholder="Digite para filtrar…" /></Field>
          <Field label="Contratante">
            <select style={inputStyle} value={contratante} onChange={e => setContratante(e.target.value)}>
              <option value="">Todas</option>
              {catalog.contratantes.map(c => <option key={c.id} value={c.id}>{nomeC(c)}</option>)}
            </select>
          </Field>
          <Field label="De (finalização)"><input style={inputStyle} type="date" value={de} onChange={e => setDe(e.target.value)} /></Field>
          <Field label="Até"><input style={inputStyle} type="date" value={ate} onChange={e => setAte(e.target.value)} /></Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginTop: 12, alignItems: 'end' }}>
          <Field label="Situação">
            <select style={inputStyle} value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">Todas</option><option value="aprovada">Aprovadas</option><option value="restricao">Aprovadas com restrição</option><option value="orientativo">Com orientativo</option><option value="reprovada">Reprovadas</option>
            </select>
          </Field>
          <Field label="Uso de IA">
            <select style={inputStyle} value={ia} onChange={e => setIa(e.target.value)}>
              <option value="">Todos</option><option value="claude">Com Claude</option><option value="claude_ajuste">Claude com ajuste</option><option value="claude_sem">Claude sem ajuste</option><option value="manual">Manual</option><option value="nao_identificado">Não identificado</option>
            </select>
          </Field>
          <Btn onClick={onLimparFiltros}>Limpar filtros</Btn>
          <Btn variant="gho" onClick={onDelFiltro}>🗑 Excluir os {lista.length} registros filtrados</Btn>
          <div style={{ textAlign: 'right', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <Btn onClick={onExportCsv}>⬇️ Exportar CSV</Btn>
            <Btn variant="acc" onClick={onGerarRelatorio}>📑 Gerar relatórios</Btn>
          </div>
        </div>
      </Card>

      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        {[
          { l: aba === 'psico' ? 'Empresas avaliadas' : 'Análises finalizadas', v: tot, c: TX },
          { l: 'Aprovadas sem apontamento', v: apr, c: OK },
          { l: 'Aprovadas com restrição', v: comRestricao, c: AC },
          { l: 'Com orientativo', v: comOrientativo, c: P },
          { l: 'Reprovadas', v: reprovadas, c: NO },
          { l: sextoLabel, v: sextoValor, c: TX },
        ].map(s => (
          <div key={s.l} style={{ flex: 1, minWidth: 130, background: '#fff', border: `1px solid ${LINE}`, borderRadius: 10, padding: '12px 14px' }}>
            <b style={{ display: 'block', fontSize: 22, lineHeight: 1.2, color: s.c }}>{s.v}</b>
            <span style={{ fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.05em', color: MU }}>{s.l}</span>
          </div>
        ))}
      </div>

      {aba === 'empresas' && <ContadorIa lista={lista.map(usoDaAnalise)} />}

      {aba === 'relatorio' ? (
        (() => {
          const linhas = relatorioItens(lista)
          if (!linhas.length) return <Empty title="Sem dados para o relatório" sub="Finalize análises para consolidar os números." />
          return (
            <Card>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr style={{ background: 'linear-gradient(to bottom, #FAFCFE, #F5F8FC)' }}>{['Item avaliado', 'Conforme', 'Reprovação', 'Restrição', 'N/A', 'Taxa de conformidade'].map(h => (
                    <th key={h} style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.9px', color: 'var(--text-mute)', textAlign: 'left', padding: '9px 10px', borderBottom: '1px solid var(--border-soft)' }}>{h}</th>
                  ))}</tr></thead>
                  <tbody>
                    {linhas.map(l => {
                      const p = l.tot ? Math.round(l.ok / l.tot * 100) : 0
                      const open = itemAberto === l.i.id
                      return (
                        <Fragment key={l.i.id}>
                          <tr className="gt3-table-row-hover" style={{ cursor: 'pointer' }} onClick={() => setItemAberto(open ? null : l.i.id)}>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                              <b>{l.i.titulo}</b> <Tag>{l.i.documento}</Tag> {l.i.escopo === 'especifico' && <Tag tone="acc">específico</Tag>}
                            </td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="ok">{l.ok}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="no">{l.nao}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="acc">{l.restr}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="na">{l.na}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                              <div style={{ height: 6, background: NOS, borderRadius: 99, minWidth: 90, overflow: 'hidden' }}><div style={{ height: '100%', width: p + '%', background: OK }} /></div>
                              <span style={{ color: MU, fontSize: 11.5 }}>{p}% de {l.tot} avaliações</span>
                            </td>
                          </tr>
                          {open && (
                            <tr><td colSpan={6} style={{ padding: 0, borderBottom: `1px solid ${LINE}` }}>
                              <PainelEmpresas grupos={[
                                { titulo: 'Conformes', tone: 'ok', empresas: l.empresasOk.map(empresa => ({ empresa })) },
                                { titulo: 'Reprovações', tone: 'no', empresas: l.empresasNao.map(empresa => ({ empresa })) },
                              ]} />
                            </td></tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )
        })()
      ) : aba === 'psico' ? (
        (() => {
          const linhas = relatorioPsico(lista)
          if (!linhas.length) return <Empty title="Sem dados de psicossociais" sub="Nenhuma análise finalizada avaliou o item de fatores de risco psicossociais ainda." />
          return (
            <Card>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead><tr style={{ background: 'linear-gradient(to bottom, #FAFCFE, #F5F8FC)' }}>{['Contratante', 'Conforme', 'Reprovação', 'Orientativo', 'Restrição', 'N/A', 'Taxa de conformidade'].map(h => (
                    <th key={h} style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.9px', color: 'var(--text-mute)', textAlign: 'left', padding: '9px 10px', borderBottom: '1px solid var(--border-soft)' }}>{h}</th>
                  ))}</tr></thead>
                  <tbody>
                    {linhas.map(l => {
                      const p = l.tot ? Math.round(l.ok / l.tot * 100) : 0
                      const open = itemAberto === l.c.id
                      return (
                        <Fragment key={l.c.id}>
                          <tr className="gt3-table-row-hover" style={{ cursor: 'pointer' }} onClick={() => setItemAberto(open ? null : l.c.id)}>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><b>{nomeC(l.c)}</b></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="ok">{l.ok}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="no">{l.nao}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag>{l.orientativo}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="acc">{l.restr}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}><Tag tone="na">{l.na}</Tag></td>
                            <td style={{ padding: 10, borderBottom: '1px solid var(--border-soft)' }}>
                              <div style={{ height: 6, background: NOS, borderRadius: 99, minWidth: 90, overflow: 'hidden' }}><div style={{ height: '100%', width: p + '%', background: OK }} /></div>
                              <span style={{ color: MU, fontSize: 11.5 }}>{p}% de {l.tot} empresas</span>
                            </td>
                          </tr>
                          {open && (
                            <tr><td colSpan={7} style={{ padding: 0, borderBottom: `1px solid ${LINE}` }}>
                              <PainelEmpresas grupos={[
                                { titulo: 'Conformes', tone: 'ok', empresas: l.empresasOk },
                                { titulo: 'Reprovações', tone: 'no', empresas: l.empresasNao },
                                { titulo: 'Orientativos', tone: 'default', empresas: l.empresasOrientativo },
                                { titulo: 'Com restrição', tone: 'acc', empresas: l.empresasRestr },
                              ]} />
                            </td></tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )
        })()
      ) : (
        !lista.length ? <Empty title="Nenhum registro no período" sub="Finalize uma análise para alimentar o histórico." /> : (
          <Card>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead><tr>{['Empresa', 'Contratante', 'Docs', 'Finalizada', 'Conformidade', 'Situação', 'IA', ''].map(h => (
                  <th key={h} style={{ fontSize: 11, textTransform: 'uppercase', color: MU, textAlign: h === 'IA' ? 'center' : 'left', padding: '9px 10px', borderBottom: `1px solid ${LINE}` }}>{h}</th>
                ))}</tr></thead>
                <tbody>
                  {visiveis.map(a => {
                    const s = statusAnalise(a), itens = itensDaAnalise(a.dados)
                    const itensStatus = itens.filter(i => i.tipo !== 'opcoes')
                    const ok = itensStatus.filter(i => a.dados.respostas[i.id]?.status === 'ok').length
                    const restr = itensStatus.filter(i => a.dados.respostas[i.id]?.status === 'restricao').length
                    const na = itensStatus.filter(i => a.dados.respostas[i.id]?.status === 'na').length
                    const apl = itensStatus.length - na, p = apl ? Math.round((ok + restr) / apl * 100) : 0
                    const open = aberto === a.id
                    return (
                      <Fragment key={a.id}>
                        <tr data-analise={a.id} style={{ cursor: 'pointer', scrollMarginTop: 80 }} onClick={() => setAberto(open ? null : a.id)}>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}><b>{a.empresa || '(sem nome)'}</b><div style={{ color: MU, fontSize: 12 }}>{a.cnpj}</div></td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>{nomesContratantes(a.dados.contratanteIds)}</td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>{(a.dados.documentos || []).map(d => <span key={d} style={{ marginRight: 4 }}><Tag>{d}</Tag></span>)}</td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>{fmtD(a.data_final || a.dados.data)}</td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>
                            <div style={{ height: 6, background: LINE, borderRadius: 99, minWidth: 90, overflow: 'hidden' }}><div style={{ height: '100%', width: p + '%', background: OK }} /></div>
                            <span style={{ color: MU, fontSize: 11.5 }}>{ok}{restr ? '+' + restr : ''}/{apl} · {p}%</span>
                          </td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}><Tag tone={s.c}>{s.t}</Tag></td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, textAlign: 'center', verticalAlign: 'middle' }}><SeloIa r={usoDaAnalise(a)} /></td>
                          <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, textAlign: 'right', color: MU, fontSize: 12, whiteSpace: 'nowrap' }}>
                            <button onClick={e => { e.stopPropagation(); onDel(a.id, a.empresa) }} title="Excluir esta empresa do banco"
                              style={{ border: 'none', background: 'none', cursor: 'pointer', color: NO, fontSize: 13, padding: '2px 6px', marginRight: 4 }}>🗑</button>
                            {open ? '▲ fechar' : '▼ detalhes'}
                          </td>
                        </tr>
                        {open && (
                          <tr><td colSpan={8} style={{ padding: '6px 4px 12px', borderBottom: `1px solid ${LINE}` }}>
                            <div style={{ marginBottom: 10 }}><SeloIa r={usoDaAnalise(a)} /></div>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 10 }}>
                              <div><span style={{ fontSize: 11, color: MU }}>Analista</span><div>{a.dados.responsavel || '—'}</div></div>
                              <div><span style={{ fontSize: 11, color: MU }}>E-mail de destino</span><div>{a.dados.emailDestino || '—'}</div></div>
                              <div><span style={{ fontSize: 11, color: MU }}>Data da análise</span><div>{fmtD(a.dados.data)}</div></div>
                              <div><span style={{ fontSize: 11, color: MU }}>Prazo dado</span><div>{fmtD(a.dados.prazo)}</div></div>
                              {a.dados.subcontratada && (
                                <div><span style={{ fontSize: 11, color: MU }}>Subcontratada por</span><div>{a.dados.empresaContratanteSub || '—'}</div></div>
                              )}
                            </div>
                            <Card>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><tbody>
                                {itens.map(i => {
                                  const r = a.dados.respostas[i.id]
                                  const res = resultadoItem(i, r)
                                  return (
                                    <tr key={i.id}>
                                      <td style={{ width: 160, padding: 10, borderBottom: `1px solid ${LINE}` }}><Tag tone={res.tone}>{res.label}</Tag></td>
                                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}><Tag>{i.documento}</Tag> {i.titulo}
                                        {r?.obs && <div style={{ color: MU, fontSize: 12 }}>Obs.: <span dangerouslySetInnerHTML={{ __html: r.obs }} /></div>}</td>
                                    </tr>
                                  )
                                })}
                              </tbody></table>
                            </Card>
                            <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                              <Btn small onClick={() => onReabrir(a)}>↺ Reabrir para edição</Btn>
                              <Btn small variant="gho" onClick={() => onDel(a.id, a.empresa)}>🗑 Excluir esta empresa do banco</Btn>
                            </div>
                          </td></tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {visiveis.length < lista.length && (
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center', alignItems: 'center', padding: 12, fontSize: 12.5, color: MU }}>
                Mostrando {visiveis.length} de {lista.length}
                <Btn small onClick={() => setLimite(visiveis.length + 50)}>Mostrar mais 50</Btn>
              </div>
            )}
          </Card>
        )
      )}
      </>)}
    </div>
  )
}

// ─── View: Concessões de prazo (psicossociais) ──────────────────────────────

function VConcessoes({ lista, analises, nomeContratante, onNova, onEditar, onEncerrar, onReativar, onDel }: {
  lista: ConcessaoPsico[]; analises: AnaliseRow[]; nomeContratante: (c: ConcessaoPsico) => string
  onNova: () => void; onEditar: (c: ConcessaoPsico) => void; onEncerrar: (c: ConcessaoPsico) => void
  onReativar: (c: ConcessaoPsico) => void; onDel: (c: ConcessaoPsico) => void
}) {
  const [filtro, setFiltro] = useState<'ativas' | 'encerradas' | 'todas'>('ativas')
  const hj = hoje()
  const ativas = lista.filter(c => !c.encerrada_em)
  const visiveis = lista
    .filter(c => filtro === 'todas' || (filtro === 'ativas' ? !c.encerrada_em : !!c.encerrada_em))
    .sort((a, b) => (filtro === 'ativas' ? a.prazo_concedido.localeCompare(b.prazo_concedido) : b.data_autorizacao.localeCompare(a.data_autorizacao)))
  const td: React.CSSProperties = { padding: 10, borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }

  return (
    <div>
      <Card style={{ padding: '12px 16px', marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: MU, maxWidth: 760 }}>
          Prazo extra autorizado pela contratante para a empresa terceira inserir os psicossociais no PGR/PCMSO, além do prazo geral (26/10 Marcopolo · 29/10 Jungheinrich).
          A empresa sai da concessão automaticamente quando um novo checklist dela é finalizado e aprovado com o psicossocial conforme.
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select style={{ ...inputStyle, width: 'auto' }} value={filtro} onChange={e => setFiltro(e.target.value as typeof filtro)}>
            <option value="ativas">Ativas ({ativas.length})</option>
            <option value="encerradas">Encerradas ({lista.length - ativas.length})</option>
            <option value="todas">Todas ({lista.length})</option>
          </select>
          <Btn variant="pri" onClick={onNova}>✚ Nova concessão</Btn>
        </div>
      </Card>

      {!visiveis.length ? (
        <Empty title={filtro === 'ativas' ? 'Nenhuma concessão ativa' : 'Nenhuma concessão'} sub="Registre aqui o prazo adicional autorizado pela contratante." />
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr>{['Empresa terceira', 'Contratante que autorizou', 'Autorizado em', 'Prazo original', 'Prazo concedido', 'Situação', ''].map(h => (
                <th key={h} style={{ fontSize: 11, textTransform: 'uppercase', color: MU, textAlign: 'left', padding: '9px 10px', borderBottom: `1px solid ${LINE}` }}>{h}</th>
              ))}</tr></thead>
              <tbody>
                {visiveis.map(c => {
                  const extra = difDias(c.prazo_original, c.prazo_concedido)
                  const restam = difDias(hj, c.prazo_concedido)
                  const analise = c.encerrada_analise_id ? analises.find(a => a.id === c.encerrada_analise_id) : undefined
                  return (
                    <tr key={c.id}>
                      <td style={td}><b>{c.empresa}</b>{c.cnpj && <div style={{ color: MU, fontSize: 12 }}>{c.cnpj}</div>}
                        {c.obs && <div style={{ color: MU, fontSize: 12, marginTop: 2 }}>{c.obs}</div>}</td>
                      <td style={td}>{nomeContratante(c)}{c.autorizado_por && <div style={{ color: MU, fontSize: 12 }}>por {c.autorizado_por}</div>}</td>
                      <td style={td}>{fmtD(c.data_autorizacao)}</td>
                      <td style={td}>{fmtD(c.prazo_original)}</td>
                      <td style={td}><b>{fmtD(c.prazo_concedido)}</b><div style={{ color: MU, fontSize: 12 }}>+{extra} dia(s)</div></td>
                      <td style={td}>
                        {c.encerrada_motivo === 'checklist_aprovado' ? (
                          <>
                            <Tag tone="ok">Encerrada — checklist aprovado</Tag>
                            <div style={{ color: MU, fontSize: 12, marginTop: 3 }}>
                              Saiu automaticamente em {fmtD(c.encerrada_em?.slice(0, 10))}{analise ? ` (análise finalizada em ${fmtD(analise.data_final || analise.dados.data)})` : ''}.
                            </div>
                          </>
                        ) : c.encerrada_em ? (
                          <Tag tone="na">Encerrada manualmente em {fmtD(c.encerrada_em.slice(0, 10))}</Tag>
                        ) : restam < 0 ? (
                          <Tag tone="no">Prazo vencido há {-restam} dia(s)</Tag>
                        ) : (
                          <Tag tone={restam <= 3 ? 'dourado' : 'acc'}>{restam === 0 ? 'Vence hoje' : `Ativa — faltam ${restam} dia(s)`}</Tag>
                        )}
                      </td>
                      <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Btn small variant="gho" onClick={() => onEditar(c)}>✏️ Editar</Btn>
                        {c.encerrada_em
                          ? <Btn small variant="gho" onClick={() => onReativar(c)}>↺ Reativar</Btn>
                          : <Btn small variant="gho" onClick={() => onEncerrar(c)}>⏹ Encerrar</Btn>}
                        <Btn small variant="gho" onClick={() => onDel(c)}>🗑</Btn>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}

function ConcessaoModal({ draft, catalog, nomeC, analises, empresasBanco, onChange, onSave, onClose }: {
  draft: ConcessaoDraft; catalog: Catalog; nomeC: (c?: Contratante) => string; analises: AnaliseRow[]; empresasBanco: string[]
  onChange: (d: ConcessaoDraft) => void; onSave: () => void; onClose: () => void
}) {
  function set<K extends keyof ConcessaoDraft>(k: K, v: ConcessaoDraft[K]) { onChange({ ...draft, [k]: v }) }
  /** Ao escolher a empresa no banco, puxa o CNPJ da análise mais recente dela. */
  function setEmpresa(nome: string) {
    const achada = analises.find(a => normalizaEmpresa(a.empresa) === normalizaEmpresa(nome))
    onChange({ ...draft, empresa: nome, cnpj: achada?.cnpj && !draft.cnpj ? achada.cnpj : draft.cnpj })
  }
  const prazoFixo = prazoPsicoPadrao(catalog.contratantes.find(c => c.id === draft.contratante_id))
  function setContratante(id: string) {
    const padrao = prazoPsicoPadrao(catalog.contratantes.find(c => c.id === id))
    // Saindo de Marcopolo/Jung para outra contratante, a data fixa não vale mais — limpa.
    onChange({ ...draft, contratante_id: id, prazo_original: padrao || (prazoFixo ? '' : draft.prazo_original) })
  }
  const extra = draft.prazo_original && draft.prazo_concedido ? difDias(draft.prazo_original, draft.prazo_concedido) : null

  return (
    <ModalShell title={draft.id ? 'Editar concessão de prazo' : 'Nova concessão de prazo — psicossociais'} onClose={onClose} onSave={onSave}>
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
        <Field label="Empresa terceira">
          <input style={inputStyle} list="lista-empresas-concessao" value={draft.empresa} onChange={e => setEmpresa(e.target.value)} placeholder="Razão social" />
          <datalist id="lista-empresas-concessao">{empresasBanco.map(n => <option key={n} value={n} />)}</datalist>
        </Field>
        <Field label="CNPJ (opcional)"><input style={inputStyle} value={draft.cnpj} onChange={e => set('cnpj', e.target.value)} /></Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
        <Field label="Contratante que autorizou">
          <select style={inputStyle} value={draft.contratante_id} onChange={e => setContratante(e.target.value)}>
            <option value="">— Selecione —</option>
            {catalog.contratantes.map(c => <option key={c.id} value={c.id}>{nomeC(c)}</option>)}
          </select>
        </Field>
        <Field label="Quem autorizou (opcional)"><input style={inputStyle} value={draft.autorizado_por} onChange={e => set('autorizado_por', e.target.value)} placeholder="Nome do responsável na contratante" /></Field>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 12, marginTop: 12 }}>
        <Field label="Dia da autorização"><input style={inputStyle} type="date" value={draft.data_autorizacao} onChange={e => set('data_autorizacao', e.target.value)} /></Field>
        <Field label={prazoFixo ? 'Prazo original (fixo)' : 'Prazo original'}>
          <input style={{ ...inputStyle, ...(prazoFixo ? { background: NAS, color: MU, cursor: 'not-allowed' } : {}) }} type="date" readOnly={!!prazoFixo}
            title={prazoFixo ? 'Prazo geral da contratante: 26/10 Grupo Marcopolo · 29/10 Jungheinrich' : undefined}
            value={draft.prazo_original} onChange={e => set('prazo_original', e.target.value)} />
        </Field>
        <Field label="Prazo concedido (novo)"><input style={inputStyle} type="date" value={draft.prazo_concedido} onChange={e => set('prazo_concedido', e.target.value)} /></Field>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: MU }}>Somar ao prazo original:</span>
        {[7, 15, 30, 60].map(n => (
          <Btn key={n} small disabled={!draft.prazo_original} onClick={() => set('prazo_concedido', somaDias(draft.prazo_original, n))}>+{n} dias</Btn>
        ))}
        {extra !== null && <span style={{ fontSize: 12.5, color: extra > 0 ? TX : NO, marginLeft: 6 }}>{extra > 0 ? `Prazo adicional: ${extra} dia(s)` : 'O prazo concedido precisa ser depois do original'}</span>}
      </div>
      <div style={{ marginTop: 12 }}>
        <Field label="Observação (opcional)"><input style={inputStyle} value={draft.obs} onChange={e => set('obs', e.target.value)} placeholder="Ex.: autorizado por e-mail, ata de reunião…" /></Field>
      </div>
      <div style={{ marginTop: 12, fontSize: 12, color: MU }}>
        A empresa sai desta concessão automaticamente quando uma análise dela, para esta contratante, for finalizada a partir do dia da autorização sem reprovação e com o psicossocial conforme (ou aprovado com restrição).
      </div>
    </ModalShell>
  )
}

// ─── View: Contratantes ──────────────────────────────────────────────────────

// ─── View: Configurações → Visão geral ─────────────────────────────────────────

/** Uma linha do quadro "O que cada bolinha faz no parecer". */
const RESULTADOS_BOLINHA: { symbol: string; on: string; onFg: string; titulo: string; efeito: string; reprova: boolean; texto: string; tone: UsoTone }[] = [
  { symbol: '✓', on: OK, onFg: '#fff', titulo: 'Conforme', reprova: false, tone: 'ok',
    efeito: 'Item aprovado. Só aparece no parecer se o item tiver um texto de aprovado (ex.: "Possui treinamentos?").', texto: 'Texto de aprovado (opcional)' },
  { symbol: '◐', on: AC, onFg: '#3A2E14', titulo: 'Aprovado com restrição', reprova: false, tone: 'dourado',
    efeito: 'Cadastro aprovado com prazo. Entra no bloco "Itens aprovados com restrição — N dias".', texto: 'Texto de restrição' },
  { symbol: '✕', on: LARANJA, onFg: '#fff', titulo: 'Reprovação em item que só orienta', reprova: false, tone: 'laranja',
    efeito: 'Cadastro continua aprovado. O item entra no parecer como ORIENTATIVO.', texto: 'Texto orientativo (apontamento)' },
  { symbol: '✕', on: NO, onFg: '#fff', titulo: 'Reprovação em item que reprova', reprova: true, tone: 'no',
    efeito: 'O e-mail vira "Reprovação em construção" e o cadastro é reprovado.', texto: 'Texto de reprovação' },
]

function VConfigHome({ catalog, usos, onIr, onAbrirTextos, onEditarItem, onEditarTexto, onEditarReprovacao, onNovaOpcao }: {
  catalog: Catalog; usos: UsosCatalogo; onIr: (v: View) => void; onAbrirTextos: (k: TextosSub) => void
  onEditarItem: (i: ChecklistItem) => void; onEditarTexto: (t: TextoEmail) => void; onEditarReprovacao: (r: TextoReprovacao) => void
  onNovaOpcao: (itemId: string) => void
}) {
  // Treinamentos primeiro: é a lista que mais recebe opções novas.
  const listas = catalog.itens.filter(i => i.tipo === 'opcoes').sort((a, b) => Number(b.id === TREINAMENTOS_ITEM_ID) - Number(a.id === TREINAMENTOS_ITEM_ID))
  const paiDe = (i: ChecklistItem) => (i.condicaoItemId ? catalog.itens.find(x => x.id === i.condicaoItemId) : undefined)
  const [expandido, setExpandido] = useState<Set<string>>(new Set())
  const itensStatus = catalog.itens.filter(i => i.tipo === 'status')
  const reprovam = itensStatus.filter(i => i.critico)
  type Pend = { id: string; titulo: string; desc: string; tone: 'no' | 'dourado' | 'na'; itens: { key: string; label: string; onClick: () => void }[] }
  const pItem = (i: ChecklistItem) => ({ key: i.id, label: `${i.documento} · ${i.titulo}`, onClick: () => onEditarItem(i) })
  const textosUsaveis = catalog.textos.filter(t => ['aprovacao', 'apontamento', 'restricao', 'assinatura'].includes(t.categoria))
  const pendencias = ([
    { id: 'sem-reprov', tone: 'no', titulo: 'Reprovam o cadastro, mas estão sem texto de reprovação',
      desc: 'Se marcados ✕, o e-mail de reprovação sai com o aviso "sem texto vinculado".',
      itens: reprovam.filter(i => !i.textoReprovacaoId).map(pItem) },
    { id: 'sem-restr', tone: 'dourado', titulo: 'Aceitam "aprovado com restrição", mas estão sem texto de restrição',
      desc: 'Marcados ◐, só entra no parecer o que for digitado na observação.',
      itens: itensStatus.filter(i => i.statusOptions.includes('restricao') && !i.textoRestricaoId).map(pItem) },
    { id: 'sem-contr', tone: 'na', titulo: 'Itens que nenhuma contratante exige',
      desc: 'Não aparecem em nenhuma análise. Marque-os em Contratantes ou exclua.',
      itens: catalog.itens.filter(i => !usos.contratantesDoItem(i.id).length).map(pItem) },
    { id: 'lista-solta', tone: 'na', titulo: 'Listas de opções que nenhum texto usa',
      desc: 'A variável {{…}} da lista não aparece em nenhum texto, então o que for marcado não vai para o parecer.',
      itens: catalog.itens.filter(i => i.tipo === 'opcoes' && i.variavel && !usos.textosComVariavel(i.variavel).length).map(pItem) },
    { id: 'texto-solto', tone: 'na', titulo: 'Textos que não estão ligados a nada',
      desc: 'Nenhum item ou contratante usa estes textos.',
      itens: [
        ...textosUsaveis.filter(t => !usos.usosDoTexto(t.id).length).map(t => ({ key: t.id, label: t.titulo, onClick: () => onEditarTexto(t) })),
        ...catalog.textosReprovacao.filter(r => !usos.usosDoTexto(r.id).length).map(r => ({ key: r.id, label: `🚫 ${r.titulo}`, onClick: () => onEditarReprovacao(r) })),
      ] },
  ] as Pend[]).filter(p => p.itens.length)
  const corPend = { no: NO, dourado: DOURADO, na: MU }

  const atalhos: { v: View; i: string; t: string; d: string; n: string }[] = [
    { v: 'itens', i: '☑️', t: 'Itens de checklist', d: 'O que é verificado, se reprova ou só orienta, e qual texto entra em cada resultado.', n: `${catalog.itens.length} itens · ${reprovam.length} reprovam` },
    { v: 'contratantes', i: '🏭', t: 'Contratantes', d: 'Quais itens cada contratante exige e quais textos de parecer e assinatura ela usa.', n: `${catalog.contratantes.length} contratantes` },
    { v: 'textos', i: '✉️', t: 'Textos', d: 'A biblioteca de textos do parecer, com onde cada um é usado.', n: `${catalog.textos.length + catalog.textosReprovacao.length} textos` },
    { v: 'padroes', i: '⚙️', t: 'Padrões gerais', d: 'Prazo, assunto do e-mail, validade, campos obrigatórios e ordem do parecer.', n: '' },
  ]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Card style={{ padding: '18px 20px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>Como as configurações se ligam</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 16 }}>A análise junta os itens das contratantes escolhidas. Cada item marcado puxa o texto do resultado correspondente.</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, alignItems: 'stretch' }}>
          {[
            { i: '🏭', t: 'Contratante', d: 'Escolhe quais itens exige. Pode trocar o texto orientativo de um item só para ela.', v: 'contratantes' as View },
            { i: '☑️', t: 'Item de checklist', d: 'Define se ✕ reprova ou só orienta, e liga um texto para cada resultado.', v: 'itens' as View },
            { i: '✉️', t: 'Texto', d: 'O conteúdo que vai para o e-mail. Um texto pode servir vários itens.', v: 'textos' as View },
          ].map((b, idx) => (
            <div key={b.t} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div onClick={() => onIr(b.v)} style={{ flex: 1, height: '100%', boxSizing: 'border-box', border: `1px solid ${LINE}`, borderRadius: 10, padding: '12px 14px', background: PS, cursor: 'pointer' }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{b.i} {b.t}</div>
                <div style={{ fontSize: 12, color: MU, marginTop: 3 }}>{b.d}</div>
              </div>
              {idx < 2 && <span style={{ color: MU, fontSize: 18 }}>→</span>}
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: MU, marginTop: 10 }}>
          <b style={{ color: TX }}>Listas de opções</b> (ex.: Treinamentos, Local de assinatura) não têm bolinhas: o que for marcado vira uma variável, como <code style={{ background: PS, color: P, padding: '1px 5px', borderRadius: 4 }}>{'{{treinamentos}}'}</code>, que entra dentro de algum texto.
        </div>
      </Card>

      <Card style={{ padding: '18px 20px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>O que cada resultado faz no parecer</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>Só itens que <b style={{ color: NO }}>reprovam o cadastro</b> mudam o resultado da análise. Os demais entram no parecer, mas o cadastro continua aprovado.</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {RESULTADOS_BOLINHA.map(r => (
            <div key={r.titulo} style={{ display: 'grid', gridTemplateColumns: '34px minmax(160px, 1.1fr) 2fr minmax(150px, 1fr)', gap: 12, alignItems: 'center', padding: '10px 12px', border: `1px solid ${r.reprova ? NO + '55' : LINE}`, borderRadius: 9, background: r.reprova ? NOS : '#fff' }}>
              <span style={{ width: 26, height: 26, borderRadius: '50%', background: r.on, color: r.onFg, display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 13 }}>{r.symbol}</span>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{r.titulo}</div>
                {r.reprova ? <Tag tone="no">🚫 reprova</Tag> : <Tag tone="ok">não reprova</Tag>}
              </div>
              <div style={{ fontSize: 12.5, color: TX }}>{r.efeito}</div>
              <div><Tag tone={r.tone}>{r.texto}</Tag></div>
            </div>
          ))}
        </div>
      </Card>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
        {atalhos.map(a => (
          <div key={a.v} onClick={() => onIr(a.v)} style={{ background: CARD, border: `1px solid ${LINE}`, borderRadius: 10, padding: 16, cursor: 'pointer', boxShadow: '0 1px 2px rgba(27,36,50,.06), 0 4px 16px rgba(27,36,50,.06)' }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{a.i} {a.t}</div>
            <div style={{ fontSize: 12.5, color: MU, marginTop: 4, minHeight: 34 }}>{a.d}</div>
            {a.n && <div style={{ marginTop: 8 }}><Tag>{a.n}</Tag></div>}
          </div>
        ))}
      </div>

      {listas.length > 0 && (
        <Card style={{ padding: '18px 20px' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>Listas de opções</div>
          <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>Botões que aparecem na análise, como os treinamentos de “Possui treinamentos?”. Use <b>✚ Adicionar</b> para incluir uma opção nova.</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {listas.map(i => {
              const pai = paiDe(i)
              const ops = opcoesOrdenadas(i)
              return (
                <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: `1px solid ${i.id === TREINAMENTOS_ITEM_ID ? AC : LINE}`, background: i.id === TREINAMENTOS_ITEM_ID ? ASO : '#fff', borderRadius: 9, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>{i.titulo} <span style={{ color: MU, fontWeight: 400 }}>· {i.documento} · {ops.length} opções</span></div>
                    {pai && <div style={{ fontSize: 11.5, color: MU }}>abre quando “{pai.titulo}” é marcado</div>}
                    <div style={{ fontSize: 11.5, color: MU, marginTop: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 640 }} title={ops.map(o => o.label).join(', ')}>
                      {ops.map(o => o.label).filter(Boolean).join(' · ') || 'nenhuma opção ainda'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Btn small variant="pri" onClick={() => onNovaOpcao(i.id)}>✚ Adicionar</Btn>
                    <Btn small onClick={() => onEditarItem(i)}>Editar lista</Btn>
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <Card style={{ padding: '18px 20px' }}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 2 }}>Pontos de atenção</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>Configurações incompletas ou soltas. Clique num item para abrir e corrigir.</div>
        {!pendencias.length ? (
          <div style={{ fontSize: 13, color: OK }}>✓ Nenhum ponto de atenção.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendencias.map(p => {
              const aberto = expandido.has(p.id)
              const visiveis = aberto ? p.itens : p.itens.slice(0, 8)
              return (
                <div key={p.id} style={{ borderLeft: `4px solid ${corPend[p.tone]}`, background: '#FAFBFD', borderRadius: 8, padding: '10px 14px' }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{p.titulo} <Tag tone={p.tone}>{p.itens.length}</Tag></div>
                  <div style={{ fontSize: 12, color: MU, margin: '2px 0 8px' }}>{p.desc}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {visiveis.map(x => (
                      <button key={x.key} onClick={x.onClick} style={{ border: `1px solid ${LINE}`, background: '#fff', borderRadius: 99, padding: '3px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', color: TX }}>{x.label}</button>
                    ))}
                    {p.itens.length > 8 && (
                      <button onClick={() => setExpandido(prev => { const n = new Set(prev); if (aberto) n.delete(p.id); else n.add(p.id); return n })}
                        style={{ border: 'none', background: 'none', color: P, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>
                        {aberto ? 'mostrar menos' : `+ ${p.itens.length - 8} — ver todos`}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <div style={{ marginTop: 12, fontSize: 12, color: MU }}>
          Textos de validade e de segmento são automáticos — confira em <a onClick={() => onAbrirTextos('validade')} style={{ color: P, cursor: 'pointer' }}>Textos → Validade</a> e <a onClick={() => onAbrirTextos('segmento')} style={{ color: P, cursor: 'pointer' }}>Segmento</a>.
        </div>
      </Card>
    </div>
  )
}

function VContratantes({ catalog, getI, getT, onNovo, onEditar, onDel, onExportar }: {
  catalog: Catalog; getI: (id?: string) => ChecklistItem | undefined; getT: (id?: string | null) => TextoEmail | undefined
  onNovo: () => void; onEditar: (c: Contratante) => void; onDel: (id: string) => void
  onExportar: (ids?: string[]) => void
}) {
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: MU, maxWidth: 720 }}>
          Cada contratante escolhe <b>quais itens exige</b> (base e específicos), o <b>texto de abertura do parecer</b> e a <b>assinatura</b>.
          Também pode trocar o texto orientativo de um item só para ela.
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {catalog.contratantes.length > 0 && (
            <Btn onClick={() => onExportar()} title="Excel com uma aba por contratante, listando os itens que aparecem no checklist dela">⬇ Exportar checklists</Btn>
          )}
          <Btn variant="pri" onClick={onNovo}>✚ Nova contratante</Btn>
        </div>
      </div>
      {!catalog.contratantes.length ? (
        <Empty title="Nenhuma contratante cadastrada" sub="Cadastre a primeira para liberar o checklist." />
      ) : (
        <Card>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr>{['Contratante', 'Itens exigidos', 'Exigências específicas', 'Textos do parecer', ''].map(h => (
                <th key={h} style={{ fontSize: 11, textTransform: 'uppercase', color: MU, textAlign: 'left', padding: '9px 10px', borderBottom: `1px solid ${LINE}` }}>{h}</th>
              ))}</tr></thead>
              <tbody>
                {catalog.contratantes.map(c => {
                  const itens = c.itens.map(l => getI(l.itemId)).filter((i): i is ChecklistItem => !!i)
                  const esp = itens.filter(i => i.escopo === 'especifico')
                  const totalBase = catalog.itens.filter(i => i.escopo === 'base').length
                  const base = itens.length - esp.length
                  const reprovam = itens.filter(i => i.tipo === 'status' && i.critico).length
                  const trocados = c.itens.filter(l => l.textoId).length
                  return (
                    <tr key={c.id}>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>
                        <b>{c.nome}</b>
                        <div style={{ color: MU, fontSize: 12 }}>{c.unidade || 'sem unidade'}</div>
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, fontSize: 12.5 }}>
                        <div><b>{itens.length}</b> itens <span style={{ color: MU }}>· {base} de {totalBase} base</span></div>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 3 }}>
                          <Tag tone="no">🚫 {reprovam} reprovam</Tag>
                          {trocados > 0 && <span title="Itens com texto orientativo trocado só para esta contratante"><Tag tone="laranja">{trocados} texto(s) personalizado(s)</Tag></span>}
                        </div>
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>
                        {esp.length ? <span style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 4 }}>{esp.map(i => <Tag key={i.id} tone="acc">{i.titulo}</Tag>)}</span> : <span style={{ color: MU }}>—</span>}
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, fontSize: 12 }}>
                        <div><span style={{ color: MU }}>Abertura:</span> {getT(c.aprovadoId)?.titulo ?? <span style={{ color: MU }}>padrão geral</span>}</div>
                        <div><span style={{ color: MU }}>Assinatura:</span> {getT(c.assinaturaId)?.titulo ?? <span style={{ color: MU }}>padrão geral</span>}</div>
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, textAlign: 'right' }}>
                        <Btn small variant="gho" onClick={() => onExportar([c.id])} title="Exportar o checklist desta contratante (Excel)">⬇ Checklist</Btn>{' '}
                        <Btn small onClick={() => onEditar(c)}>Editar</Btn>{' '}
                        <Btn small variant="gho" onClick={() => onDel(c.id)}>Excluir</Btn>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}

// ─── Modal: Gerar relatórios (PDF / Excel / HTML) ──────────────────────────────
// Não usa ModalShell porque o rodapé precisa de 3 ações de exportação além de Cancelar,
// em vez do padrão Cancelar/Salvar — mesma linguagem visual (overlay, cantos, sombra).

function RelatorioModal({ catalog, selecionados, onChange, totalNaLista, cfg, onCfgChange, contarLinhas, onClose, onPdf, onExcel, onHtml }: {
  catalog: Catalog; selecionados: Set<string>; onChange: (s: Set<string>) => void; totalNaLista: number
  cfg: RelatorioConfig; onCfgChange: (c: RelatorioConfig) => void; contarLinhas: () => number
  onClose: () => void; onPdf: () => void; onExcel: () => void; onHtml: () => void
}) {
  const [busca, setBusca] = useState('')
  const itens = ordenarPorDocumento(catalog.itens)
  const visiveis = itens.filter(i => !busca.trim() || i.titulo.toLowerCase().includes(busca.trim().toLowerCase()))
  const docs = DOC_ORDER.filter(d => itens.some(i => i.documento === d))

  function set<K extends keyof RelatorioConfig>(k: K, v: RelatorioConfig[K]) { onCfgChange({ ...cfg, [k]: v }) }
  function alternar<T>(lista: T[], v: T): T[] { return lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v] }
  function marcarItens(ids: string[], marcar: boolean) {
    const next = new Set(selecionados)
    ids.forEach(id => (marcar ? next.add(id) : next.delete(id)))
    onChange(next)
  }
  function moverColuna(k: RelColKey, dir: -1 | 1) {
    const cols = [...cfg.colunas]
    const i = cols.indexOf(k), j = i + dir
    if (i < 0 || j < 0 || j >= cols.length) return
    ;[cols[i], cols[j]] = [cols[j], cols[i]]
    set('colunas', cols)
  }
  const colunasOrdenadas = [...cfg.colunas, ...REL_COLUNAS.map(c => c.key).filter(k => !cfg.colunas.includes(k))]
  const colGrupo = REL_COL_DO_GRUPO[cfg.agrupar]
  const nada = selecionados.size === 0 || !cfg.resultados.length || !cfg.situacoes.length || !cfg.colunas.length
  const totalLinhas = nada ? 0 : contarLinhas()
  const secao = (t: string) => <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, fontWeight: 600, margin: '14px 0 6px' }}>{t}</div>
  const chip = (on: boolean, cor: { bg: string; fg: string }): React.CSSProperties => ({
    display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 999, cursor: 'pointer', fontSize: 12, fontWeight: 600, userSelect: 'none',
    border: `1px solid ${on ? cor.fg + '55' : LINE}`, background: on ? cor.bg : '#fff', color: on ? cor.fg : MU,
  })

  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      className="gt3-overlay-fade"
      style={{ position: 'fixed', inset: 0, background: 'rgba(20,28,42,.55)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '32px 16px', overflow: 'auto', zIndex: 9999 }}>
      <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 1080, boxShadow: '0 20px 60px rgba(0,0,0,.3)' }}>
        <div style={{ padding: '16px 20px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <b style={{ fontSize: 16 }}>Gerar relatórios</b>
            <div style={{ fontSize: 12.5, color: MU, marginTop: 2 }}>
              Base: as <b>{totalNaLista}</b> análise(s) finalizada(s) do filtro atual do Banco de dados. A configuração fica guardada para a próxima vez.
            </div>
          </div>
          <button onClick={onClose} className="gt3-close-btn" style={{ background: 'none', border: 0, fontSize: 22, cursor: 'pointer', color: MU, lineHeight: 1 }}>×</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,1fr)', gap: 0, maxHeight: '68vh' }}>
          {/* ── Configuração ── */}
          <div style={{ padding: '4px 20px 18px', overflow: 'auto', borderRight: `1px solid ${LINE}` }}>
            {secao('Título')}
            <input style={inputStyle} value={cfg.titulo} onChange={e => set('titulo', e.target.value)} placeholder={RELATORIO_CFG_PADRAO.titulo} />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                {secao('Agrupar por')}
                <select style={inputStyle} value={cfg.agrupar} onChange={e => set('agrupar', e.target.value as RelAgrupar)}>
                  {(Object.keys(REL_AGRUPAR_LABEL) as RelAgrupar[]).map(k => <option key={k} value={k}>{REL_AGRUPAR_LABEL[k]}</option>)}
                </select>
              </div>
              <div>
                {secao('Ordenar por')}
                <select style={inputStyle} value={cfg.ordem} onChange={e => set('ordem', e.target.value as RelOrdem)}>
                  {(Object.keys(REL_ORDEM_LABEL) as RelOrdem[]).map(k => <option key={k} value={k}>{REL_ORDEM_LABEL[k]}</option>)}
                </select>
              </div>
            </div>

            {secao('Resultado do item')}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {REL_RESULTADOS.map(r => (
                <label key={r.k} style={chip(cfg.resultados.includes(r.k), r)}>
                  <input type="checkbox" checked={cfg.resultados.includes(r.k)} onChange={() => set('resultados', alternar(cfg.resultados, r.k))} style={{ accentColor: r.fg, margin: 0 }} />
                  {r.label}
                </label>
              ))}
            </div>

            {secao('Situação da análise')}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {REL_SITUACOES.map(s => (
                <label key={s.k} style={chip(cfg.situacoes.includes(s.k), s)}>
                  <input type="checkbox" checked={cfg.situacoes.includes(s.k)} onChange={() => set('situacoes', alternar(cfg.situacoes, s.k))} style={{ accentColor: s.fg, margin: 0 }} />
                  {s.label}
                </label>
              ))}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, marginTop: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={cfg.somenteComObs} onChange={e => set('somenteComObs', e.target.checked)} />
              Somente itens com observação preenchida
            </label>

            {secao('Colunas — marque e ordene (◀ ▶ = esquerda / direita)')}
            <div style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: 4 }}>
              {colunasOrdenadas.map(k => {
                const on = cfg.colunas.includes(k)
                const pos = cfg.colunas.indexOf(k)
                return (
                  <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', borderRadius: 6, background: on ? PS : 'transparent', marginBottom: 2 }}>
                    <input type="checkbox" checked={on} onChange={() => set('colunas', alternar(cfg.colunas, k))} />
                    {on && <span style={{ fontSize: 11, color: P, fontWeight: 700, width: 16 }}>{pos + 1}</span>}
                    <span style={{ flex: 1, fontSize: 13, color: on ? TX : MU }}>
                      {REL_COL_LABEL[k]}
                      {on && colGrupo === k && <span style={{ fontSize: 11, color: MU }}> — vira o título de cada grupo</span>}
                    </span>
                    {on && (
                      <>
                        <button onClick={() => moverColuna(k, -1)} disabled={pos === 0} title="Mover para a esquerda" style={{ border: 'none', background: 'none', cursor: pos === 0 ? 'default' : 'pointer', color: pos === 0 ? LINE : MU }}>◀</button>
                        <button onClick={() => moverColuna(k, 1)} disabled={pos === cfg.colunas.length - 1} title="Mover para a direita" style={{ border: 'none', background: 'none', cursor: pos === cfg.colunas.length - 1 ? 'default' : 'pointer', color: pos === cfg.colunas.length - 1 ? LINE : MU }}>▶</button>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
            <div style={{ marginTop: 8 }}>
              <Btn small variant="gho" onClick={() => onCfgChange({ ...RELATORIO_CFG_PADRAO })}>↺ Voltar ao padrão</Btn>
            </div>
          </div>

          {/* ── Itens ── */}
          <div style={{ padding: '4px 20px 18px', overflow: 'auto' }}>
            {secao(`Itens do checklist (${selecionados.size} de ${itens.length})`)}
            <input style={{ ...inputStyle, marginBottom: 8 }} value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar item…" />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
              <Btn small onClick={() => marcarItens(visiveis.map(i => i.id), true)}>Marcar {busca ? 'filtrados' : 'todos'}</Btn>
              <Btn small onClick={() => marcarItens(visiveis.map(i => i.id), false)}>Desmarcar {busca ? 'filtrados' : 'todos'}</Btn>
              {docs.map(d => {
                const ids = itens.filter(i => i.documento === d).map(i => i.id)
                const todos = ids.every(id => selecionados.has(id))
                return <Btn key={d} small variant={todos ? 'pri' : 'default'} onClick={() => marcarItens(ids, !todos)} title={`Marcar/desmarcar todos os itens de ${d}`}>{d}</Btn>
              })}
              <Btn small onClick={() => marcarItens(itens.filter(i => i.critico).map(i => i.id), true)} title="Marca todos os itens críticos">+ Críticos</Btn>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
              {visiveis.map(i => (
                <label key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', borderRadius: 6, cursor: 'pointer', fontSize: 13, background: selecionados.has(i.id) ? '#F7F9FD' : 'transparent' }}>
                  <input type="checkbox" checked={selecionados.has(i.id)} onChange={() => marcarItens([i.id], !selecionados.has(i.id))} />
                  <Tag>{i.documento}</Tag>
                  <span style={{ flex: 1 }}>{i.titulo}</span>
                  {i.critico && <Tag tone="no">crítico</Tag>}
                  {i.escopo === 'especifico' && <Tag tone="acc">específico</Tag>}
                </label>
              ))}
              {!visiveis.length && <span style={{ color: MU, fontSize: 13 }}>{itens.length ? 'Nenhum item com esse nome.' : 'Nenhum item de checklist cadastrado.'}</span>}
            </div>
          </div>
        </div>

        <div style={{ padding: '14px 20px', borderTop: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, color: nada || !totalLinhas ? NO : MU }}>
            {!selecionados.size ? 'Selecione ao menos um item.'
              : !cfg.resultados.length ? 'Selecione ao menos um resultado.'
              : !cfg.situacoes.length ? 'Selecione ao menos uma situação.'
              : !cfg.colunas.length ? 'Selecione ao menos uma coluna.'
              : `${totalLinhas} linha(s) no relatório${totalLinhas ? '' : ' — ajuste os filtros'}`}
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn onClick={onClose}>Cancelar</Btn>
            <Btn variant="gho" disabled={nada || !totalLinhas} onClick={onHtml} title="Arquivo .html com filtros, agrupamento, colunas e ordenação ajustáveis na própria página">🌐 HTML interativo</Btn>
            <Btn variant="gho" disabled={nada || !totalLinhas} onClick={onExcel} title="Planilha .xlsx com aba de dados filtrável (autofiltro) e aba agrupada">📊 Excel</Btn>
            <Btn variant="pri" disabled={nada || !totalLinhas} onClick={onPdf} title="Abre a impressão para salvar como PDF">🖨 PDF</Btn>
          </div>
        </div>
      </div>
    </div>
  )
}

function ContratanteModal({ draft, catalog, novo, onChange, onSave, onClose, onCriarItem }: {
  draft: Contratante; catalog: Catalog; novo: boolean
  onChange: (c: Contratante) => void; onSave: () => void; onClose: () => void
  onCriarItem: (titulo: string, documento: DocKey, textoId: string) => void
}) {
  const [q, setQ] = useState('')
  const [niTitulo, setNiTitulo] = useState('')
  const [niDoc, setNiDoc] = useState<DocKey>('PGR')
  const [niTexto, setNiTexto] = useState('')

  function set<K extends keyof Contratante>(k: K, v: Contratante[K]) { onChange({ ...draft, [k]: v }) }
  function toggleItem(itemId: string) {
    const ex = draft.itens.findIndex(x => x.itemId === itemId)
    const itens = ex >= 0 ? draft.itens.filter((_, i) => i !== ex) : [...draft.itens, { itemId, textoId: null }]
    onChange({ ...draft, itens })
  }
  function setTextoOverride(itemId: string, textoId: string) {
    onChange({ ...draft, itens: draft.itens.map(l => (l.itemId === itemId ? { ...l, textoId: textoId || null } : l)) })
  }
  function marcarTodos(escopo: Escopo, v: boolean) {
    const g = catalog.itens.filter(i => i.escopo === escopo)
    let itens = draft.itens
    if (v) g.forEach(i => { if (!itens.some(l => l.itemId === i.id)) itens = [...itens, { itemId: i.id, textoId: null }] })
    else itens = itens.filter(l => !g.some(i => i.id === l.itemId))
    onChange({ ...draft, itens })
  }

  const selT = (campo: 'aberturaId' | 'fechamentoId' | 'aprovadoId' | 'assinaturaId', cat: CategoriaTexto) => (
    <select style={inputStyle} value={draft[campo]} onChange={e => set(campo, e.target.value)}>
      {catalog.textos.filter(t => t.categoria === cat).map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
    </select>
  )

  const bloco = (escopo: Escopo, titulo: string, hint: string) => {
    const g = ordenarPorDocumento(catalog.itens.filter(i => i.escopo === escopo && (!q || (i.titulo + i.descricao + i.documento).toLowerCase().includes(q.toLowerCase()))))
    const marc = g.filter(i => draft.itens.some(l => l.itemId === i.id)).length
    return (
      <div style={{ marginTop: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <label style={{ fontSize: 12.5, color: TX, fontWeight: 700 }}>{titulo} <Tag>{marc} de {g.length} marcados</Tag></label>
          <div><Btn small onClick={() => marcarTodos(escopo, true)}>Marcar todos</Btn>{' '}<Btn small onClick={() => marcarTodos(escopo, false)}>Desmarcar</Btn></div>
        </div>
        <div style={{ color: MU, fontSize: 12, margin: '4px 0 6px' }}>{hint}</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr>
              <th style={{ width: 42 }} />
              <th style={{ textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU, padding: '4px' }}>Item</th>
              <th style={{ width: 270, textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU, padding: '4px' }}>Texto se marcado ✕ nesta contratante</th>
            </tr>
          </thead>
          <tbody>
            {!g.length ? <tr><td colSpan={3} style={{ color: MU, padding: 8 }}>Nenhum item encontrado.</td></tr> : g.map((i, idx) => {
              const l = draft.itens.find(x => x.itemId === i.id)
              const novoDoc = idx === 0 || g[idx - 1].documento !== i.documento
              const padrao = catalog.textos.find(t => t.id === i.textoId)?.titulo
              return (
                <Fragment key={i.id}>
                  {novoDoc && (
                    <tr><td colSpan={3} style={{ padding: '10px 4px 4px', fontSize: 11, fontWeight: 700, color: P, letterSpacing: '.05em' }}>{i.documento === 'GERAL' ? 'GERAL' : i.documento}</td></tr>
                  )}
                  <tr style={{ opacity: l ? 1 : 0.55 }}>
                    <td style={{ width: 42, padding: '6px 4px', borderBottom: `1px solid ${LINE}` }}><input type="checkbox" checked={!!l} onChange={() => toggleItem(i.id)} /></td>
                    <td style={{ padding: '6px 4px', borderBottom: `1px solid ${LINE}` }}>
                      <b>{i.titulo}</b> <EfeitoTag item={i} />
                      {i.descricao && <div style={{ color: MU, fontSize: 12 }}>{i.descricao}</div>}
                    </td>
                    <td style={{ width: 270, padding: '6px 4px', borderBottom: `1px solid ${LINE}` }}>
                      {!l ? <span style={{ color: MU, fontSize: 12 }}>não exigido</span>
                        : i.tipo === 'opcoes' ? <span style={{ color: MU, fontSize: 12 }}>lista de opções — sem texto próprio</span>
                        : i.critico ? <span style={{ color: MU, fontSize: 12 }} title="Item que reprova usa o texto de reprovação definido no próprio item">usa o texto de reprovação do item</span>
                        : (
                          <select style={{ ...inputStyle, fontSize: 12, padding: '6px 8px', ...(l.textoId ? { borderColor: LARANJA, background: LARANJAS } : {}) }}
                            value={l.textoId || ''} onChange={e => setTextoOverride(i.id, e.target.value)}
                            title={l.textoId ? 'Texto personalizado só para esta contratante' : 'Usando o texto definido no item'}>
                            <option value="">Igual ao item: {padrao || '— sem texto —'}</option>
                            {catalog.textos.filter(t => t.categoria === 'apontamento').map(t => <option key={t.id} value={t.id}>★ Personalizado: {t.titulo}</option>)}
                          </select>
                        )}
                    </td>
                  </tr>
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <ModalShell title={novo ? 'Nova contratante' : 'Editar contratante'} onClose={onClose} onSave={onSave} wide>
      <Secao n={1} titulo="Dados da contratante">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Nome"><input style={inputStyle} value={draft.nome} onChange={e => set('nome', e.target.value)} placeholder="Ex.: Marcopolo" /></Field>
          <Field label="Unidade"><input style={inputStyle} value={draft.unidade} onChange={e => set('unidade', e.target.value)} placeholder="Ex.: Ana Rech" /></Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 12 }}>
          <Field label="E-mail de cópia (opcional)"><input style={inputStyle} value={draft.email || ''} onChange={e => set('email', e.target.value)} /></Field>
          <Field label="Observações internas"><RichTextEditor value={draft.obs || ''} minRows={2} onChange={v => set('obs', v)} /></Field>
        </div>
      </Secao>
      <Secao n={2} titulo="Textos do parecer aprovado" desc="Usados no e-mail quando a análise desta contratante é aprovada (com ou sem restrição/orientativos).">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Abertura do parecer">{selT('aprovadoId', 'aprovacao')}</Field>
          <Field label="Assinatura (fim do e-mail)">{selT('assinaturaId', 'assinatura')}</Field>
        </div>
        <details style={{ marginTop: 10 }}>
          <summary style={{ fontSize: 12, color: MU, cursor: 'pointer' }}>Campos antigos: abertura e fechamento de apontamentos (não entram no parecer atual)</summary>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 8 }}>
            <div><span style={{ color: MU, fontSize: 12 }}>Abertura</span>{selT('aberturaId', 'abertura')}</div>
            <div><span style={{ color: MU, fontSize: 12 }}>Fechamento</span>{selT('fechamentoId', 'fechamento')}</div>
          </div>
        </details>
      </Secao>
      <Secao n={3} titulo="Itens que esta contratante exige" desc={<>A análise mostra só os itens marcados. Em itens que <b>só orientam</b>, dá para trocar o texto orientativo apenas para esta contratante (fica destacado em laranja).</>}>
        <input style={inputStyle} value={q} onChange={e => setQ(e.target.value)} placeholder="Filtrar itens por título, descrição ou documento…" />
        {bloco('base', 'Itens base', 'Valem para todas as contratantes por padrão — desmarque o que esta não cobra.')}
        {bloco('especifico', 'Exigências específicas', 'Só entram quando marcadas — marque o que esta contratante cobra a mais.')}
      </Secao>
      <Secao n={4} titulo="Criar exigência nova sem sair daqui" desc="Cria um item específico (só orienta) e já marca nesta contratante. Para ajustar se reprova, edite depois em Itens de checklist." ultima>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12 }}>
        <input style={inputStyle} value={niTitulo} onChange={e => setNiTitulo(e.target.value)} placeholder="Título do item" />
        <select style={inputStyle} value={niDoc} onChange={e => setNiDoc(e.target.value as DocKey)}>{DOC_ORDER.map(d => <option key={d}>{d}</option>)}</select>
        <select style={inputStyle} value={niTexto} onChange={e => setNiTexto(e.target.value)}>
          <option value="">Texto orientativo…</option>
          {catalog.textos.filter(t => t.categoria === 'apontamento').map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
        </select>
        <Btn variant="pri" onClick={() => { if (!niTitulo.trim()) return; onCriarItem(niTitulo.trim(), niDoc, niTexto); setNiTitulo(''); setNiTexto('') }}>✚ Criar e vincular</Btn>
      </div>
      </Secao>
    </ModalShell>
  )
}

/** Bloco numerado dos formulários de Configurações (contratante, item). */
function Secao({ n, titulo, desc, children, ultima = false }: { n: number; titulo: string; desc?: React.ReactNode; children: React.ReactNode; ultima?: boolean }) {
  return (
    <div style={{ paddingBottom: ultima ? 0 : 16, marginBottom: ultima ? 0 : 16, borderBottom: ultima ? 'none' : `1px solid ${LINE}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: desc ? 2 : 10 }}>
        <span style={{ width: 22, height: 22, borderRadius: 6, background: P, color: '#fff', fontSize: 12, fontWeight: 700, display: 'grid', placeItems: 'center', flexShrink: 0 }}>{n}</span>
        <span style={{ fontSize: 14, fontWeight: 700, color: TX }}>{titulo}</span>
      </div>
      {desc && <div style={{ fontSize: 12, color: MU, margin: '0 0 10px 30px' }}>{desc}</div>}
      {children}
    </div>
  )
}

// ─── View: Itens de checklist ────────────────────────────────────────────────

function TextoCell({ texto, tone, vazio = 'sem texto', onClick }: { texto: { titulo: string } | undefined; tone: 'ok' | 'laranja' | 'no' | 'dourado'; vazio?: string; onClick: () => void }) {
  return (
    <span onClick={onClick} title={texto ? 'Ver texto vinculado' : 'Criar texto para este item'} style={{ cursor: 'pointer' }}>
      {texto ? <Tag tone={tone}>{texto.titulo}</Tag> : <span style={{ color: MU, fontSize: 11.5, textDecoration: 'underline dotted' }}>{vazio}</span>}
    </span>
  )
}

function VItens({ catalog, usos, getT, getR, onNovo, onExportar, onEditar, onDel, onMover, onAbrirTexto, onNovaOpcao }: {
  catalog: Catalog; usos: UsosCatalogo; getT: (id?: string | null) => TextoEmail | undefined; getR: (id?: string | null) => TextoReprovacao | undefined
  onNovo: () => void; onExportar: () => void; onEditar: (i: ChecklistItem) => void; onDel: (id: string) => void; onMover: (id: string, dir: -1 | 1) => void
  onAbrirTexto: (item: ChecklistItem, campo: InspectorCampo) => void; onNovaOpcao: (itemId: string) => void
}) {
  // Listas de opções abertas por um item (ex.: "Possui treinamentos?" → Treinamentos).
  const listasFilhas = (paiId: string) => catalog.itens.filter(x => x.tipo === 'opcoes' && x.condicaoItemId === paiId)
  const [fechados, setFechados] = useState<Set<DocKey>>(new Set())
  const [q, setQ] = useState('')
  const [fDoc, setFDoc] = useState<DocKey | ''>('')
  const [fEfeito, setFEfeito] = useState<'' | 'reprova' | 'orienta' | 'lista'>('')
  const [fEscopo, setFEscopo] = useState<Escopo | ''>('')
  const filtrando = !!(q.trim() || fDoc || fEfeito || fEscopo)
  function toggleDoc(d: DocKey) {
    setFechados(prev => {
      const next = new Set(prev)
      if (next.has(d)) next.delete(d)
      else next.add(d)
      return next
    })
  }
  const passa = (i: ChecklistItem) => {
    if (fDoc && i.documento !== fDoc) return false
    if (fEscopo && i.escopo !== fEscopo) return false
    if (fEfeito === 'lista' && i.tipo !== 'opcoes') return false
    if (fEfeito === 'reprova' && !(i.tipo === 'status' && i.critico)) return false
    if (fEfeito === 'orienta' && !(i.tipo === 'status' && !i.critico)) return false
    const t = q.trim().toLowerCase()
    return !t || (i.titulo + ' ' + i.descricao).toLowerCase().includes(t)
  }
  const chip = (ativo: boolean, onClick: () => void, children: React.ReactNode, cor = P) => (
    <button onClick={onClick} style={{
      border: `1px solid ${ativo ? cor : LINE}`, background: ativo ? cor : '#fff', color: ativo ? '#fff' : TX,
      borderRadius: 99, padding: '4px 11px', fontSize: 12, cursor: 'pointer', fontFamily: 'inherit', fontWeight: ativo ? 600 : 400,
    }}>{children}</button>
  )
  const th = (txt: React.ReactNode, cor: string, w?: number) => (
    <th style={{ padding: '6px 10px', textAlign: 'left', fontSize: 11, textTransform: 'uppercase', color: cor, width: w }}>{txt}</th>
  )
  const td: React.CSSProperties = { padding: 10, borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12, gap: 12 }}>
        <div style={{ fontSize: 13, color: MU, maxWidth: 760 }}>
          Catálogo único de verificações. Cada item diz <b>se reprova o cadastro ou só orienta</b> quando marcado ✕, e qual texto entra no parecer em cada resultado.
          A ordem aqui (setas) é a ordem em Nova análise.
        </div>
        <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
          <Btn onClick={onExportar} title="Baixar os checklists atualizados (Excel ou texto para enviar ao Claude)">⬇ Exportar checklists</Btn>
          <Btn variant="pri" onClick={onNovo}>✚ Novo item</Btn>
        </div>
      </div>

      <Card style={{ padding: '12px 14px', marginBottom: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <input style={{ ...inputStyle, maxWidth: 280 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar item…" />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {chip(!fDoc, () => setFDoc(''), 'Todos')}
            {DOC_ORDER.map(d => <Fragment key={d}>{chip(fDoc === d, () => setFDoc(fDoc === d ? '' : d), d)}</Fragment>)}
          </div>
          <span style={{ width: 1, height: 22, background: LINE }} />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {chip(fEfeito === 'reprova', () => setFEfeito(fEfeito === 'reprova' ? '' : 'reprova'), '🚫 Reprovam', NO)}
            {chip(fEfeito === 'orienta', () => setFEfeito(fEfeito === 'orienta' ? '' : 'orienta'), 'Só orientam', LARANJA)}
            {chip(fEfeito === 'lista', () => setFEfeito(fEfeito === 'lista' ? '' : 'lista'), 'Listas de opções', DOURADO)}
          </div>
          <span style={{ width: 1, height: 22, background: LINE }} />
          <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {chip(fEscopo === 'base', () => setFEscopo(fEscopo === 'base' ? '' : 'base'), 'Base')}
            {chip(fEscopo === 'especifico', () => setFEscopo(fEscopo === 'especifico' ? '' : 'especifico'), 'Específicos')}
          </div>
          {filtrando && <Btn small variant="gho" onClick={() => { setQ(''); setFDoc(''); setFEfeito(''); setFEscopo('') }}>Limpar filtros</Btn>}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', marginTop: 10, fontSize: 11.5, color: MU }}>
          <span><b style={{ color: OK }}>✓ Conforme</b> — texto de aprovado (opcional)</span>
          <span><b style={{ color: NO }}>✕ que reprova</b> — texto de reprovação</span>
          <span><b style={{ color: LARANJA }}>✕ que só orienta</b> — texto orientativo</span>
          <span><b style={{ color: DOURADO }}>◐ Restrição</b> — texto de restrição</span>
          <span>Clique num texto para ver ou criar.</span>
        </div>
      </Card>

      {DOC_ORDER.map(d => {
        const todos = catalog.itens.filter(i => i.documento === d)
        const g = todos.filter(passa)
        if (!g.length) return null
        const aberto = filtrando || !fechados.has(d)
        const nReprova = g.filter(i => i.tipo === 'status' && i.critico).length
        return (
          <Card key={d} style={{ marginBottom: 14 }}>
            <div onClick={() => toggleDoc(d)} style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
              <div>
                <b>{d === 'GERAL' ? 'Itens gerais' : d}</b> <span style={{ color: MU }}>· {g.length}{g.length !== todos.length ? ` de ${todos.length}` : ''} itens</span>
                {nReprova > 0 && <span style={{ marginLeft: 8 }}><Tag tone="no">🚫 {nReprova} reprovam</Tag></span>}
              </div>
              {!filtrando && <span style={{ color: MU, fontSize: 12 }}>{aberto ? '▲ recolher' : '▼ expandir'}</span>}
            </div>
            {aberto && (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th style={{ width: 50 }} />
                      {th('Item', MU)}
                      {th('✓ Conforme', OK, 170)}
                      {th('✕ Marcado reprovação', NO, 210)}
                      {th('◐ Restrição', DOURADO, 170)}
                      <th style={{ width: 140 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {g.map((i, idx) => {
                      const condItem = i.condicaoItemId ? catalog.itens.find(x => x.id === i.condicaoItemId) : undefined
                      const condLabel = condItem && (condItem.tipo === 'opcoes'
                        ? condItem.opcoes.find(o => o.id === i.condicaoValor)?.label ?? i.condicaoValor
                        : STATUS_LABELS[i.condicaoValor as Exclude<StatusResp, ''>] ?? i.condicaoValor)
                      const contrs = usos.contratantesDoItem(i.id)
                      const usaRestricao = (i.statusOptions?.length ? i.statusOptions : DEFAULT_STATUS_OPTIONS).includes('restricao')
                      const textosVar = i.tipo === 'opcoes' && i.variavel ? usos.textosComVariavel(i.variavel) : []
                      return (
                        <tr key={i.id} style={{ background: i.tipo === 'status' && i.critico ? '#FFFAFA' : undefined }}>
                          <td style={{ ...td, padding: '10px 4px', whiteSpace: 'nowrap' }}>
                            {!filtrando && (<>
                              <button onClick={() => onMover(i.id, -1)} disabled={idx === 0} title="Mover para cima"
                                style={{ border: 'none', background: 'none', cursor: idx === 0 ? 'default' : 'pointer', color: idx === 0 ? '#CBD5E1' : MU, fontSize: 14, padding: '2px 4px' }}>▲</button>
                              <button onClick={() => onMover(i.id, 1)} disabled={idx === g.length - 1} title="Mover para baixo"
                                style={{ border: 'none', background: 'none', cursor: idx === g.length - 1 ? 'default' : 'pointer', color: idx === g.length - 1 ? '#CBD5E1' : MU, fontSize: 14, padding: '2px 4px' }}>▼</button>
                            </>)}
                          </td>
                          <td style={{ ...td, paddingLeft: 18 }}>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                              <b style={{ marginRight: 2 }}>{i.titulo}</b>
                              <EfeitoTag item={i} />
                              <span title={contrs.map(c => c.nome + (c.unidade ? ' — ' + c.unidade : '')).join('\n') || 'Nenhuma contratante exige este item'}>
                                <Tag tone={contrs.length ? 'default' : 'na'}>{i.escopo === 'especifico' ? 'específico' : 'base'} · 🏭 {contrs.length}</Tag>
                              </span>
                            </div>
                            {i.descricao && <div style={{ color: MU, fontSize: 12, marginTop: 2 }}>{i.descricao}</div>}
                            {condItem && <div style={{ fontSize: 11.5, color: '#8A6A22', marginTop: 3 }}>↳ só aparece se “{condItem.titulo}” = {condLabel}</div>}
                            {listasFilhas(i.id).map(f => (
                              <div key={f.id} style={{ fontSize: 11.5, color: '#8A6A22', marginTop: 3, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                ↳ abre a lista “{f.titulo}” ({f.opcoes.length} opções)
                                <button onClick={() => onNovaOpcao(f.id)} style={{ border: `1px solid ${AC}`, background: ASO, color: '#8A6A22', borderRadius: 99, padding: '1px 9px', fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>✚ adicionar</button>
                              </div>
                            ))}
                          </td>
                          {i.tipo === 'opcoes' ? (
                            <td colSpan={3} style={td}>
                              <div style={{ fontSize: 12, color: MU }}>
                                {i.multiplaEscolha ? 'Múltipla escolha' : 'Escolha única'} · {i.opcoes.length} opção(ões) · vira <code style={{ background: PS, color: P, padding: '1px 5px', borderRadius: 4 }}>{'{{' + (i.variavel || '?') + '}}'}</code>
                              </div>
                              <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                                <span style={{ fontSize: 11.5, color: MU }}>entra em:</span>
                                {textosVar.length
                                  ? textosVar.map(t => <Tag key={t.id} tone={t.reprovacao ? 'no' : 'default'}>{t.titulo}</Tag>)
                                  : <Tag tone="na">⚠ nenhum texto usa esta lista</Tag>}
                              </div>
                            </td>
                          ) : (
                            <>
                              <td style={td}><TextoCell texto={getT(i.textoAprovadoId)} tone="ok" vazio="+ sem texto (opcional)" onClick={() => onAbrirTexto(i, 'textoAprovadoId')} /></td>
                              <td style={td}>
                                {i.critico ? (
                                  <>
                                    <TextoCell texto={getR(i.textoReprovacaoId)} tone="no" vazio="⚠ sem texto de reprovação" onClick={() => onAbrirTexto(i, 'textoReprovacaoId')} />
                                    {getR(i.textoReprovacaoComplementoId) && <div style={{ marginTop: 3 }}><Tag tone="no">+ {getR(i.textoReprovacaoComplementoId)!.titulo}</Tag></div>}
                                    <div style={{ fontSize: 10.5, color: NO, marginTop: 3 }}>reprova o cadastro</div>
                                  </>
                                ) : (
                                  <>
                                    <TextoCell texto={getT(i.textoId)} tone="laranja" vazio="+ sem texto" onClick={() => onAbrirTexto(i, 'textoId')} />
                                    <div style={{ fontSize: 10.5, color: LARANJA, marginTop: 3 }}>entra como orientativo</div>
                                  </>
                                )}
                              </td>
                              <td style={td}>
                                {usaRestricao
                                  ? <TextoCell texto={getT(i.textoRestricaoId)} tone="dourado" vazio="⚠ sem texto" onClick={() => onAbrirTexto(i, 'textoRestricaoId')} />
                                  : <span style={{ color: MU, fontSize: 11.5 }} title="Ative a bolinha ◐ no item para usar">não usa ◐</span>}
                              </td>
                            </>
                          )}
                          <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                            {i.tipo === 'opcoes' && <><Btn small variant="acc" onClick={() => onNovaOpcao(i.id)} title="Adicionar uma opção nova a esta lista">✚ Opção</Btn>{' '}</>}
                            <Btn small onClick={() => onEditar(i)}>Editar</Btn>{' '}<Btn small variant="gho" onClick={() => onDel(i.id)}>Excluir</Btn>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {filtrando && <div style={{ fontSize: 11.5, color: MU, padding: '8px 18px 12px' }}>Para reordenar com as setas, limpe os filtros.</div>}
              </div>
            )}
          </Card>
        )
      })}
      {filtrando && !catalog.itens.some(passa) && <Empty title="Nenhum item encontrado" sub="Ajuste a busca ou os filtros." />}
    </div>
  )
}

function InspectorPanel({ item, campo, texto, onAbrir, onClose }: {
  item: ChecklistItem; campo: InspectorCampo; texto: { titulo: string; corpo: string } | undefined
  onAbrir: () => void; onClose: () => void
}) {
  const info = CAMPO_INFO[campo]
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999 }}>
      <div onClick={onClose} className="gt3-overlay-fade" style={{ position: 'absolute', inset: 0, background: 'rgba(20,28,42,.35)' }} />
      <div style={{
        position: 'absolute', top: 0, right: 0, bottom: 0, width: 400, maxWidth: '92vw',
        background: CARD, boxShadow: '-6px 0 24px rgba(0,0,0,.15)', display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ padding: '18px 22px', borderBottom: `1px solid ${LINE}`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div style={{ fontSize: 11, textTransform: 'uppercase', color: MU, marginBottom: 4 }}>{item.documento} · {item.titulo}</div>
            <Tag tone={info.tone}>{info.label}</Tag>
          </div>
          <button onClick={onClose} className="gt3-close-btn" style={{ background: 'none', border: 'none', fontSize: 20, color: MU, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
        <div style={{ padding: 22, overflowY: 'auto', flex: 1 }}>
          {texto ? (
            <>
              <div style={{ fontSize: 11, textTransform: 'uppercase', color: MU, marginBottom: 6 }}>Texto vinculado</div>
              <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12 }}>{texto.titulo}</div>
              <div style={{ fontSize: 13, color: TX, lineHeight: 1.5, background: PS, borderRadius: 8, padding: 14 }} dangerouslySetInnerHTML={{ __html: texto.corpo || '(sem conteúdo)' }} />
            </>
          ) : (
            <div style={{ fontSize: 13, color: MU }}>Este item ainda não tem texto vinculado nesta categoria.</div>
          )}
        </div>
        <div style={{ padding: 18, borderTop: `1px solid ${LINE}` }}>
          <Btn variant="pri" onClick={onAbrir}>{texto ? 'Abrir em Textos →' : 'Criar texto em Textos →'}</Btn>
        </div>
      </div>
    </div>
  )
}

function slugifyVar(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

/** Cartão de escolha (radio grande) dos formulários de Configurações. */
function OpcaoCard({ ativo, cor, fundo, titulo, desc, onClick, children }: {
  ativo: boolean; cor: string; fundo: string; titulo: React.ReactNode; desc: string; onClick: () => void; children?: React.ReactNode
}) {
  return (
    <div onClick={onClick} style={{
      border: `2px solid ${ativo ? cor : LINE}`, background: ativo ? fundo : '#fff', borderRadius: 10, padding: '10px 12px',
      cursor: ativo ? 'default' : 'pointer', opacity: ativo ? 1 : 0.75,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 14, height: 14, borderRadius: '50%', border: `2px solid ${ativo ? cor : '#B8C2D3'}`, background: ativo ? cor : '#fff', boxShadow: ativo ? 'inset 0 0 0 2px #fff' : 'none', flexShrink: 0 }} />
        <span style={{ fontWeight: 700, fontSize: 13, color: ativo ? cor : TX }}>{titulo}</span>
      </div>
      <div style={{ fontSize: 12, color: MU, margin: '3px 0 0 22px' }}>{desc}</div>
      {ativo && children && <div style={{ marginTop: 10 }} onClick={e => e.stopPropagation()}>{children}</div>}
    </div>
  )
}

function ItemModal({ draft, catalog, usos, novo, contrsSel, onContrsSel, onChange, onSave, onClose }: {
  draft: ChecklistItem; catalog: Catalog; usos: UsosCatalogo; novo: boolean
  contrsSel: string[]; onContrsSel: (ids: string[]) => void
  onChange: (i: ChecklistItem) => void; onSave: () => void; onClose: () => void
}) {
  function set<K extends keyof ChecklistItem>(k: K, v: ChecklistItem[K]) { onChange({ ...draft, [k]: v }) }
  const condItem = draft.condicaoItemId ? catalog.itens.find(x => x.id === draft.condicaoItemId) : undefined
  const contrs = usos.contratantesDoItem(draft.id)
  const reprovDoDoc = catalog.textosReprovacao.filter(r => r.documento === draft.documento || draft.documento === 'GERAL')
  const textosVar = draft.variavel ? usos.textosComVariavel(draft.variavel) : []
  const selTexto = (valor: string, onSel: (v: string) => void, opcoes: { id: string; titulo: string }[], vazio = '— nenhum —') => (
    <select style={inputStyle} value={valor} onChange={e => onSel(e.target.value)}>
      <option value="">{vazio}</option>
      {opcoes.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
    </select>
  )
  let n = 0
  return (
    <ModalShell title={novo ? 'Novo item de checklist' : 'Editar item'} onClose={onClose} onSave={onSave} wide>
      <Secao n={++n} titulo="O que é verificado">
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
          <Field label="Título do item"><input style={inputStyle} value={draft.titulo} onChange={e => set('titulo', e.target.value)} placeholder="O que será verificado" /></Field>
          <Field label="Documento">
            <select style={inputStyle} value={draft.documento} onChange={e => set('documento', e.target.value as DocKey)}>
              {DOC_ORDER.map(d => <option key={d}>{d}</option>)}
            </select>
          </Field>
        </div>
        <div style={{ marginTop: 12 }}>
          <Field label="Descrição / critério de aceite"><input style={inputStyle} value={draft.descricao} onChange={e => set('descricao', e.target.value)} /></Field>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
          <OpcaoCard ativo={draft.tipo === 'status'} cor={P} fundo={PS} titulo="Bolinhas de status" desc="✓ Conforme / ✕ Reprovação / – Não aplicável (e ◐ Restrição, se ativada)." onClick={() => set('tipo', 'status')} />
          <OpcaoCard ativo={draft.tipo === 'opcoes'} cor={DOURADO} fundo={DOURADOS} titulo="Lista de opções" desc="Ex.: Treinamentos. O que for marcado vira uma variável {{…}} usada dentro de textos." onClick={() => set('tipo', 'opcoes')} />
        </div>
      </Secao>

      <Secao n={++n} titulo="Em quais contratantes aparece">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 12, alignItems: 'start' }}>
          <Field label="Escopo">
            <select style={inputStyle} value={draft.escopo} onChange={e => {
              const esc = e.target.value as Escopo
              set('escopo', esc)
              // Item novo: Base marca todas; Específico começa sem nenhuma, para escolher
              if (novo) onContrsSel(esc === 'base' ? catalog.contratantes.map(c => c.id) : [])
            }}>
              <option value="base">Base — já vem marcado em contratante nova</option>
              <option value="especifico">Específico — só onde for marcado</option>
            </select>
          </Field>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, fontWeight: 600 }}>
                Entra no checklist de {contrsSel.length} de {catalog.contratantes.length} contratante(s)
                {!novo && contrsSel.length !== contrs.length && <span style={{ color: DOURADO, textTransform: 'none', letterSpacing: 0 }}> · hoje: {contrs.length}</span>}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" onClick={() => onContrsSel(catalog.contratantes.map(c => c.id))} style={{ fontSize: 11.5, border: 'none', background: 'none', color: P, cursor: 'pointer', textDecoration: 'underline' }}>Todas</button>
                <button type="button" onClick={() => onContrsSel([])} style={{ fontSize: 11.5, border: 'none', background: 'none', color: MU, cursor: 'pointer', textDecoration: 'underline' }}>Nenhuma</button>
              </div>
            </div>
            {catalog.contratantes.length === 0
              ? <span style={{ fontSize: 12, color: MU }}>Nenhuma contratante cadastrada.</span>
              : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 4, maxHeight: 190, overflow: 'auto', border: `1px solid ${LINE}`, borderRadius: 8, padding: 8 }}>
                  {[...catalog.contratantes].sort((a, b) => (a.nome + a.unidade).localeCompare(b.nome + b.unidade, 'pt-BR')).map(c => {
                    const on = contrsSel.includes(c.id)
                    return (
                      <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer', padding: '3px 6px', borderRadius: 6, background: on ? PS : 'transparent', color: TX }}>
                        <input type="checkbox" checked={on} onChange={() => onContrsSel(on ? contrsSel.filter(x => x !== c.id) : [...contrsSel, c.id])} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nome}{c.unidade ? ' — ' + c.unidade : ''}</span>
                      </label>
                    )
                  })}
                </div>
              )}
            {contrsSel.length === 0 && <div style={{ fontSize: 11.5, color: LARANJA, marginTop: 5 }}>Sem nenhuma marcada, o item não aparece em nenhuma análise.</div>}
          </div>
        </div>
      </Secao>

      {draft.tipo === 'status' ? (
        <>
          <Secao n={++n} titulo="Quando marcado ✕ (reprovação)" desc="Esta é a escolha que define se o item muda o resultado da análise.">
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <OpcaoCard ativo={!draft.critico} cor={LARANJA} fundo={LARANJAS} titulo="Só orienta"
                desc="O cadastro continua aprovado. O item entra no parecer como ORIENTATIVO." onClick={() => set('critico', false)}>
                <Field label="Texto orientativo">
                  {selTexto(draft.textoId, v => set('textoId', v), catalog.textos.filter(t => t.categoria === 'apontamento'))}
                </Field>
              </OpcaoCard>
              <OpcaoCard ativo={draft.critico} cor={NO} fundo={NOS} titulo="🚫 Reprova o cadastro"
                desc="O e-mail vira Reprovação e usa o texto de reprovação abaixo." onClick={() => set('critico', true)}>
                <Field label={`Texto de reprovação (${draft.documento === 'GERAL' ? 'todos os documentos' : draft.documento})`}>
                  {selTexto(draft.textoReprovacaoId, v => set('textoReprovacaoId', v), reprovDoDoc.map(r => ({ id: r.id, titulo: r.titulo + (r.escopo === 'especifico' ? ' (específico)' : '') })))}
                </Field>
                <div style={{ marginTop: 8 }}>
                  <Field label="Complemento (opcional — sai logo abaixo)">
                    {selTexto(draft.textoReprovacaoComplementoId ?? '', v => set('textoReprovacaoComplementoId', v), reprovDoDoc.filter(r => r.id !== draft.textoReprovacaoId))}
                  </Field>
                </div>
              </OpcaoCard>
            </div>
            {draft.critico && draft.textoId && (
              <div style={{ fontSize: 11.5, color: MU, marginTop: 8 }}>
                O texto orientativo “{catalog.textos.find(t => t.id === draft.textoId)?.titulo ?? '—'}” continua guardado, mas só é usado se o item voltar a “Só orienta”.
              </div>
            )}
          </Secao>

          <Secao n={++n} titulo="Outros resultados">
            <label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, fontWeight: 600, marginBottom: 8 }}>Bolinhas disponíveis na análise</label>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              {ALL_DOTS.map(dd => {
                const checked = draft.statusOptions.includes(dd.val)
                const isLast = checked && draft.statusOptions.length === 1
                return (
                  <label key={dd.val} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: isLast ? 'not-allowed' : 'pointer', opacity: isLast ? 0.6 : 1 }}>
                    <input
                      type="checkbox" checked={checked} disabled={isLast}
                      onChange={() => set('statusOptions', checked ? draft.statusOptions.filter(o => o !== dd.val) : [...draft.statusOptions, dd.val])}
                    />
                    <span style={{ width: 18, height: 18, borderRadius: '50%', background: dd.on, color: dd.onFg, display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800 }}>{dd.symbol}</span>
                    {dd.label.split(' —')[0]}
                  </label>
                )
              })}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
              <div style={{ borderLeft: `3px solid ${OK}`, paddingLeft: 10 }}>
                <Field label="✓ Conforme — texto de aprovado (opcional)">
                  {selTexto(draft.textoAprovadoId, v => set('textoAprovadoId', v), catalog.textos.filter(t => t.categoria === 'aprovacao'), '— nenhum, não aparece no parecer —')}
                </Field>
              </div>
              <div style={{ borderLeft: `3px solid ${draft.statusOptions.includes('restricao') ? DOURADO : LINE}`, paddingLeft: 10 }}>
                {draft.statusOptions.includes('restricao') ? (
                  <Field label="◐ Aprovado com restrição — texto">
                    {selTexto(draft.textoRestricaoId, v => set('textoRestricaoId', v), catalog.textos.filter(t => t.categoria === 'restricao'))}
                  </Field>
                ) : (
                  <div style={{ fontSize: 12, color: MU, paddingTop: 4 }}>◐ Restrição desativada — marque a bolinha acima para escolher o texto.</div>
                )}
              </div>
            </div>
          </Secao>
        </>
      ) : (
        <Secao n={++n} titulo="Opções da lista">
          <Field label={'Nome da variável — vira {{' + (draft.variavel || 'nome') + '}}'}>
            <input style={inputStyle} value={draft.variavel} onChange={e => set('variavel', slugifyVar(e.target.value))} placeholder="ex.: treinamentos" />
          </Field>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center', marginTop: 6 }}>
            <span style={{ fontSize: 12, color: MU }}>Hoje entra em:</span>
            {textosVar.length
              ? textosVar.map(t => <Tag key={t.id} tone={t.reprovacao ? 'no' : 'default'}>{t.titulo}</Tag>)
              : <Tag tone="na">⚠ nenhum texto usa {'{{' + (draft.variavel || '…') + '}}'} — o que for marcado não vai para o parecer</Tag>}
          </div>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', margin: '12px 0' }}>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={draft.multiplaEscolha} onChange={e => set('multiplaEscolha', e.target.checked)} />
              Permitir marcar mais de uma opção
            </label>
            {draft.multiplaEscolha && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={draft.formatoLista === 'linha'} onChange={e => set('formatoLista', e.target.checked ? 'linha' : 'ul')} />
                Juntar numa frase só ({'"A, B e C"'}) em vez de lista com marcadores
              </label>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {draft.opcoes.map((o, idx) => (
              <div key={o.id} style={{ border: `1px solid ${LINE}`, borderRadius: 8, padding: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'start' }}>
                  <input style={inputStyle} value={o.label} placeholder="Rótulo do botão na análise (ex.: NR-10)"
                    onChange={e => set('opcoes', draft.opcoes.map((x, i) => i === idx ? { ...x, label: e.target.value } : x))} />
                  <Btn small variant="gho" onClick={() => set('opcoes', draft.opcoes.filter((_, i) => i !== idx))}>Excluir</Btn>
                </div>
                <div style={{ marginTop: 8 }}>
                  <RichTextEditor value={o.corpo} minRows={2}
                    placeholder={o.pedirTexto ? `Texto da opção — use {{detalhe}}${o.variavelDetalhe ? ' ou {{' + o.variavelDetalhe + '}}' : ''} onde entra o texto livre digitado` : 'Texto que entra na variável quando esta opção for marcada'}
                    onChange={v => set('opcoes', draft.opcoes.map((x, i) => i === idx ? { ...x, corpo: v } : x))} />
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, cursor: 'pointer' }}>
                    <input type="checkbox" checked={o.pedirTexto}
                      onChange={e => set('opcoes', draft.opcoes.map((x, i) => i === idx ? { ...x, pedirTexto: e.target.checked } : x))} />
                    Pedir um detalhe livre ao marcar (ex.: número da página)
                  </label>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, cursor: 'pointer' }} title="Usada na variável quando nenhuma opção estiver marcada ainda">
                    <input type="radio" name={'padrao-' + draft.id} checked={o.padrao}
                      onChange={() => set('opcoes', draft.opcoes.map((x, i) => ({ ...x, padrao: i === idx })))} />
                    Padrão
                  </label>
                  {o.pedirTexto && (
                    <>
                      <input style={{ ...inputStyle, flex: 1, minWidth: 160 }} value={o.placeholder} placeholder="Texto de exemplo do campo (ex.: Qual página?)"
                        onChange={e => set('opcoes', draft.opcoes.map((x, i) => i === idx ? { ...x, placeholder: e.target.value } : x))} />
                      <input style={{ ...inputStyle, flex: 1, minWidth: 160 }} value={o.variavelDetalhe} placeholder="Nome da variável (opcional — padrão é {{detalhe}})"
                        onChange={e => set('opcoes', draft.opcoes.map((x, i) => i === idx ? { ...x, variavelDetalhe: slugifyVar(e.target.value) } : x))} />
                    </>
                  )}
                </div>
                {o.pedirTexto && (
                  <div style={{ fontSize: 11, color: MU, marginTop: 4 }}>
                    Use {'{{detalhe}}'}{o.variavelDetalhe ? <> ou <code style={{ background: PS, color: P, padding: '1px 5px', borderRadius: 4 }}>{'{{' + o.variavelDetalhe + '}}'}</code></> : ''} no texto acima para inserir o que for digitado.
                  </div>
                )}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 8 }}>
            <Btn small onClick={() => set('opcoes', [...draft.opcoes, { id: uid('op'), label: '', corpo: '', pedirTexto: false, placeholder: '', variavelDetalhe: '', padrao: false }])}>✚ Adicionar opção</Btn>
          </div>
        </Secao>
      )}

      <Secao n={++n} titulo="Condição de exibição (opcional)" desc="O item só aparece na análise se outro item estiver marcado de um jeito específico." ultima>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Depende do item">
            <select style={inputStyle} value={draft.condicaoItemId} onChange={e => { const v = e.target.value; onChange({ ...draft, condicaoItemId: v, condicaoValor: v ? draft.condicaoValor : '' }) }}>
              <option value="">— nenhum, sempre aparece —</option>
              {ordenarPorDocumento(catalog.itens.filter(i => i.id !== draft.id)).map(i => (
                <option key={i.id} value={i.id}>{i.documento} — {i.titulo}</option>
              ))}
            </select>
          </Field>
          <Field label="Valor exigido">
            <select style={inputStyle} value={draft.condicaoValor} disabled={!draft.condicaoItemId} onChange={e => set('condicaoValor', e.target.value)}>
              <option value="">— selecione —</option>
              {condItem?.tipo === 'opcoes'
                ? condItem.opcoes.map(o => <option key={o.id} value={o.id}>{o.label || '(sem rótulo)'}</option>)
                : ALL_DOTS.map(dd => <option key={dd.val} value={dd.val}>{STATUS_LABELS[dd.val]}</option>)}
            </select>
          </Field>
        </div>
      </Secao>
    </ModalShell>
  )
}

// ─── View: Textos (hub) ─────────────────────────────────────────────────────

/** Quando cada categoria de texto entra no e-mail — usado no hub e na faixa de cada lista. */
const INFO_TEXTOS: Record<Exclude<TextosSub, 'hub'>, { titulo: string; icon: string; quando: string; reprova: boolean | null; cor: string; fundo: string; ligar: string }> = {
  aprovacao: { titulo: 'Aprovação', icon: '✅', cor: OK, fundo: OKS, reprova: false,
    quando: 'Abertura do parecer aprovado (escolhida em cada contratante) e destaque de item marcado ✓ Conforme.',
    ligar: 'Ligue em Contratantes (abertura do parecer) ou no item (texto de aprovado).' },
  apontamento: { titulo: 'Orientativo', icon: '🟠', cor: LARANJA, fundo: LARANJAS, reprova: false,
    quando: 'Item que só orienta marcado ✕. Entra no parecer como ORIENTATIVO e o cadastro continua aprovado.',
    ligar: 'Ligue no item (“Só orienta”). A contratante pode trocar por outro só para ela.' },
  restricao: { titulo: 'Aprovação com restrição', icon: '◐', cor: DOURADO, fundo: DOURADOS, reprova: false,
    quando: 'Item marcado ◐. Entra no bloco “Itens aprovados com restrição — N dias”. Não repita o prazo no texto.',
    ligar: 'Ligue no item (bolinha ◐ ativada).' },
  reprovacao: { titulo: 'Reprovação', icon: '🚫', cor: NO, fundo: NOS, reprova: true,
    quando: 'Item que reprova marcado ✕. O e-mail vira “Reprovação em construção”, um quadro por documento.',
    ligar: 'Ligue no item (“Reprova o cadastro”).' },
  assinatura: { titulo: 'Assinatura', icon: '✍️', cor: P, fundo: PS, reprova: null,
    quando: 'Fim do parecer aprovado. Cada contratante escolhe a sua.',
    ligar: 'Ligue em Contratantes → Textos do parecer.' },
  validade: { titulo: 'Validade', icon: '📅', cor: P, fundo: PS, reprova: null,
    quando: 'Automático: quando PGR/PCMSO/LTCAT é marcado como bienal, anual ou personalizado (até 23 meses).',
    ligar: 'Escolha qual texto vale para cada tipo em Padrões gerais.' },
  segmento: { titulo: 'Segmento', icon: '🏭', cor: P, fundo: PS, reprova: null,
    quando: 'Automático: quando a análise tem um setor de atuação ligado ao texto (ex.: Transporte).',
    ligar: 'Marque os setores dentro do próprio texto.' },
}

function BannerTextos({ sub }: { sub: Exclude<TextosSub, 'hub'> }) {
  const info = INFO_TEXTOS[sub]
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: info.fundo, borderLeft: `4px solid ${info.cor}`, borderRadius: 8, padding: '10px 14px', marginBottom: 14 }}>
      <span style={{ fontSize: 20 }}>{info.icon}</span>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 14, color: info.cor }}>
          Textos de {info.titulo.toLowerCase()}{' '}
          {info.reprova === true && <Tag tone="no">reprova o cadastro</Tag>}
          {info.reprova === false && <Tag tone="ok">não reprova</Tag>}
        </div>
        <div style={{ fontSize: 12.5, color: TX, marginTop: 2 }}><b>Quando entra:</b> {info.quando}</div>
        <div style={{ fontSize: 12, color: MU, marginTop: 2 }}>{info.ligar}</div>
      </div>
    </div>
  )
}

function VTextosHub({ catalog, usos, onAbrir }: {
  catalog: Catalog; usos: UsosCatalogo; onAbrir: (k: Exclude<TextosSub, 'hub'>) => void
}) {
  const doTipo = (cats: CategoriaTexto[]) => catalog.textos.filter(t => cats.includes(t.categoria))
  const contagem = (k: Exclude<TextosSub, 'hub'>) => {
    const lista: { id: string }[] = k === 'reprovacao' ? catalog.textosReprovacao : doTipo([k as CategoriaTexto])
    return { n: lista.length, soltos: k === 'validade' || k === 'segmento' ? 0 : lista.filter(t => !usos.usosDoTexto(t.id).length).length }
  }
  const grupos: { titulo: string; desc: string; ks: Exclude<TextosSub, 'hub'>[] }[] = [
    { titulo: 'Resultado dos itens', desc: 'Entram conforme a bolinha marcada em cada item do checklist.', ks: ['aprovacao', 'apontamento', 'restricao', 'reprovacao'] },
    { titulo: 'Parecer e automáticos', desc: 'Partes fixas do e-mail e observações que entram sozinhas.', ks: ['assinatura', 'validade', 'segmento'] },
  ]
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {grupos.map(g => (
        <div key={g.titulo}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{g.titulo}</div>
          <div style={{ fontSize: 12.5, color: MU, marginBottom: 10 }}>{g.desc}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
            {g.ks.map(k => {
              const info = INFO_TEXTOS[k]
              const c = contagem(k)
              return (
                <div key={k} onClick={() => onAbrir(k)} style={{
                  background: CARD, border: `1px solid ${LINE}`, borderTop: `4px solid ${info.cor}`, borderRadius: 10, padding: 16, cursor: 'pointer',
                  boxShadow: '0 1px 2px rgba(27,36,50,.06), 0 4px 16px rgba(27,36,50,.06)',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 22 }}>{info.icon}</span>
                    {info.reprova === true && <Tag tone="no">reprova</Tag>}
                    {info.reprova === false && <Tag tone="ok">não reprova</Tag>}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginTop: 6 }}>{info.titulo}</div>
                  <div style={{ fontSize: 12.5, color: MU, marginTop: 4, minHeight: 48 }}>{info.quando}</div>
                  <div style={{ marginTop: 10, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <Tag>{c.n} texto(s)</Tag>
                    {c.soltos > 0 && <Tag tone="na">⚠ {c.soltos} sem uso</Tag>}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

// ─── View: Textos de e-mail ───────────────────────────────────────────────────

function VTextos({ catalog, usos, CATS, onNovo, onEditar, onDel, novoLabel }: {
  catalog: Catalog; usos: UsosCatalogo; CATS: Partial<Record<CategoriaTexto, string>>
  onNovo: () => void; onEditar: (t: TextoEmail) => void; onDel: (id: string) => void
  novoLabel?: string
}) {
  const [q, setQ] = useState('')
  const termo = q.trim().toLowerCase()
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
        <input style={{ ...inputStyle, maxWidth: 320 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar texto por título ou conteúdo…" />
        <Btn variant="pri" onClick={onNovo}>{novoLabel ?? '✚ Novo texto'}</Btn>
      </div>
      {(Object.keys(CATS) as CategoriaTexto[]).map(cat => {
        const g = catalog.textos.filter(t => t.categoria === cat && (!termo || (t.titulo + ' ' + htmlToPlainText(t.corpo)).toLowerCase().includes(termo)))
        if (!g.length) return null
        const legado = cat === 'abertura' || cat === 'fechamento'
        return (
          <Card key={cat} style={{ marginBottom: 14, ...(legado ? { opacity: 0.7 } : {}) }}>
            <div style={{ padding: '14px 18px 0' }}><b>{CATS[cat]}</b> <span style={{ color: MU }}>· {g.length}</span></div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 8 }}>
              <thead>
                <tr>
                  <th style={{ padding: '4px 18px', textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU }}>Texto</th>
                  <th style={{ padding: '4px 10px', textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU, width: '34%' }}>{cat === 'segmento' ? 'Setores que disparam' : 'Onde é usado'}</th>
                  <th style={{ width: 140 }} />
                </tr>
              </thead>
              <tbody>
                {g.map(t => {
                  const listas = usos.listasNoCorpo(t.corpo)
                  return (
                    <tr key={t.id}>
                      <td style={{ padding: '10px 18px', borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }}>
                        <b>{t.titulo}</b>
                        {listas.map(i => <span key={i.id} style={{ marginLeft: 6 }} title={`Recebe o que for marcado em "${i.titulo}"`}><Tag tone="acc">usa lista {i.titulo}</Tag></span>)}
                        <div style={{ color: MU, fontSize: 12, marginTop: 3 }}>{(() => { const p = htmlToPlainText(t.corpo); return p.slice(0, 150) + (p.length > 150 ? '…' : '') })()}</div>
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }}>
                        {legado ? <span style={{ fontSize: 11.5, color: MU }}>não entra no parecer atual</span>
                          : <UsosChips usos={usos.usosDoTexto(t.id)} vazio={cat === 'segmento' ? 'nenhum setor marcado' : 'sem uso'} />}
                      </td>
                      <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                        <Btn small onClick={() => onEditar(t)}>Editar</Btn>{' '}<Btn small variant="gho" onClick={() => onDel(t.id)}>Excluir</Btn>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
        )
      })}
      {termo && !(Object.keys(CATS) as CategoriaTexto[]).some(cat => catalog.textos.some(t => t.categoria === cat && (t.titulo + ' ' + htmlToPlainText(t.corpo)).toLowerCase().includes(termo))) && (
        <Empty title="Nenhum texto encontrado" sub="Tente outra busca." />
      )}
    </div>
  )
}

const VARS = ['empresa', 'cnpj', 'contratante', 'unidade', 'prazo', 'data', 'responsavel', 'documentos', 'reincidencia', 'setoratuacao', 'email']
const VARS_VALIDADE = ['documentosValidade', 'verbo', 'adjetivo', 'meses']

function fmtBytes(n: number): string {
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB'
  return (n / (1024 * 1024)).toFixed(1) + ' MB'
}

function TextoModal({ draft, novo, CATS, segmentosDisponiveis, onChange, onSave, onClose, anexos, onUpload, onDelAnexo, onBaixarAnexo }: {
  draft: TextoEmail; novo: boolean; CATS: Record<CategoriaTexto, string>; segmentosDisponiveis: string[]; onChange: (t: TextoEmail) => void; onSave: () => void; onClose: () => void
  anexos: Anexo[]; onUpload: (textoId: string, file: File) => void; onDelAnexo: (id: string) => void; onBaixarAnexo: (id: string) => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [enviando, setEnviando] = useState(false)
  function set<K extends keyof TextoEmail>(k: K, v: TextoEmail[K]) { onChange({ ...draft, [k]: v }) }
  async function handleFile(f: File | null) {
    if (!f) return
    setEnviando(true)
    try { await onUpload(draft.id, f) } finally { setEnviando(false); if (fileRef.current) fileRef.current.value = '' }
  }
  return (
    <ModalShell title={novo ? 'Novo texto' : 'Editar texto'} onClose={onClose} onSave={onSave}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="Título interno"><input style={inputStyle} value={draft.titulo} onChange={e => set('titulo', e.target.value)} /></Field>
        <Field label="Categoria">
          <select style={inputStyle} value={draft.categoria} onChange={e => set('categoria', e.target.value as CategoriaTexto)}>
            {(Object.entries(CATS) as [CategoriaTexto, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
      </div>
      {draft.categoria === 'segmento' && (
        <div style={{ marginTop: 12 }}>
          <Field label="Setor(es) que disparam este texto no parecer">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', padding: '9px 12px', border: `1px solid ${LINE}`, borderRadius: 8 }}>
              {segmentosDisponiveis.map(s => {
                const sel = (draft.segmentos ?? []).includes(s)
                return (
                  <label key={s} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: TX, cursor: 'pointer' }}>
                    <input type="checkbox" checked={sel}
                      onChange={() => set('segmentos', sel ? (draft.segmentos ?? []).filter(x => x !== s) : [...(draft.segmentos ?? []), s])} />
                    {s}
                  </label>
                )
              })}
            </div>
          </Field>
        </div>
      )}
      <div style={{ marginTop: 12 }}>
        <Field label="Texto"><RichTextEditor value={draft.corpo} onChange={v => set('corpo', v)} minRows={12} resizable /></Field>
      </div>
      <div style={{ marginTop: 10 }}>
        <span style={{ color: MU, fontSize: 12 }}>Variáveis (clique para copiar): </span>
        {[...VARS, ...(draft.categoria === 'validade' ? VARS_VALIDADE : [])].map(v => (
          <code key={v} onClick={() => navigator.clipboard.writeText(`{{${v}}}`)}
            style={{ background: PS, color: P, padding: '1px 6px', borderRadius: 5, fontSize: 11.5, marginRight: 5, display: 'inline-block', cursor: 'pointer' }}>
            {`{{${v}}}`}
          </code>
        ))}
        {draft.categoria === 'validade' && (
          <div style={{ fontSize: 11.5, color: MU, marginTop: 6 }}>
            {'{{documentosValidade}}'} = &quot;o PGR e o PCMSO&quot; · {'{{verbo}}'} = está/estão · {'{{adjetivo}}'} = anual/anuais (só no texto Anual) · {'{{meses}}'} = quantidade de meses (só no texto Personalizada)
          </div>
        )}
      </div>

      <div style={{ height: 1, background: LINE, margin: '16px 0' }} />
      <label style={{ display: 'block', fontSize: 11, textTransform: 'uppercase', color: MU, fontWeight: 600, marginBottom: 8 }}>
        Anexos <span style={{ fontWeight: 400, textTransform: 'none' }}>— sugeridos automaticamente quando este texto entrar num e-mail</span>
      </label>
      {novo ? (
        <div style={{ fontSize: 12.5, color: MU }}>Salve o texto para poder anexar arquivos.</div>
      ) : (
        <>
          {anexos.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              {anexos.map(a => (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', border: `1px solid ${LINE}`, borderRadius: 7, fontSize: 12.5 }}>
                  <span>📎</span>
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                  <span style={{ color: MU, fontSize: 11 }}>{fmtBytes(a.size_bytes)}</span>
                  <Btn small onClick={() => onBaixarAnexo(a.id)}>Baixar</Btn>
                  <Btn small variant="gho" onClick={() => onDelAnexo(a.id)}>Excluir</Btn>
                </div>
              ))}
            </div>
          )}
          <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={e => handleFile(e.target.files?.[0] ?? null)} />
          <Btn small disabled={enviando} onClick={() => fileRef.current?.click()}>{enviando ? 'Enviando…' : '📎 Adicionar anexo'}</Btn>
        </>
      )}
    </ModalShell>
  )
}

// ─── View: Textos de reprovação ────────────────────────────────────────────────

function VReprovacao({ catalog, usos, onNovo, onEditar, onDel }: {
  catalog: Catalog; usos: UsosCatalogo; onNovo: () => void; onEditar: (r: TextoReprovacao) => void; onDel: (id: string) => void
}) {
  const [q, setQ] = useState('')
  const termo = q.trim().toLowerCase()
  const passa = (r: TextoReprovacao) => !termo || (r.titulo + ' ' + htmlToPlainText(r.corpo)).toLowerCase().includes(termo)
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
        <input style={{ ...inputStyle, maxWidth: 320 }} value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar texto por título ou conteúdo…" />
        <Btn variant="pri" onClick={onNovo}>✚ Novo texto de reprovação</Btn>
      </div>
      {!catalog.textosReprovacao.length ? (
        <Empty title="Nenhum texto de reprovação cadastrado" sub="Cadastre o primeiro para ligar a um item que reprova." />
      ) : DOC_ORDER.map(d => {
        const g = catalog.textosReprovacao.filter(r => r.documento === d && passa(r))
        if (!g.length) return null
        return (
          <Card key={d} style={{ marginBottom: 14 }}>
            <div style={{ padding: '14px 18px 0' }}><b>{d}</b> <span style={{ color: MU }}>· {g.length}</span></div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 8 }}>
              <thead>
                <tr>
                  <th style={{ padding: '4px 18px', textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU }}>Texto</th>
                  <th style={{ padding: '4px 10px', textAlign: 'left', fontSize: 10.5, textTransform: 'uppercase', color: MU, width: '34%' }}>Itens que usam</th>
                  <th style={{ width: 140 }} />
                </tr>
              </thead>
              <tbody>
                {g.map(r => (
                  <tr key={r.id}>
                    <td style={{ padding: '10px 18px', borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }}>
                      <b>{r.titulo}</b> {r.escopo === 'especifico' && <Tag tone="acc">específico</Tag>}
                      {usos.listasNoCorpo(r.corpo).map(i => <span key={i.id} style={{ marginLeft: 6 }}><Tag tone="acc">usa lista {i.titulo}</Tag></span>)}
                      <div style={{ color: MU, fontSize: 12, marginTop: 3 }}>{(() => { const p = htmlToPlainText(r.corpo); return p.slice(0, 150) + (p.length > 150 ? '…' : '') })()}</div>
                    </td>
                    <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, verticalAlign: 'top' }}><UsosChips usos={usos.usosDoTexto(r.id)} /></td>
                    <td style={{ padding: 10, borderBottom: `1px solid ${LINE}`, textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                      <Btn small onClick={() => onEditar(r)}>Editar</Btn>{' '}<Btn small variant="gho" onClick={() => onDel(r.id)}>Excluir</Btn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )
      })}
      {termo && !catalog.textosReprovacao.some(passa) && <Empty title="Nenhum texto encontrado" sub="Tente outra busca." />}
    </div>
  )
}

function ReprovacaoModal({ draft, novo, onChange, onSave, onClose }: {
  draft: TextoReprovacao; novo: boolean; onChange: (r: TextoReprovacao) => void; onSave: () => void; onClose: () => void
}) {
  function set<K extends keyof TextoReprovacao>(k: K, v: TextoReprovacao[K]) { onChange({ ...draft, [k]: v }) }
  return (
    <ModalShell title={novo ? 'Novo texto de reprovação' : 'Editar texto de reprovação'} onClose={onClose} onSave={onSave}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
        <Field label="Título interno"><input style={inputStyle} value={draft.titulo} onChange={e => set('titulo', e.target.value)} placeholder="Ex.: Validade" /></Field>
        <Field label="Documento">
          <select style={inputStyle} value={draft.documento} onChange={e => set('documento', e.target.value as DocKey)}>
            {DOC_ORDER.map(d => <option key={d}>{d}</option>)}
          </select>
        </Field>
        <Field label="Escopo">
          <select style={inputStyle} value={draft.escopo} onChange={e => set('escopo', e.target.value as Escopo)}>
            <option value="base">Base</option>
            <option value="especifico">Específico</option>
          </select>
        </Field>
      </div>
      <div style={{ marginTop: 12 }}>
        <Field label="Texto"><RichTextEditor value={draft.corpo} onChange={v => set('corpo', v)} minRows={12} resizable /></Field>
      </div>
      <div style={{ marginTop: 10 }}>
        <span style={{ color: MU, fontSize: 12 }}>Variáveis (clique para copiar): </span>
        {VARS.map(v => (
          <code key={v} onClick={() => navigator.clipboard.writeText(`{{${v}}}`)}
            style={{ background: PS, color: P, padding: '1px 6px', borderRadius: 5, fontSize: 11.5, marginRight: 5, display: 'inline-block', cursor: 'pointer' }}>
            {`{{${v}}}`}
          </code>
        ))}
      </div>
    </ModalShell>
  )
}

// ─── View: Configurações ─────────────────────────────────────────────────────

function VConfig({ config, textos, onSalvar }: { config: CatalogConfig; textos: TextoEmail[]; onSalvar: (patch: Partial<CatalogConfig>) => void }) {
  const [prazoDias, setPrazoDias] = useState(config.prazoDias)
  const [assunto, setAssunto] = useState(config.assunto)
  const [validadeAnualId, setValidadeAnualId] = useState(config.validadeAnualId)
  const [validadePersonalizadaId, setValidadePersonalizadaId] = useState(config.validadePersonalizadaId)
  const [validadeBienalId, setValidadeBienalId] = useState(config.validadeBienalId)
  const [camposObrigatorios, setCamposObrigatorios] = useState<string[]>(config.camposObrigatorios ?? [])
  const [ordemBlocos, setOrdemBlocos] = useState<BlocoParecer[]>(config.ordemBlocos?.length ? config.ordemBlocos : ORDEM_BLOCOS_PADRAO)
  const textosValidade = textos.filter(t => t.categoria === 'validade')

  function toggleCampoObrigatorio(key: string) {
    const next = camposObrigatorios.includes(key) ? camposObrigatorios.filter(k => k !== key) : [...camposObrigatorios, key]
    setCamposObrigatorios(next)
    onSalvar({ camposObrigatorios: next })
  }

  function moverBloco(idx: number, dir: -1 | 1) {
    const tgt = idx + dir
    if (tgt < 0 || tgt >= ordemBlocos.length) return
    const next = [...ordemBlocos]
    ;[next[idx], next[tgt]] = [next[tgt], next[idx]]
    setOrdemBlocos(next)
    onSalvar({ ordemBlocos: next })
  }

  return (
    <div>
      <div style={{ fontSize: 13, color: MU, marginBottom: 14 }}>Padrões gerais usados como base para novas análises e novas contratantes.</div>
      <Card style={{ padding: '16px 18px', marginBottom: 14 }}>
        <div style={{ fontSize: 12, color: MU, background: PS, border: `1px solid ${LINE}`, borderRadius: 8, padding: '10px 12px', marginBottom: 14 }}>
          O campo &quot;Analista&quot; de cada análise agora é preenchido automaticamente com o nome de quem está logado — não é mais um valor fixo aqui.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Prazo padrão (dias)"><input style={inputStyle} value={prazoDias} onChange={e => setPrazoDias(parseInt(e.target.value) || 7)} /></Field>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <Btn variant="pri" onClick={() => onSalvar({ prazoDias, assunto, validadeAnualId, validadePersonalizadaId, validadeBienalId })}>Salvar padrões</Btn>
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <Field label="Assunto do e-mail"><input style={inputStyle} value={assunto} onChange={e => setAssunto(e.target.value)} /></Field>
        </div>
      </Card>
      <Card style={{ padding: '16px 18px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Observação automática de validade</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>
          Textos usados quando um PGR/PCMSO/LTCAT é marcado como Bienal, Anual ou Personalizada até 23 meses na análise aprovada.
          Edite o conteúdo em Textos → Validade.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Texto — Validade Bienal">
            <select style={inputStyle} value={validadeBienalId} onChange={e => { const v = e.target.value; setValidadeBienalId(v); onSalvar({ validadeBienalId: v }) }}>
              <option value="">— nenhum, não indica nada —</option>
              {textosValidade.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
            </select>
          </Field>
          <Field label="Texto — Validade Anual">
            <select style={inputStyle} value={validadeAnualId} onChange={e => { const v = e.target.value; setValidadeAnualId(v); onSalvar({ validadeAnualId: v }) }}>
              <option value="">— nenhum, não indica nada —</option>
              {textosValidade.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
            </select>
          </Field>
          <Field label="Texto — Validade Personalizada (até 23 meses)">
            <select style={inputStyle} value={validadePersonalizadaId} onChange={e => { const v = e.target.value; setValidadePersonalizadaId(v); onSalvar({ validadePersonalizadaId: v }) }}>
              <option value="">— nenhum, não indica nada —</option>
              {textosValidade.map(t => <option key={t.id} value={t.id}>{t.titulo}</option>)}
            </select>
          </Field>
        </div>
      </Card>
      <Card style={{ padding: '16px 18px', marginTop: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Campos obrigatórios em Nova análise</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>
          O checklist só libera depois de uma contratante selecionada e destes campos preenchidos — eles ficam destacados em vermelho enquanto vazios.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px 12px' }}>
          {CAMPOS_ANALISE.map(c => (
            <label key={c.key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={camposObrigatorios.includes(c.key)} onChange={() => toggleCampoObrigatorio(c.key)} />
              {c.label}
            </label>
          ))}
        </div>
      </Card>
      <Card style={{ padding: '16px 18px', marginTop: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Ordem do parecer</div>
        <div style={{ fontSize: 12.5, color: MU, marginBottom: 12 }}>
          Define em que ordem cada trecho entra ao montar o parecer final (aprovado / aprovado com restrição). Use as setas para reordenar.
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {ordemBlocos.map((b, idx) => (
            <div key={b} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: PS, border: `1px solid ${LINE}`, borderRadius: 8 }}>
              <span style={{ width: 20, height: 20, borderRadius: 5, background: P, color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{idx + 1}</span>
              <span style={{ fontSize: 13, flex: 1 }}>{BLOCOS_PARECER_LABELS[b]}</span>
              <button onClick={() => moverBloco(idx, -1)} disabled={idx === 0} title="Mover acima" style={{ width: 24, height: 24, border: `1px solid ${LINE}`, borderRadius: 5, background: '#fff', cursor: idx === 0 ? 'not-allowed' : 'pointer', opacity: idx === 0 ? 0.4 : 1, fontSize: 12 }}>↑</button>
              <button onClick={() => moverBloco(idx, 1)} disabled={idx === ordemBlocos.length - 1} title="Mover abaixo" style={{ width: 24, height: 24, border: `1px solid ${LINE}`, borderRadius: 5, background: '#fff', cursor: idx === ordemBlocos.length - 1 ? 'not-allowed' : 'pointer', opacity: idx === ordemBlocos.length - 1 ? 0.4 : 1, fontSize: 12 }}>↓</button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}

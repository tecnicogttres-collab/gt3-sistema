'use client'

import { useState, useEffect, useMemo, useRef, Fragment } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import { useUser } from '../components/UserContext'
import { createClient } from '../lib/supabase'

// ─── Types ────────────────────────────────────────────────────────────────────

type Setor = { id: string; nome: string; ativo: boolean; created_at: string }
type Documento = { id: string; setor_id: string; pasta_id: string | null; nome: string; ativo: boolean; created_at: string }
type PastaDocumento = { id: string; setor_id: string; nome: string; ordem: number; created_at: string }
type Situacao = { id: string; nome: string; cor: string; ativo: boolean; created_at: string }
type Empresa = { id: string; nome: string; contratante: string; email: string; created_at: string }
type Pertinencia = { setor_id: string; usuario_id: string }
type UsuarioRow = { id: string; nome: string | null; papel: string | null }
type EmailConfig = {
  id: string; assunto_template: string; saudacao_template: string; fechamento_template: string
  historico_dias: number
}

import { urgenciaDesig } from '../lib/desig-urgencia'
import { baixarEml as emlBaixar, abrirNoOutlook } from '../lib/email-envio'
import { validarEmailsEmpresa } from '../lib/empresa-email'
import { GRADIENTE_AZUL, SOMBRA_AZUL_SUAVE } from '../lib/ui-destaque'

type Tratativa = 'aguardando' | 'ciente' | 'andamento' | 'resolvido' | 'excluido' | 'sem_definicao'
type TratativaFinal = 'resolvido' | 'excluido' | 'sem_definicao'

/** Itens finalizados (resolvido, doc(s) excluído ou sem definição) saem de Ativas e vão pro Histórico */
const FINALIZADAS: Tratativa[] = ['resolvido', 'excluido', 'sem_definicao']
const finalizada = (t: Tratativa) => FINALIZADAS.includes(t)

type Designacao = {
  id: string
  empresa: string
  contratante: string
  setores: string[]
  documentos: string[]
  situacao_id: string | null
  responsaveis: string[]
  motivo: string
  data_verificacao: string
  tratativa: Tratativa
  ciencia_por: string[]
  retorno_recebido: boolean
  retorno_em: string | null
  /** Como a empresa retornou — guardado à parte para mensurar (ligação/WhatsApp x e-mail x outro). */
  retorno_tipo: RetornoTipo | null
  retorno_obs: string | null
  retorno_por: string | null
  ligacao_em: string | null
  ligacao_por: string | null
  /** Cada geração de e-mail (.eml / Outlook) — "Empresa contatada sobre a reprovação". */
  contatos_email: { em: string; por: string }[] | null
  /** Observação livre ao finalizar — como foi resolvido / obs do doc(s) excluído. */
  finalizacao_obs: string | null
  finalizacao_obs_em: string | null
  finalizacao_obs_por: string | null
  criado_por: string
  created_at: string
  updated_at: string
}

// ─── Design tokens (mesma paleta de Legislações/Prioridades) ─────────────────

const PRIMARY      = '#2A4F96'
const PRIMARY_SOFT = '#E8EEF9'
const ACCENT       = '#D1AE6E'
const BG           = '#F4F6FA'
const SURF         = '#FFFFFF'
const BORDER       = '#E2E8F0'
const TEXT         = '#1F2937'
const MUTED        = '#6B7280'
const RADIUS       = 12
const SHADOW       = '0 1px 3px rgba(20,30,60,.06),0 1px 2px rgba(20,30,60,.04)'

const TRAT_COLORS: Record<Tratativa, string> = {
  aguardando: '#C53030',
  ciente:     '#2D8FD5',
  andamento:  '#B45309',
  resolvido:  '#16A34A',
  excluido:   '#DC2626',
  sem_definicao: '#64748B',
}
const TRAT_LABEL: Record<Tratativa, string> = {
  aguardando: 'Aguardando ciência',
  ciente:     'Ciente',
  andamento:  'Em andamento',
  resolvido:  'Resolvido',
  excluido:   'Doc(s) excluído',
  sem_definicao: 'Sem definição',
}
const TRAT_OPTIONS: { id: Tratativa; label: string }[] = [
  { id: 'aguardando', label: 'Aguardando ciência' },
  { id: 'ciente',     label: 'Ciente' },
  { id: 'andamento',  label: 'Em andamento' },
  { id: 'resolvido',  label: 'Resolvido' },
  { id: 'excluido',   label: 'Doc(s) excluído' },
  { id: 'sem_definicao', label: 'Sem definição' },
]

type RetornoTipo = 'ligacao' | 'email' | 'outro'
const RETORNO_TIPO_LABEL: Record<RetornoTipo, string> = {
  ligacao: '📞 Ligação ou WhatsApp',
  email:   '✉️ E-mail',
  outro:   '💬 Outro',
}

const CORES_SITUACAO = ['#DC2626', '#D97706', '#0284C7', '#059669', '#6B21A8', '#64748B']

// ─── Helpers ─────────────────────────────────────────────────────────────────

function hoje() { return new Date().toISOString().slice(0, 10) }

function fmtDataHoraLig(iso: string) {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Bolinha de ligação ou WhatsApp: vazia (cinza) = não contatou; preenchida (verde) = registrado. */
const bolinhaLigacaoStyle = (ativa: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', whiteSpace: 'nowrap',
  fontSize: 11.5, fontWeight: 700, lineHeight: 1, padding: '5px 11px 5px 9px', borderRadius: 999,
  // Fundo sólido próprio (branco ou verde) — não deixa a cor de urgência do card vazar.
  background: ativa ? '#16A34A' : '#FFFFFF',
  color: ativa ? '#FFFFFF' : '#475569',
  border: `1px solid ${ativa ? '#15803D' : '#CBD5E1'}`,
  boxShadow: ativa ? '0 2px 6px rgba(22,163,74,.30)' : '0 1px 2px rgba(15,23,42,.06)',
  transition: 'background-color .15s, color .15s, box-shadow .15s',
})

/** Ícone de telefone em SVG (herda a cor do botão, não do card). */
function IconeTelefone({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  )
}

function ConteudoLigacao({ em }: { em: string | null }) {
  if (!em) return <><IconeTelefone /> Registrar ligação ou WhatsApp</>
  const d = new Date(em)
  const pad = (n: number) => String(n).padStart(2, '0')
  return <><IconeTelefone /> ✓ Ligação ou WhatsApp · {pad(d.getDate())}/{pad(d.getMonth() + 1)} {pad(d.getHours())}:{pad(d.getMinutes())}</>
}

function fmtData(iso: string) {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

function fmtHora(iso: string) {
  try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) }
  catch { return '' }
}

function iniciais(nome: string) {
  return nome.split(' ').filter(Boolean).map(p => p[0]).slice(0, 2).join('').toUpperCase() || '?'
}

/** Escapa um valor antes de injetá-lo em corpo HTML — evita que &/</> num nome de
 *  empresa, setor ou documento corrompa a marcação ao montar o e-mail. */
function escapeHtml(s: string): string {
  return (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Converte o corpo HTML do e-mail para texto puro — fallback ao copiar (text/plain)
 *  para clientes que não aceitam o text/html do clipboard. */
function htmlToPlainText(html: string): string {
  if (typeof document === 'undefined') return html.replace(/<[^>]+>/g, '')
  const div = document.createElement('div')
  div.innerHTML = html
  return (div.innerText ?? div.textContent ?? '').trim()
}

/** "A", "A e B", "A, B e C" — usado na saudação do e-mail para listar os setores marcados. */
function joinComE(itens: string[]): string {
  const a = itens.filter(Boolean)
  if (a.length === 0) return ''
  if (a.length === 1) return a[0]
  return a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1]
}

/** Substitui {{variavel}} por valor num texto puro — usado no assunto (sem HTML). */
function aplicaVars(txt: string, vars: Record<string, string>): string {
  return (txt || '').replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '')
}

/** Escapa o template (texto livre digitado pelo gestor) e injeta {{var}} em negrito —
 *  deixa o texto adaptável a 1 ou mais setores sem o gestor precisar digitar HTML. */
function montaComVariavelDestacada(template: string, varName: string, valorTexto: string): string {
  const marcador = `{{${varName}}}`
  return template.split(marcador).map(escapeHtml).join(`<b>${escapeHtml(valorTexto)}</b>`).replace(/\n/g, '<br>')
}

/** Todo e-mail gerado por este módulo sai com o cadastro em cópia. */
const EMAIL_CC = 'cadastro@gttres.com.br'

const CONFIG_PADRAO: EmailConfig = {
  id: 'default',
  assunto_template: 'Portal GT3 - Acompanhamento de documentação - {{empresa}}',
  saudacao_template: 'Olá! Identificamos que você possui documentos de {{setores}} reprovados no Portal GT3.',
  fechamento_template: 'Você precisa de alguma ajuda com este(s) documento(s)?',
  historico_dias: 2,
}

type GrupoDiaEmpresa = { key: string; data: string; empresa: string; itens: Designacao[] }

/** Agrupa uma lista de designações por dia + empresa, mais recente primeiro — dá o
 *  "workflow" visual (Minha Caixa / Visão geral): fica claro que dia e que empresa é
 *  cada bloco, em vez de uma lista solta de documentos. */
function agruparPorDiaEmpresa(lista: Designacao[]): GrupoDiaEmpresa[] {
  const ordenados = [...lista].sort((a, b) =>
    b.data_verificacao.localeCompare(a.data_verificacao) || a.empresa.localeCompare(b.empresa, 'pt-BR'))
  const grupos: GrupoDiaEmpresa[] = []
  const map = new Map<string, GrupoDiaEmpresa>()
  for (const d of ordenados) {
    const key = d.data_verificacao + '|' + d.empresa.trim().toLowerCase()
    let g = map.get(key)
    if (!g) { g = { key, data: d.data_verificacao, empresa: d.empresa, itens: [] }; map.set(key, g); grupos.push(g) }
    g.itens.push(d)
  }
  return grupos
}

/** Monta o e-mail de designação (assunto + corpo HTML) a partir dos setores/documentos
 *  marcados e da estrutura configurável (saudação/fechamento/assunto) — usado tanto na
 *  pré-visualização ao vivo do formulário "+ Novo" quanto no card de cada item na Minha
 *  Caixa. Um bloco em negrito+sublinhado por setor, com os documentos dele listados em
 *  tópicos — texto se adapta sozinho a 1 ou mais setores/documentos. */
function buildDesignacaoEmail(
  empresaNome: string, setorIds: string[], docIds: string[],
  setores: Setor[], documentos: Documento[], cfg: EmailConfig,
): { assunto: string; corpo: string } {
  const setoresSel = setorIds.map(id => setores.find(s => s.id === id)).filter((s): s is Setor => !!s)
  const assunto = aplicaVars(cfg.assunto_template, { empresa: empresaNome })
  if (setoresSel.length === 0 || docIds.length === 0) return { assunto, corpo: '' }

  const setoresTxt = joinComE(setoresSel.map(s => s.nome))
  const saudacao = `<div>${montaComVariavelDestacada(cfg.saudacao_template, 'setores', setoresTxt)}</div>`

  const blocosSetor = setoresSel.map(s => {
    const docs = documentos.filter(d => d.setor_id === s.id && docIds.includes(d.id))
    if (!docs.length) return ''
    const itens = docs.map(d => `<li>${escapeHtml(d.nome)}</li>`).join('')
    // Setor cujo nome já está nos próprios documentos (ex.: "PGR PCMSO LTCAT" → "PGR - ...", "PCMSO - ...")
    // não repete o título: a saudação já cita o setor e a lista fala por si.
    const palavras = s.nome.split(/[\s/&,+-]+/).map(p => p.trim().toUpperCase()).filter(p => p.length >= 3)
    const nomeJaNosDocs = palavras.length > 1 && docs.every(d => palavras.some(p => d.nome.toUpperCase().includes(p)))
    if (nomeJaNosDocs) return `<ul style="margin:10px 0 0 18px;padding:0">${itens}</ul>`
    return `<div style="font-weight:700;text-decoration:underline;margin-top:12px">${escapeHtml(s.nome)}</div><ul style="margin:6px 0 0 18px;padding:0">${itens}</ul>`
  }).join('')

  const fechamento = `<div style="margin-top:12px">${escapeHtml(cfg.fechamento_template).replace(/\n/g, '<br>')}</div>`

  return { assunto, corpo: saudacao + blocosSetor + fechamento }
}

// ─── Estilos reutilizáveis ─────────────────────────────────────────────────────

function inputStyle(extra: React.CSSProperties = {}): React.CSSProperties {
  return {
    padding: '9px 12px', border: `1px solid ${BORDER}`, borderRadius: 8,
    fontSize: 13.5, fontFamily: 'inherit', background: BG, color: TEXT,
    outline: 'none', boxSizing: 'border-box', ...extra,
  }
}

const btnGhost: React.CSSProperties = {
  background: BG, border: `1px solid ${BORDER}`, color: TEXT, borderRadius: 8,
  padding: '9px 16px', fontSize: 13.5, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
}
const btnPrimary: React.CSSProperties = { ...btnGhost, background: PRIMARY, color: '#fff', border: 'none' }
const btnAccent: React.CSSProperties = { ...btnGhost, background: ACCENT, color: '#3D2F14', border: 'none' }
const btnDanger: React.CSSProperties = { ...btnGhost, background: '#DC2626', color: '#fff', border: 'none', fontWeight: 700 }
const btnDangerIcon: React.CSSProperties = {
  background: 'transparent', border: 'none', color: '#C53030', cursor: 'pointer', fontSize: 14, padding: '4px 6px',
}
function sm(extra: React.CSSProperties): React.CSSProperties {
  return { padding: '6px 12px', fontSize: 12, borderRadius: 7, ...extra }
}

const tagSetorStyle: React.CSSProperties = {
  display: 'inline-block', background: PRIMARY_SOFT, color: PRIMARY, borderRadius: 999,
  padding: '3px 10px', fontSize: 11, fontWeight: 600, margin: '1.5px 3px 1.5px 0', whiteSpace: 'nowrap',
}
const respChipStyle: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, background: BG, border: `1px solid ${BORDER}`,
  borderRadius: 999, padding: '3px 10px 3px 3px', fontSize: 12, margin: '2px 4px 2px 0',
}
const avatarStyle: React.CSSProperties = {
  width: 20, height: 20, borderRadius: '50%', background: PRIMARY, color: '#fff',
  display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, fontWeight: 700, flexShrink: 0,
}

// ─── Sub-componentes de UI ─────────────────────────────────────────────────────

function Flag({ label, on, onClick, small, colorOn, sub }: {
  label: React.ReactNode; on: boolean; onClick: () => void; small?: boolean; colorOn?: string; sub?: React.ReactNode
}) {
  const color = on ? (colorOn ?? '#fff') : TEXT
  const border = on ? (colorOn ?? PRIMARY) : BORDER
  const bg = on ? (colorOn ? `${colorOn}14` : GRADIENTE_AZUL) : SURF
  const destaque = on && !colorOn   // padrão: azul GT3 em gradiente, texto branco
  return (
    <div onClick={onClick} style={{
      display: 'inline-flex', alignItems: 'center', gap: small ? 6 : 9,
      border: `1.5px solid ${border}`, borderRadius: small ? 8 : 10, cursor: 'pointer', userSelect: 'none',
      padding: small ? '6px 11px 6px 9px' : '9px 14px 9px 11px', background: bg, color: destaque ? '#fff' : (on ? colorOn : color),
      fontSize: small ? 12 : 13, fontWeight: 600, lineHeight: 1.15,
      boxShadow: on ? (destaque ? SOMBRA_AZUL_SUAVE : `0 3px 10px ${colorOn}33`) : 'none', transition: 'all .2s',
    }}>
      <span style={{
        width: small ? 14 : 17, height: small ? 14 : 17, borderRadius: 4, flexShrink: 0,
        border: `1.5px solid ${on ? (destaque ? '#fff' : colorOn) : '#B8C6D8'}`, background: on ? (destaque ? '#fff' : colorOn) : '#fff',
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: destaque ? PRIMARY : '#fff', fontWeight: 900,
      }}>{on ? '✓' : ''}</span>
      <span>{label}{sub && <small style={{ fontWeight: 400, opacity: .65, marginLeft: 5 }}>{sub}</small>}</span>
    </div>
  )
}

function Switch({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <div onClick={onClick} style={{
      position: 'relative', width: 36, height: 20, background: on ? PRIMARY : BORDER,
      borderRadius: 999, cursor: 'pointer', transition: 'background .15s', flexShrink: 0,
    }}>
      <div style={{
        position: 'absolute', top: 2, left: on ? 18 : 2, width: 16, height: 16, borderRadius: '50%',
        background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.2)', transition: 'left .15s',
      }} />
    </div>
  )
}

function SubBlock({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div style={{ border: `1px solid ${BORDER}`, borderRadius: RADIUS, overflow: 'hidden', marginBottom: 10, background: '#FCFDFF' }}>
      <div style={{
        padding: '8px 14px', background: '#F6F9FC', fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
        letterSpacing: '.5px', color: PRIMARY, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        borderBottom: `1px solid ${BORDER}`,
      }}>
        <span>{title}</span>
        {hint && <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: MUTED, fontSize: 11 }}>{hint}</span>}
      </div>
      <div style={{ padding: '12px 14px' }}>{children}</div>
    </div>
  )
}

function Alerta({ children }: { children: React.ReactNode }) {
  return (
    <div style={{
      fontSize: 12.5, color: '#8A5A12', background: '#FEFAF0', border: '1.5px dashed #EFD08F',
      borderRadius: RADIUS, padding: '12px 15px', lineHeight: 1.5,
    }}>{children}</div>
  )
}

function ConfigPanel({ title, subtitle, wide, children }: {
  title: string; subtitle?: string; wide?: boolean; children: React.ReactNode
}) {
  return (
    <div style={{
      background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS, boxShadow: SHADOW,
      overflow: 'hidden', gridColumn: wide ? '1 / -1' : undefined,
    }}>
      <div style={{ padding: '14px 18px', borderBottom: `1px solid ${BORDER}` }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>{title}</div>
        {subtitle && <div style={{ fontSize: 11.5, color: MUTED, marginTop: 3, lineHeight: 1.4 }}>{subtitle}</div>}
      </div>
      <div style={{ padding: '16px 18px' }}>{children}</div>
    </div>
  )
}

function TratativaBadge({ t }: { t: Tratativa }) {
  const color = TRAT_COLORS[t]
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color,
      whiteSpace: 'nowrap', background: `${color}14`, border: `1px solid ${color}33`, borderRadius: 999, padding: '4px 11px 4px 8px',
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0 }} />
      {TRAT_LABEL[t]}
    </span>
  )
}

const KPI_ICON: Record<string, string> = {
  aguardando: '⏳', ciente: '👁', andamento: '▶', resolvido: '✔', excluido: '🗑', sem_definicao: '❔', total: '📊',
}

/** Percentual com 1 casa (pt-BR), ou null se não houver total. */
function pctDe(valor: number, total: number): string | null {
  if (!total) return null
  return (Math.round((valor / total) * 1000) / 10).toLocaleString('pt-BR') + '%'
}

function Kpi({ label, value, color, icon, total }: { label: string; value: number; color: string; icon?: string; total?: number }) {
  // Com `total`, mostra quanto esse item representa do total (usado no Histórico).
  const pct = total !== undefined ? pctDe(value, total) : null
  return (
    <div className="gt3-fade-up" style={{
      display: 'flex', alignItems: 'center', gap: 12,
      background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS,
      padding: '13px 16px', boxShadow: SHADOW, minWidth: 150, flex: '1 1 150px',
    }}>
      <span style={{
        width: 38, height: 38, borderRadius: 11, background: `${color}16`, color, flexShrink: 0,
        display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16,
      }}>{icon ?? '●'}</span>
      <div>
        <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px' }}>{label}</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, marginTop: 2 }}>
          <span style={{ fontSize: 24, fontWeight: 800, color: TEXT, lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
          {pct && (
            <span title="Percentual em relação ao total de itens" style={{ fontSize: 12, fontWeight: 800, color, background: `${color}14`, borderRadius: 999, padding: '2px 8px', fontVariantNumeric: 'tabular-nums' }}>
              {pct}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/** Barra empilhada do Histórico: quanto cada desfecho representa do total. */
function DistribuicaoHistorico({ resolvido, excluido, semDefinicao }: { resolvido: number; excluido: number; semDefinicao: number }) {
  const total = resolvido + excluido + semDefinicao
  if (!total) return null
  const partes = [
    { label: 'Concluídos (resolvidos)', v: resolvido, cor: TRAT_COLORS.resolvido },
    { label: 'Doc(s) excluído', v: excluido, cor: TRAT_COLORS.excluido },
    { label: 'Sem definição', v: semDefinicao, cor: TRAT_COLORS.sem_definicao },
  ]
  return (
    <div className="gt3-fade-up" style={{ background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS, padding: '13px 16px', boxShadow: SHADOW, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 9 }}>
        <span style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px' }}>Desfecho do histórico</span>
        <span style={{ fontSize: 11.5, color: MUTED, marginLeft: 'auto' }}>{total} item(ns) finalizado(s)</span>
      </div>
      <div style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', background: BG, gap: 2 }}>
        {partes.filter(p => p.v > 0).map(p => (
          <div key={p.label} title={`${p.label}: ${p.v} (${pctDe(p.v, total)})`} style={{ width: `${(p.v / total) * 100}%`, background: p.cor }} />
        ))}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 9, fontSize: 12.5 }}>
        {partes.map(p => (
          <span key={p.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: TEXT }}>
            <span style={{ width: 9, height: 9, borderRadius: 3, background: p.cor }} />
            {p.label}: <b style={{ fontVariantNumeric: 'tabular-nums' }}>{p.v}</b>
            <b style={{ color: p.cor, fontVariantNumeric: 'tabular-nums' }}>({pctDe(p.v, total)})</b>
          </span>
        ))}
      </div>
    </div>
  )
}

// ─── Component ────────────────────────────────────────────────────────────────

/** Muda a cada gravação feita na tela: uma recarga pedida antes dela traz dado velho e desfaria o clique. */
let versaoDados = 0

export default function DesignacaoReprovadosClient() {
  const { profile } = useUser()
  const userId = profile?.id ?? ''

  const [designacoes, setDesignacoes] = useState<Designacao[]>([])
  const [setores, setSetores]         = useState<Setor[]>([])
  const [documentos, setDocumentos]   = useState<Documento[]>([])
  const [pastasDoc, setPastasDoc]     = useState<PastaDocumento[]>([])
  const [situacoes, setSituacoes]     = useState<Situacao[]>([])
  const [empresas, setEmpresas]       = useState<Empresa[]>([])
  const [pertinencia, setPertinencia] = useState<Pertinencia[]>([])
  const [usuarios, setUsuarios]       = useState<UsuarioRow[]>([])
  const [loading, setLoading]         = useState(true)

  // Deep-link do widget do dashboard (/designacao-reprovados?caixa=1) — cai direto na Minha
  // Caixa. Lido no estado inicial (não em efeito) porque só importa no primeiro carregamento.
  const searchParams = useSearchParams()
  // Link direto para uma designação (?d=<id>), usado pelo Assistente GT3 — ver efeito "linkDesig" abaixo.
  const linkDesig = searchParams.get('d')
  const vemDeDeepLink = searchParams.get('caixa') === '1' || !!linkDesig
  const [tab, setTab] = useState<'geral' | 'caixa' | 'config'>(
    () => (vemDeDeepLink ? 'caixa' : 'geral')
  )
  // Aba padrão por papel — gestor/admin cai em Visão geral, colaborador em Minha Caixa.
  // Só decide isso uma vez, assim que o perfil chega (é async); o deep-link acima tem
  // prioridade e nunca é sobrescrito por isso.
  const tabPadraoAplicada = useRef(false)
  useEffect(() => {
    if (vemDeDeepLink || tabPadraoAplicada.current || !profile?.papel) return
    tabPadraoAplicada.current = true
    setTab(['gestor', 'admin'].includes(profile.papel) ? 'geral' : 'caixa')
  }, [profile?.papel, vemDeDeepLink])

  // ── Minha Caixa / Visão geral: sub-view e acordeão (nunca abre sozinho, só no clique) ──
  const [caixaSub, setCaixaSub]   = useState<'ativas' | 'historico'>('ativas')
  // Minha Caixa: o que foi designado para mim, ou o que eu designei para outros (acompanhar/tratar).
  const [caixaOrigem, setCaixaOrigem] = useState<'recebidas' | 'designadas'>('recebidas')
  const [geralSub, setGeralSub]   = useState<'ativas' | 'historico'>('ativas')
  const [filtrosAbertos, setFiltrosAbertos] = useState(false)
  const [caixaAberto, setCaixaAberto] = useState<string | null>(null)
  const [geralAberto, setGeralAberto] = useState<string | null>(null)
  const [geralColaborador, setGeralColaborador] = useState<string | null>(null)
  // Zoom do card de colaborador na Visão geral: ao parar o mouse, uma versão ampliada do card
  // vem para a frente da tela (crescendo a partir do próprio card) e volta ao tirar o mouse.
  const [geralZoom, setGeralZoom] = useState<{ userId: string; rect: DOMRect; aberto: boolean } | null>(null)
  const zoomTimer = useRef<number | undefined>(undefined)
  const zoomCardRef = useRef<HTMLDivElement>(null)
  /** Formulário "Marcar retorno da empresa" aberto em um item: como retornou + texto livre. */
  const [retornoForm, setRetornoForm] = useState<{ id: string; tipo: RetornoTipo | null; obs: string } | null>(null)
  /** Modal de observação da finalização: ao marcar Resolvido/Doc(s) excluído, ou editando depois. */
  const [finalForm, setFinalForm] = useState<{ id: string; tratativa: TratativaFinal; obs: string; editando: boolean } | null>(null)
  function abrirZoom(userId: string, el: HTMLElement) {
    window.clearTimeout(zoomTimer.current)
    zoomTimer.current = window.setTimeout(() => {
      setGeralZoom({ userId, rect: el.getBoundingClientRect(), aberto: false })
      requestAnimationFrame(() => requestAnimationFrame(() => setGeralZoom(z => z && z.userId === userId ? { ...z, aberto: true } : z)))
    }, 90)
  }
  function fecharZoom() {
    window.clearTimeout(zoomTimer.current)
    setGeralZoom(z => z ? { ...z, aberto: false } : z)
    zoomTimer.current = window.setTimeout(() => setGeralZoom(null), 170)
  }
  // Clique numa empresa dentro do zoom: abre o colaborador já com aquele grupo aberto e rola até ele.
  const [rolarParaGrupo, setRolarParaGrupo] = useState<string | null>(null)
  function abrirEmpresaDoZoom(uid: string, grupoKey: string) {
    window.clearTimeout(zoomTimer.current)
    setGeralZoom(null)
    setGeralColaborador(uid)
    setGeralAberto(grupoKey)
    setRolarParaGrupo(grupoKey)
  }
  useEffect(() => {
    if (!rolarParaGrupo) return
    const t = window.setTimeout(() => {
      document.querySelector(`[data-grupo="${CSS.escape(rolarParaGrupo)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      setRolarParaGrupo(null)
    }, 60)
    return () => window.clearTimeout(t)
  }, [rolarParaGrupo])
  useEffect(() => {
    if (!geralZoom) return
    const fechar = () => { window.clearTimeout(zoomTimer.current); setGeralZoom(null) }
    // Rolar dentro do próprio card ampliado não fecha — só rolar a página.
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && zoomCardRef.current?.contains(e.target)) return
      fechar()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', fechar)
    return () => { window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', fechar) }
  }, [geralZoom])

  // ── Formulário inline ──
  const [formOpen, setFormOpen]           = useState(false)
  // Rascunho: ao trocar de aba com a designação em preenchimento, o formulário some mas os campos ficam guardados.
  const [rascunho, setRascunho]           = useState(false)
  const [fEmpresa, setFEmpresa]           = useState('')
  const [fData, setFData]                 = useState('')
  const [fSetores, setFSetores]           = useState<string[]>([])
  const [fDocumentos, setFDocumentos]     = useState<string[]>([])
  const [fSituacao, setFSituacao]         = useState('')
  const [fMotivo, setFMotivo]             = useState('')
  const [fResponsaveis, setFResponsaveis] = useState<string[]>([])
  const [saving, setSaving]               = useState(false)
  const [qtdSessao, setQtdSessao]         = useState(0)
  const empresaInputRef = useRef<HTMLInputElement>(null)

  // ── Filtros ──
  const [busca, setBusca]                         = useState('')
  const [filtroSetores, setFiltroSetores]         = useState<string[]>([])
  const [filtroSituacoes, setFiltroSituacoes]     = useState<string[]>([])
  const [filtroTratativas, setFiltroTratativas]   = useState<Tratativa[]>([])
  const [filtroResponsaveis, setFiltroResponsaveis] = useState<string[]>([])
  // ?d=<id>: abre a Visão geral na lista certa (Ativas/Histórico), no primeiro responsável, com o grupo
  // (dia + empresa) aberto, rola até o card e o destaca por alguns segundos. Roda de novo se o link mudar
  // com o módulo já aberto (abas ficam em cache).
  const [destaqueDesig, setDestaqueDesig] = useState<string | null>(null)
  const linkDesigFeito = useRef<string | null>(null)
  useEffect(() => {
    if (!linkDesig) { linkDesigFeito.current = null; return }
    if (loading || linkDesigFeito.current === linkDesig) return
    const d = designacoes.find(x => x.id === linkDesig)
    if (!d) return
    linkDesigFeito.current = linkDesig
    const grupoKey = d.data_verificacao + '|' + d.empresa.trim().toLowerCase()
    const t = window.setTimeout(() => {
      setTab('geral')
      setGeralSub(finalizada(d.tratativa) ? 'historico' : 'ativas')
      setBusca(''); setFiltroSetores([]); setFiltroSituacoes([]); setFiltroTratativas([]); setFiltroResponsaveis([])
      setGeralColaborador(d.responsaveis[0] ?? null)
      setGeralAberto(grupoKey)
      setDestaqueDesig(d.id)
      window.setTimeout(() => document.querySelector(`[data-desig="${CSS.escape(d.id)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 150)
      window.setTimeout(() => setDestaqueDesig(null), 6000)
      // limpa o ?d= para o mesmo link funcionar de novo
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }, 0)
    return () => window.clearTimeout(t)
  }, [linkDesig, loading, designacoes])

  // ── Config ──
  const [novoSetorNome, setNovoSetorNome]     = useState('')
  const [novaSitNome, setNovaSitNome]         = useState('')
  const [corSelecionada, setCorSelecionada]   = useState(CORES_SITUACAO[0])
  const [cfgSetorAtual, setCfgSetorAtual]     = useState('')
  const [novoDocNome, setNovoDocNome]         = useState('')
  const [modalPastasAberto, setModalPastasAberto] = useState(false)
  const [novaPastaNome, setNovaPastaNome]     = useState('')
  const [editPastaId, setEditPastaId]         = useState('')
  const [editPastaNome, setEditPastaNome]     = useState('')
  const [dragDocId, setDragDocId]             = useState<string | null>(null)
  const [dragSobrePasta, setDragSobrePasta]   = useState<string | null>(null)
  const [novoDocPorPasta, setNovoDocPorPasta] = useState<Record<string, string>>({})
  const [novoDocInline, setNovoDocInline]     = useState<Record<string, string>>({})
  const [novoDocInlinePasta, setNovoDocInlinePasta] = useState<Record<string, string>>({})
  const [destaqueDocId, setDestaqueDocId]     = useState<string | null>(null)
  // Atalho: empresa digitada/colada no formulário que não está cadastrada
  const [cadRapido, setCadRapido] = useState<{ nome: string; contratante: string; email: string } | null>(null)
  const [cadRapidoSaving, setCadRapidoSaving] = useState(false)
  const [novaEmpresaNome, setNovaEmpresaNome] = useState('')
  const [novaEmpresaContratante, setNovaEmpresaContratante] = useState('')
  const [novaEmpresaEmail, setNovaEmpresaEmail] = useState('')
  const [empresaBusca, setEmpresaBusca]       = useState('')
  const [editEmpresaId, setEditEmpresaId]     = useState('')
  const [editNome, setEditNome]               = useState('')
  const [editContratante, setEditContratante] = useState('')
  const [editEmail, setEditEmail]             = useState('')

  // ── Estrutura do e-mail ──
  const [emailConfig, setEmailConfig] = useState<EmailConfig>(CONFIG_PADRAO)
  const [cfgAssunto, setCfgAssunto]       = useState('')
  const [cfgSaudacao, setCfgSaudacao]     = useState('')
  const [cfgFechamento, setCfgFechamento] = useState('')
  const [cfgHistoricoDias, setCfgHistoricoDias] = useState(2)
  const [savingConfig, setSavingConfig]   = useState(false)

  const [toast, setToast] = useState<{ msg: string; show: boolean }>({ msg: '', show: false })
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function showToast(msg: string) {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast({ msg, show: true })
    toastTimer.current = setTimeout(() => setToast(t => ({ ...t, show: false })), 2800)
  }

  /** Copia com formatação (text/html) e fallback em texto puro (text/plain) — preserva
   *  negrito/sublinhado ao colar no cliente de e-mail. */
  async function copiarEmailHtml(html: string) {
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
    showToast('E-mail copiado.')
  }

  function aplicarGravacao(updated: Designacao) {
    versaoDados++
    setDesignacoes(prev => prev.map(d => d.id === updated.id ? updated : d))
  }

  // ── Realtime: designações atualizam na hora (INSERT/UPDATE/DELETE de qualquer usuário) ──
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const recarregar = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const versao = versaoDados
        fetch('/api/designacao-reprovados', { cache: 'no-store' })
          .then(r => r.ok ? r.json() : null)
          .then(d => {
            if (versao !== versaoDados) recarregar()
            else if (Array.isArray(d)) setDesignacoes(d)
          })
          .catch(() => {})
      }, 150)
    }
    const supabase = createClient()
    const ch = supabase
      .channel(`desig-modulo-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'designacoes' }, recarregar)
      .subscribe()
    const onVis = () => { if (document.visibilityState === 'visible') recarregar() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVis)
      void supabase.removeChannel(ch)
    }
  }, [])

  // ── Load ──
  useEffect(() => {
    Promise.all([
      fetch('/api/designacao-reprovados').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/setores').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/documentos').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/situacoes').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/empresas').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/pertinencia').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/usuarios').then(r => r.ok ? r.json() : []),
      fetch('/api/designacao-reprovados/config').then(r => r.ok ? r.json() : CONFIG_PADRAO),
      fetch('/api/designacao-reprovados/pastas-documento').then(r => r.ok ? r.json() : []),
    ]).then(([des, set, doc, sit, emp, pert, usr, cfg, pastas]) => {
      setDesignacoes(des); setSetores(set); setDocumentos(doc); setSituacoes(sit)
      setEmpresas(emp); setPertinencia(pert); setUsuarios(usr); setPastasDoc(pastas)
      setEmailConfig(cfg); setCfgAssunto(cfg.assunto_template); setCfgSaudacao(cfg.saudacao_template); setCfgFechamento(cfg.fechamento_template)
      setCfgHistoricoDias(cfg.historico_dias ?? 2)
    }).finally(() => setLoading(false))
  }, [])

  // Setor selecionado no painel "Documentos por setor": cai no primeiro setor
  // cadastrado quando nada (ou um setor já removido) está selecionado ainda.
  const cfgSetorEfetivo = (cfgSetorAtual && setores.some(s => s.id === cfgSetorAtual))
    ? cfgSetorAtual
    : (setores[0]?.id ?? '')

  // ── Lookups ──
  const getSetorNome  = (id: string) => setores.find(s => s.id === id)?.nome ?? '—'
  const getDocNome    = (id: string) => documentos.find(d => d.id === id)?.nome ?? '—'
  const getSituacao   = (id: string | null) => situacoes.find(s => s.id === id) ?? { id: '', nome: '—', cor: '#64748B', ativo: true, created_at: '' }
  const getUsuarioNome = (id: string | null) => (id && usuarios.find(u => u.id === id)?.nome?.trim()) || (id ? 'Usuário' : 'Usuário excluído')

  /** E-mail cadastrado da empresa — comparação tolerante a espaço/maiúscula, igual ao
   *  match usado no hint do formulário. Editável a qualquer momento em Configurações → Empresas. */
  function getEmpresaEmail(nomeEmpresa: string): string {
    const alvo = nomeEmpresa.trim().toLowerCase()
    return empresas.find(e => e.nome.trim().toLowerCase() === alvo)?.email ?? ''
  }

  /** .eml e "Abrir no Outlook" saem pelo módulo compartilhado (app/lib/email-envio.ts): já vão
   *  com o Cc do cadastro e a assinatura do usuário logado. Sem e-mail da empresa cadastrado, Para fica em branco. */
  async function baixarEml(assunto: string, corpoHtml: string, destinoEmail: string, empresaNome: string) {
    await emlBaixar({ to: destinoEmail, cc: EMAIL_CC, assunto, corpoHtml, nomeArquivo: 'GT3 - ' + (empresaNome || 'empresa') })
    showToast(destinoEmail ? 'Arquivo .eml gerado, já endereçado.' : 'Arquivo .eml gerado — e-mail da empresa não cadastrado, To: em branco.')
  }

  async function abrirNoEmail(assunto: string, corpoHtml: string, destinoEmail: string) {
    if (!destinoEmail) showToast('E-mail da empresa não cadastrado — Para em branco.')
    await abrirNoOutlook({ to: destinoEmail, cc: EMAIL_CC, assunto, corpoHtml })
  }

  /** Após gerar o .eml / abrir no Outlook: registra "Empresa contatada sobre a reprovação"
   *  com data/hora e usuário (gravado no servidor, aparece abaixo do e-mail no card). */
  async function registrarContatoEmail(id: string) {
    const res = await fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'contato_email' }),
    })
    if (res.ok) {
      const updated: Designacao = await res.json()
      aplicarGravacao(updated)
    }
  }

  function sitTag(id: string | null) {
    const s = getSituacao(id)
    return <span style={{ display: 'inline-block', background: `${s.cor}1A`, color: s.cor, borderRadius: 999, padding: '3px 10px', fontSize: 11, fontWeight: 600 }}>{s.nome}</span>
  }

  /** Filtros da Visão geral (setor/status/tratativa/responsável + busca livre) — usados
   *  só ali, nunca afetam a Minha Caixa (que é pessoal, sem esses filtros). */
  function passaFiltrosGeral(d: Designacao): boolean {
    if (filtroSetores.length && !d.setores.some(s => filtroSetores.includes(s))) return false
    if (filtroSituacoes.length && !(d.situacao_id && filtroSituacoes.includes(d.situacao_id))) return false
    if (filtroTratativas.length && !filtroTratativas.includes(d.tratativa)) return false
    if (filtroResponsaveis.length && !d.responsaveis.some(u => filtroResponsaveis.includes(u))) return false
    const b = busca.trim().toLowerCase()
    if (b) {
      const alvo = (
        d.empresa + ' ' + d.motivo + ' ' +
        d.documentos.map(getDocNome).join(' ') + ' ' +
        d.responsaveis.map(getUsuarioNome).join(' ')
      ).toLowerCase()
      if (!alvo.includes(b)) return false
    }
    return true
  }

  // ── Minha caixa ──
  const minhaCaixa = useMemo(() => designacoes.filter(d => d.responsaveis.includes(userId)), [designacoes, userId])
  const minhaCaixaPendentes = minhaCaixa.filter(d => d.tratativa === 'aguardando').length

  // Recorte Ativas/Histórico ANTES de agrupar — reaproveitado também nas estatísticas por
  // colaborador da Visão geral. Ativas = só o que ainda não foi finalizado; assim que vira
  // Resolvido ou Doc(s) excluído, sai na hora e vai pro Histórico.
  const designacoesAtivas = useMemo(
    () => designacoes.filter(d => !finalizada(d.tratativa)),
    [designacoes],
  )
  const designacoesHistorico = useMemo(
    () => designacoes.filter(d => finalizada(d.tratativa)),
    [designacoes],
  )

  const minhaAtivas    = useMemo(() => agruparPorDiaEmpresa(designacoesAtivas.filter(d => d.responsaveis.includes(userId))), [designacoesAtivas, userId])
  const minhaHistorico = useMemo(() => agruparPorDiaEmpresa(designacoesHistorico.filter(d => d.responsaveis.includes(userId))), [designacoesHistorico, userId])
  const designadasAtivas    = useMemo(() => agruparPorDiaEmpresa(designacoesAtivas.filter(d => d.criado_por === userId)), [designacoesAtivas, userId])
  const designadasHistorico = useMemo(() => agruparPorDiaEmpresa(designacoesHistorico.filter(d => d.criado_por === userId)), [designacoesHistorico, userId])
  const caixaAtivas    = caixaOrigem === 'recebidas' ? minhaAtivas : designadasAtivas
  const caixaHistorico = caixaOrigem === 'recebidas' ? minhaHistorico : designadasHistorico
  const minhaAtual = caixaSub === 'ativas' ? caixaAtivas : caixaHistorico

  // Visão geral: mesmo recorte por prazo, mas passando pelos filtros (setor/status/
  // tratativa/responsável/busca) antes de agrupar — só essa aba é filtrável, não a Minha Caixa.
  const designacoesAtivasFiltradas = useMemo(
    () => designacoesAtivas.filter(passaFiltrosGeral),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designacoesAtivas, filtroSetores, filtroSituacoes, filtroTratativas, filtroResponsaveis, busca, documentos, usuarios],
  )
  const designacoesHistoricoFiltradas = useMemo(
    () => designacoesHistorico.filter(passaFiltrosGeral),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [designacoesHistorico, filtroSetores, filtroSituacoes, filtroTratativas, filtroResponsaveis, busca, documentos, usuarios],
  )
  const todasAtivas    = useMemo(() => agruparPorDiaEmpresa(designacoesAtivasFiltradas), [designacoesAtivasFiltradas])
  const todasHistorico = useMemo(() => agruparPorDiaEmpresa(designacoesHistoricoFiltradas), [designacoesHistoricoFiltradas])
  const geralAtual = geralSub === 'ativas' ? todasAtivas : todasHistorico
  const itensGeralAtual = geralSub === 'ativas' ? designacoesAtivasFiltradas : designacoesHistoricoFiltradas

  const filtrosGeralAtivosCount = filtroSetores.length + filtroSituacoes.length + filtroTratativas.length + filtroResponsaveis.length + (busca.trim() ? 1 : 0)

  // KPIs da Visão geral — refletem o mesmo recorte (Ativas/Histórico + filtros) do resto da aba.
  const kpis = useMemo(() => ({
    aguardando: itensGeralAtual.filter(d => d.tratativa === 'aguardando').length,
    // Ciência já move o item para "em andamento"; eventual legado 'ciente' conta como andamento.
    andamento:  itensGeralAtual.filter(d => d.tratativa === 'andamento' || d.tratativa === 'ciente').length,
    resolvido:  itensGeralAtual.filter(d => d.tratativa === 'resolvido').length,
    excluido:   itensGeralAtual.filter(d => d.tratativa === 'excluido').length,
    sem_definicao: itensGeralAtual.filter(d => d.tratativa === 'sem_definicao').length,
    total: itensGeralAtual.length,
  }), [itensGeralAtual])

  // Acordeão: nunca abre sozinho (só no clique) — e se o grupo que estava aberto sumir da
  // lista atual (ex.: mudou de sub-view, ou foi resolvido/saiu do prazo), o valor "efetivo"
  // cai pra null sozinho em vez de deixar um painel vazio pendurado (calculado no render,
  // não via efeito corretivo, pra não disparar um re-render extra a cada troca de lista).
  const caixaAbertoEfetivo = (caixaAberto && minhaAtual.some(g => g.key === caixaAberto)) ? caixaAberto : null

  /** Contagem por tratativa + retorno dentro de um grupo — resumo no cabeçalho do
   *  acordeão pra bater o olho e saber o que está pendente sem abrir. */
  function resumoGrupo(itens: Designacao[]) {
    return {
      aguardando: itens.filter(d => d.tratativa === 'aguardando').length,
      andamento: itens.filter(d => d.tratativa === 'andamento').length,
      resolvido: itens.filter(d => d.tratativa === 'resolvido').length,
      excluido: itens.filter(d => d.tratativa === 'excluido').length,
      sem_definicao: itens.filter(d => d.tratativa === 'sem_definicao').length,
      retornou: itens.filter(d => d.retorno_recebido).length,
    }
  }

  // ── Visão geral: BI por colaborador (grade de cards; clicar no nome abre o detalhe) ──
  const statsColaboradores = useMemo(() => {
    const map = new Map<string, { userId: string; total: number; aguardando: number; ciente: number; andamento: number; resolvido: number; excluido: number; sem_definicao: number; retornou: number }>()
    for (const d of itensGeralAtual) {
      for (const uid of d.responsaveis) {
        let s = map.get(uid)
        if (!s) { s = { userId: uid, total: 0, aguardando: 0, ciente: 0, andamento: 0, resolvido: 0, excluido: 0, sem_definicao: 0, retornou: 0 }; map.set(uid, s) }
        s.total++
        s[d.tratativa]++
        if (d.retorno_recebido) s.retornou++
      }
    }
    return [...map.values()].sort((a, b) => getUsuarioNome(a.userId).localeCompare(getUsuarioNome(b.userId), 'pt-BR'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itensGeralAtual, usuarios])

  const geralGruposColaborador = useMemo(
    () => geralColaborador ? agruparPorDiaEmpresa(itensGeralAtual.filter(d => d.responsaveis.includes(geralColaborador))) : [],
    [itensGeralAtual, geralColaborador],
  )
  // Mesma lógica do caixaAbertoEfetivo, mas considerando qual das duas listas da Visão
  // geral está visível no momento (grade por colaborador ou o drill-down de um só).
  const geralListaVisivel = geralColaborador ? geralGruposColaborador : geralAtual
  const geralAbertoEfetivo = (geralAberto && geralListaVisivel.some(g => g.key === geralAberto)) ? geralAberto : null

  // ── Duplicidade (form) ──
  const duplicidade = useMemo(() => {
    const nome = fEmpresa.trim().toLowerCase()
    const dia = fData || hoje()
    if (nome.length < 2) return null
    const jaHoje = designacoes.filter(d => d.empresa.trim().toLowerCase() === nome && d.data_verificacao === dia)
    if (!jaHoje.length) return null
    const mesmoDoc   = jaHoje.filter(d => fDocumentos.some(x => d.documentos.includes(x)))
    const mesmoSetor = jaHoje.filter(d => fSetores.some(s => d.setores.includes(s)))
    let texto = `${fEmpresa.trim()} já tem ${jaHoje.length} designação(ões) em ${fmtData(dia)}`
    if (!fSetores.length) texto += ' — confira abaixo antes de lançar'
    else if (mesmoDoc.length) texto += ' — atenção: documento repetido'
    else if (mesmoSetor.length) texto += ' — mesmo setor, documento diferente'
    else texto += ' — setores diferentes, sem conflito'
    return { texto, itens: jaHoje }
  }, [fEmpresa, fData, fSetores, fDocumentos, designacoes])

  // ── Form: helpers ──
  function limparCamposItem() {
    setFSetores([]); setFDocumentos([])
    setFSituacao(situacoes.find(s => s.ativo)?.id ?? '')
    setFResponsaveis([]); setFMotivo('')
  }

  function abrirForm() {
    setQtdSessao(0)
    setRascunho(false)
    setFEmpresa(''); setFData(hoje())
    limparCamposItem()
    setFormOpen(true)
    setTimeout(() => empresaInputRef.current?.focus(), 120)
  }
  function fecharForm() { setFormOpen(false); setRascunho(false) }
  function retomarDesignacao() { setRascunho(false); setFormOpen(true) }

  // Trocar de aba com o formulário aberto: a aba muda na hora e o que foi digitado vira rascunho.
  useEffect(() => {
    if (!formOpen) return
    const temConteudo = fEmpresa.trim() || fSetores.length || fDocumentos.length || fResponsaveis.length || fMotivo.trim()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reação a troca de aba (pode vir de vários pontos)
    setFormOpen(false)
    if (temConteudo) setRascunho(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab])

  /** Botão "＋ Nova designação" do cabeçalho — disponível em qualquer aba. O formulário
   *  aparece por cima do conteúdo da aba atual, não precisa trocar de aba pra abrir. */
  function abrirNovaDesignacao() {
    if (formOpen) return
    if (rascunho && !confirm('Há uma designação em rascunho. Iniciar uma nova descarta o rascunho. Continuar?')) return
    abrirForm()
  }

  function toggleFormSetor(id: string) {
    const on = fSetores.includes(id)
    const next = on ? fSetores.filter(x => x !== id) : [...fSetores, id]
    setFSetores(next)
    if (on) {
      setFDocumentos(prev => prev.filter(docId => next.includes(documentos.find(x => x.id === docId)?.setor_id ?? '')))
      setFResponsaveis(prev => prev.filter(uId => next.some(sId => pertinencia.some(p => p.setor_id === sId && p.usuario_id === uId))))
    }
  }
  function toggleFormDocumento(id: string) {
    setFDocumentos(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }
  function toggleFormResponsavel(id: string) {
    setFResponsaveis(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  const empresaMatch = empresas.find(e => e.nome.trim().toLowerCase() === fEmpresa.trim().toLowerCase())
  const hintEmpresa = empresaMatch
    ? `✓ Contratante: ${empresaMatch.contratante || '—'} · E-mail: ${empresaMatch.email || '— não cadastrado'}`
    : (fEmpresa.trim() ? '⚠ Não cadastrada — será salva como texto livre, sem e-mail para o .eml.' : '')

  const formValido = fEmpresa.trim().length > 1 && fSetores.length > 0 && fDocumentos.length > 0 && fResponsaveis.length > 0 && !!fSituacao

  async function salvarDesignacao(continuar: boolean) {
    if (!formValido) { showToast('Complete os campos obrigatórios.'); return }
    setSaving(true)
    const res = await fetch('/api/designacao-reprovados', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        empresa: fEmpresa.trim(),
        data_verificacao: fData || hoje(),
        setores: fSetores,
        documentos: fDocumentos,
        situacao_id: fSituacao,
        responsaveis: fResponsaveis,
        motivo: fMotivo.trim(),
      }),
    })
    setSaving(false)
    if (res.ok) {
      const created: Designacao = await res.json()
      setDesignacoes(prev => [created, ...prev])
      if (continuar) {
        setQtdSessao(n => n + 1)
        limparCamposItem()
        showToast(`Salvo. ${created.responsaveis.length} notificado(s) — pode incluir o próximo.`)
        setTimeout(() => { empresaInputRef.current?.focus(); empresaInputRef.current?.select() }, 60)
      } else {
        fecharForm()
        showToast(`Designação criada e ${created.responsaveis.length} usuário(s) notificado(s).`)
      }
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao salvar designação.')
    }
  }

  async function excluirDesignacao(id: string) {
    if (!confirm('Excluir esta designação?')) return
    const res = await fetch(`/api/designacao-reprovados/${id}`, { method: 'DELETE' })
    if (res.ok) { setDesignacoes(prev => prev.filter(d => d.id !== id)); showToast('Designação excluída.') }
    else showToast('Erro ao excluir.')
  }

  function limparFiltros() {
    setBusca(''); setFiltroSetores([]); setFiltroSituacoes([]); setFiltroTratativas([]); setFiltroResponsaveis([])
  }

  // ── Minha caixa: ações ──
  const [enviandoCiencia, setEnviandoCiencia] = useState<string[]>([])
  async function darCiencia(id: string) {
    if (enviandoCiencia.includes(id)) return
    setEnviandoCiencia(prev => [...prev, id])
    const enviar = () => fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ciencia' }),
    })
    try {
      let res = await enviar().catch(() => null)
      if (!res || res.status >= 500) res = await enviar()
      if (res.ok) {
        aplicarGravacao(await res.json() as Designacao)
        showToast('Ciente e e-mail enviado — o item passa para em andamento.')
      } else {
        const e = await res.json().catch(() => ({}))
        showToast((e as { error?: string }).error ?? 'Erro ao registrar ciência.')
      }
    } catch {
      showToast('Sem conexão: a ciência não foi registrada. Tente de novo.')
    } finally {
      setEnviandoCiencia(prev => prev.filter(x => x !== id))
    }
  }
  /** Bolinha "ligação feita": guarda data/hora e quem marcou. Alterna. */
  async function marcarLigacao(id: string, ligar: boolean) {
    const res = await fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ligacao', ligacao: ligar }),
    })
    if (res.ok) {
      const updated: Designacao = await res.json()
      aplicarGravacao(updated)
      showToast(ligar ? 'Ligação ou WhatsApp registrado.' : 'Ligação ou WhatsApp desmarcado.')
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao atualizar.')
    }
  }
  async function mudarTratativa(id: string, novo: 'andamento' | TratativaFinal, obs?: string) {
    const res = await fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'tratativa', tratativa: novo, obs }),
    })
    if (res.ok) {
      const updated: Designacao = await res.json()
      aplicarGravacao(updated)
      setFinalForm(null)
      showToast('Atualizado para ' + TRAT_LABEL[novo] + '.')
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao atualizar.')
    }
  }
  /** Adiciona/edita a observação de um item já finalizado (vazio remove). */
  async function salvarObsFinalizacao(id: string, obs: string) {
    const res = await fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'finalizacao_obs', obs }),
    })
    if (res.ok) {
      const updated: Designacao = await res.json()
      aplicarGravacao(updated)
      setFinalForm(null)
      showToast(obs.trim() ? 'Observação salva.' : 'Observação removida.')
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao atualizar.')
    }
  }
  /** Marcador independente da tratativa — a empresa respondeu. Ao marcar, informa como
   *  (ligação ou WhatsApp / e-mail / outro) + texto livre; ligação já marca "ligação feita". */
  async function marcarRetorno(id: string, ligar: boolean, tipo?: RetornoTipo, obs?: string) {
    const res = await fetch(`/api/designacao-reprovados/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retorno', retorno: ligar, tipo, obs }),
    })
    if (res.ok) {
      const updated: Designacao = await res.json()
      aplicarGravacao(updated)
      setRetornoForm(null)
      showToast(ligar ? 'Marcado: empresa retornou.' : 'Retorno desmarcado.')
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao atualizar.')
    }
  }

  // ── Config: setores ──
  async function addSetor() {
    if (!novoSetorNome.trim()) { showToast('Informe o nome do setor.'); return }
    const res = await fetch('/api/designacao-reprovados/setores', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: novoSetorNome }),
    })
    if (res.ok) { const created = await res.json(); setSetores(prev => [...prev, created]); setNovoSetorNome(''); showToast('Setor adicionado.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao adicionar setor.') }
  }
  async function toggleSetorAtivo(s: Setor) {
    const res = await fetch(`/api/designacao-reprovados/setores/${s.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ativo: !s.ativo }),
    })
    if (res.ok) { const updated = await res.json(); setSetores(prev => prev.map(x => x.id === s.id ? updated : x)) }
    else showToast('Erro ao atualizar setor.')
  }
  async function removerSetor(id: string) {
    if (!confirm('Remover o setor? Os documentos e a matriz de pertinência dele também serão removidos.')) return
    const res = await fetch(`/api/designacao-reprovados/setores/${id}`, { method: 'DELETE' })
    if (res.ok) {
      setSetores(prev => prev.filter(s => s.id !== id))
      setDocumentos(prev => prev.filter(d => d.setor_id !== id))
      setPertinencia(prev => prev.filter(p => p.setor_id !== id))
      showToast('Setor removido.')
    } else showToast('Erro ao remover setor.')
  }

  // ── Config: situações ──
  async function addSituacao() {
    if (!novaSitNome.trim()) { showToast('Informe o status.'); return }
    const res = await fetch('/api/designacao-reprovados/situacoes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: novaSitNome, cor: corSelecionada }),
    })
    if (res.ok) { const created = await res.json(); setSituacoes(prev => [...prev, created]); setNovaSitNome(''); showToast('Status adicionado — já disponível na designação.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao adicionar status.') }
  }
  async function toggleSitAtiva(s: Situacao) {
    const res = await fetch(`/api/designacao-reprovados/situacoes/${s.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ativo: !s.ativo }),
    })
    if (res.ok) { const updated = await res.json(); setSituacoes(prev => prev.map(x => x.id === s.id ? updated : x)) }
    else showToast('Erro ao atualizar status.')
  }
  async function removerSituacao(id: string) {
    if (!confirm('Excluir este status?')) return
    const res = await fetch(`/api/designacao-reprovados/situacoes/${id}`, { method: 'DELETE' })
    if (res.ok) { setSituacoes(prev => prev.filter(s => s.id !== id)); showToast('Status excluído.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Status em uso — desative em vez de excluir.') }
  }

  // ── Config: documentos por setor ──
  async function addDocumento() {
    if (!novoDocNome.trim()) { showToast('Informe o documento.'); return }
    if (!cfgSetorEfetivo) { showToast('Selecione um setor.'); return }
    const res = await fetch('/api/designacao-reprovados/documentos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setor_id: cfgSetorEfetivo, nome: novoDocNome }),
    })
    if (res.ok) { const created = await res.json(); setDocumentos(prev => [...prev, created]); setNovoDocNome(''); showToast('Documento adicionado a ' + getSetorNome(cfgSetorEfetivo) + '.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao adicionar documento.') }
  }
  /** Cadastra um documento novo direto do formulário de Nova designação (sem passar por
   *  Configurações) e já marca ele como flegado, pra seguir o preenchimento sem interrupção.
   *  Se uma pasta foi indicada, o documento já nasce nela e o mapa de pastas abre com ele
   *  destacado — senão, entra direto em "Sem pasta". */
  async function addDocumentoInlineForm(setorId: string) {
    const nome = (novoDocInline[setorId] || '').trim()
    if (!nome) { showToast('Informe o documento.'); return }
    const pastaId = novoDocInlinePasta[setorId] || null
    const res = await fetch('/api/designacao-reprovados/documentos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setor_id: setorId, nome, pasta_id: pastaId }),
    })
    if (res.ok) {
      const created = await res.json()
      setDocumentos(prev => [...prev, created])
      setNovoDocInline(prev => ({ ...prev, [setorId]: '' }))
      setFDocumentos(prev => [...prev, created.id])
      showToast('Documento "' + nome + '" cadastrado e adicionado.')
      if (pastaId) {
        setTab('config')
        setCfgSetorAtual(setorId)
        setDestaqueDocId(created.id)
        setModalPastasAberto(true)
      }
    } else {
      const e = await res.json().catch(() => ({}))
      showToast((e as { error?: string }).error ?? 'Erro ao adicionar documento.')
    }
  }
  async function toggleDocAtivo(d: Documento) {
    const res = await fetch(`/api/designacao-reprovados/documentos/${d.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ativo: !d.ativo }),
    })
    if (res.ok) { const updated = await res.json(); setDocumentos(prev => prev.map(x => x.id === d.id ? updated : x)) }
    else showToast('Erro ao atualizar documento.')
  }
  async function removerDocumento(id: string) {
    if (!confirm('Remover este documento?')) return
    const res = await fetch(`/api/designacao-reprovados/documentos/${id}`, { method: 'DELETE' })
    if (res.ok) { setDocumentos(prev => prev.filter(d => d.id !== id)); showToast('Documento removido.') }
    else showToast('Erro ao remover documento.')
  }

  // ── Config: pastas de documento (subdivisão dentro do setor) ──
  async function addPasta() {
    if (!novaPastaNome.trim()) { showToast('Informe o nome da pasta.'); return }
    if (!cfgSetorEfetivo) { showToast('Selecione um setor.'); return }
    const res = await fetch('/api/designacao-reprovados/pastas-documento', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setor_id: cfgSetorEfetivo, nome: novaPastaNome }),
    })
    if (res.ok) { const created = await res.json(); setPastasDoc(prev => [...prev, created]); setNovaPastaNome(''); showToast('Pasta criada.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao criar pasta.') }
  }
  async function renomearPasta(id: string, nome: string) {
    if (!nome.trim()) return
    const res = await fetch(`/api/designacao-reprovados/pastas-documento/${id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome }),
    })
    if (res.ok) { const updated = await res.json(); setPastasDoc(prev => prev.map(p => p.id === id ? updated : p)) }
    else showToast('Erro ao renomear pasta.')
  }
  async function removerPasta(id: string) {
    if (!confirm('Remover esta pasta? Os documentos dentro dela não são excluídos — ficam sem pasta.')) return
    const res = await fetch(`/api/designacao-reprovados/pastas-documento/${id}`, { method: 'DELETE' })
    if (res.ok) {
      setPastasDoc(prev => prev.filter(p => p.id !== id))
      setDocumentos(prev => prev.map(d => d.pasta_id === id ? { ...d, pasta_id: null } : d))
      showToast('Pasta removida.')
    } else showToast('Erro ao remover pasta.')
  }
  async function moverDocParaPasta(docId: string, pastaId: string | null) {
    const res = await fetch(`/api/designacao-reprovados/documentos/${docId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pasta_id: pastaId }),
    })
    if (res.ok) { const updated = await res.json(); setDocumentos(prev => prev.map(d => d.id === docId ? updated : d)) }
    else showToast('Erro ao mover documento.')
  }
  async function addDocumentoEmPasta(pastaId: string | null) {
    const key = pastaId ?? 'sem-pasta'
    const nome = (novoDocPorPasta[key] || '').trim()
    if (!nome) { showToast('Informe o documento.'); return }
    if (!cfgSetorEfetivo) { showToast('Selecione um setor.'); return }
    const res = await fetch('/api/designacao-reprovados/documentos', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setor_id: cfgSetorEfetivo, nome, pasta_id: pastaId }),
    })
    if (res.ok) {
      const created = await res.json()
      setDocumentos(prev => [...prev, created])
      setNovoDocPorPasta(prev => ({ ...prev, [key]: '' }))
      showToast('Documento adicionado.')
    } else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao adicionar documento.') }
  }

  // ── Config: matriz de pertinência ──
  async function togglePertinencia(setorId: string, usuarioId: string) {
    const res = await fetch('/api/designacao-reprovados/pertinencia', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ setor_id: setorId, usuario_id: usuarioId }),
    })
    if (res.ok) {
      const { on } = await res.json()
      setPertinencia(prev => on
        ? [...prev, { setor_id: setorId, usuario_id: usuarioId }]
        : prev.filter(p => !(p.setor_id === setorId && p.usuario_id === usuarioId)))
    } else showToast('Erro ao atualizar pertinência.')
  }

  // ── Atalho: cadastrar empresa direto do formulário ──
  function verificarEmpresaNaoCadastrada() {
    const nome = fEmpresa.trim()
    if (nome.length < 2 || cadRapido) return
    if (empresas.some(e => e.nome.trim().toLowerCase() === nome.toLowerCase())) return
    setCadRapido({ nome, contratante: '', email: '' })
  }
  async function salvarCadRapido() {
    if (!cadRapido || !cadRapido.nome.trim()) { showToast('Informe a empresa.'); return }
    const erroEmail = validarEmailsEmpresa(cadRapido.email)
    if (erroEmail) { showToast(erroEmail); return }
    setCadRapidoSaving(true)
    const res = await fetch('/api/designacao-reprovados/empresas', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cadRapido),
    })
    setCadRapidoSaving(false)
    if (res.ok) {
      const created: Empresa = await res.json()
      setEmpresas(prev => [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))
      setFEmpresa(created.nome)
      setCadRapido(null)
      showToast('Empresa cadastrada.')
    } else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao cadastrar empresa.') }
  }

  // ── Config: empresas ──
  async function addEmpresa() {
    if (!novaEmpresaNome.trim()) { showToast('Informe a empresa.'); return }
    const erroEmail = validarEmailsEmpresa(novaEmpresaEmail)
    if (erroEmail) { showToast(erroEmail); return }
    const res = await fetch('/api/designacao-reprovados/empresas', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: novaEmpresaNome, contratante: novaEmpresaContratante, email: novaEmpresaEmail }),
    })
    if (res.ok) {
      const created = await res.json()
      setEmpresas(prev => [...prev, created].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))
      setNovaEmpresaNome(''); setNovaEmpresaContratante(''); setNovaEmpresaEmail('')
      showToast('Empresa adicionada.')
    } else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao adicionar empresa.') }
  }
  async function removerEmpresa(id: string) {
    if (!confirm('Remover esta empresa?')) return
    const res = await fetch(`/api/designacao-reprovados/empresas/${id}`, { method: 'DELETE' })
    if (res.ok) { setEmpresas(prev => prev.filter(e => e.id !== id)); showToast('Empresa removida.') }
    else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao remover empresa.') }
  }
  function iniciarEdicaoEmpresa(e: Empresa) {
    setEditEmpresaId(e.id); setEditNome(e.nome); setEditContratante(e.contratante); setEditEmail(e.email)
  }
  function cancelarEdicaoEmpresa() { setEditEmpresaId('') }
  async function salvarEdicaoEmpresa() {
    if (!editNome.trim()) { showToast('Informe a empresa.'); return }
    const erroEmail = validarEmailsEmpresa(editEmail)
    if (erroEmail) { showToast(erroEmail); return }
    const res = await fetch(`/api/designacao-reprovados/empresas/${editEmpresaId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: editNome, contratante: editContratante, email: editEmail }),
    })
    if (res.ok) {
      const updated = await res.json()
      setEmpresas(prev => prev.map(e => e.id === updated.id ? updated : e).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')))
      setEditEmpresaId('')
      showToast('Empresa atualizada.')
    } else { const e = await res.json().catch(() => ({})); showToast((e as { error?: string }).error ?? 'Erro ao salvar empresa.') }
  }

  // ── Config: estrutura do e-mail ──
  async function salvarEmailConfig() {
    setSavingConfig(true)
    const res = await fetch('/api/designacao-reprovados/config', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assunto_template: cfgAssunto, saudacao_template: cfgSaudacao, fechamento_template: cfgFechamento,
        historico_dias: cfgHistoricoDias,
      }),
    })
    setSavingConfig(false)
    if (res.ok) { const updated = await res.json(); setEmailConfig(updated); showToast('Estrutura do e-mail salva.') }
    else showToast('Erro ao salvar estrutura do e-mail.')
  }

  const empresasFiltradas = useMemo(() => {
    const b = empresaBusca.trim().toLowerCase()
    if (!b) return empresas
    return empresas.filter(e => (e.nome + ' ' + e.contratante + ' ' + e.email).toLowerCase().includes(b))
  }, [empresas, empresaBusca])

  // Nomes de documento repetidos dentro do setor atual (entre pastas ou sem pasta) —
  // avisa no modal "Alterar conteúdo das pastas" em vez de deixar passar batido.
  const duplicatasNomesSetor = useMemo(() => {
    const contagem = new Map<string, number>()
    for (const d of documentos) {
      if (d.setor_id !== cfgSetorEfetivo) continue
      const key = d.nome.trim().toLowerCase()
      contagem.set(key, (contagem.get(key) ?? 0) + 1)
    }
    return new Set([...contagem.entries()].filter(([, n]) => n > 1).map(([k]) => k))
  }, [documentos, cfgSetorEfetivo])

  const setoresAtivos = setores.filter(s => s.ativo)
  const situacoesAtivas = situacoes.filter(s => s.ativo)

  // ── Minha Caixa / Visão geral: card de item + bloco de grupo (acordeão) ──
  function renderCardDesignacao(d: Designacao, opts: { mostrarResponsaveis: boolean }) {
    const souResponsavel = d.responsaveis.includes(userId)
    // Quem designou acompanha o item e pode tratá-lo também (sem precisar dar ciência).
    const souCriador = d.criado_por === userId
    const podeTratar = souResponsavel || souCriador
    const jaCiente = d.ciencia_por.includes(userId)
    const liberaTratativa = jaCiente || souCriador
    const contatos = [...(d.contatos_email ?? [])].sort((a, b) => a.em.localeCompare(b.em))
    const email = buildDesignacaoEmail(d.empresa, d.setores, d.documentos, setores, documentos, emailConfig)
    const destinoEmail = getEmpresaEmail(d.empresa)
    // Itens ativos ganham cor de urgência conforme os dias desde a designação (azul → laranja → vermelho).
    const urg = finalizada(d.tratativa) ? null : urgenciaDesig(d.data_verificacao)
    return (
      <div key={d.id} data-desig={d.id} style={{
        background: urg ? urg.bg : SURF, border: `1px solid ${urg ? urg.border : BORDER}`, borderLeft: `4px solid ${urg ? urg.fg : TRAT_COLORS[d.tratativa]}`,
        borderRadius: RADIUS, padding: '16px 18px', marginBottom: 12, boxShadow: destaqueDesig === d.id ? `0 0 0 3px ${ACCENT}, ${SHADOW}` : SHADOW,
        scrollMarginTop: 16, transition: 'box-shadow .3s',
        opacity: finalizada(d.tratativa) ? .78 : 1,
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12, color: MUTED, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {d.setores.map(s => <span key={s} style={tagSetorStyle}>{getSetorNome(s)}</span>)}
            {sitTag(d.situacao_id)}
            <span>· por {getUsuarioNome(d.criado_por)}</span>
            {opts.mostrarResponsaveis && (
              <>
                <span>· para</span>
                {d.responsaveis.map(u => (
                  <span key={u} style={respChipStyle}><span style={avatarStyle}>{iniciais(getUsuarioNome(u))}</span>{getUsuarioNome(u)}</span>
                ))}
              </>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            {d.retorno_recebido && (
              <span style={{ fontSize: 11, fontWeight: 700, color: '#0A7A5E', background: '#EDFBF6', border: '1px solid #A9E6D2', borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' }}>
                🔁 Empresa retornou
              </span>
            )}
            {urg && <span style={{ fontSize: 11, fontWeight: 700, color: urg.fg, background: '#fff', border: `1px solid ${urg.border}`, borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' }}>⏱ {urg.label}</span>}
            {podeTratar ? (
              <button
                onClick={() => marcarLigacao(d.id, !d.ligacao_em)}
                title={d.ligacao_em ? `Ligação ou WhatsApp feito por ${getUsuarioNome(d.ligacao_por ?? '')} em ${fmtDataHoraLig(d.ligacao_em)} — clique para desmarcar` : 'Marcar que uma ligação ou WhatsApp foi feito'}
                style={bolinhaLigacaoStyle(!!d.ligacao_em)}
              ><ConteudoLigacao em={d.ligacao_em} /></button>
            ) : d.ligacao_em && (
              <span title={`Ligação ou WhatsApp feito por ${getUsuarioNome(d.ligacao_por ?? '')} em ${fmtDataHoraLig(d.ligacao_em)}`} style={{ ...bolinhaLigacaoStyle(true), cursor: 'default' }}><ConteudoLigacao em={d.ligacao_em} /></span>
            )}
            <TratativaBadge t={d.tratativa} />
            <button onClick={() => excluirDesignacao(d.id)} title="Excluir designação" style={btnDangerIcon}>🗑</button>
          </div>
        </div>
        <div style={{ fontSize: 13, lineHeight: 1.6, background: BG, border: `1px solid ${BORDER}`, borderRadius: 10, padding: '12px 14px', marginBottom: 12, whiteSpace: 'pre-wrap' }}>
          <b>{d.documentos.map(getDocNome).join(' · ')}</b>
          {d.motivo && (
            <div
              onClick={() => { navigator.clipboard.writeText(d.motivo || ''); showToast('Observação copiada.') }}
              title="Clique para copiar a observação"
              style={{ marginTop: 8, background: '#FFF8E1', border: '1px solid #F5D77A', borderLeft: '4px solid #E0A800', borderRadius: 8, padding: '9px 12px', color: '#5C4400', cursor: 'pointer' }}>
              <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 3, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>📝 Observação</span>
                <button
                  onClick={e => { e.stopPropagation(); navigator.clipboard.writeText(d.motivo || ''); showToast('Observação copiada.') }}
                  title="Copiar observação"
                  style={{ border: '1px solid #E0A800', background: '#fff', color: '#5C4400', borderRadius: 6, padding: '2px 9px', fontSize: 11, fontWeight: 700, cursor: 'pointer', textTransform: 'none', letterSpacing: 0 }}>
                  📋 Copiar
                </button>
              </div>
              {d.motivo}
            </div>
          )}
        </div>

        {/* E-mail pronto para encaminhar à empresa — só quem recebe a designação vê isso montado.
            Clique no assunto ou no corpo copia — não tem botão "Copiar" separado. */}
        {email.corpo && (
          <div style={{ border: `1px solid ${BORDER}`, borderRadius: 10, overflow: 'hidden', marginBottom: 12 }}>
            <div style={{ padding: '7px 14px', background: '#F6F9FC', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px', color: PRIMARY, borderBottom: `1px solid ${BORDER}`, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>✉️ E-mail pronto</span>
              <span style={{ marginLeft: 'auto', fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: destinoEmail ? '#16A34A' : '#B45309' }}>
                Para: {destinoEmail || 'não cadastrado'} · Cc: {EMAIL_CC}
              </span>
            </div>
            <div
              onClick={() => { navigator.clipboard.writeText(email.assunto); showToast('Assunto copiado.') }}
              title="Clique para copiar o assunto"
              style={{ padding: '8px 16px', fontSize: 12.5, color: TEXT, background: '#FCFDFF', borderBottom: `1px solid ${BORDER}`, cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.background = '#F0F4FA' }}
              onMouseLeave={e => { e.currentTarget.style.background = '#FCFDFF' }}
            >
              <b>Assunto:</b> {email.assunto}
            </div>
            <div
              onClick={() => copiarEmailHtml(email.corpo)}
              title="Clique para copiar o e-mail"
              style={{ padding: '13px 16px', fontSize: 13, lineHeight: 1.6, color: TEXT, background: '#FCFDFF', cursor: 'pointer' }}
              onMouseEnter={e => { e.currentTarget.style.background = '#F0F4FA' }}
              onMouseLeave={e => { e.currentTarget.style.background = '#FCFDFF' }}
              dangerouslySetInnerHTML={{ __html: email.corpo }} />
            <div style={{ padding: '8px 16px', borderTop: `1px solid ${BORDER}`, background: '#F6F9FC', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 11, color: MUTED }}>🖱 clique no assunto ou no e-mail para copiar</span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={async () => { await baixarEml(email.assunto, email.corpo, destinoEmail, d.empresa); void registrarContatoEmail(d.id) }} style={{ ...sm(btnAccent), fontWeight: 700, boxShadow: '0 2px 6px rgba(209,174,110,.45)' }}>⬇ Baixe o e-mail pronto</button>
                <button onClick={async () => { await abrirNoEmail(email.assunto, email.corpo, destinoEmail); void registrarContatoEmail(d.id) }} style={sm(btnGhost)}>↗ Abrir no Outlook</button>
              </div>
            </div>
          </div>
        )}

        {podeTratar && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {souCriador && !souResponsavel && (
              <span title="Você designou este item — pode acompanhar e atualizar a tratativa" style={{ fontSize: 11, fontWeight: 700, color: PRIMARY, background: PRIMARY_SOFT, borderRadius: 999, padding: '4px 10px' }}>📤 Designado por você</span>
            )}
            {souResponsavel && (!jaCiente ? (
              <button onClick={() => darCiencia(d.id)} disabled={enviandoCiencia.includes(d.id)} style={{ ...sm(btnPrimary), ...(enviandoCiencia.includes(d.id) ? { opacity: .65, cursor: 'wait' } : null) }}>{enviandoCiencia.includes(d.id) ? '⏳ Registrando…' : '✓ Ciente e e-mail enviado'}</button>
            ) : (
              <span style={{ fontSize: 12, color: TRAT_COLORS.resolvido, fontWeight: 600 }}>✓ Ciente e e-mail enviado</span>
            ))}
            {liberaTratativa && !finalizada(d.tratativa) && (
              <>
                <button onClick={() => mudarTratativa(d.id, 'andamento')} style={sm(btnGhost)}>▶ Em andamento</button>
                <button onClick={() => setFinalForm({ id: d.id, tratativa: 'resolvido', obs: '', editando: false })} style={sm(btnAccent)}>✔ Resolvido</button>
                <button
                  onClick={() => setFinalForm({ id: d.id, tratativa: 'excluido', obs: '', editando: false })}
                  title="O(s) documento(s) foram excluídos — finaliza o item"
                  style={sm(btnDanger)}
                >
                  🗑 Doc(s) excluído
                </button>
                <button
                  onClick={() => setFinalForm({ id: d.id, tratativa: 'sem_definicao', obs: '', editando: false })}
                  title="Sem definição — finaliza o item"
                  style={sm({ ...btnGhost, color: TRAT_COLORS.sem_definicao, fontWeight: 700 })}
                >
                  ❔ Sem definição
                </button>
              </>
            )}
            {/* Designado antes da ciência: o caminho normal é "Ciente e e-mail enviado", mas ele
                pode finalizar direto (mesmo efeito de quem designou). Fica discreto, secundário. */}
            {!liberaTratativa && !finalizada(d.tratativa) && (
              <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginLeft: 4 }}>
                <span style={{ fontSize: 11, color: MUTED }}>ou finalizar direto:</span>
                {(['resolvido', 'excluido', 'sem_definicao'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => setFinalForm({ id: d.id, tratativa: t, obs: '', editando: false })}
                    title={`${TRAT_LABEL[t]} — finaliza o item sem passar pelo andamento`}
                    style={{ ...sm(btnGhost), fontSize: 11, padding: '3px 9px', color: TRAT_COLORS[t] }}
                  >
                    {KPI_ICON[t]} {TRAT_LABEL[t]}
                  </button>
                ))}
              </span>
            )}
            {finalizada(d.tratativa) && (
              <button
                onClick={() => setFinalForm({ id: d.id, tratativa: d.tratativa as TratativaFinal, obs: d.finalizacao_obs ?? '', editando: true })}
                style={sm(btnGhost)}
              >
                📝 {d.finalizacao_obs ? 'Editar observação' : 'Adicionar observação'}
              </button>
            )}
            {d.retorno_recebido ? (
              <button onClick={() => { if (confirm('Desmarcar o retorno da empresa? O texto registrado será apagado.')) void marcarRetorno(d.id, false) }} style={sm(btnGhost)}>
                ↺ Desmarcar retorno
              </button>
            ) : (
              <button onClick={() => setRetornoForm({ id: d.id, tipo: null, obs: '' })} style={sm(btnGhost)}>
                🔁 Marcar retorno da empresa
              </button>
            )}
          </div>
        )}

        {/* Registro automático de cada e-mail gerado (.eml / Outlook) — data/hora + quem gerou. */}
        {contatos.length > 0 && (
          <div style={{ marginTop: 12, background: '#EFF6FF', border: '1px solid #BFDBFE', borderLeft: '4px solid #2D8FD5', borderRadius: 8, padding: '9px 12px', color: '#1E3A5F' }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 4 }}>📨 Observação de contato</div>
            {contatos.map((c, i) => (
              <div key={i} style={{ fontSize: 12.5, lineHeight: 1.6 }}>
                Empresa contatada sobre a reprovação em <b>{fmtDataHoraLig(c.em)}</b> · {getUsuarioNome(c.por)}
              </div>
            ))}
          </div>
        )}

        {/* Retorno registrado: como + texto + quem/quando. */}
        {d.retorno_recebido && (d.retorno_tipo || d.retorno_obs) && (
          <div style={{ marginTop: 12, background: '#EDFBF6', border: '1px solid #A9E6D2', borderLeft: '4px solid #0A7A5E', borderRadius: 8, padding: '9px 12px', color: '#0B4A3A' }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 4 }}>
              🔁 Retorno da empresa{d.retorno_tipo ? ` · ${RETORNO_TIPO_LABEL[d.retorno_tipo]}` : ''}
            </div>
            {d.retorno_obs && <div style={{ fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{d.retorno_obs}</div>}
            {d.retorno_em && (
              <div style={{ fontSize: 11.5, color: '#3F6B5E', marginTop: 4 }}>
                {fmtDataHoraLig(d.retorno_em)}{d.retorno_por ? ` · ${getUsuarioNome(d.retorno_por)}` : ''}
              </div>
            )}
          </div>
        )}

        {/* Observação da finalização: como foi resolvido / obs do doc(s) excluído. */}
        {finalizada(d.tratativa) && d.finalizacao_obs && (
          <div style={{ marginTop: 12, background: `${TRAT_COLORS[d.tratativa]}0F`, border: `1px solid ${TRAT_COLORS[d.tratativa]}40`, borderLeft: `4px solid ${TRAT_COLORS[d.tratativa]}`, borderRadius: 8, padding: '9px 12px', color: TEXT }}>
            <div style={{ fontSize: 10.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 4, color: TRAT_COLORS[d.tratativa] }}>
              {d.tratativa === 'resolvido' ? '✔ Como foi resolvido' : d.tratativa === 'excluido' ? '🗑 Obs. doc(s) excluído' : '❔ Obs. sem definição'}
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{d.finalizacao_obs}</div>
            {d.finalizacao_obs_em && (
              <div style={{ fontSize: 11.5, color: MUTED, marginTop: 4 }}>
                {fmtDataHoraLig(d.finalizacao_obs_em)}{d.finalizacao_obs_por ? ` · ${getUsuarioNome(d.finalizacao_obs_por)}` : ''}
              </div>
            )}
          </div>
        )}
      </div>
    )
  }

  function renderZoomColaborador() {
    if (!geralZoom || typeof document === 'undefined') return null
    const { userId: uid, rect, aberto } = geralZoom
    const nome = getUsuarioNome(uid)
    const itens = itensGeralAtual.filter(d => d.responsaveis.includes(uid))
    const total = itens.length
    const cont = (t: Tratativa) => itens.filter(d => d.tratativa === t).length
    const resolvidos = cont('resolvido')
    const pct = total ? Math.round((resolvidos / total) * 100) : 0
    const grupos = agruparPorDiaEmpresa(itens)
    const comLigacao = grupos.filter(g => g.itens.some(d => d.ligacao_em)).length

    const vw = window.innerWidth, vh = window.innerHeight
    // Card ampliado grande (o dobro do antigo) — mais área pro mouse, menos fechamento sem querer.
    const W = Math.min(960, vw - 32)
    const left = Math.min(Math.max(rect.left + rect.width / 2 - W / 2, 16), vw - W - 16)
    const top = Math.min(Math.max(rect.top - 24, 16), Math.max(16, Math.round(vh * 0.08)))
    const origem = `${rect.left + rect.width / 2 - left}px ${rect.top + rect.height / 2 - top}px`

    const chip = (cor: string, txt: string) => (
      <span style={{ fontSize: 12, fontWeight: 700, color: cor, background: `${cor}14`, border: `1px solid ${cor}33`, borderRadius: 999, padding: '4px 11px' }}>{txt}</span>
    )

    return createPortal(
      <>
        <div style={{
          position: 'fixed', inset: 0, zIndex: 900, pointerEvents: 'none',
          background: 'rgba(15,23,42,.22)', backdropFilter: 'blur(2px)',
          opacity: aberto ? 1 : 0, transition: 'opacity 170ms ease-out',
        }} />
        <div
          ref={zoomCardRef}
          onMouseLeave={fecharZoom}
          onClick={() => { window.clearTimeout(zoomTimer.current); setGeralZoom(null); setGeralColaborador(uid) }}
          style={{
            position: 'fixed', left, top, width: W, maxHeight: vh - top - 16, zIndex: 901,
            // Sempre cobre o card de origem (o mouse não "cai fora" logo ao abrir).
            minHeight: Math.min(vh - top - 16, Math.max(rect.bottom - top + 24, 520)),
            display: 'flex', flexDirection: 'column', overflow: 'hidden', cursor: 'pointer',
            background: SURF, borderRadius: 16, border: `1px solid ${BORDER}`,
            boxShadow: '0 24px 60px rgba(15,23,42,.28), 0 6px 18px rgba(42,79,150,.18)',
            transformOrigin: origem,
            transform: aberto ? 'scale(1)' : `scale(${Math.min(1, rect.width / W)})`,
            opacity: aberto ? 1 : 0,
            transition: 'transform 180ms cubic-bezier(.2,.8,.2,1), opacity 150ms ease-out',
            pointerEvents: aberto ? 'auto' : 'none',
          }}>
          {/* Cabeçalho */}
          <div style={{ padding: '16px 18px 14px', background: GRADIENTE_AZUL, color: '#fff' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ ...avatarStyle, width: 42, height: 42, fontSize: 15, borderRadius: 12, background: 'rgba(255,255,255,.18)', border: '1px solid rgba(255,255,255,.35)' }}>{iniciais(nome)}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, fontWeight: 800 }}>{nome}</div>
                <div style={{ fontSize: 12, opacity: .85 }}>{grupos.length} empresa(s) · {total} item(ns) · {pct}% resolvido</div>
              </div>
            </div>
            <div style={{ height: 6, borderRadius: 999, background: 'rgba(255,255,255,.22)', overflow: 'hidden', marginTop: 12 }}>
              <div style={{ height: '100%', width: `${pct}%`, background: '#fff', borderRadius: 999 }} />
            </div>
          </div>

          {/* Resumo */}
          <div style={{ padding: '12px 18px', display: 'flex', gap: 7, flexWrap: 'wrap', borderBottom: `1px solid ${BORDER}` }}>
            {cont('aguardando') > 0 && chip(TRAT_COLORS.aguardando, `⏳ ${cont('aguardando')} aguardando`)}
            {cont('andamento') + cont('ciente') > 0 && chip(TRAT_COLORS.andamento, `▶ ${cont('andamento') + cont('ciente')} em andamento`)}
            {resolvidos > 0 && chip(TRAT_COLORS.resolvido, `✔ ${resolvidos} resolvido`)}
            {cont('excluido') > 0 && chip(TRAT_COLORS.excluido, `🗑 ${cont('excluido')} doc(s) excluído`)}
            {cont('sem_definicao') > 0 && chip(TRAT_COLORS.sem_definicao, `❔ ${cont('sem_definicao')} sem definição`)}
            {chip(comLigacao ? '#16A34A' : '#94A3B8', `📞 ${comLigacao}/${grupos.length} com ligação ou WhatsApp`)}
          </div>

          {/* Empresas */}
          <div style={{
            padding: '12px 18px', overflowY: 'auto', overscrollBehavior: 'contain', flex: 1, minHeight: 0,
            display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: 10, alignContent: 'start',
          }}>
            {grupos.map(g => {
              const ativo = g.itens.some(d => !finalizada(d.tratativa))
              const urg = ativo ? urgenciaDesig(g.data) : null
              const lig = g.itens.filter(d => d.ligacao_em).sort((a, b) => (b.ligacao_em ?? '').localeCompare(a.ligacao_em ?? ''))[0]
              const bordaBase = urg ? urg.border : '#CBD5E1'
              return (
                // Cada empresa é um alvo de clique próprio: borda reforçada + "Abrir →" deixam
                // claro que leva direto àquela empresa (e não à lista geral do colaborador).
                <div key={g.key}
                  role="button"
                  title={`Abrir ${g.empresa} (${fmtData(g.data)})`}
                  onClick={e => { e.stopPropagation(); abrirEmpresaDoZoom(uid, g.key) }}
                  onMouseEnter={e => { const s = e.currentTarget.style; s.borderTopColor = s.borderRightColor = s.borderBottomColor = PRIMARY; s.boxShadow = `0 0 0 3px ${PRIMARY_SOFT}, 0 4px 12px rgba(42,79,150,.18)`; s.transform = 'translateY(-1px)' }}
                  onMouseLeave={e => { const s = e.currentTarget.style; s.borderTopColor = s.borderRightColor = s.borderBottomColor = bordaBase; s.boxShadow = '0 1px 2px rgba(15,23,42,.06)'; s.transform = 'none' }}
                  style={{
                    border: `1.5px solid ${bordaBase}`, borderLeft: `4px solid ${urg ? urg.fg : MUTED}`, borderRadius: 10, overflow: 'hidden', flexShrink: 0,
                    cursor: 'pointer', boxShadow: '0 1px 2px rgba(15,23,42,.06)', transition: 'border-color .15s, box-shadow .15s, transform .15s',
                  }}>
                  <div style={{ padding: '9px 12px', background: urg ? urg.bg : BG }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                      <b style={{ fontSize: 14, color: TEXT, flex: 1, minWidth: 0 }}>🏢 {g.empresa}</b>
                      <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: urg ? urg.fg : MUTED, borderRadius: 999, padding: '2px 9px', whiteSpace: 'nowrap' }}>
                        📅 {fmtData(g.data)}{urg ? ` · ${urg.label}` : ''}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 800, color: PRIMARY, background: '#fff', border: `1.5px solid ${PRIMARY}`, borderRadius: 999, padding: '1px 9px', whiteSpace: 'nowrap' }}>
                        Abrir →
                      </span>
                    </div>
                    {/* Ligação em destaque */}
                    <div style={{
                      marginTop: 7, display: 'flex', alignItems: 'center', gap: 8, borderRadius: 8, padding: '6px 10px', fontSize: 12, fontWeight: 700,
                      ...(lig
                        ? { background: '#16A34A', color: '#fff' }
                        : { background: '#fff', color: '#94A3B8', border: '1.5px dashed #CBD5E1' }),
                    }}>
                      <span style={{ fontSize: 14 }}>📞</span>
                      {lig
                        ? <span>Ligação ou WhatsApp feito por {getUsuarioNome(lig.ligacao_por ?? '')} · {fmtDataHoraLig(lig.ligacao_em!)}</span>
                        : <span>Nenhuma ligação ou WhatsApp registrado</span>}
                    </div>
                  </div>
                  <div style={{ padding: '6px 12px 8px', background: SURF }}>
                    {g.itens.map(d => (
                      <div key={d.id} style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '4px 0', fontSize: 12.5, borderBottom: `1px dashed ${BORDER}` }}>
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: TRAT_COLORS[d.tratativa], flexShrink: 0, alignSelf: 'center' }} />
                        <span style={{ flex: 1, color: TEXT }}>{d.documentos.map(getDocNome).join(' · ')}</span>
                        <span style={{ fontSize: 11, fontWeight: 700, color: TRAT_COLORS[d.tratativa], whiteSpace: 'nowrap' }}>{TRAT_LABEL[d.tratativa]}</span>
                        {d.retorno_recebido && <span title="Empresa retornou" style={{ fontSize: 11 }}>🔁</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>

          <div style={{ padding: '9px 18px', borderTop: `1px solid ${BORDER}`, background: '#F6F9FC', fontSize: 11.5, color: PRIMARY, fontWeight: 700, textAlign: 'right' }}>
            Clique numa empresa para abrir direto nela · ou aqui para ver todas de {nome.split(' ')[0]} →
          </div>
        </div>
      </>,
      document.body,
    )
  }

  function renderGrupoAcordeao(grupo: GrupoDiaEmpresa, opts: { aberto: string | null; setAberto: (k: string | null) => void; mostrarResponsaveis: boolean }) {
    const isOpen = opts.aberto === grupo.key
    const r = resumoGrupo(grupo.itens)
    const urg = grupo.itens.some(d => !finalizada(d.tratativa)) ? urgenciaDesig(grupo.data) : null
    return (
      <div key={grupo.key} data-grupo={grupo.key} className="gt3-fade-up" style={{ scrollMarginTop: 16, marginBottom: 14, border: `1px solid ${urg ? urg.border : BORDER}`, borderLeft: urg ? `5px solid ${urg.fg}` : undefined, borderRadius: RADIUS, overflow: 'hidden', background: SURF, boxShadow: SHADOW }}>
        <div onClick={() => opts.setAberto(isOpen ? null : grupo.key)}
          onMouseEnter={e => { if (!isOpen) (e.currentTarget as HTMLDivElement).style.background = '#F0F4FA' }}
          onMouseLeave={e => { if (!isOpen) (e.currentTarget as HTMLDivElement).style.background = urg ? urg.bg : '#FAFCFE' }}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', cursor: 'pointer',
            background: isOpen ? (urg ? urg.bg : PRIMARY_SOFT) : (urg ? urg.bg : '#FAFCFE'), flexWrap: 'wrap', transition: 'background-color 180ms var(--ease-gt3)',
          }}>
          <span style={{ fontSize: 11, transition: 'transform 220ms var(--ease-gt3)', transform: isOpen ? 'rotate(90deg)' : 'none', color: MUTED }}>▶</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7, background: urg ? urg.fg : PRIMARY, color: '#fff', borderRadius: 999, padding: '5px 13px 5px 11px', fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
            📅 {fmtData(grupo.data)}{urg ? ` · ${urg.label}` : ''}
          </span>
          <span style={{ fontSize: 14, fontWeight: 700, color: TEXT }}>🏢 {grupo.empresa}</span>
          <span style={{ fontSize: 11, color: MUTED }}>{grupo.itens.length} item(ns)</span>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11, fontWeight: 700 }}>
            {r.aguardando > 0 && <span style={{ color: TRAT_COLORS.aguardando }}>⏳ {r.aguardando} aguardando</span>}
            {r.andamento > 0 && <span style={{ color: TRAT_COLORS.andamento }}>▶ {r.andamento} em andamento</span>}
            {r.retornou > 0 && <span style={{ color: '#0A7A5E' }}>🔁 {r.retornou} retornou</span>}
            {r.resolvido > 0 && <span style={{ color: TRAT_COLORS.resolvido }}>✔ {r.resolvido} resolvido</span>}
            {r.excluido > 0 && <span style={{ color: TRAT_COLORS.excluido }}>🗑 {r.excluido} doc(s) excluído</span>}
            {r.sem_definicao > 0 && <span style={{ color: TRAT_COLORS.sem_definicao }}>❔ {r.sem_definicao} sem definição</span>}
          </div>
        </div>
        {isOpen && (
          <div className="gt3-slide-down" style={{ padding: '14px 16px', borderTop: `1px solid ${BORDER}` }}>
            {grupo.itens.map(d => renderCardDesignacao(d, { mostrarResponsaveis: opts.mostrarResponsaveis }))}
          </div>
        )}
      </div>
    )
  }

  // ─── Render ──────────────────────────────────────────────────────────────

  return (
    <div style={{ minHeight: '100vh', background: BG, fontFamily: "'Inter',system-ui,sans-serif", color: TEXT }}>

      {/* Header */}
      <div style={{ background: SURF, boxShadow: '0 1px 0 rgba(20,30,60,.05), 0 2px 10px rgba(20,30,60,.03)', padding: '16px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', position: 'relative', zIndex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 13 }}>
          <span style={{
            width: 42, height: 42, borderRadius: 12, background: `linear-gradient(135deg, ${PRIMARY}, #4A6FB5)`,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 19, flexShrink: 0,
            boxShadow: '0 4px 12px rgba(42,79,150,.28)',
          }}>📋</span>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: TEXT }}>Designação de Reprovados / Pendências</div>
            <div style={{ fontSize: 12, color: MUTED, marginTop: 2 }}>Verificação diária do Portal GT3 · encaminhamento ao responsável</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {rascunho && !formOpen && (
            <button onClick={retomarDesignacao} style={{ ...btnAccent, fontWeight: 700 }}>📝 Retomar designação{fEmpresa.trim() ? ` — ${fEmpresa.trim()}` : ''}</button>
          )}
          <button onClick={abrirNovaDesignacao} style={btnPrimary}>＋ Nova designação</button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ background: SURF, borderBottom: `1px solid ${BORDER}`, padding: '0 28px', display: 'flex', gap: 4, position: 'relative', zIndex: 1 }}>
        {[
          { id: 'geral' as const, label: '🌐 Visão geral' },
          { id: 'caixa' as const, label: `📥 Minha Caixa${minhaCaixaPendentes ? ` (${minhaCaixaPendentes})` : ''}` },
          { id: 'config' as const, label: '⚙️ Configurações' },
        ].map(t => (
          <button key={t.id} onClick={() => { setTab(t.id); if (t.id === 'geral') { setGeralColaborador(null); setGeralAberto(null) } }}
            className={`gt3-tab${tab === t.id ? ' gt3-tab-active' : ''}`}
            style={{
              background: 'none', border: 'none', borderBottom: '2.5px solid transparent',
              padding: '14px 16px', fontSize: 13.5, fontWeight: tab === t.id ? 700 : 500,
              color: tab === t.id ? PRIMARY : MUTED, cursor: 'pointer', fontFamily: 'inherit',
            }}>{t.label}</button>
        ))}
      </div>

      <div style={{ maxWidth: 1320, margin: '0 auto', padding: '24px 24px 60px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: MUTED }}>Carregando...</div>
        ) : (
          <>
            {/* Form inline — aparece por cima do conteúdo de qualquer aba, não existe mais uma aba própria pra isso */}
            {formOpen && (
              <div style={{ background: SURF, border: `1px solid ${BORDER}`, borderRadius: 16, boxShadow: '0 8px 24px rgba(20,30,60,.12)', marginBottom: 18, overflow: 'hidden' }}>
                <div style={{ padding: '16px 22px', borderBottom: `1px solid ${BORDER}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: PRIMARY }}>＋ Nova designação</h3>
                  <button onClick={fecharForm} style={{ border: 'none', background: BG, width: 30, height: 30, borderRadius: 8, cursor: 'pointer', fontSize: 15, color: MUTED }}>✕</button>
                </div>
                <div style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 18 }}>

                  {duplicidade && (
                    <div style={{
                      background: '#FFFBF2', border: '1px solid #F0DDB4', borderLeft: `4px solid ${ACCENT}`,
                      borderRadius: RADIUS, padding: '13px 16px',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 700, color: '#7A5814' }}>
                        <span style={{ width: 24, height: 24, borderRadius: 7, background: ACCENT, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0 }}>↺</span>
                        {duplicidade.texto}
                      </div>
                      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {duplicidade.itens.map(d => {
                          const repete = fDocumentos.some(x => d.documentos.includes(x))
                          return (
                            <div key={d.id} style={{
                              background: repete ? '#FEF6F5' : 'rgba(255,255,255,.75)', border: `1px solid ${repete ? '#E8A9A4' : '#F0E4C8'}`,
                              borderRadius: 9, padding: '9px 12px', fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap',
                            }}>
                              {repete ? <b style={{ color: '#B93A33' }}>⚠</b> : <span style={{ color: '#16A34A' }}>✓</span>}
                              {sitTag(d.situacao_id)}
                              <span>{d.setores.map(getSetorNome).join(', ')}</span>
                              <b>{d.documentos.map(getDocNome).join(' · ')}</b>
                              <span>→ {d.responsaveis.map(getUsuarioNome).join(', ')}</span>
                              <span style={{ color: MUTED, fontSize: 11, marginLeft: 'auto', whiteSpace: 'nowrap' }}>{fmtHora(d.created_at)}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Empresa + data */}
                  <div style={{ display: 'grid', gridTemplateColumns: '3fr 1fr', gap: 14 }}>
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Empresa</div>
                      <input ref={empresaInputRef} type="text" list="dlEmpresasDesig" autoComplete="off" placeholder="Digite para buscar..."
                        value={fEmpresa} onChange={e => setFEmpresa(e.target.value)} onBlur={verificarEmpresaNaoCadastrada} style={inputStyle({ width: '100%' })} />
                      <datalist id="dlEmpresasDesig">
                        {empresas.map(e => <option key={e.id} value={e.nome}>{e.contratante}</option>)}
                      </datalist>
                      {hintEmpresa && <div style={{ fontSize: 11.5, color: empresaMatch ? '#16A34A' : '#B45309', marginTop: 6 }}>{hintEmpresa}</div>}
                    </div>
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Data verificação</div>
                      <input type="date" value={fData} onChange={e => setFData(e.target.value)} style={inputStyle({ width: '100%' })} />
                    </div>
                  </div>

                  {/* Setor */}
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Tipo de setor
                      <span style={{ background: PRIMARY, color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 10 }}>{fSetores.length}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
                      {setoresAtivos.map(s => (
                        <Flag key={s.id} label={s.nome} on={fSetores.includes(s.id)} onClick={() => toggleFormSetor(s.id)} />
                      ))}
                      {setoresAtivos.length === 0 && <Alerta>Nenhum setor ativo cadastrado. Configure em ⚙️ Configurações → Tipos de setor.</Alerta>}
                    </div>
                  </div>

                  {/* Documentos */}
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Tipo de documento
                      <span style={{ background: PRIMARY, color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 10 }}>{fDocumentos.length}</span>
                    </div>
                    {fSetores.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: MUTED, background: '#FAFBFD', border: '1.5px dashed #DFE7F1', borderRadius: RADIUS, padding: 17, textAlign: 'center' }}>
                        Flegue um tipo de setor acima para liberar os documentos.
                      </div>
                    ) : fSetores.map(sId => {
                      const docs = documentos.filter(d => d.setor_id === sId && d.ativo)
                      const pastasDoSetor = pastasDoc.filter(p => p.setor_id === sId).sort((a, b) => a.ordem - b.ordem)
                      const semPasta = docs.filter(d => !d.pasta_id || !pastasDoSetor.some(p => p.id === d.pasta_id))
                      const addDocInlineRow = (
                        <div style={{ display: 'flex', gap: 8, marginTop: docs.length > 0 ? 10 : 0 }}>
                          <input
                            value={novoDocInline[sId] || ''}
                            onChange={e => setNovoDocInline(prev => ({ ...prev, [sId]: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter') addDocumentoInlineForm(sId) }}
                            placeholder="Novo documento neste setor..."
                            style={inputStyle({ flex: 1, fontSize: 12.5, padding: '7px 10px' })}
                          />
                          {pastasDoSetor.length > 0 && (
                            <select
                              value={novoDocInlinePasta[sId] || ''}
                              onChange={e => setNovoDocInlinePasta(prev => ({ ...prev, [sId]: e.target.value }))}
                              title="Pasta de destino"
                              style={inputStyle({ fontSize: 12.5, padding: '7px 8px', flexShrink: 0, maxWidth: 140 })}
                            >
                              <option value="">Sem pasta</option>
                              {pastasDoSetor.map(p => <option key={p.id} value={p.id}>🗂 {p.nome}</option>)}
                            </select>
                          )}
                          <button onClick={() => addDocumentoInlineForm(sId)} style={sm(btnAccent)}>＋ Add</button>
                        </div>
                      )
                      return (
                        <SubBlock key={sId} title={getSetorNome(sId)} hint={`${docs.length} documento(s)`}>
                          {docs.length === 0 ? (
                            <>
                              <Alerta>Nenhum documento cadastrado para &quot;{getSetorNome(sId)}&quot;. Cadastre abaixo ou em ⚙️ Configurações → Documentos por setor.</Alerta>
                              {addDocInlineRow}
                            </>
                          ) : pastasDoSetor.length === 0 ? (
                            <>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {docs.map(d => <Flag key={d.id} small label={d.nome} on={fDocumentos.includes(d.id)} onClick={() => toggleFormDocumento(d.id)} />)}
                              </div>
                              {addDocInlineRow}
                            </>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                              {pastasDoSetor.map(p => {
                                const docsPasta = docs.filter(d => d.pasta_id === p.id)
                                if (docsPasta.length === 0) return null
                                return (
                                  <div key={p.id}>
                                    <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, marginBottom: 6 }}>🗂 {p.nome}</div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                      {docsPasta.map(d => <Flag key={d.id} small label={d.nome} on={fDocumentos.includes(d.id)} onClick={() => toggleFormDocumento(d.id)} />)}
                                    </div>
                                  </div>
                                )
                              })}
                              {semPasta.length > 0 && (
                                <div>
                                  <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, marginBottom: 6 }}>Sem pasta</div>
                                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                    {semPasta.map(d => <Flag key={d.id} small label={d.nome} on={fDocumentos.includes(d.id)} onClick={() => toggleFormDocumento(d.id)} />)}
                                  </div>
                                </div>
                              )}
                              {addDocInlineRow}
                            </div>
                          )}
                        </SubBlock>
                      )
                    })}
                  </div>

                  {/* Situação */}
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 10 }}>Status do documento</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
                      {situacoesAtivas.map(s => (
                        <Flag key={s.id} label={s.nome} colorOn={s.cor} on={fSituacao === s.id} onClick={() => setFSituacao(s.id)} />
                      ))}
                      {situacoesAtivas.length === 0 && <Alerta>Nenhum status ativo cadastrado. Configure em ⚙️ Configurações → Status do documento.</Alerta>}
                    </div>
                  </div>

                  {/* Responsáveis */}
                  <div>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Responsáveis pertinentes
                      <span style={{ background: PRIMARY, color: '#fff', borderRadius: 10, padding: '2px 8px', fontSize: 10 }}>{fResponsaveis.length}</span>
                    </div>
                    {fSetores.length === 0 ? (
                      <div style={{ fontSize: 12.5, color: MUTED, background: '#FAFBFD', border: '1.5px dashed #DFE7F1', borderRadius: RADIUS, padding: 17, textAlign: 'center' }}>
                        Os usuários pertinentes aparecem assim que você flegar o setor.
                      </div>
                    ) : fSetores.map(sId => {
                      const ids = pertinencia.filter(p => p.setor_id === sId).map(p => p.usuario_id)
                      return (
                        <SubBlock key={sId} title={getSetorNome(sId)} hint={`${ids.length} pertinente(s)`}>
                          {ids.length === 0
                            ? <Alerta>Nenhum usuário pertinente a &quot;{getSetorNome(sId)}&quot;. Ajuste em ⚙️ Configurações → Matriz de pertinência.</Alerta>
                            : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                                {ids.map(uId => (
                                  <Flag key={uId} label={getUsuarioNome(uId)} on={fResponsaveis.includes(uId)} onClick={() => toggleFormResponsavel(uId)} />
                                ))}
                              </div>}
                        </SubBlock>
                      )
                    })}
                  </div>

                  {/* Observação (opcional) */}
                  <div style={{ background: '#FFF8E1', border: '1px solid #F5D77A', borderLeft: '4px solid #E0A800', borderRadius: RADIUS, padding: 14 }}>
                    <div style={{ fontSize: 10.5, fontWeight: 800, color: '#5C4400', textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 10 }}>
                      📝 Observação <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>(opcional)</span>
                    </div>
                    <textarea value={fMotivo} onChange={e => setFMotivo(e.target.value)} rows={3}
                      placeholder="Texto livre — aparece para os responsáveis e no e-mail da designação."
                      style={inputStyle({ width: '100%', resize: 'vertical', fontFamily: 'inherit' })} />
                  </div>

                </div>

                <div style={{ padding: '16px 22px', background: '#FBFCFE', borderTop: `1px solid ${BORDER}`, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  {qtdSessao > 0 && (
                    <span style={{ background: '#EDFBF6', border: '1px solid #A9E6D2', color: '#0A7A5E', borderRadius: 10, padding: '8px 14px', fontSize: 12.5, fontWeight: 600 }}>
                      ✓ <b>{qtdSessao}</b> incluída(s) nesta sessão
                    </span>
                  )}
                  <span style={{ marginRight: 'auto', fontSize: 12, color: MUTED }}>
                    {formValido
                      ? `${fDocumentos.length} documento(s) · ${fResponsaveis.length} responsável(is) · ${getSituacao(fSituacao).nome}`
                      : 'Falta: ' + [
                          fEmpresa.trim().length < 2 && 'empresa',
                          !fSetores.length && 'setor',
                          !fDocumentos.length && 'documento',
                          !fResponsaveis.length && 'responsável',
                        ].filter(Boolean).join(', ')}
                  </span>
                  <button onClick={fecharForm} style={btnGhost}>Cancelar</button>
                  <button onClick={() => salvarDesignacao(false)} disabled={!formValido || saving} style={{ ...btnGhost, opacity: (!formValido || saving) ? .5 : 1, cursor: (!formValido || saving) ? 'not-allowed' : 'pointer' }}>Salvar e fechar</button>
                  <button onClick={() => salvarDesignacao(true)} disabled={!formValido || saving} style={{ ...btnAccent, opacity: (!formValido || saving) ? .5 : 1, cursor: (!formValido || saving) ? 'not-allowed' : 'pointer' }}>
                    💾 {saving ? 'Salvando...' : 'Salvar e incluir ＋'}
                  </button>
                </div>
              </div>
            )}

            {tab === 'caixa' ? (
          <div style={{ maxWidth: 900 }}>
            {minhaCaixaPendentes > 0 && (
              <div style={{
                background: 'linear-gradient(135deg,#FEF4F3,#FDEDEC)', border: '1px solid #F7CDCA', borderLeft: '4px solid #C53030',
                color: '#8E2C27', borderRadius: RADIUS, padding: '12px 16px', fontSize: 12.5, marginBottom: 18, display: 'flex', alignItems: 'center', gap: 10,
              }}>
                ⚠️ <span><b>{minhaCaixaPendentes}</b> item(ns) aguardando sua ciência. Ao dar ciência, o item passa para em andamento e continua no dashboard.</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
              <div style={{ display: 'inline-flex', background: SURF, border: `1px solid ${BORDER}`, borderRadius: 10, padding: 3, gap: 3 }}>
                {([
                  { id: 'recebidas' as const, label: '📥 Designadas para mim' },
                  { id: 'designadas' as const, label: '📤 Designadas por mim' },
                ]).map(o => (
                  <button key={o.id} onClick={() => { setCaixaOrigem(o.id); setCaixaAberto(null) }} style={{
                    border: 'none', borderRadius: 8, padding: '7px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit',
                    background: caixaOrigem === o.id ? PRIMARY : 'transparent', color: caixaOrigem === o.id ? '#fff' : MUTED,
                  }}>{o.label}</button>
                ))}
              </div>
              <span style={{ width: 1, height: 24, background: BORDER, margin: '0 4px' }} />
              <button onClick={() => setCaixaSub('ativas')} style={caixaSub === 'ativas' ? btnPrimary : btnGhost}>
                Ativas {caixaAtivas.length ? `(${caixaAtivas.length})` : ''}
              </button>
              <button onClick={() => setCaixaSub('historico')} style={caixaSub === 'historico' ? btnPrimary : btnGhost}>
                🕘 Histórico {caixaHistorico.length ? `(${caixaHistorico.length})` : ''}
              </button>
            </div>
            {caixaSub === 'historico' && (() => {
              const itens = caixaHistorico.flatMap(g => g.itens)
              return (
                <DistribuicaoHistorico
                  resolvido={itens.filter(d => d.tratativa === 'resolvido').length}
                  excluido={itens.filter(d => d.tratativa === 'excluido').length}
                  semDefinicao={itens.filter(d => d.tratativa === 'sem_definicao').length}
                />
              )
            })()}
            {minhaAtual.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: MUTED, background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS }}>
                <div style={{ fontSize: 34, marginBottom: 10 }}>✅</div>
                <p style={{ fontWeight: 600, margin: 0 }}>
                  {caixaSub === 'historico'
                    ? 'Nada no histórico (itens resolvidos, com doc(s) excluído ou sem definição).'
                    : caixaOrigem === 'recebidas' ? 'Nenhum item ativo designado para você.' : 'Nenhum item ativo designado por você.'}
                </p>
              </div>
            ) : minhaAtual.map((grupo, i) => (
              <Fragment key={grupo.key}>
                {i > 0 && minhaAtual[i - 1].data !== grupo.data && (
                  <div style={{ height: 1, background: BORDER, margin: '2px 0 16px' }} />
                )}
                {renderGrupoAcordeao(grupo, { aberto: caixaAbertoEfetivo, setAberto: setCaixaAberto, mostrarResponsaveis: caixaOrigem === 'designadas' })}
              </Fragment>
            ))}
          </div>
        ) : tab === 'geral' ? (
          <div style={{ maxWidth: 1100 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
              {geralColaborador ? (
                <button onClick={() => { setGeralColaborador(null); setGeralAberto(null) }} style={{ ...btnPrimary, background: GRADIENTE_AZUL, boxShadow: SOMBRA_AZUL_SUAVE, fontWeight: 700, fontSize: 13.5, padding: '9px 18px', display: 'inline-flex', alignItems: 'center', gap: 8 }}>← Voltar para todos os colaboradores</button>
              ) : (
                <div style={{ fontSize: 12.5, color: MUTED }}>Por colaborador — clique no nome para ver as designações dele(a).</div>
              )}
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                <button onClick={() => setFiltrosAbertos(v => !v)} style={{
                  ...(filtrosAbertos || filtrosGeralAtivosCount > 0 ? btnPrimary : btnGhost),
                  display: 'inline-flex', alignItems: 'center', gap: 7,
                }}>
                  ⚙ Filtros
                  {filtrosGeralAtivosCount > 0 && (
                    <span style={{
                      background: filtrosAbertos || filtrosGeralAtivosCount > 0 ? 'rgba(255,255,255,.25)' : PRIMARY,
                      color: '#fff', borderRadius: 10, padding: '1px 7px', fontSize: 10.5, fontWeight: 700,
                    }}>{filtrosGeralAtivosCount}</span>
                  )}
                </button>
                <button onClick={() => setGeralSub('ativas')} style={geralSub === 'ativas' ? btnPrimary : btnGhost}>
                  Ativas {todasAtivas.length ? `(${todasAtivas.length})` : ''}
                </button>
                <button onClick={() => setGeralSub('historico')} style={geralSub === 'historico' ? btnPrimary : btnGhost}>
                  🕘 Histórico {todasHistorico.length ? `(${todasHistorico.length})` : ''}
                </button>
              </div>
            </div>

            {/* Painel de filtros — gavetinhas lado a lado, abre suave e filtra ao vivo (sem botão "aplicar") */}
            {filtrosAbertos && (
              <div className="gt3-slide-down" style={{
                background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS, boxShadow: SHADOW,
                padding: 14, marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 12,
              }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input type="text" placeholder="🔍 Buscar por empresa, documento ou responsável..." value={busca} onChange={e => setBusca(e.target.value)}
                    style={inputStyle({ flex: 1, minWidth: 240 })} />
                  {filtrosGeralAtivosCount > 0 && <button onClick={limparFiltros} style={sm(btnGhost)}>Limpar filtros</button>}
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 220px', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '10px 12px', background: '#FAFCFE' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: MUTED, marginBottom: 8 }}>Setor</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {setoresAtivos.map(s => (
                        <Flag key={s.id} small label={s.nome} on={filtroSetores.includes(s.id)}
                          onClick={() => setFiltroSetores(prev => prev.includes(s.id) ? prev.filter(x => x !== s.id) : [...prev, s.id])} />
                      ))}
                      {setoresAtivos.length === 0 && <span style={{ fontSize: 11.5, color: MUTED }}>—</span>}
                    </div>
                  </div>
                  <div style={{ flex: '1 1 220px', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '10px 12px', background: '#FAFCFE' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: MUTED, marginBottom: 8 }}>Status do documento</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {situacoesAtivas.map(s => (
                        <Flag key={s.id} small label={s.nome} colorOn={s.cor} on={filtroSituacoes.includes(s.id)}
                          onClick={() => setFiltroSituacoes(prev => prev.includes(s.id) ? prev.filter(x => x !== s.id) : [...prev, s.id])} />
                      ))}
                      {situacoesAtivas.length === 0 && <span style={{ fontSize: 11.5, color: MUTED }}>—</span>}
                    </div>
                  </div>
                  <div style={{ flex: '1 1 220px', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '10px 12px', background: '#FAFCFE' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: MUTED, marginBottom: 8 }}>Tratativa</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {TRAT_OPTIONS.map(t => (
                        <Flag key={t.id} small label={t.label} colorOn={TRAT_COLORS[t.id]} on={filtroTratativas.includes(t.id)}
                          onClick={() => setFiltroTratativas(prev => prev.includes(t.id) ? prev.filter(x => x !== t.id) : [...prev, t.id])} />
                      ))}
                    </div>
                  </div>
                  <div style={{ flex: '1 1 220px', border: `1px solid ${BORDER}`, borderRadius: 10, padding: '10px 12px', background: '#FAFCFE' }}>
                    <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', color: MUTED, marginBottom: 8 }}>Responsável</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {usuarios.map(u => (
                        <Flag key={u.id} small label={u.nome?.trim() || 'Usuário'} on={filtroResponsaveis.includes(u.id)}
                          onClick={() => setFiltroResponsaveis(prev => prev.includes(u.id) ? prev.filter(x => x !== u.id) : [...prev, u.id])} />
                      ))}
                      {usuarios.length === 0 && <span style={{ fontSize: 11.5, color: MUTED }}>—</span>}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* KPIs — refletem Ativas/Histórico + filtros ativos */}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
              <Kpi label="Aguardando" value={kpis.aguardando} color={TRAT_COLORS.aguardando} icon={KPI_ICON.aguardando} />
              <Kpi label="Em andamento" value={kpis.andamento} color={TRAT_COLORS.andamento} icon={KPI_ICON.andamento} />
              <Kpi label="Resolvidos" value={kpis.resolvido} color={TRAT_COLORS.resolvido} icon={KPI_ICON.resolvido} total={geralSub === 'historico' ? kpis.total : undefined} />
              <Kpi label="Doc(s) excluído" value={kpis.excluido} color={TRAT_COLORS.excluido} icon={KPI_ICON.excluido} total={geralSub === 'historico' ? kpis.total : undefined} />
              <Kpi label="Sem definição" value={kpis.sem_definicao} color={TRAT_COLORS.sem_definicao} icon={KPI_ICON.sem_definicao} total={geralSub === 'historico' ? kpis.total : undefined} />
              <Kpi label="Total de itens" value={kpis.total} color={PRIMARY} icon={KPI_ICON.total} />
            </div>

            {!geralColaborador ? (
              statsColaboradores.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px 20px', color: MUTED, background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS }}>
                  <div style={{ fontSize: 34, marginBottom: 10 }}>✅</div>
                  <p style={{ fontWeight: 600, margin: 0 }}>
                    {geralSub === 'ativas' ? 'Nenhuma designação ativa.' : 'Nada no histórico (itens resolvidos, com doc(s) excluído ou sem definição).'}
                  </p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 14, alignItems: 'start' }}>
                  {renderZoomColaborador()}
                  {statsColaboradores.map((s, i) => {
                    const pct = s.total ? Math.round((s.resolvido / s.total) * 100) : 0
                    return (
                      <div key={s.userId} onClick={() => setGeralColaborador(s.userId)}
                        onMouseEnter={e => abrirZoom(s.userId, e.currentTarget)}
                        onMouseLeave={() => { if (!geralZoom) window.clearTimeout(zoomTimer.current) }}
                        className="gt3-card-hover gt3-fade-up"
                        style={{
                          cursor: 'pointer', background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS,
                          padding: '15px 16px', boxShadow: SHADOW, animationDelay: `${Math.min(i, 10) * 25}ms`,
                        }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                          <span style={{ ...avatarStyle, width: 32, height: 32, fontSize: 12, borderRadius: 10, background: `linear-gradient(135deg, ${PRIMARY}, #4A6FB5)` }}>
                            {iniciais(getUsuarioNome(s.userId))}
                          </span>
                          <b style={{ fontSize: 13.5, color: TEXT, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {getUsuarioNome(s.userId)}
                          </b>
                          <span style={{ color: MUTED, fontSize: 13, flexShrink: 0 }}>→</span>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 13, minHeight: 22 }}>
                          {s.aguardando > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: TRAT_COLORS.aguardando, background: `${TRAT_COLORS.aguardando}14`, border: `1px solid ${TRAT_COLORS.aguardando}33`, borderRadius: 999, padding: '2.5px 8px' }}>⏳ {s.aguardando}</span>}
                          {s.andamento > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: TRAT_COLORS.andamento, background: `${TRAT_COLORS.andamento}14`, border: `1px solid ${TRAT_COLORS.andamento}33`, borderRadius: 999, padding: '2.5px 8px' }}>▶ {s.andamento}</span>}
                          {s.retornou > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: '#0A7A5E', background: '#0A7A5E14', border: '1px solid #0A7A5E33', borderRadius: 999, padding: '2.5px 8px' }}>🔁 {s.retornou}</span>}
                          {s.resolvido > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: TRAT_COLORS.resolvido, background: `${TRAT_COLORS.resolvido}14`, border: `1px solid ${TRAT_COLORS.resolvido}33`, borderRadius: 999, padding: '2.5px 8px' }}>✔ {s.resolvido}{geralSub === 'historico' ? ` · ${pctDe(s.resolvido, s.total)}` : ''}</span>}
                          {s.excluido > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: TRAT_COLORS.excluido, background: `${TRAT_COLORS.excluido}14`, border: `1px solid ${TRAT_COLORS.excluido}33`, borderRadius: 999, padding: '2.5px 8px' }}>🗑 {s.excluido}{geralSub === 'historico' ? ` · ${pctDe(s.excluido, s.total)}` : ''}</span>}
                          {s.sem_definicao > 0 && <span style={{ fontSize: 10.5, fontWeight: 700, color: TRAT_COLORS.sem_definicao, background: `${TRAT_COLORS.sem_definicao}14`, border: `1px solid ${TRAT_COLORS.sem_definicao}33`, borderRadius: 999, padding: '2.5px 8px' }}>❔ {s.sem_definicao}{geralSub === 'historico' ? ` · ${pctDe(s.sem_definicao, s.total)}` : ''}</span>}
                        </div>
                        <div style={{ height: 6, borderRadius: 999, background: BG, overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: TRAT_COLORS.resolvido, borderRadius: 999, transition: 'width .4s var(--ease-gt3)' }} />
                        </div>
                        <div style={{ fontSize: 10.5, color: MUTED, marginTop: 6, display: 'flex', justifyContent: 'space-between' }}>
                          <span>{pct}% resolvido</span>
                          <span>{s.total} no total</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )
            ) : geralGruposColaborador.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: MUTED, background: SURF, border: `1px solid ${BORDER}`, borderRadius: RADIUS }}>
                <p style={{ fontWeight: 600, margin: 0 }}>Nenhuma designação de {getUsuarioNome(geralColaborador)} nesta visão.</p>
              </div>
            ) : (
              <>
                <div style={{ fontSize: 15, fontWeight: 700, color: TEXT, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={avatarStyle}>{iniciais(getUsuarioNome(geralColaborador))}</span>
                  {getUsuarioNome(geralColaborador)}
                </div>
                {geralGruposColaborador.map(grupo => renderGrupoAcordeao(grupo, { aberto: geralAbertoEfetivo, setAberto: setGeralAberto, mostrarResponsaveis: false }))}
              </>
            )}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 18 }}>

            {/* Painel 1: Tipos de setor */}
            <ConfigPanel title="Tipos de setor" subtitle="As flags do primeiro nível da designação">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {setores.map(s => (
                  <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: `1px solid ${BORDER}` }}>
                    <span style={{ flex: 1, fontSize: 13.5, fontWeight: 500, opacity: s.ativo ? 1 : .5 }}>{s.nome}</span>
                    <span style={{ fontSize: 11, color: MUTED }}>{documentos.filter(d => d.setor_id === s.id && d.ativo).length} doc(s)</span>
                    <Switch on={s.ativo} onClick={() => toggleSetorAtivo(s)} />
                    <button onClick={() => removerSetor(s.id)} style={btnDangerIcon} title="Excluir">🗑</button>
                  </div>
                ))}
                {setores.length === 0 && <div style={{ fontSize: 12.5, color: MUTED, padding: '8px 0' }}>Nenhum setor cadastrado.</div>}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <input value={novoSetorNome} onChange={e => setNovoSetorNome(e.target.value)} placeholder="Nome do setor (ex.: Ambiental)" style={inputStyle({ flex: 1 })} />
                <button onClick={addSetor} style={sm(btnAccent)}>＋ Add</button>
              </div>
            </ConfigPanel>

            {/* Painel 2: Status do documento */}
            <ConfigPanel title="Status do documento" subtitle="Conectado direto ao campo da designação">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {situacoes.map(s => (
                  <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: `1px solid ${BORDER}` }}>
                    <span style={{ width: 11, height: 11, borderRadius: '50%', background: s.cor, flexShrink: 0 }} />
                    <span style={{ flex: 1, fontSize: 13.5, fontWeight: 500, opacity: s.ativo ? 1 : .5 }}>{s.nome}</span>
                    <span style={{ fontSize: 11, color: MUTED }}>{designacoes.filter(d => d.situacao_id === s.id).length} uso(s)</span>
                    <Switch on={s.ativo} onClick={() => toggleSitAtiva(s)} />
                    <button onClick={() => removerSituacao(s.id)} style={btnDangerIcon} title="Excluir">🗑</button>
                  </div>
                ))}
                {situacoes.length === 0 && <div style={{ fontSize: 12.5, color: MUTED, padding: '8px 0' }}>Nenhum status cadastrado.</div>}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <input value={novaSitNome} onChange={e => setNovaSitNome(e.target.value)} placeholder="Ex.: Vencido, Aguardando envio..." style={inputStyle({ flex: 1 })} />
                <button onClick={addSituacao} style={sm(btnAccent)}>＋ Add</button>
              </div>
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Cor</div>
                <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
                  {CORES_SITUACAO.map(c => (
                    <div key={c} onClick={() => setCorSelecionada(c)} style={{
                      width: 28, height: 28, borderRadius: 8, cursor: 'pointer', background: c,
                      border: corSelecionada === c ? '2.5px solid #fff' : '2.5px solid transparent',
                      boxShadow: corSelecionada === c ? `0 0 0 2.5px ${c}` : 'none',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 12, fontWeight: 900,
                    }}>{corSelecionada === c ? '✓' : ''}</div>
                  ))}
                </div>
              </div>
              <div style={{ fontSize: 11.5, color: MUTED, marginTop: 10, lineHeight: 1.5 }}>Tudo que for cadastrado aqui já aparece como flag na tela de designação, sem mexer no código.</div>
            </ConfigPanel>

            {/* Painel 3: Documentos por setor */}
            <ConfigPanel title="Documentos por setor" subtitle="O que é solicitado dentro de cada tipo de setor — organizado em pastas" wide>
              <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Setor</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {setores.map(s => (
                      <Flag key={s.id} small label={s.nome} on={cfgSetorEfetivo === s.id} onClick={() => setCfgSetorAtual(s.id)} />
                    ))}
                    {setores.length === 0 && <span style={{ fontSize: 12.5, color: MUTED }}>Cadastre um setor primeiro.</span>}
                  </div>
                </div>
                {cfgSetorEfetivo && (
                  <button onClick={() => setModalPastasAberto(true)} style={sm(btnGhost)}>🗂 Alterar conteúdo das pastas</button>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
                <input value={novoDocNome} onChange={e => setNovoDocNome(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') addDocumento() }}
                  placeholder="Nome do documento (ex.: ASO, CRLV, LTCAT...)" style={inputStyle({ flex: 1 })} />
                <button onClick={addDocumento} style={sm(btnAccent)}>＋ Add documento</button>
              </div>
              <div>
                {documentos.filter(d => d.setor_id === cfgSetorEfetivo).length === 0 ? (
                  <div style={{ fontSize: 12.5, color: MUTED, background: '#FAFBFD', border: '1.5px dashed #DFE7F1', borderRadius: RADIUS, padding: 17, textAlign: 'center' }}>
                    Nenhum documento cadastrado neste setor ainda.
                  </div>
                ) : (() => {
                  const pastasDoSetor = pastasDoc.filter(p => p.setor_id === cfgSetorEfetivo).sort((a, b) => a.ordem - b.ordem)
                  const docsDoSetor = documentos.filter(d => d.setor_id === cfgSetorEfetivo)
                  const chip = (d: Documento) => (
                    <div key={d.id} style={{
                      display: 'inline-flex', alignItems: 'center', gap: 8, border: `1.5px solid ${BORDER}`, borderRadius: 10,
                      padding: '7px 10px 7px 12px', fontSize: 12.5, fontWeight: 600, color: TEXT, opacity: d.ativo ? 1 : .45,
                    }}>
                      {d.nome}
                      <Switch on={d.ativo} onClick={() => toggleDocAtivo(d)} />
                      <span onClick={() => removerDocumento(d.id)} style={{ cursor: 'pointer', color: '#C53030', fontWeight: 700 }}>✕</span>
                    </div>
                  )
                  if (pastasDoSetor.length === 0) {
                    return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{docsDoSetor.map(chip)}</div>
                  }
                  const semPasta = docsDoSetor.filter(d => !d.pasta_id || !pastasDoSetor.some(p => p.id === d.pasta_id))
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {pastasDoSetor.map(p => {
                        const docs = docsDoSetor.filter(d => d.pasta_id === p.id)
                        if (docs.length === 0) return null
                        return (
                          <div key={p.id}>
                            <div style={{ fontSize: 11, fontWeight: 700, color: PRIMARY, marginBottom: 7, display: 'flex', alignItems: 'center', gap: 6 }}>
                              🗂 {p.nome} <span style={{ color: MUTED, fontWeight: 500 }}>({docs.length})</span>
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{docs.map(chip)}</div>
                          </div>
                        )
                      })}
                      {semPasta.length > 0 && (
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 700, color: MUTED, marginBottom: 7 }}>Sem pasta ({semPasta.length})</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{semPasta.map(chip)}</div>
                        </div>
                      )}
                    </div>
                  )
                })()}
              </div>
              <div style={{ fontSize: 11.5, color: MUTED, marginTop: 10, lineHeight: 1.5 }}>Ao flegar o setor na designação, só os documentos ativos deste setor aparecem como flag.</div>
            </ConfigPanel>

            {/* Modal: alterar conteúdo das pastas — arrastar documento entre cards ou "+" dentro de um deles */}
            {modalPastasAberto && cfgSetorEfetivo && (() => {
              const pastasDoSetor = pastasDoc.filter(p => p.setor_id === cfgSetorEfetivo).sort((a, b) => a.ordem - b.ordem)
              const docsDoSetor = documentos.filter(d => d.setor_id === cfgSetorEfetivo)
              const semPasta = docsDoSetor.filter(d => !d.pasta_id || !pastasDoSetor.some(p => p.id === d.pasta_id))
              const isDuplicado = (d: Documento) => duplicatasNomesSetor.has(d.nome.trim().toLowerCase())

              function renderDocChip(d: Documento) {
                const destacado = d.id === destaqueDocId
                return (
                  <div
                    key={d.id}
                    draggable
                    onDragStart={() => setDragDocId(d.id)}
                    onDragEnd={() => { setDragDocId(null); setDragSobrePasta(null) }}
                    style={{
                      cursor: 'grab', display: 'flex', alignItems: 'center', gap: 6,
                      background: destacado ? PRIMARY_SOFT : '#fff',
                      border: `${destacado ? 2 : 1}px solid ${destacado ? PRIMARY : isDuplicado(d) ? '#F0B429' : BORDER}`,
                      borderRadius: 8, padding: destacado ? '5px 8px' : '6px 9px', fontSize: 12, fontWeight: 600,
                      opacity: d.ativo ? 1 : .5,
                      boxShadow: destacado ? `0 0 0 3px ${PRIMARY_SOFT}` : 'none',
                      transition: 'background-color 200ms var(--ease-gt3), border-color 200ms var(--ease-gt3), box-shadow 200ms var(--ease-gt3)',
                    }}>
                    <span style={{ color: MUTED, fontSize: 11 }}>⠿</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.nome}</span>
                    {isDuplicado(d) && <span title="Nome repetido em outra pasta deste setor" style={{ color: '#B45309', flexShrink: 0 }}>⚠</span>}
                    <button onClick={() => removerDocumento(d.id)} title="Excluir documento" style={{ ...btnDangerIcon, padding: '2px 4px', fontSize: 12, flexShrink: 0 }}>🗑</button>
                  </div>
                )
              }

              function renderPastaCard({ pastaId, nome, docs, podeEditar }: { pastaId: string | null; nome: string; docs: Documento[]; podeEditar: boolean }) {
                const key = pastaId ?? 'sem-pasta'
                const emDrag = dragSobrePasta === key
                return (
                  <div
                    key={key}
                    onDragOver={e => { e.preventDefault(); setDragSobrePasta(key) }}
                    onDragLeave={() => setDragSobrePasta(prev => prev === key ? null : prev)}
                    onDrop={() => { if (dragDocId) moverDocParaPasta(dragDocId, pastaId); setDragDocId(null); setDragSobrePasta(null) }}
                    style={{
                      border: `1.5px ${emDrag ? 'dashed' : 'solid'} ${emDrag ? PRIMARY : BORDER}`, borderRadius: RADIUS,
                      background: emDrag ? PRIMARY_SOFT : '#FAFCFE', padding: '12px 14px',
                      transition: 'background-color 150ms var(--ease-gt3), border-color 150ms var(--ease-gt3)',
                    }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                      {podeEditar && editPastaId === pastaId ? (
                        <input autoFocus value={editPastaNome} onChange={e => setEditPastaNome(e.target.value)}
                          onBlur={() => { renomearPasta(pastaId as string, editPastaNome); setEditPastaId('') }}
                          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setEditPastaId('') }}
                          style={inputStyle({ flex: 1, padding: '4px 8px', fontSize: 13, fontWeight: 700 })} />
                      ) : (
                        <>
                          <b
                            onClick={() => { if (podeEditar) { setEditPastaId(pastaId as string); setEditPastaNome(nome) } }}
                            title={podeEditar ? 'Clique para renomear' : undefined}
                            style={{ flex: 1, fontSize: 13, color: TEXT, cursor: podeEditar ? 'text' : 'default' }}>
                            {podeEditar ? '🗂 ' : ''}{nome}
                          </b>
                          {podeEditar && (
                            <button onClick={() => { setEditPastaId(pastaId as string); setEditPastaNome(nome) }} title="Renomear pasta" style={{ ...btnDangerIcon, color: PRIMARY }}>✏️</button>
                          )}
                        </>
                      )}
                      <span style={{ fontSize: 11, color: MUTED }}>{docs.length}</span>
                      {podeEditar && <button onClick={() => removerPasta(pastaId as string)} title="Excluir pasta" style={btnDangerIcon}>🗑</button>}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10, minHeight: 34 }}>
                      {docs.length === 0
                        ? <div style={{ fontSize: 11.5, color: MUTED, fontStyle: 'italic', padding: '6px 2px' }}>Arraste documentos pra cá</div>
                        : docs.map(d => renderDocChip(d))}
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input value={novoDocPorPasta[key] || ''} onChange={e => setNovoDocPorPasta(prev => ({ ...prev, [key]: e.target.value }))}
                        onKeyDown={e => { if (e.key === 'Enter') addDocumentoEmPasta(pastaId) }}
                        placeholder="+ documento..." style={inputStyle({ flex: 1, fontSize: 12, padding: '6px 9px' })} />
                      <button onClick={() => addDocumentoEmPasta(pastaId)} style={sm(btnGhost)}>＋</button>
                    </div>
                  </div>
                )
              }

              return (
                <div className="gt3-overlay-fade" onClick={e => { if (e.target === e.currentTarget) { setModalPastasAberto(false); setDestaqueDocId(null) } }}
                  style={{ position: 'fixed', inset: 0, background: 'rgba(14,20,37,.5)', backdropFilter: 'blur(2px)', zIndex: 1000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '40px 20px', overflowY: 'auto' }}>
                  <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 1040, boxShadow: '0 20px 60px rgba(0,0,0,.2)' }}>
                    <div style={{ padding: '16px 24px', borderBottom: `1px solid ${BORDER}`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: PRIMARY }}>🗂 Pastas de {getSetorNome(cfgSetorEfetivo)}</h3>
                        <div style={{ fontSize: 11.5, color: MUTED, marginTop: 3 }}>Arraste um documento de uma pasta pra outra, ou use o &quot;＋&quot; dentro de uma delas</div>
                      </div>
                      <button onClick={() => { setModalPastasAberto(false); setDestaqueDocId(null) }} className="gt3-close-btn" style={{ border: 'none', background: BG, width: 32, height: 32, borderRadius: 8, cursor: 'pointer', fontSize: 15, color: MUTED, flexShrink: 0 }}>✕</button>
                    </div>
                    <div style={{ padding: '20px 24px', maxHeight: '72vh', overflowY: 'auto' }}>
                      {duplicatasNomesSetor.size > 0 && (
                        <div style={{
                          background: '#FFFBF0', border: '1px solid #F0DDB4', borderLeft: '4px solid #D97706', borderRadius: RADIUS,
                          padding: '11px 14px', fontSize: 12.5, color: '#7A5814', marginBottom: 16, display: 'flex', gap: 9, alignItems: 'flex-start',
                        }}>
                          <span>⚠</span>
                          <span>Documento(s) com o mesmo nome em mais de uma pasta: <b>{[...duplicatasNomesSetor].join(', ')}</b>. Considere manter em uma só.</span>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                        <input value={novaPastaNome} onChange={e => setNovaPastaNome(e.target.value)}
                          onKeyDown={e => { if (e.key === 'Enter') addPasta() }}
                          placeholder="Nome da nova pasta (ex.: Anuais)" style={inputStyle({ flex: 1 })} />
                        <button onClick={addPasta} style={btnAccent}>＋ Nova pasta</button>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 14 }}>
                        {pastasDoSetor.map(p => renderPastaCard({ pastaId: p.id, nome: p.nome, docs: docsDoSetor.filter(d => d.pasta_id === p.id), podeEditar: true }))}
                        {renderPastaCard({ pastaId: null, nome: 'Sem pasta', docs: semPasta, podeEditar: false })}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })()}

            {/* Painel 4: Matriz de pertinência */}
            <ConfigPanel title="Matriz de pertinência · usuário × setor" subtitle="Define quem é liberado como responsável ao flegar cada setor" wide>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', padding: '9px 8px 9px 0', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px', color: MUTED, borderBottom: `1px solid ${BORDER}` }}>Usuário</th>
                      {setoresAtivos.map(s => (
                        <th key={s.id} style={{ padding: '9px 8px', fontSize: 10, textTransform: 'uppercase', letterSpacing: '.5px', color: MUTED, borderBottom: `1px solid ${BORDER}`, textAlign: 'center' }}>{s.nome}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {usuarios.map(u => (
                      <tr key={u.id}>
                        <td style={{ padding: '10px 8px 10px 0', fontSize: 13, fontWeight: 600, borderBottom: `1px solid ${BORDER}` }}>
                          {u.nome?.trim() || 'Usuário'}
                          <small style={{ display: 'block', fontWeight: 400, color: MUTED, fontSize: 11 }}>{u.papel || ''}</small>
                        </td>
                        {setoresAtivos.map(s => {
                          const on = pertinencia.some(p => p.setor_id === s.id && p.usuario_id === u.id)
                          return (
                            <td key={s.id} style={{ padding: '10px 8px', textAlign: 'center', borderBottom: `1px solid ${BORDER}` }}>
                              <div style={{ display: 'inline-block' }}><Switch on={on} onClick={() => togglePertinencia(s.id, u.id)} /></div>
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                    {usuarios.length === 0 && (
                      <tr><td colSpan={setoresAtivos.length + 1} style={{ padding: '16px 0', color: MUTED, fontSize: 12.5 }}>Nenhum usuário encontrado.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </ConfigPanel>

            {/* Painel 5: Empresas */}
            <ConfigPanel title="Empresas / Prestadoras" subtitle={`Lista própria deste módulo (${empresas.length}) — e-mail usado no .eml e no "Copiar e-mail"`} wide>
              <input value={empresaBusca} onChange={e => setEmpresaBusca(e.target.value)} placeholder="🔍 Buscar por empresa, contratante ou e-mail..."
                style={inputStyle({ width: '100%', marginBottom: 10 })} />
              <div style={{ maxHeight: 320, overflowY: 'auto', marginBottom: 14, border: `1px solid ${BORDER}`, borderRadius: 8 }}>
                {empresasFiltradas.map(e => editEmpresaId === e.id ? (
                  <div key={e.id} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '8px 10px', borderBottom: `1px solid ${BORDER}`, background: '#FCFDFF', flexWrap: 'wrap' }}>
                    <input value={editNome} onChange={ev => setEditNome(ev.target.value)} placeholder="Razão social / fantasia" style={inputStyle({ flex: 2, minWidth: 160 })} />
                    <input value={editContratante} onChange={ev => setEditContratante(ev.target.value)} placeholder="Contratante" style={inputStyle({ flex: 1, minWidth: 110 })} />
                    <input value={editEmail} onChange={ev => setEditEmail(ev.target.value)} placeholder="e-mail1@x.com;e-mail2@x.com" style={inputStyle({ flex: 2, minWidth: 160 })} />
                    <button onClick={salvarEdicaoEmpresa} style={sm(btnAccent)}>✓ Salvar</button>
                    <button onClick={cancelarEdicaoEmpresa} style={sm(btnGhost)}>Cancelar</button>
                  </div>
                ) : (
                  <div key={e.id} className="gt3-table-row-hover" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '9px 10px', borderBottom: `1px solid ${BORDER}` }}>
                    <div style={{ minWidth: 0 }}>
                      <b style={{ fontSize: 13.5 }}>{e.nome}</b>
                      <div style={{ fontSize: 11.5, color: MUTED, overflowWrap: 'break-word' }}>
                        {e.contratante || '—'} {e.email ? <>· {e.email}</> : <span style={{ color: '#B45309' }}>· e-mail não cadastrado</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                      <button onClick={() => iniciarEdicaoEmpresa(e)} title="Editar" style={{ ...btnDangerIcon, color: PRIMARY }}>✏️</button>
                      <button onClick={() => removerEmpresa(e.id)} style={btnDangerIcon} title="Excluir">🗑</button>
                    </div>
                  </div>
                ))}
                {empresasFiltradas.length === 0 && <div style={{ fontSize: 12.5, color: MUTED, padding: '10px' }}>Nenhuma empresa encontrada.</div>}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input value={novaEmpresaNome} onChange={e => setNovaEmpresaNome(e.target.value)} placeholder="Razão social / fantasia" style={inputStyle({ flex: 2, minWidth: 180 })} />
                <input value={novaEmpresaContratante} onChange={e => setNovaEmpresaContratante(e.target.value)} placeholder="Contratante" style={inputStyle({ flex: 1, minWidth: 130 })} />
                <input value={novaEmpresaEmail} onChange={e => setNovaEmpresaEmail(e.target.value)} placeholder="E-mail * (e-mail1@x.com;e-mail2@x.com)" style={inputStyle({ flex: 2, minWidth: 180 })} />
                <button onClick={addEmpresa} style={sm(btnAccent)}>＋ Add</button>
              </div>
            </ConfigPanel>

            {/* Painel 6: Estrutura do e-mail */}
            <ConfigPanel title="Estrutura do e-mail" subtitle="Assunto, saudação e fechamento — editáveis a qualquer momento, valem para todo e-mail montado pelo módulo" wide>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>
                    Assunto <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>— variável: <code>{'{{empresa}}'}</code></span>
                  </div>
                  <input value={cfgAssunto} onChange={e => setCfgAssunto(e.target.value)} style={inputStyle({ width: '100%' })} />
                </div>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>
                    Saudação (abertura) <span style={{ fontWeight: 500, textTransform: 'none', letterSpacing: 0 }}>— variável: <code>{'{{setores}}'}</code> (fica em negrito, se adapta a 1 ou mais)</span>
                  </div>
                  <textarea value={cfgSaudacao} onChange={e => setCfgSaudacao(e.target.value)} rows={2} style={inputStyle({ width: '100%', resize: 'vertical' })} />
                </div>
                <div>
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: MUTED, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 8 }}>Fechamento</div>
                  <textarea value={cfgFechamento} onChange={e => setCfgFechamento(e.target.value)} rows={2} style={inputStyle({ width: '100%', resize: 'vertical' })} />
                </div>
                <div style={{ fontSize: 11.5, color: MUTED, lineHeight: 1.5 }}>
                  O bloco de setor/documentos (título em negrito+sublinhado com os tópicos) é montado automaticamente a partir do que foi marcado e não é editável aqui.
                </div>
                <div>
                  <button onClick={salvarEmailConfig} disabled={savingConfig} style={{ ...btnAccent, opacity: savingConfig ? .6 : 1 }}>
                    {savingConfig ? 'Salvando...' : '💾 Salvar estrutura'}
                  </button>
                </div>
              </div>
            </ConfigPanel>

          </div>
            )}
          </>
        )}
      </div>

      {/* Marcar retorno da empresa: 1º como retornou, depois texto livre. Só fecha por Cancelar/Salvar. */}
      {retornoForm && (() => {
        const d = designacoes.find(x => x.id === retornoForm.id)
        if (!d) return null
        return (
          <div className="gt3-overlay-fade" style={{ position: 'fixed', inset: 0, background: 'rgba(14,20,37,.5)', backdropFilter: 'blur(2px)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
            <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 440, boxShadow: '0 20px 60px rgba(0,0,0,.2)', padding: 24 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: TEXT, marginBottom: 4 }}>🔁 Retorno da empresa</div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 14 }}>{d.empresa} · como a empresa retornou?</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(Object.keys(RETORNO_TIPO_LABEL) as RetornoTipo[]).map(t => {
                  const sel = retornoForm.tipo === t
                  return (
                    <button key={t} onClick={() => setRetornoForm({ ...retornoForm, tipo: t })}
                      style={{ ...btnGhost, textAlign: 'left', ...(sel ? { background: '#0A7A5E', color: '#fff', border: '1px solid #0A7A5E', fontWeight: 700 } : {}) }}>
                      {RETORNO_TIPO_LABEL[t]}
                    </button>
                  )
                })}
              </div>
              {retornoForm.tipo && (
                <div style={{ marginTop: 14 }}>
                  {retornoForm.tipo === 'ligacao' && !d.ligacao_em && (
                    <div style={{ fontSize: 11.5, color: '#0A7A5E', marginBottom: 6 }}>✓ “Ligação ou WhatsApp” também será marcado neste item.</div>
                  )}
                  <textarea
                    autoFocus
                    value={retornoForm.obs}
                    onChange={e => setRetornoForm({ ...retornoForm, obs: e.target.value })}
                    placeholder="O que a empresa informou? (opcional)"
                    rows={3}
                    maxLength={2000}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: `1px solid ${BORDER}`, fontSize: 13, fontFamily: 'inherit', resize: 'vertical', outline: 'none' }}
                  />
                </div>
              )}
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
                <button onClick={() => setRetornoForm(null)} style={btnGhost}>Cancelar</button>
                <button
                  disabled={!retornoForm.tipo}
                  onClick={() => { if (retornoForm.tipo) void marcarRetorno(d.id, true, retornoForm.tipo, retornoForm.obs) }}
                  style={{ ...btnPrimary, opacity: retornoForm.tipo ? 1 : .5, cursor: retornoForm.tipo ? 'pointer' : 'not-allowed' }}>
                  Salvar retorno
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Resolvido / Doc(s) excluído / Sem definição: observação livre antes de finalizar, ou editando depois. */}
      {finalForm && (() => {
        const d = designacoes.find(x => x.id === finalForm.id)
        if (!d) return null
        const resolvido = finalForm.tratativa === 'resolvido'
        const semDef = finalForm.tratativa === 'sem_definicao'
        const cor = TRAT_COLORS[finalForm.tratativa]
        return (
          <div className="gt3-overlay-fade" style={{ position: 'fixed', inset: 0, background: 'rgba(14,20,37,.5)', backdropFilter: 'blur(2px)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
            <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 480, boxShadow: '0 20px 60px rgba(0,0,0,.2)', padding: 24 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: TEXT, marginBottom: 4 }}>
                {resolvido ? '✔ Resolvido' : semDef ? '❔ Sem definição' : '🗑 Doc(s) excluído'}
              </div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 14 }}>
                {d.empresa} · {finalForm.editando
                  ? 'observação do item finalizado'
                  : resolvido ? 'como foi resolvido?' : semDef ? 'alguma observação? Isso finaliza o item.' : 'alguma observação sobre a exclusão? Isso finaliza o item.'}
              </div>
              <textarea
                autoFocus
                value={finalForm.obs}
                onChange={e => setFinalForm({ ...finalForm, obs: e.target.value })}
                placeholder={resolvido ? 'Descreva como foi resolvido (opcional)' : 'Observação adicional (opcional)'}
                rows={4}
                maxLength={2000}
                style={{ width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: 8, border: `1px solid ${BORDER}`, fontSize: 13, fontFamily: 'inherit', resize: 'vertical', outline: 'none' }}
              />
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
                <button onClick={() => setFinalForm(null)} style={btnGhost}>Cancelar</button>
                <button
                  onClick={() => {
                    if (finalForm.editando) void salvarObsFinalizacao(d.id, finalForm.obs)
                    else void mudarTratativa(d.id, finalForm.tratativa, finalForm.obs)
                  }}
                  style={{ ...btnPrimary, background: cor }}>
                  {finalForm.editando ? 'Salvar observação' : resolvido ? 'Marcar como resolvido' : semDef ? 'Marcar sem definição' : 'Marcar doc(s) excluído'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Atalho: empresa não cadastrada */}
      {cadRapido && (
        <div className="gt3-overlay-fade" style={{ position: 'fixed', inset: 0, background: 'rgba(14,20,37,.5)', backdropFilter: 'blur(2px)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div className="gt3-drop-in" style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 480, boxShadow: '0 20px 60px rgba(0,0,0,.2)', padding: 24 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: TEXT, marginBottom: 6 }}>⚠️ Empresa não cadastrada</div>
            <div style={{ fontSize: 13, color: MUTED, marginBottom: 16 }}>
              &quot;{cadRapido.nome}&quot; não existe no cadastro. Cadastre agora para o e-mail já ir na designação (o e-mail da empresa é obrigatório).
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input value={cadRapido.nome} onChange={e => setCadRapido({ ...cadRapido, nome: e.target.value })} placeholder="Razão social / fantasia" style={inputStyle({ width: '100%' })} />
              <input value={cadRapido.email} onChange={e => setCadRapido({ ...cadRapido, email: e.target.value })} placeholder="E-mail da empresa * (e-mail1@x.com;e-mail2@x.com)" style={inputStyle({ width: "100%" })} />
            </div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
              <button onClick={() => setCadRapido(null)} style={btnGhost}>Continuar sem cadastrar</button>
              <button onClick={salvarCadRapido} disabled={cadRapidoSaving} style={btnAccent}>{cadRapidoSaving ? 'Salvando...' : 'Cadastrar empresa'}</button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      <div style={{
        position: 'fixed', bottom: 24, left: '50%', transform: `translateX(-50%) translateY(${toast.show ? 0 : 20}px)`,
        background: TEXT, color: '#fff', padding: '11px 20px', borderRadius: 999, fontSize: 13, fontWeight: 500,
        boxShadow: '0 8px 24px rgba(20,30,60,.12)', opacity: toast.show ? 1 : 0, transition: 'all .25s', zIndex: 60,
        display: 'flex', alignItems: 'center', gap: 8, pointerEvents: 'none',
      }}>
        <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#4ADE80', flexShrink: 0 }} />
        {toast.msg}
      </div>
    </div>
  )
}

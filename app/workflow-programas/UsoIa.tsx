'use client'

import { useState } from 'react'
import { ORIGEM_LABEL, resumoUsoIa, type OrigemIa, type UsoIaRegistro } from '../lib/uso-ia'

const LINE = '#E2E8F2', TX = '#1B2432', MU = '#6B7A90', P = '#2A4F96', OK = '#1E9E6A'
const COR: Record<OrigemIa, { bg: string; fg: string }> = {
  claude: { bg: '#E8EEF9', fg: P }, manual: { bg: '#FBF4E6', fg: '#8A6A22' }, nao_identificado: { bg: '#EEF1F5', fg: '#54617A' },
}
const campo: React.CSSProperties = { width: '100%', padding: '8px 10px', borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13, fontFamily: 'inherit', background: '#fff', color: TX }
const rotulo: React.CSSProperties = { display: 'block', fontSize: 11, textTransform: 'uppercase', letterSpacing: '.06em', color: MU, marginBottom: 5, fontWeight: 600 }

export function SeloIa({ r }: { r: Pick<UsoIaRegistro, 'origem' | 'itens_alterados'> }) {
  const ajuste = r.origem !== 'claude' || r.itens_alterados === null ? ''
    : r.itens_alterados ? ` · com ajuste (${r.itens_alterados})` : ' · sem ajuste'
  return (
    <span style={{ display: 'inline-block', whiteSpace: 'nowrap', padding: '2px 9px', borderRadius: 99, fontSize: 11.5, fontWeight: 600, background: COR[r.origem].bg, color: COR[r.origem].fg }}>
      {ORIGEM_LABEL[r.origem]}{ajuste}
    </span>
  )
}

export function ContadorIa({ lista }: { lista: Pick<UsoIaRegistro, 'origem' | 'itens_alterados'>[] }) {
  const s = resumoUsoIa(lista)
  return (
    <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
      {[
        { l: 'Total de análises', v: s.total },
        { l: 'Com Claude', v: s.claude },
        { l: 'Manuais', v: s.manual },
        { l: 'Não identificadas', v: s.naoIdentificado },
        { l: 'Uso de IA', v: s.percentual === null ? '—' : s.percentual + '%' },
        { l: 'Tiveram ajuste', v: s.comAjuste },
      ].map(c => (
        <div key={c.l} style={{ flex: 1, minWidth: 130, background: '#fff', border: `1px solid ${LINE}`, borderRadius: 10, padding: '12px 14px' }}>
          <b style={{ display: 'block', fontSize: 22, lineHeight: 1.2, color: c.l === 'Uso de IA' ? OK : TX }}>{c.v}</b>
          <span style={{ fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.05em', color: MU }}>{c.l}</span>
        </div>
      ))}
    </div>
  )
}

export type LinhaUsoIa = UsoIaRegistro & { avaliador: string }

export default function PainelUsoIa({ linhas, contratantes }: { linhas: LinhaUsoIa[]; contratantes: { id: string; nome: string }[] }) {
  const [de, setDe] = useState('')
  const [ate, setAte] = useState('')
  const [contratante, setContratante] = useState('')
  const [avaliador, setAvaliador] = useState('')

  const avaliadores = Array.from(new Set(linhas.map(l => l.avaliador))).sort((a, b) => a.localeCompare(b))
  const lista = linhas.filter(l =>
    (!de || l.data_final >= de) && (!ate || l.data_final <= ate)
    && (!contratante || l.contratante_ids.includes(contratante))
    && (!avaliador || l.avaliador === avaliador))
  const porAvaliador = avaliadores
    .map(nome => ({ nome, ...resumoUsoIa(lista.filter(l => l.avaliador === nome)) }))
    .filter(a => a.total)
    .sort((a, b) => b.total - a.total)

  return (
    <div>
      <div style={{ fontSize: 13, color: MU, marginBottom: 14 }}>Análises finalizadas, pela data de finalização. O percentual considera só Claude e manuais.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 12, marginBottom: 14, background: '#fff', border: `1px solid ${LINE}`, borderRadius: 10, padding: '16px 18px' }}>
        <label><span style={rotulo}>De</span><input type="date" style={campo} value={de} onChange={e => setDe(e.target.value)} /></label>
        <label><span style={rotulo}>Até</span><input type="date" style={campo} value={ate} onChange={e => setAte(e.target.value)} /></label>
        <label><span style={rotulo}>Contratante</span>
          <select style={campo} value={contratante} onChange={e => setContratante(e.target.value)}>
            <option value="">Todas</option>
            {contratantes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </label>
        <label><span style={rotulo}>Avaliador</span>
          <select style={campo} value={avaliador} onChange={e => setAvaliador(e.target.value)}>
            <option value="">Todos</option>
            {avaliadores.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
      </div>
      <ContadorIa lista={lista} />
      <div style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 10, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr>{['Avaliador', 'Total', 'Com Claude', 'Manuais', 'Não identificadas', 'Uso de IA', 'Com ajuste'].map(h => (
            <th key={h} style={{ fontSize: 11, textTransform: 'uppercase', color: MU, textAlign: 'left', padding: '9px 10px', borderBottom: `1px solid ${LINE}` }}>{h}</th>
          ))}</tr></thead>
          <tbody>
            {porAvaliador.map(a => (
              <tr key={a.nome}>
                {[a.nome, a.total, a.claude, a.manual, a.naoIdentificado, a.percentual === null ? '—' : a.percentual + '%', a.comAjuste].map((v, i) => (
                  <td key={i} style={{ padding: 10, borderBottom: `1px solid ${LINE}` }}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11.5, color: MU, marginTop: 8 }}>“(criou)” = análise antiga sem registro de quem finalizou; aparece quem criou o registro.</div>
    </div>
  )
}

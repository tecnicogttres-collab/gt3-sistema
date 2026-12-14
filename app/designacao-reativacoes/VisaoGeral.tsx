'use client'

// Visão geral: filtros, indicadores por área, desmembramento dos ajustes, por colaborador e lista.

import { useRea, Avatar, Barra, Vazio, ListaPorDia } from './comum'
import {
  AREAS, AREA_KEYS, ST, chaveStatus, contar, estaAtiva, norm, pct, ymd,
  type Area, type Frente, type Reativacao, type StatusChave,
} from '../lib/reativacoes'

export type Filtros = { q: string; de: string; ate: string; area: '' | Area; st: '' | StatusChave; resp: string; ajuste: string }
export const FILTROS_VAZIOS: Filtros = { q: '', de: '', ate: '', area: '', st: '', resp: '', ajuste: '' }
export type EstadoVG = { f: Filtros; inclNA: boolean; view: 'colab' | 'lista'; lista: 'ativas' | 'hist' | 'todas'; sel: string | null }
export const VG_INICIAL: EstadoVG = { f: FILTROS_VAZIOS, inclNA: true, view: 'colab', lista: 'ativas', sel: null }

type Item = { r: Reativacao; f: Frente }

function Indicador({ titulo, itens, inclNA, total }: { titulo: string; itens: Item[]; inclNA: boolean; total?: boolean }) {
  const t = contar(itens.map(i => i.f), inclNA)
  const nadaPuro = inclNA ? t.nada - t.na : t.nada
  // O número grande destaca a categoria que predomina; a outra vira o número menor.
  const cats = [
    { n: t.feito, label: 'fez ajustes', c: ST.feito.c },
    { n: nadaPuro, label: 'nada a ser feito', c: ST.nada.c },
    ...(inclNA ? [{ n: t.na, label: 'não aplicável', c: ST.na.c }] : []),
  ].sort((a, b) => b.n - a.n)
  const [maior, segunda] = cats
  return (
    <div className={`kp${total ? ' tot' : ''}`}>
      <div className="kh">{titulo}<small>{t.tot} finalizada(s)</small></div>
      <div className="kbig">
        <div><b style={{ color: maior.c }}>{pct(maior.n, t.tot)}</b><span>{maior.label} ({maior.n} de {t.tot} finalizadas)</span></div>
        {segunda && segunda.n > 0 && <div className="c2"><b style={{ color: segunda.c }}>{pct(segunda.n, t.tot)}</b><span>{segunda.label}</span></div>}
      </div>
      <Barra total={t.tot} partes={[[nadaPuro, ST.nada.c], [inclNA ? t.na : 0, ST.na.c], [t.feito, ST.feito.c]]} />
      <div className="kl">
        <span>✔ {t.feito} fez ajustes</span>
        <span>∅ {t.nada} nada feito{t.na > 0 && <span className="mut"> ({t.na} N/A{inclNA ? '' : ' fora do cálculo'})</span>}</span>
      </div>
    </div>
  )
}

/** % por reativação (não por frente). As criadas antes do campo ficam fora do cálculo. */
function Atividade({ itens }: { itens: Item[] }) {
  const rs = [...new Set(itens.map(i => i.r))]
  const sim = rs.filter(r => r.alterou_atividade === true).length
  const nao = rs.filter(r => r.alterou_atividade === false).length
  const tot = sim + nao
  const sem = rs.length - tot
  return (
    <section className="pnl ajw">
      <div className="row">
        <h3>🏭 Alteração de atividade</h3><span className="sp1" />
        <span className="meta">{tot} reativação(ões) informada(s){sem > 0 && ` · ${sem} sem informação, fora do %`}</span>
      </div>
      <div style={{ margin: '10px 0 0' }}><Barra total={tot} partes={[[sim, ST.feito.c], [nao, ST.na.c]]} /></div>
      <div className="kl">
        <span><i className="lg" style={{ background: ST.feito.c }} />Alterou atividade: {sim} ({pct(sim, tot)})</span>
        <span><i className="lg" style={{ background: ST.na.c }} />Não alterou: {nao} ({pct(nao, tot)})</span>
      </div>
    </section>
  )
}

function Desmembramento({ itens, inclNA, ativo, onFiltrar }: { itens: Item[]; inclNA: boolean; ativo: string; onFiltrar: (k: string) => void }) {
  const { tipos } = useRea()
  const nomeDe = (id: string) => tipos.find(t => t.id === id)?.nome ?? ''
  const comAjuste = (l: Item[]) => l.filter(i => i.f.status === 'feito')
  const finalizadas = (l: Item[]) => l.filter(i => i.f.status !== 'pendente' && (inclNA || !i.f.nao_aplicavel)).length

  type Linha = { k: string; nome: string; q: number; off: boolean }
  const coluna = (titulo: string, l: Item[], linhas: Linha[], total?: boolean) => {
    const n = comAjuste(l).length
    const visiveis = linhas.filter(x => !x.off || x.q).sort((a, b) => b.q - a.q || a.nome.localeCompare(b.nome, 'pt-BR'))
    return (
      <div key={titulo} className={`ajc${total ? ' tot' : ''}`}>
        <h4>{titulo}</h4>
        <div className="meta">{n} frente(s) com ajuste · {pct(n, finalizadas(l))} das finalizadas</div>
        {visiveis.length === 0 && <div className="meta" style={{ padding: 6 }}>Nenhuma opção</div>}
        {visiveis.map(x => (
          <button key={x.k} className={`ajr${ativo === x.k ? ' on' : ''}${x.off ? ' off' : ''}`} title="Clique para filtrar" onClick={() => onFiltrar(x.k)}>
            <span>{x.nome}{x.off && <small> (inativa)</small>}</span>
            <span className="ab"><i style={{ width: `${n ? (x.q / n) * 100 : 0}%` }} /></span>
            <b>{x.q}</b><span className="ap">{pct(x.q, n)}</span>
          </button>
        ))}
      </div>
    )
  }

  // Total: soma opções de mesmo nome das duas frentes
  const porNome = new Map<string, Linha>()
  for (const t of tipos) {
    const k = norm(t.nome)
    const atual = porNome.get(k) ?? { k, nome: t.nome, off: true, q: comAjuste(itens).filter(i => i.f.ajustes.some(id => norm(nomeDe(id)) === k)).length }
    if (t.ativo) atual.off = false
    porNome.set(k, atual)
  }

  return (
    <section className="pnl ajw">
      <div className="row">
        <h3>🧩 O que foi feito nos “Fiz ajustes”</h3><span className="sp1" />
        <span className="meta">% sobre as frentes com ajuste · uma frente pode ter mais de um ajuste, então a soma passa de 100% · clique numa linha para filtrar</span>
      </div>
      <div className="ajg">
        {AREA_KEYS.map(a => {
          const l = itens.filter(i => i.f.area === a)
          return coluna(`${AREAS[a].ic} ${AREAS[a].curto}`, l, tipos.filter(t => t.area === a).map(t => ({
            k: norm(t.nome), nome: t.nome, off: !t.ativo, q: comAjuste(l).filter(i => i.f.ajustes.includes(t.id)).length,
          })))
        })}
        {coluna('📊 Total (opções de mesmo nome somadas)', itens, [...porNome.values()], true)}
      </div>
    </section>
  )
}

export default function VisaoGeral({ vg, setVg }: { vg: EstadoVG; setVg: React.Dispatch<React.SetStateAction<EstadoVG>> }) {
  const { rea, tipos, usuarios, empresa, nome, pert } = useRea()
  const { f, inclNA, sel } = vg
  const setF = (p: Partial<Filtros>) => setVg(v => ({ ...v, f: { ...v.f, ...p } }))
  const nFiltros = Object.values(f).filter(Boolean).length

  const q = norm(f.q)
  const itens: Item[] = []
  for (const r of rea) {
    if (f.de && r.data_reativacao < f.de) continue
    if (f.ate && r.data_reativacao > f.ate) continue
    if (q) {
      const e = empresa(r.empresa_id)
      if (!norm([e?.nome, e?.contratante, r.obs, ...AREA_KEYS.map(a => r.frentes[a].responsavel_id ? nome(r.frentes[a].responsavel_id) : '')].join(' ')).includes(q)) continue
    }
    for (const a of AREA_KEYS) {
      const fr = r.frentes[a]
      if (f.area && f.area !== a) continue
      if (f.resp && fr.responsavel_id !== f.resp) continue
      if (f.st && chaveStatus(fr) !== f.st) continue
      if (f.ajuste && !(fr.status === 'feito' && fr.ajustes.some(id => norm(tipos.find(t => t.id === id)?.nome) === f.ajuste))) continue
      itens.push({ r, f: fr })
    }
  }

  const ehPertinente = (id: string) => !!(pert(id)?.empresa || pert(id)?.pessoas)
  const pessoas = usuarios
    .filter(u => u.ativo && (ehPertinente(u.id) || itens.some(i => i.f.responsavel_id === u.id)))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  const periodo = (dias: number | 'mes') => {
    const hoje = new Date()
    const de = dias === 'mes' ? new Date(hoje.getFullYear(), hoje.getMonth(), 1) : new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - (dias - 1))
    setF({ de: ymd(de), ate: ymd(hoje) })
  }
  const filtrarAjuste = (k: string) => setVg(v => ({ ...v, f: { ...v.f, ajuste: v.f.ajuste === k ? '' : k }, view: 'lista', lista: 'todas', sel: null }))

  const indicadores = (l: Item[], titulos: [string, string, string]) => (
    <div className="kps">
      <Indicador titulo={titulos[0]} itens={l.filter(i => i.f.area === 'empresa')} inclNA={inclNA} />
      <Indicador titulo={titulos[1]} itens={l.filter(i => i.f.area === 'pessoas')} inclNA={inclNA} />
      <Indicador titulo={titulos[2]} itens={l} inclNA={inclNA} total />
    </div>
  )

  let corpo: React.ReactNode
  if (sel) {
    const dela = itens.filter(i => i.f.responsavel_id === sel)
    const rs = [...new Set(dela.map(i => i.r))]
    const temPendente = (r: Reativacao) => AREA_KEYS.some(a => r.frentes[a].responsavel_id === sel && r.frentes[a].status === 'pendente')
    const feitas = rs.filter(r => !temPendente(r))
    corpo = (
      <>
        <div className="sech">
          <button className="btn2 sm" onClick={() => setVg(v => ({ ...v, sel: null }))}>← Voltar para todos</button>
          <h3><Avatar id={sel} /> {nome(sel)}</h3>
        </div>
        {indicadores(dela, ['🏢 Empresa', '👷 Pessoas + PGR', '📊 Total da pessoa'])}
        <Atividade itens={dela} />
        <Desmembramento itens={dela} inclNA={inclNA} ativo={f.ajuste} onFiltrar={filtrarAjuste} />
        {rs.length === 0 ? <Vazio>Nada no recorte atual</Vazio> : (
          <>
            <ListaPorDia lista={rs.filter(temPendente)} />
            {feitas.length > 0 && (
              <>
                <h3 className="mut" style={{ margin: '22px 0 0', fontSize: 14 }}>🕘 Já revisadas por {nome(sel).split(' ')[0]}</h3>
                <ListaPorDia lista={feitas} />
              </>
            )}
          </>
        )}
      </>
    )
  } else {
    const rs = [...new Set(itens.map(i => i.r))]
    const ativas = rs.filter(estaAtiva)
    const historico = rs.filter(r => !estaAtiva(r))
    const lista = vg.lista === 'ativas' ? ativas : vg.lista === 'hist' ? historico : rs
    corpo = (
      <>
        {indicadores(itens, ['🏢 Docs de empresa', '👷 Pessoas + PGR/PCMSO/LTCAT', '📊 Total'])}
        <Atividade itens={itens} />
        <Desmembramento itens={itens} inclNA={inclNA} ativo={f.ajuste} onFiltrar={filtrarAjuste} />
        <div className="sech">
          <div className="seg">
            <button className={vg.view === 'colab' ? 'on' : ''} onClick={() => setVg(v => ({ ...v, view: 'colab' }))}>👥 Por colaborador</button>
            <button className={vg.view === 'lista' ? 'on' : ''} onClick={() => setVg(v => ({ ...v, view: 'lista' }))}>📋 Lista de reativações</button>
          </div>
          <span className="sp1" />
          {vg.view === 'colab' ? <span className="mut" style={{ fontSize: 13 }}>Clique num colaborador para ver as empresas</span> : (
            <div className="seg">
              <button className={vg.lista === 'ativas' ? 'on' : ''} onClick={() => setVg(v => ({ ...v, lista: 'ativas' }))}>Ativas ({ativas.length})</button>
              <button className={vg.lista === 'hist' ? 'on' : ''} onClick={() => setVg(v => ({ ...v, lista: 'hist' }))}>🕘 Histórico ({historico.length})</button>
              <button className={vg.lista === 'todas' ? 'on' : ''} onClick={() => setVg(v => ({ ...v, lista: 'todas' }))}>Todas ({rs.length})</button>
            </div>
          )}
        </div>
        {vg.view === 'lista' ? (lista.length ? <ListaPorDia lista={lista} /> : <Vazio>Nenhuma reativação no recorte</Vazio>) : (
          pessoas.length === 0 ? <Vazio>Ninguém marcado na matriz de pertinência (aba Configurações)</Vazio> : (
            <div className="cg">
              {pessoas.map(u => {
                const dela = itens.filter(i => i.f.responsavel_id === u.id)
                const t = contar(dela.map(i => i.f), inclNA)
                const areas = [pert(u.id)?.empresa && '🏢 Empresa', pert(u.id)?.pessoas && '👷 Pessoas + PGR'].filter(Boolean).join(' · ')
                return (
                  <button key={u.id} className={`cc${dela.length ? '' : ' zero'}`} onClick={() => setVg(v => ({ ...v, sel: u.id }))}>
                    <div className="n"><Avatar id={u.id} /><div>{u.nome}<small>{areas || u.papel}</small></div><span className="ar">→</span></div>
                    <div className="ln">
                      <span>🏢 {dela.filter(i => i.f.area === 'empresa').length}</span>
                      <span>👷 {dela.filter(i => i.f.area === 'pessoas').length}</span>
                      <span style={{ color: ST.feito.c }}>✔ {t.feito}</span>
                      <span style={{ color: ST.nada.c }}>∅ {t.nada}</span>
                    </div>
                    <Barra total={t.tot} partes={[[t.nada, ST.nada.c], [t.feito, ST.feito.c]]} />
                    <div className="pc">
                      <span>com ação <b>{pct(t.feito, t.fin)}</b></span><span><b>{t.tot}</b> finalizada(s)</span>
                    </div>
                  </button>
                )
              })}
            </div>
          )
        )}
      </>
    )
  }

  return (
    <div style={{ maxWidth: 1180 }}>
      <div className="pnl flt">
        <div className="r1">
          <input className="in q" value={f.q} onChange={e => setF({ q: e.target.value })} placeholder="🔎 Buscar empresa, contratante, observação ou responsável" />
          <button className="btn2 sm" onClick={() => setF(FILTROS_VAZIOS)}>Limpar filtros{nFiltros ? ` (${nFiltros})` : ''}</button>
        </div>
        <div className="r1">
          <label>De <input className="in" type="date" value={f.de} onChange={e => setF({ de: e.target.value })} /></label>
          <label>Até <input className="in" type="date" value={f.ate} onChange={e => setF({ ate: e.target.value })} /></label>
          <button className="btn2 sm" onClick={() => periodo(7)}>7 dias</button>
          <button className="btn2 sm" onClick={() => periodo(30)}>30 dias</button>
          <button className="btn2 sm" onClick={() => periodo('mes')}>Este mês</button>
          <select className="in" value={f.area} onChange={e => setF({ area: e.target.value as Filtros['area'] })}>
            <option value="">Todas as áreas</option>
            {AREA_KEYS.map(a => <option key={a} value={a}>{AREAS[a].ic} {AREAS[a].curto}</option>)}
          </select>
          <select className="in" value={f.st} onChange={e => setF({ st: e.target.value as Filtros['st'] })}>
            <option value="">Todos os status</option>
            {(Object.keys(ST) as StatusChave[]).map(k => <option key={k} value={k}>{ST[k].ic} {ST[k].n}</option>)}
          </select>
          <select className="in" value={f.resp} onChange={e => setF({ resp: e.target.value })}>
            <option value="">Todos os responsáveis</option>
            {usuarios.filter(u => u.ativo && (ehPertinente(u.id) || rea.some(r => AREA_KEYS.some(a => r.frentes[a].responsavel_id === u.id))))
              .map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
        </div>
        {f.ajuste && (
          <div>
            <span className="tag">🧩 Só frentes com o ajuste “{tipos.find(t => norm(t.nome) === f.ajuste)?.nome ?? f.ajuste}”
              <button className="icob" style={{ width: 24, height: 24 }} onClick={() => setF({ ajuste: '' })} aria-label="Remover filtro">✕</button>
            </span>
          </div>
        )}
        <label className="ck">
          <input type="checkbox" checked={inclNA} onChange={e => setVg(v => ({ ...v, inclNA: e.target.checked }))} /> Contar “Não aplicável” como nada feito nos percentuais
        </label>
      </div>
      {corpo}
    </div>
  )
}

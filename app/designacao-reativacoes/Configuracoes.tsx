'use client'

// Configurações: matriz de pertinência, tipos de ajuste, empresas (base compartilhada) e regras.

import { useState } from 'react'
import { useRea, Avatar, Modal } from './comum'
import { AREAS, AREA_KEYS, norm, type AjusteTipo, type Area, type Empresa, type Pertinencia } from '../lib/reativacoes'

const API = '/api/designacao-reativacoes'
const API_EMPRESAS = '/api/designacao-reprovados/empresas'
const PAGINA = 100

/** Cadastro/edição na base compartilhada (mesmas rotas da Designação de Reprovados). */
export function ModalEmpresa({ empresa, nomeInicial, onSalva }: { empresa?: Empresa; nomeInicial?: string; onSalva?: (e: Empresa) => void }) {
  const { empresas, chamar, toast } = useRea()
  const [nome, setNome] = useState(empresa?.nome ?? nomeInicial ?? '')
  const [contratante, setContratante] = useState(empresa?.contratante ?? '')
  const [email, setEmail] = useState(empresa?.email ?? '')
  const contratantes = [...new Set(empresas.map(e => e.contratante).filter(Boolean))].sort()
  return (
    <Modal titulo={empresa ? '✏️ Editar empresa' : '🏭 Cadastrar empresa'} okLabel="Salvar" onOk={async () => {
      const n = nome.trim()
      const emails = email.split(/[;,]/).map(s => s.trim()).filter(Boolean)
      if (n.length < 2) return 'Informe o nome (mín. 2 letras).'
      if (empresas.some(e => e.id !== empresa?.id && norm(e.nome) === norm(n))) return 'Já existe uma empresa com esse nome.'
      const ruim = emails.find(x => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))
      if (ruim) return `E-mail inválido: ${ruim}`
      const { erro, data } = await chamar(empresa ? `${API_EMPRESAS}/${empresa.id}` : API_EMPRESAS, empresa ? 'PATCH' : 'POST',
        { nome: n, contratante: contratante.trim(), email: emails.join('; ') })
      if (erro) return erro
      onSalva?.(data as Empresa)
      toast(empresa ? 'Empresa atualizada' : 'Empresa cadastrada na base compartilhada')
    }}>
      <div className="share" style={{ marginBottom: 4 }}>🔗 Fica disponível também na Designação de Reprovados.</div>
      <label>Razão social / fantasia *</label>
      <input className="in" autoFocus value={nome} onChange={e => setNome(e.target.value)} />
      <label>Contratante</label>
      <input className="in" list="reaContratantes" value={contratante} onChange={e => setContratante(e.target.value)} />
      <datalist id="reaContratantes">{contratantes.map(c => <option key={c} value={c} />)}</datalist>
      <label>E-mails <small className="mut">(separe por ;)</small></label>
      <input className="in" value={email} onChange={e => setEmail(e.target.value)} placeholder="contato@empresa.com.br; rh@empresa.com.br" />
    </Modal>
  )
}

function ModalRenomear({ tipo }: { tipo: AjusteTipo }) {
  const { chamar, toast } = useRea()
  const [nome, setNome] = useState(tipo.nome)
  return (
    <Modal titulo="✏️ Renomear opção" okLabel="Salvar" onOk={async () => {
      const { erro } = await chamar(`${API}/tipos/${tipo.id}`, 'PATCH', { nome })
      if (erro) return erro
      toast('Opção renomeada')
    }}>
      <label>{AREAS[tipo.area].nome}</label>
      <input className="in" autoFocus maxLength={80} value={nome} onChange={e => setNome(e.target.value)} />
      <p className="meta">O novo nome vale também para as frentes que já usaram esta opção.</p>
    </Modal>
  )
}

function CaixaTipos({ area }: { area: Area }) {
  const { rea, tipos, gestao, chamar, toast, abrirModal } = useRea()
  const [novo, setNovo] = useState('')
  const usos = (id: string) => rea.reduce((n, r) => n + AREA_KEYS.filter(a => r.frentes[a].ajustes.includes(id)).length, 0)

  async function incluir() {
    const { erro, data } = await chamar(`${API}/tipos`, 'POST', { area, nome: novo })
    if (erro) { toast(erro); return }
    setNovo('')
    toast(`Opção “${(data as AjusteTipo).nome}” incluída`)
  }
  async function alternar(t: AjusteTipo) {
    const { erro } = await chamar(`${API}/tipos/${t.id}`, 'PATCH', { ativo: !t.ativo })
    toast(erro ?? `“${t.nome}” ${t.ativo ? 'desativada' : 'ativada'}`)
  }
  function excluir(t: AjusteTipo) {
    const n = usos(t.id)
    abrirModal(n ? (
      <Modal titulo="Opção em uso" okLabel={t.ativo ? 'Desativar' : 'Entendi'} onOk={async () => { if (t.ativo) await alternar(t) }}>
        <p>“{t.nome}” já foi marcada em {n} frente(s). Desative em vez de excluir, assim o histórico e os percentuais continuam certos.</p>
      </Modal>
    ) : (
      <Modal titulo="🗑 Excluir opção" okLabel="Excluir" danger onOk={async () => {
        const { erro } = await chamar(`${API}/tipos/${t.id}`, 'DELETE')
        if (erro) return erro
        toast('Opção excluída')
      }}>
        <p>Excluir “{t.nome}”? Ela nunca foi usada.</p>
      </Modal>
    ))
  }

  return (
    <div className="fbox">
      <h4>{AREAS[area].ic} {AREAS[area].nome}</h4>
      <table>
        <thead><tr><th>Opção</th><th className="c">Usos</th><th className="c">Ativa</th><th /></tr></thead>
        <tbody>
          {tipos.filter(t => t.area === area).map(t => (
            <tr key={t.id}>
              <td className={t.ativo ? '' : 'mut'}>{t.nome}</td>
              <td className="c">{usos(t.id)}</td>
              <td className="c"><button className={`tg${t.ativo ? ' on' : ''}`} disabled={!gestao} onClick={() => void alternar(t)} aria-label="Ativar ou desativar" /></td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {gestao && (
                  <>
                    <button className="icob" title="Renomear" onClick={() => abrirModal(<ModalRenomear tipo={t} />)}>✏️</button>
                    <button className="icob" title="Excluir" onClick={() => excluir(t)}>🗑</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="addr">
        <input className="in" maxLength={80} value={novo} onChange={e => setNovo(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') void incluir() }} placeholder={`Nova opção para ${AREAS[area].curto.toLowerCase()}`} />
        <button className="btn sm" onClick={() => void incluir()}>+ Incluir</button>
      </div>
    </div>
  )
}

export default function Configuracoes() {
  const { rea, usuarios, empresas, gestao, pert, chamar, toast, abrirModal } = useRea()
  const [busca, setBusca] = useState('')
  const [limite, setLimite] = useState(PAGINA)
  const q = norm(busca)
  const filtradas = empresas.filter(e => !q || norm(`${e.nome} ${e.contratante} ${e.email}`).includes(q))
  const pendencias = (id: string) => rea.reduce((n, r) => n + AREA_KEYS.filter(a => r.frentes[a].responsavel_id === id && r.frentes[a].status === 'pendente').length, 0)
  const usoEmpresa = (id: string) => rea.filter(r => r.empresa_id === id).length

  const COLUNAS: [keyof Omit<Pertinencia, 'usuario_id'>, string, string][] = [
    ['pode_designar', '✍️ Pode designar', 'pode designar'],
    ['empresa', '🏢 Docs de empresa', 'Docs de empresa'],
    ['pessoas', '👷 Pessoas + PGR/PCMSO/LTCAT', 'Pessoas + PGR'],
  ]

  async function marcar(id: string, nome: string, campo: keyof Omit<Pertinencia, 'usuario_id'>, rotulo: string) {
    const valor = !pert(id)?.[campo]
    const { erro } = await chamar(`${API}/pertinencia`, 'POST', { usuario_id: id, campo, valor })
    toast(erro ?? `${nome}: ${rotulo} ${valor ? 'ativado' : 'desativado'}`)
  }

  function excluirEmpresa(e: Empresa) {
    const n = usoEmpresa(e.id)
    abrirModal(n ? (
      <Modal titulo="Não é possível excluir" okLabel="Entendi" onOk={() => {}}>
        <p><b>{e.nome}</b> está em {n} reativação(ões). Exclua ou altere essas reativações antes.</p>
      </Modal>
    ) : (
      <Modal titulo="🗑 Excluir empresa" okLabel="Excluir" danger onOk={async () => {
        const { erro } = await chamar(`${API_EMPRESAS}/${e.id}`, 'DELETE')
        if (erro) return erro
        toast('Empresa excluída')
      }}>
        <p>Excluir <b>{e.nome}</b> da base compartilhada? Ela some também da Designação de Reprovados.</p>
      </Modal>
    ))
  }

  return (
    <div className="cfg" style={{ maxWidth: 1180 }}>
      <section className="pnl">
        <h3>👥 Matriz de pertinência</h3>
        <p className="sub">Quem pode designar é marcado aqui{!gestao && <b> (somente gestor e admin)</b>}. As colunas <b>Docs de empresa</b> e <b>Pessoas + PGR</b> vêm da matriz da Designação de Reprovados (setores Empresas e Pessoas) e se alteram lá. Exceção: Rodrigo Balem não entra em Docs de empresa.</p>
        <div className="scroll">
          <table className="stack">
            <thead><tr><th>Usuário</th>{COLUNAS.map(c => <th key={c[0]} className="c">{c[1]}</th>)}<th className="c">Pendências</th></tr></thead>
            <tbody>
              {usuarios.filter(u => u.ativo).map(u => (
                <tr key={u.id}>
                  <td><div className="who"><Avatar id={u.id} /><div>{u.nome}<div className="meta">{u.papel}</div></div></div></td>
                  {COLUNAS.map(([campo, titulo, rotulo]) => (
                    <td key={campo} className="c" data-l={titulo}>
                      <button className={`tg${pert(u.id)?.[campo] ? ' on' : ''}`} disabled={!gestao || campo !== 'pode_designar'} onClick={() => void marcar(u.id, u.nome, campo, rotulo)} aria-label={titulo} />
                    </td>
                  ))}
                  <td className="c" data-l="Pendências">{pendencias(u.id) || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sub" style={{ margin: '10px 0 0' }}>Gestor e admin sempre podem designar e tratar qualquer frente, mesmo sem marcação.</p>
      </section>

      <section className="pnl">
        <h3>🧩 Tipos de ajuste (“Fiz ajustes”)</h3>
        <p className="sub">Opções marcadas por quem revisa. <b>Qualquer usuário inclui</b> (aqui ou na hora de marcar). Renomear, desativar e excluir é de gestor/admin; opção já usada só pode ser desativada.</p>
        <div className="fr2">{AREA_KEYS.map(a => <CaixaTipos key={a} area={a} />)}</div>
      </section>

      <section className="pnl">
        <h3>🏭 Empresas / Prestadoras</h3>
        <div className="share">🔗 <b>Base compartilhada com a Designação de Reprovados.</b> Cadastrar, editar ou excluir aqui vale para os dois módulos. As reativações guardam o identificador da empresa, então renomear não quebra o vínculo.</div>
        <div className="row" style={{ marginBottom: 10 }}>
          <input className="in" style={{ flex: 1, minWidth: 200 }} value={busca} onChange={e => { setBusca(e.target.value); setLimite(PAGINA) }} placeholder="🔎 Buscar por nome, contratante ou e-mail" />
          <button className="btn sm" onClick={() => abrirModal(<ModalEmpresa />)}>+ Cadastrar empresa</button>
        </div>
        <div className="elist">
          <table className="stack">
            <thead><tr><th>Empresa</th><th>Contratante</th><th>E-mails</th><th className="c">Reativações</th><th /></tr></thead>
            <tbody>
              {filtradas.slice(0, limite).map(e => (
                <tr key={e.id}>
                  <td data-l="Empresa"><b>{e.nome}</b></td>
                  <td data-l="Contratante">{e.contratante}</td>
                  <td data-l="E-mails" style={{ wordBreak: 'break-word' }}>{e.email || <span className="mut">—</span>}</td>
                  <td data-l="Reativações" className="c">{usoEmpresa(e.id)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {gestao && (
                      <>
                        <button className="icob" title="Editar" onClick={() => abrirModal(<ModalEmpresa empresa={e} />)}>✏️</button>
                        <button className="icob" title="Excluir" onClick={() => excluirEmpresa(e)}>🗑</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {filtradas.length === 0 && <tr><td colSpan={5} className="mut">Nenhuma empresa encontrada</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="row" style={{ marginTop: 8 }}>
          <span className="meta">{Math.min(limite, filtradas.length)} de {filtradas.length} empresa(s). Qualquer usuário cadastra; editar e excluir é de gestor/admin.</span>
          {filtradas.length > limite && <button className="btn2 sm" onClick={() => setLimite(l => l + PAGINA)}>Mostrar mais</button>}
        </div>
      </section>

      <section className="pnl">
        <h3>📐 Regras e cálculos</h3>
        <ul className="rules">
          <li><b>Frente</b> = cada uma das duas partes da reativação. Os números contam frentes, não empresas.</li>
          <li><b>Status</b>: ⏳ Aguardando revisão → ✔ Fez ajustes ou ∅ Nada a ser feito. 🚫 Não aplicável nasce finalizado como nada feito.</li>
          <li><b>Reativação ativa</b> enquanto alguma frente estiver aguardando; vai para o Histórico quando as duas finalizam. Dá para reabrir uma frente.</li>
          <li><b>Tipos de ajuste</b>: “Fiz ajustes” exige pelo menos uma opção. No Total, opções de mesmo nome nas duas frentes são somadas.</li>
          <li><b>% com ação</b> = fez ajustes ÷ finalizadas. <b>% concluído</b> = finalizadas ÷ total. Uma casa decimal.</li>
          <li><b>Não aplicável</b> entra como nada feito por padrão; a caixa na Visão geral permite tirá-lo do cálculo.</li>
          <li><b>Urgência</b>: dias corridos desde a data da reativação, contando o próprio dia como dia 1 (vermelho a partir do dia 3).</li>
          <li><b>Fila</b>: em cada frente, vem primeiro quem foi designado há mais tempo. Quem está de férias ou folga (Calendário de férias) na data não pode ser escolhido e não perde a vez.</li>
          <li><b>Quem trata</b>: o responsável da frente, gestor ou admin. <b>Quem edita/exclui</b>: quem criou, gestor ou admin.</li>
        </ul>
      </section>
    </div>
  )
}

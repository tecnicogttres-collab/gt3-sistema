import { alternarTodos, nomes, resumo, todosMarcados, type Opcao } from '../lib/atas-segmentadas'

/** Lista suspensa com caixas de marcação; fechada, mostra o que está escolhido. */
export default function MultiEscolha({ rotulo, vazio, opcoes, valor, onChange, comTodos }: {
  rotulo: string
  vazio: string
  opcoes: Opcao[]
  valor: string[]
  onChange: (v: string[]) => void
  comTodos?: boolean
}) {
  const escolhidos = resumo(opcoes, valor)
  const linha: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', padding: '5px 12px', cursor: 'pointer', whiteSpace: 'nowrap' }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, fontWeight: 700, color: '#64748B', minWidth: 0 }}>
      {rotulo}
      {/* fecha ao sair; o tabIndex mantém o foco dentro ao clicar nas opções */}
      <details tabIndex={-1} style={{ position: 'relative', fontWeight: 400, fontSize: 13, color: '#1A2340' }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }}>
        <summary title={nomes(opcoes, valor)} style={{ padding: '7px 10px', border: '1px solid #CBD5E0', borderRadius: 8, background: '#fff', cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {escolhidos || vazio}
        </summary>
        <div style={{ position: 'absolute', zIndex: 20, top: '100%', left: 0, minWidth: '100%', maxHeight: 220, overflowY: 'auto', background: '#fff', border: '1px solid #CBD5E0', borderRadius: 8, boxShadow: '0 8px 24px rgba(15,23,42,0.14)', padding: '4px 0' }}>
          {comTodos && opcoes.length > 1 && (
            <label style={{ ...linha, fontWeight: 700, borderBottom: '1px solid #E6EBF5' }}>
              <input type="checkbox" checked={todosMarcados(opcoes, valor)} onChange={() => onChange(alternarTodos(opcoes, valor))} />
              Todos
            </label>
          )}
          {opcoes.map(o => (
            <label key={o.id} style={linha}>
              <input type="checkbox" checked={valor.includes(o.id)}
                onChange={e => onChange(e.target.checked ? [...valor, o.id] : valor.filter(id => id !== o.id))} />
              {o.nome}
            </label>
          ))}
        </div>
      </details>
    </div>
  )
}

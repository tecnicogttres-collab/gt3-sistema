import type { Opcao } from '../lib/atas-segmentadas'

const CORES = ['#2A4F96', '#0F766E', '#B45309', '#7C3AED', '#BE185D', '#15803D', '#B91C1C', '#0369A1', '#854D0E', '#4338CA']

/** Etiqueta com o nome de quem escreveu; a cor é sempre a mesma para cada pessoa. */
export default function ChipAutor({ id, pessoas }: { id: string | null; pessoas: Opcao[] }) {
  const i = pessoas.findIndex(p => p.id === id)
  if (i < 0) return null
  const cor = CORES[i % CORES.length]
  return (
    <span title="Quem escreveu" style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 999, color: cor, background: cor + '18', border: '1px solid ' + cor + '40', whiteSpace: 'nowrap' }}>
      ✎ {pessoas[i].nome}
    </span>
  )
}

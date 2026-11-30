'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'

// Bolo de aniversário (faixa lateral do Dashboard e tela de entrada).
// Interativo: passar o mouse por uma velinha apaga ela na hora; parado em cima do bolo,
// vai apagando uma por vez. Todas apagadas → confete e "faça um pedido"; depois de um
// tempo sem o mouse, elas acendem de novo, uma a uma.

const VELAS = [68, 84, 100, 116, 132]
const CORES_VELA = ['#2A4F96', '#D1AE6E', '#B85C7A', '#D1AE6E', '#2A4F96']
const CONFETE = Array.from({ length: 16 }, (_, i) => {
  const ang = (-160 + (140 / 15) * i) * (Math.PI / 180)
  const dist = 60 + (i % 4) * 14
  return {
    dx: Math.cos(ang) * dist,
    dy: Math.sin(ang) * dist,
    cor: ['#D1AE6E', '#E8A9C0', '#2A4F96', '#B85C7A'][i % 4],
    rot: (i * 47) % 360,
    d: (i % 5) * 30,
  }
})

export default function BoloAniversario({ interativo = true, nome }: { interativo?: boolean; nome?: string }) {
  const uid = useId().replace(/:/g, '')
  const [apagadas, setApagadas] = useState<boolean[]>(() => VELAS.map(() => false))
  const [festa, setFesta] = useState(0) // muda a cada vez que todas apagam (reinicia o confete)
  const dentro = useRef(false)
  const timerApagar = useRef<ReturnType<typeof setInterval> | null>(null)
  const timerReacender = useRef<ReturnType<typeof setTimeout> | null>(null)

  const todasApagadas = apagadas.every(Boolean)

  const apagar = useCallback((i: number) => {
    setApagadas(prev => {
      if (prev[i]) return prev
      const next = [...prev]
      next[i] = true
      if (next.every(Boolean)) setFesta(f => f + 1)
      return next
    })
  }, [])

  const apagarProxima = useCallback(() => {
    setApagadas(prev => {
      const i = prev.findIndex(a => !a)
      if (i < 0) return prev
      const next = [...prev]
      next[i] = true
      if (next.every(Boolean)) setFesta(f => f + 1)
      return next
    })
  }, [])

  const pararTimers = () => {
    if (timerApagar.current) clearInterval(timerApagar.current)
    if (timerReacender.current) clearTimeout(timerReacender.current)
    timerApagar.current = null
    timerReacender.current = null
  }

  function entrar() {
    dentro.current = true
    pararTimers()
    timerApagar.current = setInterval(apagarProxima, 550)
  }

  function sair() {
    dentro.current = false
    pararTimers()
    // Reacende uma por vez depois de um tempo sem ninguém por perto
    timerReacender.current = setTimeout(function reacende() {
      setApagadas(prev => {
        const i = prev.findIndex(Boolean)
        if (i < 0) return prev
        const next = [...prev]
        next[i] = false
        return next
      })
      timerReacender.current = setTimeout(reacende, 260)
    }, todasApagadas ? 4500 : 2500)
  }

  useEffect(() => pararTimers, [])

  const svg = (
    <svg viewBox="0 0 200 230" className="gt3-bolo-svg" aria-hidden
      onMouseEnter={interativo ? entrar : undefined}
      onMouseLeave={interativo ? sair : undefined}>
      <defs>
        <radialGradient id={`chama-${uid}`} cx="50%" cy="70%" r="60%">
          <stop offset="0" stopColor="#FFFBE6" />
          <stop offset=".45" stopColor="#FFD86B" />
          <stop offset="1" stopColor="#F28C28" />
        </radialGradient>
        <radialGradient id={`halo-${uid}`}>
          <stop offset="0" stopColor="#FFD86B" stopOpacity=".55" />
          <stop offset="1" stopColor="#FFD86B" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`massa1-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FBEFE0" /><stop offset="1" stopColor="#F1DCC2" />
        </linearGradient>
        <linearGradient id={`massa2-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFF6F8" /><stop offset="1" stopColor="#F6DDE5" />
        </linearGradient>
      </defs>

      {/* Prato */}
      <ellipse cx="100" cy="212" rx="86" ry="10" fill="#E6ECF5" />
      <ellipse cx="100" cy="209" rx="80" ry="8" fill="#F7F9FC" stroke="#D5DEEB" />

      {/* Andar de baixo */}
      <rect x="28" y="150" width="144" height="58" rx="8" fill={`url(#massa1-${uid})`} />
      <path d="M28 160 Q28 150 38 150 H162 Q172 150 172 160 V166 Q166 174 160 166 Q154 180 147 166 Q140 172 133 166 Q126 182 118 166 Q110 173 103 166 Q95 180 88 166 Q80 172 73 166 Q65 181 57 166 Q50 172 43 166 Q36 177 28 166 Z" fill="#E8A9C0" />
      {[[48, 188], [74, 194], [101, 186], [128, 195], [152, 187], [62, 178], [140, 180]].map(([x, y], i) => (
        <rect key={i} x={x} y={y} width="6" height="2.2" rx="1.1" fill={['#2A4F96', '#D1AE6E', '#B85C7A'][i % 3]} transform={`rotate(${(i * 37) % 90 - 45} ${x + 3} ${y + 1})`} />
      ))}

      {/* Andar de cima */}
      <rect x="52" y="108" width="96" height="46" rx="7" fill={`url(#massa2-${uid})`} />
      <path d="M52 117 Q52 108 61 108 H139 Q148 108 148 117 V122 Q143 129 138 122 Q132 135 126 122 Q120 128 114 122 Q107 136 100 122 Q94 128 88 122 Q81 134 75 122 Q69 128 63 122 Q57 132 52 122 Z" fill="#D1AE6E" />
      {[66, 82, 100, 118, 134].map((x, i) => (
        <circle key={i} cx={x} cy={140 + (i % 2) * 4} r="2.4" fill="#fff" stroke="#E8A9C0" strokeWidth="1" />
      ))}

      {/* Velas */}
      {VELAS.map((x, i) => {
        const apagada = apagadas[i]
        return (
          <g key={i} className={`gt3-vela${apagada ? ' apagada' : ''}`} style={{ ['--d' as string]: `${i * 0.17}s` }}>
            <rect x={x - 3.2} y="78" width="6.4" height="31" rx="1.6" fill="#FFFDF8" stroke="#E4DACB" strokeWidth=".6" />
            {[82, 89, 96, 103].map(y => (
              <path key={y} d={`M${x - 3.2} ${y + 3} L${x + 3.2} ${y}`} stroke={CORES_VELA[i]} strokeWidth="2.2" />
            ))}
            <line x1={x} y1="78" x2={x} y2="73" stroke="#5B4636" strokeWidth="1.2" strokeLinecap="round" />
            <circle className="gt3-vela-halo" cx={x} cy="64" r="14" fill={`url(#halo-${uid})`} />
            <g className="gt3-vela-chama" style={{ transformOrigin: `${x}px 74px` }}>
              <path d={`M${x} 52 C${x + 5} 60 ${x + 6} 66 ${x + 4.2} 70 C${x + 3} 73.5 ${x - 3} 73.5 ${x - 4.2} 70 C${x - 6} 66 ${x - 4} 60 ${x} 52 Z`} fill={`url(#chama-${uid})`} />
              <path d={`M${x} 62 C${x + 2} 65.5 ${x + 2.2} 68.5 ${x} 71 C${x - 2.2} 68.5 ${x - 2} 65.5 ${x} 62 Z`} fill="#8EC5FF" opacity=".55" />
            </g>
            {apagada && (
              <g className="gt3-vela-fumaca">
                <circle cx={x} cy="70" r="2.4" style={{ ['--fx' as string]: '-5px' }} />
                <circle cx={x} cy="70" r="2" style={{ ['--fx' as string]: '4px', animationDelay: '.12s' }} />
                <circle cx={x} cy="70" r="1.6" style={{ ['--fx' as string]: '-2px', animationDelay: '.26s' }} />
              </g>
            )}
            {interativo && (
              <rect x={x - 8} y="40" width="16" height="70" fill="transparent" onMouseEnter={() => apagar(i)} />
            )}
          </g>
        )
      })}

      {/* Confete quando todas apagam */}
      {festa > 0 && todasApagadas && (
        <g key={festa} className="gt3-bolo-confete">
          {CONFETE.map((c, i) => (
            <rect key={i} x="98" y="60" width="5" height="3" rx="1" fill={c.cor}
              style={{ ['--dx' as string]: `${c.dx}px`, ['--dy' as string]: `${c.dy}px`, ['--r' as string]: `${c.rot}deg`, animationDelay: `${c.d}ms` }} />
          ))}
        </g>
      )}
    </svg>
  )

  if (!interativo) return <div className="gt3-bolo gt3-bolo-intro">{svg}</div>

  return (
    <div className={`gt3-bolo${todasApagadas ? ' festa' : ''}`}>
      {svg}
      {nome && <div className="gt3-bolo-nome">Parabéns, {nome}!</div>}
      {todasApagadas && <div className="gt3-bolo-dica">Faça um pedido ✨</div>}
    </div>
  )
}

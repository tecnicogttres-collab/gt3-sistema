/* Desenho do botão do Assistente GT3: um balãozinho com rosto, que se veste conforme a época.
   No dia do aniversário de quem está logado vira uma torta com velinha. */

export type Clima = 'normal' | 'natal' | 'anonovo' | 'aniversario'

const ESC = '#1E3A6E', OURO = '#D1AE6E', CREME = '#FFF7E6'

function Rosto() {
  return (
    <g>
      {/* balão de conversa */}
      <path d="M32 17c-11.600 0-21 7.600-21 17 0 4.600 2.300 8.800 6 11.900L15 54l10.200-4.300c2.100.600 4.400 1 6.800 1 11.600 0 21-7.500 21-16.700S43.600 17 32 17z" fill={CREME} />
      <g className="gt3a-olhos" fill={ESC}>
        <ellipse cx="24.500" cy="33" rx="2.900" ry="3.600" />
        <ellipse cx="39.500" cy="33" rx="2.900" ry="3.600" />
      </g>
      <path className="gt3a-sorriso" d="M25 40.500q7 5.500 14 0" fill="none" stroke={ESC} strokeWidth="2.600" strokeLinecap="round" />
      {/* boquinha aberta: só aparece quando o botão é arrastado */}
      <g className="gt3a-boca">
        <path d="M24.500 39.500q7.500 13 15 0z" fill={ESC} stroke={ESC} strokeWidth="1.600" strokeLinejoin="round" />
        <ellipse cx="32" cy="45.500" rx="4" ry="2.300" fill="#F27A8E" />
      </g>
      <circle cx="19" cy="39" r="2.600" fill="#F4A6A6" opacity=".75" />
      <circle cx="45" cy="39" r="2.600" fill="#F4A6A6" opacity=".75" />
    </g>
  )
}

function GorroNatal() {
  return (
    <g>
      <path d="M15 21C18 7 32 1 43 5c7 2.500 11 8 12 15l-6-3c0 3 .500 5 1 7z" fill="#C8102E" />
      <path d="M15 22q17-9 35 1" fill="none" stroke="#FFFFFF" strokeWidth="7" strokeLinecap="round" />
      <circle cx="55" cy="22" r="5" fill="#FFFFFF" />
    </g>
  )
}

function ChapeuFesta() {
  return (
    <g>
      <path d="M32 0 21 21q11-5 22 0z" fill={OURO} />
      <path d="M28.500 6.800l8.500 5M25 13.500l13 5" stroke="#FFFFFF" strokeWidth="2.200" strokeLinecap="round" />
      <circle cx="32" cy="2.500" r="3" fill="#FFFFFF" />
      <g className="gt3a-brilho" stroke="#FFE08A" strokeWidth="2" strokeLinecap="round">
        <path d="M9 12v8M5 16h8" />
        <path d="M55 8v8M51 12h8" />
        <path d="M58 46v5M55.500 48.500h5" />
      </g>
    </g>
  )
}

function Torta() {
  return (
    <g>
      {/* chama e velinha */}
      <path className="gt3a-chama" d="M32 4c4 4.500 5 7 3.600 9.800a4 4 0 0 1-7.200 0C27 11 28 8.500 32 4z" fill="#FFC53D" />
      <path className="gt3a-chama" d="M32 9c1.900 2.300 2.300 3.600 1.600 5a1.800 1.800 0 0 1-3.200 0c-.700-1.400-.300-2.700 1.600-5z" fill="#FF7A1A" />
      <rect x="29" y="17" width="6" height="14" rx="1.500" fill="#FFFFFF" />
      <path d="M29 23l6-3M29 28.500l6-3" stroke="#E0457B" strokeWidth="2" />
      {/* andar de cima com cobertura */}
      <rect x="15" y="30" width="34" height="13" rx="4" fill="#F7B7CE" />
      <path d="M15 34a4 4 0 0 1 4-4h26a4 4 0 0 1 4 4v2q-3 4.500-5.700 0-2.800 6-5.700 0-2.800 4-5.600 0-2.800 6.500-5.700 0-2.800 4-5.600 0-2.900 5-5.700 0z" fill="#FFF7E6" />
      {/* andar de baixo */}
      <rect x="9" y="43" width="46" height="13" rx="4" fill="#E58FB0" />
      <path d="M9 49h46" stroke="#FFF7E6" strokeWidth="2.400" strokeDasharray="1 6" strokeLinecap="round" />
      <rect x="10" y="56" width="44" height="3.500" rx="2" fill={OURO} />
      {/* carinha: só aparece quando o botão é arrastado */}
      <g className="gt3a-rosto-torta">
        <circle cx="24" cy="47" r="1.900" fill={ESC} /><circle cx="40" cy="47" r="1.900" fill={ESC} />
        <g className="gt3a-boca"><ellipse cx="32" cy="51" rx="3.600" ry="3" fill={ESC} /><ellipse cx="32" cy="52.600" rx="2" ry="1.200" fill="#F27A8E" /></g>
      </g>
    </g>
  )
}

export default function Mascote({ clima }: { clima: Clima }) {
  return (
    <svg className="gt3a-mascote" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {clima === 'aniversario' ? <Torta /> : (
        <>
          <Rosto />
          {clima === 'natal' && <GorroNatal />}
          {clima === 'anonovo' && <ChapeuFesta />}
        </>
      )}
    </svg>
  )
}

/** E-mail da empresa é obrigatório (um ou mais, separados por ; ou ,). Devolve a mensagem de erro ou null. */
export function validarEmailsEmpresa(email: unknown): string | null {
  const lista = (typeof email === 'string' ? email : '').split(/[;,]/).map(s => s.trim()).filter(Boolean)
  if (!lista.length) return 'E-mail da empresa obrigatório'
  const ruim = lista.find(x => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))
  return ruim ? `E-mail inválido: ${ruim}` : null
}

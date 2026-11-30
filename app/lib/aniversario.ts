// Regra dos aniversários (card do Dashboard e tema de aniversário de quem faz login):
// aparece só no dia do aniversário. Se o dia cair em fim de semana ou feriado
// (nacional ou cadastrado em Configurações → ferias_feriados), aparece no último
// dia útil antes dele. Datas como 'YYYY-MM-DD', igual a lib/feriados.

import { criarCalendarioFeriados, type DiaSemExpediente } from './feriados'

type Calendario = ReturnType<typeof criarCalendarioFeriados>

const pad = (n: number) => String(n).padStart(2, '0')

function anoBissexto(ano: number) {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0
}

function diaAnterior(data: string): string {
  const d = new Date(data + 'T00:00:00')
  d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Data do aniversário naquele ano (29/02 vira 28/02 em ano não bissexto). */
export function dataAniversario(dia: number, mes: number, ano: number): string {
  const d = mes === 2 && dia === 29 && !anoBissexto(ano) ? 28 : dia
  return `${ano}-${pad(mes)}-${pad(d)}`
}

/** Dia em que o aniversário é lembrado: a própria data ou o último dia útil antes dela. */
export function diaDeLembrarAniversario(dia: number, mes: number, ano: number, cal: Calendario): string {
  let d = dataAniversario(dia, mes, ano)
  for (let i = 0; i < 30 && !cal.diaUtil(d); i++) d = diaAnterior(d)
  return d
}

/** Se o aniversário deve aparecer em `hoje`. Devolve a data real do aniversário (pode ser
 *  depois de hoje, quando foi adiantado) ou null. Olha o ano seguinte também: 01/01 é
 *  feriado e é lembrado em dezembro. */
export function aniversarioParaHoje(dia: number, mes: number, hoje: string, cal: Calendario): string | null {
  const ano = Number(hoje.slice(0, 4))
  for (const a of [ano, ano + 1]) {
    if (diaDeLembrarAniversario(dia, mes, a, cal) === hoje) return dataAniversario(dia, mes, a)
  }
  return null
}

/** Se `hoje` é o dia de lembrar o aniversário (dia/mes) de alguém. */
export function ehDiaDoAniversario(dia: number | null | undefined, mes: number | null | undefined, hoje: string, config: DiaSemExpediente[]): boolean {
  if (!dia || !mes) return false
  return aniversarioParaHoje(dia, mes, hoje, criarCalendarioFeriados(config)) !== null
}

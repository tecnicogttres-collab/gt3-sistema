'use client'

import { useUser } from './UserContext'
import { useAniversarioDev } from './tema/TemaSazonal'
import { useDiasSemExpediente } from './useDiasSemExpediente'
import { ehDiaDoAniversario } from '../lib/aniversario'
import { hojeBrasil } from '../lib/feriados'

/** Se hoje é o dia de comemorar o aniversário de quem está logado (regra em lib/aniversario).
 *  No localhost dá pra forçar pelo painel de temas. */
export function useEhMeuAniversario(): boolean {
  const { profile } = useUser()
  const dev = useAniversarioDev()
  const diasSemExpediente = useDiasSemExpediente()
  return dev || (!!profile && ehDiaDoAniversario(profile.aniversario_dia, profile.aniversario_mes, hojeBrasil(), diasSemExpediente))
}

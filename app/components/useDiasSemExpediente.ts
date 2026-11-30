'use client'

import { useEffect, useState } from 'react'
import { createClient } from '../lib/supabase'
import type { DiaSemExpediente } from '../lib/feriados'

/** Dias sem expediente cadastrados em Configurações (feriados nacionais já são calculados em lib/feriados). */
export function useDiasSemExpediente(): DiaSemExpediente[] {
  const [dias, setDias] = useState<DiaSemExpediente[]>([])
  useEffect(() => {
    let cancelado = false
    createClient().from('ferias_feriados').select('id, data, descricao, anual')
      .then(({ data }) => { if (!cancelado && data) setDias(data as DiaSemExpediente[]) })
    return () => { cancelado = true }
  }, [])
  return dias
}

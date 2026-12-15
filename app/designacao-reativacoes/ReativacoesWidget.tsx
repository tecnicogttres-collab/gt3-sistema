'use client'

// Widget do dashboard: só aparece quando tenho frente de reativação pendente.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { createClient } from '../lib/supabase'
import { urgenciaDesig } from '../lib/desig-urgencia'
import { AREAS, type Area } from '../lib/reativacoes'

type Item = { id: string; area: Area; data: string; empresa: string }

export default function ReativacoesWidget() {
  const [itens, setItens] = useState<Item[]>([])

  useEffect(() => {
    let vivo = true
    const carregar = () => {
      if (document.visibilityState !== 'visible') return
      fetch('/api/designacao-reativacoes/pendentes', { cache: 'no-store' })
        .then(r => r.ok ? r.json() : [])
        .then((d: Item[]) => { if (vivo) setItens(Array.isArray(d) ? d : []) })
        .catch(() => {})
    }
    const supabase = createClient()
    const canal = supabase.channel(`dashboard-reativ-rt-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reativacoes_frentes' }, carregar)
      .subscribe()
    carregar()
    document.addEventListener('visibilitychange', carregar)
    return () => {
      vivo = false
      document.removeEventListener('visibilitychange', carregar)
      void supabase.removeChannel(canal)
    }
  }, [])

  if (!itens.length) return null
  return (
    <div style={{ minWidth: 0, background: '#E6FAF7', border: '1px solid #99E6DA', borderTop: '4px solid #14B8A6', borderRadius: 8, padding: '12px 14px', boxShadow: '0 1px 3px rgba(13,148,136,0.15)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#0F766E' }}>🔄 Designação de Reativações</div>
        <span style={{ flex: 'none', alignSelf: 'flex-start', minWidth: 18, textAlign: 'center', background: '#0D9488', color: '#fff', borderRadius: 9, padding: '0 6px', fontSize: 11, lineHeight: '18px' }}>{itens.length}</span>
      </div>
      {itens.map(i => {
        const urg = urgenciaDesig(i.data)
        return (
          <Link key={i.id + i.area} href={`/designacao-reativacoes?r=${i.id}`} style={{
            display: 'block', textDecoration: 'none', marginTop: 6, padding: '7px 9px', borderRadius: 6,
            background: '#fff', border: '1px solid #B5ECE3', borderLeft: `4px solid ${urg.fg}`,
          }}>
            <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#115E59' }}>{i.empresa}</span>
            <span style={{ fontSize: 11, color: '#6B7280' }}>{AREAS[i.area].ic} {AREAS[i.area].curto} · <b style={{ color: urg.fg }}>{urg.label}</b></span>
          </Link>
        )
      })}
    </div>
  )
}

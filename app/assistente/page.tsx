import { redirect } from 'next/navigation'
import { getCaller } from '../lib/api-helpers'
import AssistenteLogClient from './AssistenteLogClient'

export const metadata = { title: 'Assistente · GT3 Sistema' }

export default async function AssistentePage() {
  const caller = await getCaller()
  if (!caller) redirect('/login')
  if (caller.role !== 'admin') redirect('/')
  return <AssistenteLogClient />
}

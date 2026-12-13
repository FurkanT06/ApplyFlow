import { useState } from 'react'
import { agentSession, importTracker, type Application } from './api'

export default function TrackerTools({ records, refresh }: {
  records: Application[]
  refresh: () => Promise<void>
}) {
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function read(file?: File) {
    if (!file) return
    setBusy(true)
    try {
      if (file.size > 8000000) throw new Error('Choose a tracker smaller than 8 MB.')
      const data = JSON.parse(await file.text())
      if (data?.version !== 1 || !Array.isArray(data.applications) || data.applications.length > 2000) {
        throw new Error('Choose an ApplyFlow tracker with up to 2,000 jobs.')
      }
      const applications = data.applications.map((entry: Application) => ({
        company: entry.company, role: entry.role, location: entry.location,
        status: entry.status, source_url: entry.source_url, deadline: entry.deadline,
        date_added: entry.date_added,
      }))
      if (!window.confirm(`Send ${applications.length} jobs to this account? Existing jobs will stay unchanged.`)) return
      const result = await importTracker({ version: 1, applications })
      setMessage(`Added ${result.added} jobs. Skipped ${result.skipped} duplicates.`)
      await refresh()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to read tracker.')
    } finally {
      setBusy(false)
    }
  }

  function download() {
    const today = new Date().toISOString().slice(0, 10)
    const applications = records.map(item => ({ ...item, id: 'web-' + item.id, updated_at: today }))
    const file = new Blob([JSON.stringify({ version: 1, applications }, null, 2)], { type: 'application/json' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'applyflow-tracker.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  async function connect() {
    if (!window.confirm('Copy a private 30-minute token? It lets a local agent list, add and edit your jobs. Keep it out of chat.')) return
    try {
      const session = await agentSession()
      await navigator.clipboard.writeText(session.access_token)
      setMessage('Copied. Set APPLYFLOW_AGENT_TOKEN privately in your local agent environment. It expires in 30 minutes.')
    } catch {
      setMessage('Could not copy. Allow clipboard access on localhost or use file import.')
    }
  }

  return (
    <details className="workspace-panel">
      <summary>Connect Agensi or move a tracker</summary>
      <div className="workspace-content">
        <p>Import adds new jobs only. An export is a separate snapshot. Use a local agent session for direct updates.</p>
        <div className="tool-row">
          <label>Import tracker
            <input type="file" accept=".json,application/json" disabled={busy}
              onChange={e => { void read(e.target.files?.[0]); e.target.value = '' }} />
          </label>
          <button className="secondary-button" disabled={!records.length} onClick={download}>Export JSON</button>
          <button className="secondary-button" onClick={() => void refresh()}>Refresh jobs</button>
          <button className="secondary-button" onClick={connect}>Copy agent token</button>
        </div>
        <p>Direct access needs the local API on 127.0.0.1 port 8000. A token grants 30 minutes of read and edit access, even after logout.</p>
        <div role="status">{busy ? 'Importing…' : message}</div>
      </div>
    </details>
  )
}

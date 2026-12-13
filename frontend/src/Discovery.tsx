import { useState, type FormEvent } from 'react'
import { matchJobs, searchJobs, type Job, type Ranking } from './api'

export default function Discovery({ onSave }: { onSave: (job: Job) => void }) {
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('')
  const [provider, setProvider] = useState('Both')
  const [profile, setProfile] = useState('')
  const [pasted, setPasted] = useState('')
  const [jobs, setJobs] = useState<Job[]>([])
  const [ranking, setRanking] = useState<Ranking | null>(null)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const search = encodeURIComponent([query, location].join(' ').trim() + ' jobs')
  const indeed = new URLSearchParams({ q: query, l: location })

  async function find(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    setRanking(null)
    setJobs([])
    try {
      const result = await searchJobs(query.trim(), location.trim(), provider)
      setJobs(result.jobs)
      setNotice(result.warnings.join(' ') || (result.jobs.length ? '' : 'No results. Try a broader title.'))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Search failed.')
    } finally {
      setBusy(false)
    }
  }

  function addText() {
    const [first] = pasted.trim().split('\n')
    const job = { company: '', role: first.slice(0, 160), location: location.trim(),
      provider: 'Pasted job', source_url: null, description: pasted.trim() }
    setJobs([job, ...jobs])
    setRanking(null)
    setPasted('')
    setNotice('')
  }

  async function rank() {
    setBusy(true)
    setNotice('')
    setRanking(null)
    try {
      const texts = jobs.map(j => [j.role, j.company, j.location, j.description].join(' ').slice(0, 5000))
      setRanking(await matchJobs(profile, texts))
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Matching failed.')
    } finally {
      setBusy(false)
    }
  }

  const ordered = jobs.map((job, i) => ({ job, i, match: ranking?.matches[i] }))
    .sort((a, b) => (b.match?.score ?? 0) - (a.match?.score ?? 0))

  return (
    <details id="discover" className="workspace-panel">
      <summary>Find jobs & compare fit</summary>
      <div className="workspace-content">
        <form onSubmit={find}>
          <div className="job-fields">
            <label>Job title or skills
              <input value={query} onChange={e => setQuery(e.target.value)} required minLength={2}
                maxLength={160} placeholder="Data analyst intern" />
            </label>
            <label>Location
              <input value={location} onChange={e => setLocation(e.target.value)}
                maxLength={120} placeholder="Miami, FL" />
            </label>
            <label>Source
              <select value={provider} onChange={e => setProvider(e.target.value)}>
                <option>Both</option><option>Google Jobs</option><option>Indeed</option>
              </select>
            </label>
            <button className="primary-button" disabled={busy}>Search</button>
          </div>
          <p>In-app search uses {provider === 'Both' ? 'two SearchApi requests' : 'one SearchApi request'}.
            Provider charges may apply. Or open{' '}
            <a target="_blank" rel="noreferrer" href={'https://www.google.com/search?udm=8&q=' + search}>Google Jobs</a>
            {' or '}<a target="_blank" rel="noreferrer" href={'https://www.indeed.com/jobs?' + indeed}>Indeed</a> directly.
          </p>
        </form>
        <div className="paste-row">
          <label>Compare a job you found elsewhere
            <textarea maxLength={4000} value={pasted} onChange={e => setPasted(e.target.value)}
              placeholder="Job title on the first line, then the description" />
          </label>
          <button className="secondary-button" disabled={busy || !pasted.trim() || jobs.length >= 20}
            onClick={addText}>Add to comparison</button>
        </div>
        {jobs.length > 0 && <>
          <div className="paste-row">
            <label>Your skills and experience
              <textarea value={profile} disabled={busy} onChange={e => { setProfile(e.target.value); setRanking(null) }}
                maxLength={4000} placeholder="Python, SQL, two years of data analysis…" />
            </label>
            <button className="primary-button" disabled={busy || profile.trim().length < 2}
              onClick={rank}>Rank {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</button>
          </div>
          <p>Matching runs on your ApplyFlow server. Leave out personal contact details.
            The score measures similarity and cannot predict a hiring decision.</p>
        </>}
        <div role="status">{busy ? 'Working…' : notice}</div>
        {ranking && <strong>{ranking.method}</strong>}
        {ordered.map(({ job, i, match }) => (
          <article className="job-result" key={i}>
            <div>
              <strong>{job.role}{job.company && ' · ' + job.company}</strong>
              <p>{job.location} · {job.provider}{job.source_url && <> · <a href={job.source_url}
                target="_blank" rel="noreferrer">View posting ↗</a></>}</p>
              {match && <p className="fit">{match.score} / 100 · {match.terms.join(', ') || 'No shared keywords'}</p>}
              {job.description && <details><summary>Read description</summary><p>{job.description}</p></details>}
            </div>
            <button className="secondary-button" onClick={() => onSave(job)}>Track job</button>
          </article>
        ))}
      </div>
    </details>
  )
}

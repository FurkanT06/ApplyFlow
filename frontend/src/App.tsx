import Discovery from './Discovery'
import TrackerTools from './TrackerTools'
import Auth from './Auth'
import { getToken, logoutUser } from './api'
import { useCallback, useEffect, useMemo, useState } from 'react'
import './App.css'
import {
  STATUSES,
  createApplication,
  editApplication,
  deleteApplication,
  listApplications,
  updateApplicationStatus,
  type Application,
  type ApplicationStatus,
} from './api'


const filters = ['All', ...STATUSES] as const

type Connection = 'connecting' | 'online' | 'offline'

function getGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

// Parse YYYY-MM-DD as a local date (new Date('YYYY-MM-DD') is UTC and can
// show the previous day in US timezones).
function formatDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function logoClass(company: string) {
  const letter = company.toLowerCase().replace(/[^a-z]/g, '')[0]
  return letter ? `logo-${letter}` : ''
}

function daysLeft(value: string) {
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((Date.parse(value) - today) / 86400000)
}

function deadlineLabel(value: string) {
  const days = daysLeft(value)
  if (days < 0) return 'Passed · ' + formatDate(value)
  if (days === 0) return 'Today'
  if (days === 1) return 'Tomorrow'
  if (days <= 7) return days + ' days left'
  return formatDate(value)
}

const emptyForm = { company: '', role: '', location: '', source_url: '', deadline: '',
  status: 'Interested' as ApplicationStatus }

function App() {
  const [signedIn, setSignedIn] = useState(() => Boolean(getToken()))
  useEffect(() => {
    const reset = () => setSignedIn(false)
    window.addEventListener('applyflow:expired', reset)
    return () => window.removeEventListener('applyflow:expired', reset)
  }, [])
  if (!signedIn) return <Auth onLogin={() => setSignedIn(true)} />
  return <Workspace onLogout={() => { logoutUser(); setSignedIn(false) }} />
}

function Workspace({ onLogout }: { onLogout: () => void }) {
  const [editing, setEditing] = useState<number | null>(null)
  const [formError, setFormError] = useState('')
  const [byDeadline, setByDeadline] = useState(false)
  const [applications, setApplications] = useState<Application[]>([])
  const [loading, setLoading] = useState(true)
  const [connection, setConnection] = useState<Connection>('connecting')
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [activeNav, setActiveNav] = useState<'dashboard' | 'applications'>(
    'dashboard',
  )
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)

  const greeting = getGreeting()

  // Fetch applications from the FastAPI backend.
  const loadApplications = useCallback((signal?: AbortSignal) => {
    return listApplications(signal).then(data => {
      if (signal?.aborted) return
      setApplications(data)
      setConnection('online')
      setError('')
    }).catch(() => {
      if (signal?.aborted) return
      setConnection('offline')
      setError('Could not load applications. Check the server connection.')
    }).finally(() => {
      if (!signal?.aborted) setLoading(false)
    })
  }, [])

  async function refresh() {
    setLoading(true)
    setConnection('connecting')
    await loadApplications()
  }

  useEffect(() => {
    const controller = new AbortController()
    void loadApplications(controller.signal)
    return () => controller.abort()
  }, [loadApplications])

  // Highlight the sidebar link for the section currently in view.
  useEffect(() => {
    const panel = document.getElementById('applications')
    if (!panel) return

    const observer = new IntersectionObserver(
      ([entry]) =>
        setActiveNav(entry.isIntersecting ? 'applications' : 'dashboard'),
      { threshold: 0.4 },
    )
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])

  // Search and filter applications.
  const filteredApplications = useMemo(() => {
    const query = search.trim().toLowerCase()
    const results = applications.filter((application) => {
      const matchesSearch =
        `${application.company} ${application.role} ${application.location}`
          .toLowerCase()
          .includes(query)

      return (
        matchesSearch && (filter === 'All' || application.status === filter)
      )
    })
    if (byDeadline) {
      results.sort((a, b) => (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31'))
    }
    return results
  }, [applications, search, filter, byDeadline])

  // Calculate dashboard statistics.
  const counts = useMemo(() => {
    const count = (status: ApplicationStatus) =>
      applications.filter((app) => app.status === status).length
    const applied = count('Applied')
    const interviews = count('Interview')
    return {
      total: applications.length,
      inProgress: applied + interviews,
      interviews,
      offers: count('Offer'),
      due: applications.filter(a => a.status === 'Interested' && a.deadline &&
        daysLeft(a.deadline) >= 0 && daysLeft(a.deadline) <= 7).length,
    }
  }, [applications])

  // Optimistically update the status, then persist it. Roll back on failure.
  async function updateStatus(id: number, status: ApplicationStatus) {
    const previous = applications.find((app) => app.id === id)?.status
    if (!previous || previous === status) return

    const setStatus = (value: ApplicationStatus) =>
      setApplications((current) =>
        current.map((app) =>
          app.id === id ? { ...app, status: value } : app,
        ),
      )

    setStatus(status)
    try {
      await updateApplicationStatus(id, status)
      setError('')
    } catch (err) {
      console.error('Failed to update status:', err)
      setStatus(previous)
      setError('Could not save the status change, so it was reverted.')
    }
  }

  async function removeApplication(application: Application) {
    if (
      !window.confirm(
        `Delete ${application.company} - ${application.role}?`,
      )
    ) {
      return
    }

    try {
      await deleteApplication(application.id)
      setApplications((current) =>
        current.filter((app) => app.id !== application.id),
      )
      setError('')
    } catch (err) {
      console.error('Failed to delete application:', err)
      setError('Could not delete the application.')
    }
  }

  function closeForm() {
    setEditing(null)
    setFormError('')
    setShowForm(false)
    setForm(emptyForm)
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault()
    const company = form.company.trim()
    const role = form.role.trim()
    if (!company || !role) return

    setSaving(true)
    try {
      const data = {
        company, role, status: form.status,
        location: form.location.trim() || 'Not specified',
        deadline: form.deadline || null,
        source_url: form.source_url.trim() || null,
      }
      const saved = editing === null ? await createApplication(data) : await editApplication(editing, data)
      setApplications(current => editing === null ? [saved, ...current]
        : current.map(entry => entry.id === editing ? saved : entry))
      setSearch('')
      setFilter('All')
      setError('')
      closeForm()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save the application.')
    } finally {
      setSaving(false)
    }
  }

  const connectionLabel =
    connection === 'online'
      ? 'API connected'
      : connection === 'offline'
        ? 'API offline'
        : 'Connecting...'


  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#dashboard">
          <span className="brand-mark">A</span>
          <span>
            applyflow<span className="brand-period">.</span>
          </span>
        </a>

        <div className="sidebar-label">WORKSPACE</div>

        <nav className="navigation">
          <a
            className={`nav-link ${activeNav === 'dashboard' ? 'active' : ''}`}
            href="#dashboard"
            aria-current={activeNav === 'dashboard' ? 'page' : undefined}
          >
            <span>▦</span> Dashboard
          </a>
          <a
            className={`nav-link ${activeNav === 'applications' ? 'active' : ''}`}
            href="#applications"
            aria-current={activeNav === 'applications' ? 'page' : undefined}
          >
            <span>▤</span> Applications
          </a>
        </nav>

        <div className="sidebar-bottom">
          <div className="upgrade-card">
            <div className="upgrade-icon">✦</div>
            <strong>Your next opportunity starts here.</strong>
            <p>Stay organized. Keep moving forward.</p>
          </div>

          <div className="profile">
            <div className="avatar">F</div>
            <div className="profile-copy">
              <strong>My workspace</strong>
              <span>Private tracker</span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Log out"
              title="Log out"
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit' }}
            >
              Log out
            </button>
          </div>
        </div>
      </aside>

      <main className="main-content" id="dashboard">
        <header className="topbar">
          <div className="breadcrumb">
            Workspace <span>/</span> Dashboard
          </div>
          <div className="topbar-right">
            <span className={`live-dot ${connection}`} />
            {connectionLabel}
            <button className="mobile-logout secondary-button" onClick={onLogout}>Log out</button>
          </div>
        </header>

        <section className="page-heading">
          <div>
            <div className="eyebrow">YOUR CAREER, IN MOTION</div>
            <h1>
              {greeting} <span className="wave">✳</span>
            </h1>
            <p className="page-subtitle">
              {counts.due === 1 ? 'One saved job closes within 7 days.' :
                counts.due + ' saved jobs close within 7 days.'}
            </p>
          </div>

          <button
            className="primary-button"
            onClick={() => setShowForm(true)}
          >
            <span>＋</span> Add application
          </button>
        </section>

        <section className="stats-grid" aria-label="Application statistics">
          <article className="stat-card">
            <div className="stat-top">
              <span>Tracked jobs</span>
              <span className="stat-icon purple">▤</span>
            </div>
            <div className="stat-number">{counts.total}</div>
            <div className="stat-foot">
              <span className="trend">↗</span> Your job search at a glance
            </div>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>In progress</span>
              <span className="stat-icon blue">◷</span>
            </div>
            <div className="stat-number">{counts.inProgress}</div>
            <div className="stat-foot">Applied or interviewing</div>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Interviews</span>
              <span className="stat-icon orange">↗</span>
            </div>
            <div className="stat-number">{counts.interviews}</div>
            <div className="stat-foot">Opportunities to shine</div>
          </article>

          <article className="stat-card">
            <div className="stat-top">
              <span>Offers</span>
              <span className="stat-icon green">✦</span>
            </div>
            <div className="stat-number">{counts.offers}</div>
            <div className="stat-foot">The goal is getting closer</div>
          </article>
        </section>

        <Discovery onSave={job => {
          setForm({ ...emptyForm, company: job.company, role: job.role,
            location: job.location, source_url: job.source_url || '' })
          setShowForm(true)
        }} />
        <TrackerTools records={applications} refresh={refresh} />

        <section className="applications-panel" id="applications">
          {loading && <p className="api-message">Loading applications...</p>}

          {error && (
            <div className="api-error" role="alert">
              <span>{error}</span>
              {connection === 'offline' && (
                <button
                  className="retry-button"
                  onClick={() => void refresh()}
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <div className="panel-heading">
            <div>
              <h2>Your applications</h2>
              <p>Choose a stage or sort by deadline.</p>
            </div>
            <span className="application-count">
              {filteredApplications.length} records
            </span>
          </div>

          <div className="toolbar">
            <label className="search-box">
              <span>⌕</span>
              <input
                aria-label="Search applications"
                placeholder="Search company, role, location..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>

            <div className="filter-list" role="group" aria-label="Filter by status">
              {filters.map((item) => (
                <button
                  key={item}
                  className={`filter-button ${
                    filter === item ? 'selected' : ''
                  }`}
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>COMPANY & ROLE</th>
                  <th>LOCATION</th>
                  <th>STATUS</th>
                  <th aria-sort={byDeadline ? 'ascending' : 'none'}>
                    <button className="link-button" onClick={() => setByDeadline(!byDeadline)}>
                      DEADLINE {byDeadline ? '↑' : '↕'}
                    </button>
                  </th>
                  <th>DATE ADDED</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>

              <tbody>
                {filteredApplications.map((application) => (
                  <tr key={application.id}>
                    <td>
                      <div className="company-cell">
                        <div
                          className={`company-logo ${logoClass(application.company)}`}
                        >
                          {application.company[0]}
                        </div>
                        <div className="company-copy">
                          <strong>{application.source_url ?
                            <a target="_blank" rel="noreferrer" href={application.source_url}>{application.company} ↗</a>
                            : application.company}</strong>
                          <span>{application.role}</span>
                        </div>
                      </div>
                    </td>

                    <td className="location-cell">{application.location}</td>

                    <td>
                      <select
                        className={`status-select status-${application.status.toLowerCase()}`}
                        aria-label={`Status for ${application.company}`}
                        value={application.status}
                        onChange={(event) =>
                          void updateStatus(
                            application.id,
                            event.target.value as ApplicationStatus,
                          )
                        }
                      >
                        {STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="date-cell">
                      {application.deadline
                        ? <time dateTime={application.deadline} title={formatDate(application.deadline)}
                            className={daysLeft(application.deadline) <= 7 ? 'urgent' : ''}>
                            {deadlineLabel(application.deadline)}
                          </time> : '—'}
                    </td>
                    <td className="date-cell">
                      {formatDate(application.date_added)}
                    </td>

                    <td className="actions-cell">
                      <button className="link-button" aria-label={'Edit ' + application.company} onClick={() => {
                        setEditing(application.id)
                        setForm({ company: application.company, role: application.role, location: application.location,
                          status: application.status, source_url: application.source_url || '', deadline: application.deadline || '' })
                        setShowForm(true)
                      }}>Edit</button>
                      <button
                        className="icon-button"
                        aria-label={`Delete ${application.company}`}
                        onClick={() => void removeApplication(application)}
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}

                {!loading && filteredApplications.length === 0 && (
                  <tr>
                    <td className="empty-state" colSpan={6}>
                      {connection === 'offline'
                        ? 'Applications could not be loaded.'
                        : applications.length === 0
                          ? 'No applications yet. Add your first one!'
                          : 'No applications match your search. Try another filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="panel-footer">
            <span>
              Showing {filteredApplications.length} of {applications.length}{' '}
              applications
            </span>
            <span>
              Built for your next move <span className="footer-star">✦</span>
            </span>
          </div>
        </section>

        <footer className="page-footer">
          Small steps. Big opportunities.
          <span>Made with intention ✦</span>
        </footer>
      </main>

      {showForm && (
        <div
          className="modal-backdrop"
          onClick={() => { if (!saving) closeForm() }}
          onKeyDown={(event) => event.key === 'Escape' && !saving && closeForm()}
        >
          <form
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-title"
            onClick={(event) => event.stopPropagation()}
            onSubmit={(event) => void submitForm(event)}
          >
            <h2 id="add-title">{editing === null ? 'Track a job' : 'Edit application'}</h2>

            <label>
              Company
              <input
                autoFocus
                required
                maxLength={120}
                value={form.company}
                onChange={(event) =>
                  setForm({ ...form, company: event.target.value })
                }
              />
            </label>

            <label>
              Job title
              <input
                required
                maxLength={160}
                value={form.role}
                onChange={(event) =>
                  setForm({ ...form, role: event.target.value })
                }
              />
            </label>

            <label>
              Location <small>(optional)</small>
              <input
                maxLength={120}
                value={form.location}
                onChange={(event) =>
                  setForm({ ...form, location: event.target.value })
                }
              />
            </label>

            <label>Stage
              <select value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value as ApplicationStatus })}>
                {STATUSES.map(s => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label>Deadline (optional)
              <input type="date" value={form.deadline}
                onChange={e => setForm({ ...form, deadline: e.target.value })} />
            </label>
            <label>Job posting (optional)
              <input type="url" maxLength={2048} placeholder="https://" value={form.source_url}
                onChange={e => setForm({ ...form, source_url: e.target.value })} />
            </label>
            {formError && <div className="api-error" role="alert">{formError}</div>}
            <div className="modal-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={saving}
                onClick={closeForm}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-button"
                disabled={saving}
              >
                {saving ? 'Saving…' : 'Save job'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

export default App

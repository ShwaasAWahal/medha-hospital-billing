import { useState } from 'react'
import { useOutletContext, Navigate } from 'react-router-dom'
import { ErrorState, LoadingState } from '../components/PageState.jsx'
import Pagination from '../components/Pagination.jsx'
import useDebouncedValue from '../hooks/useDebouncedValue.js'
import usePagedList from '../hooks/usePagedList.js'
import { searchAuditLogs } from '../services/auditService.js'

const PAGE_SIZES = [10, 25, 50, 100, 'all']

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatStateDetails(log) {
  try {
    if (log.action === 'CREATE') {
      const state = JSON.parse(log.new_state || '{}')
      return (
        <div className="audit-detail-list">
          {Object.entries(state).map(([key, val]) => (
            <div key={key} className="audit-detail-item">
              <span className="audit-prop">{key}:</span>{' '}
              <span className="audit-val">{String(val ?? '—')}</span>
            </div>
          ))}
        </div>
      )
    }

    if (log.action === 'DELETE') {
      const state = JSON.parse(log.previous_state || '{}')
      return (
        <div className="audit-detail-list">
          {Object.entries(state).map(([key, val]) => (
            <div key={key} className="audit-detail-item">
              <span className="audit-prop">{key}:</span>{' '}
              <span className="audit-val-prev">{String(val ?? '—')}</span>
            </div>
          ))}
        </div>
      )
    }

    if (log.action === 'UPDATE') {
      const prev = JSON.parse(log.previous_state || '{}')
      const next = JSON.parse(log.new_state || '{}')
      const changedKeys = Object.keys(prev)
      
      if (changedKeys.length === 0) return <span className="audit-muted">No key properties modified</span>

      return (
        <div className="audit-detail-list">
          {changedKeys.map((key) => (
            <div key={key} className="audit-detail-item">
              <span className="audit-prop">{key}:</span>{' '}
              <span className="audit-val-prev">{String(prev[key] ?? '—')}</span>
              <span className="audit-arrow"> ➔ </span>
              <span className="audit-val">{String(next[key] ?? '—')}</span>
            </div>
          ))}
        </div>
      )
    }
  } catch {
    return <span className="audit-error-text">Unable to parse state history</span>
  }
  return null
}

function AuditLogs() {
  const { employee: loggedInEmployee } = useOutletContext()
  const isAdmin = loggedInEmployee?.role === 'Admin'

  const [searchTerm, setSearchTerm] = useState('')
  const [tableFilter, setTableFilter] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [dateMode, setDateMode] = useState('any')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0])
  const [currentPage, setCurrentPage] = useState(1)
  const lastDate = dateMode === 'day' ? dateFrom : dateTo
  const isDateRangeReversed = dateMode === 'range' && dateFrom && dateTo && dateFrom > dateTo
  const {
    items: visibleLogs,
    total,
    totalPages,
    isLoading,
    isRefreshing,
    error: loadError,
    reload,
  } = usePagedList(
    searchAuditLogs,
    {
      query: useDebouncedValue(searchTerm),
      action: actionFilter,
      table: tableFilter,
      date_from: (dateMode !== 'any' && dateFrom) || undefined,
      date_to: (dateMode !== 'any' && lastDate) || undefined,
    },
    { page: currentPage, pageSize, errorMessage: 'Unable to load security logs.' },
  )

  // Non-admins are redirected or denied
  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div>
      <style>{`
        .audit-badge {
          display: inline-block;
          padding: 2px 6px;
          border-radius: 4px;
          font-size: 0.7rem;
          font-weight: bold;
          text-transform: uppercase;
        }
        .audit-badge.create {
          background-color: #e6f4ea;
          color: #137333;
        }
        .audit-badge.update {
          background-color: #fef7e0;
          color: #b06000;
        }
        .audit-badge.delete {
          background-color: #fce8e6;
          color: #c5221f;
        }
        .audit-detail-list {
          display: flex;
          flex-direction: column;
          gap: 3px;
          font-family: monospace;
          font-size: 0.75rem;
          max-width: 450px;
        }
        .audit-detail-item {
          word-break: break-all;
        }
        .audit-prop {
          color: #555;
          font-weight: bold;
        }
        .audit-val {
          color: #137333;
        }
        .audit-val-prev {
          color: #c5221f;
          text-decoration: line-through;
        }
        .audit-arrow {
          color: #888;
        }
        .audit-muted {
          color: #888;
          font-style: italic;
          font-size: 0.75rem;
        }
        .audit-error-text {
          color: #c5221f;
          font-size: 0.75rem;
        }
        .audit-filters {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
          gap: 16px;
          margin-bottom: 16px;
        }
        .page-size {
          display: flex;
          white-space: nowrap;
          align-items: center;
          gap: 8px;
        }
        @media (max-width: 768px) {
          .audit-filters {
            grid-template-columns: 1fr;
            gap: 12px;
          }
        }
      `}</style>

      <header className="page-heading">
        <h1>Audit Logs</h1>
        <p>Review system transactions, patient profile creations, bill updates, and configuration revisions.</p>
      </header>

      <section className="panel">
        <div className="audit-filters">
          <label>
            Search logs
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                setCurrentPage(1)
              }}
              placeholder="Search by cashier, table, or ID"
            />
          </label>
          <label>
            Action
            <select
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value)
                setCurrentPage(1)
              }}
            >
              <option value="">All Actions</option>
              <option value="CREATE">Create</option>
              <option value="UPDATE">Update</option>
              <option value="DELETE">Delete</option>
            </select>
          </label>
          <label>
            Entity Table
            <select
              value={tableFilter}
              onChange={(e) => {
                setTableFilter(e.target.value)
                setCurrentPage(1)
              }}
            >
              <option value="">All Tables</option>
              <option value="patients">Patients</option>
              <option value="bills">Bills</option>
              <option value="services">Services</option>
              <option value="employees">Employees</option>
              <option value="hospital_settings">Hospital Settings</option>
            </select>
          </label>
          <label>
            Date
            <select
              value={dateMode}
              onChange={(e) => {
                setDateMode(e.target.value)
                setDateFrom('')
                setDateTo('')
                setCurrentPage(1)
              }}
            >
              <option value="any">All dates</option>
              <option value="day">Specific date</option>
              <option value="range">Date range</option>
            </select>
          </label>
          {dateMode !== 'any' && (
            <label>
              {dateMode === 'day' ? 'On' : 'From'}
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value)
                  setCurrentPage(1)
                }}
              />
            </label>
          )}
          {dateMode === 'range' && (
            <label>
              To
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => {
                  setDateTo(e.target.value)
                  setCurrentPage(1)
                }}
              />
            </label>
          )}
        </div>

        {isDateRangeReversed && (
          <p className="form-error" role="alert">The end date is before the start date.</p>
        )}

        {isLoading ? (
          <LoadingState message="Loading security audit trail…" />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : (
          <>
            <div className="table-meta">
              <span role="status">{isRefreshing ? 'Loading entries…' : `${total} entries found`}</span>
              <label className="page-size">
                Entries per page
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    setCurrentPage(1)
                  }}
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>{size === 'all' ? 'All' : size}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="table-wrap">
              <table className="patients-table">
                <thead>
                  <tr>
                    <th>Timestamp</th>
                    <th>Cashier</th>
                    <th>Action</th>
                    <th>Target Table</th>
                    <th>Target ID</th>
                    <th>State Changes Details</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleLogs.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="empty-state">
                        No audit logs matching filters found.
                      </td>
                    </tr>
                  ) : (
                    visibleLogs.map((log) => {
                      const cashierName = log.employee_name
                        || (log.employee_id ? `Deleted employee #${log.employee_id}` : 'System/Default')

                      return (
                        <tr key={log.id}>
                          <td><strong>{dateFormatter.format(new Date(log.timestamp))}</strong></td>
                          <td>{cashierName}</td>
                          <td>
                            <span className={`audit-badge ${log.action.toLowerCase()}`}>
                              {log.action}
                            </span>
                          </td>
                          <td><code>{log.target_table}</code></td>
                          <td><code>{log.target_id}</code></td>
                          <td>{formatStateDetails(log)}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              label="Audit logs pagination"
            />
          </>
        )}
      </section>
    </div>
  )
}

export default AuditLogs

import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import BillTable from '../components/BillTable.jsx'
import { ErrorState, LoadingState } from '../components/PageState.jsx'
import { getApiErrorMessage } from '../services/api.js'
import { getDashboardSummary } from '../services/reportService.js'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
})

function Dashboard() {
  const { employee } = useOutletContext()
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let isActive = true

    async function loadDashboard() {
      try {
        const data = await getDashboardSummary()
        if (isActive) setSummary(data)
      } catch (requestError) {
        if (isActive) {
          setError(getApiErrorMessage(requestError, 'Unable to load dashboard data.'))
        }
      } finally {
        if (isActive) setIsLoading(false)
      }
    }

    loadDashboard()
    return () => {
      isActive = false
    }
  }, [])

  if (isLoading) {
    return <LoadingState message="Loading dashboard…" />
  }

  if (error) {
    return <ErrorState message={error} />
  }

  const recentBills = summary.recent_bills.map((bill) => ({
    id: bill.id,
    invoiceNumber: bill.invoice_number,
    patientName: bill.patient.full_name,
    date: dateFormatter.format(new Date(bill.created_at)),
    paymentMode: bill.payment_mode,
    isCancelled: Boolean(bill.cancelled_at),
    total: currencyFormatter.format(Number(bill.grand_total)),
  }))

  const summaryCards = [
    { label: "Today's revenue", value: currencyFormatter.format(Number(summary.today_revenue)) },
    { label: 'Bills today', value: summary.bills_today },
    { label: 'Patients today', value: summary.patients_today },
  ]

  return (
    <div>
      <header className="page-heading dashboard-header">
        <div>
          <h1>Dashboard</h1>
          <p>
            Welcome back, {employee.full_name}.
          </p>
        </div>
        <nav className="quick-actions" aria-label="Quick actions">
          <Link to="/bills/new" className="button button-primary">New bill</Link>
          <Link to="/patients" state={{ openRegister: true }} className="button button-secondary">New patient</Link>
          {employee?.role === 'Admin' && (
            <Link to="/reports" className="button button-secondary">Reports</Link>
          )}
        </nav>
      </header>
      <section className="summary-grid dashboard-summary" aria-label="Today's summary">
        {summaryCards.map((card) => (
          <article className="summary-card" key={card.label}>
            <span>{card.label}</span>
            <strong>{card.value}</strong>
          </article>
        ))}
      </section>
      <section className="panel">
        <div className="section-heading recent-bills-heading">
          <div>
            <h2>Recent bills</h2>
            <p>Latest invoices created by the billing team.</p>
          </div>
          <Link to="/bills" className="text-link">View all bills</Link>
        </div>
        <BillTable bills={recentBills} />
      </section>
    </div>
  )
}

export default Dashboard

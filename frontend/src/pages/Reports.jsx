import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useOutletContext } from 'react-router-dom'
import {
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js'
import { Bar, Line } from 'react-chartjs-2'
import { ErrorState, LoadingState } from '../components/PageState.jsx'
import { getApiErrorMessage } from '../services/api.js'
import { getReportSummary } from '../services/reportService.js'

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Tooltip,
  Legend,
  Filler,
)

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
})
const dayFormatter = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
})
const monthFormatter = new Intl.DateTimeFormat('en-IN', {
  month: 'short',
  year: 'numeric',
})

// Turns "2026-12-28" into that calendar day, whatever this computer's time zone.
function parseDay(value) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(year, month - 1, day)
}

const chartOptions = {
  responsive: true,
  maintainAspectRatio: false,
  interaction: {
    mode: 'index',
    intersect: false,
  },
  plugins: {
    legend: {
      display: false,
    },
    tooltip: {
      callbacks: {
        label: (context) => currencyFormatter.format(context.parsed.y),
      },
    },
  },
  scales: {
    y: {
      beginAtZero: true,
      ticks: {
        callback: (value) => `₹${Number(value).toLocaleString('en-IN')}`,
      },
      grid: {
        color: '#edf1f5',
      },
    },
    x: {
      grid: {
        display: false,
      },
    },
  },
}

function Reports() {
  const { employee: currentUser } = useOutletContext()
  const [report, setReport] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReports = useCallback(async () => {
    if (!currentUser || currentUser.role !== 'Admin') return
    setIsLoading(true)
    setError('')
    try {
      setReport(await getReportSummary())
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, 'Unable to load report data.'))
    } finally {
      setIsLoading(false)
    }
  }, [currentUser])

  useEffect(() => {
    if (currentUser && currentUser.role === 'Admin') {
      loadReports()
    }
  }, [loadReports, currentUser])

  const charts = useMemo(() => report && ({
    daily: {
      labels: report.daily.map((point) => dayFormatter.format(parseDay(point.start))),
      datasets: [{
        label: 'Revenue',
        data: report.daily.map((point) => Number(point.revenue)),
        backgroundColor: '#176b62',
        borderRadius: 6,
      }],
    },
    monthly: {
      labels: report.monthly.map((point) => monthFormatter.format(parseDay(point.start))),
      datasets: [{
        label: 'Revenue',
        data: report.monthly.map((point) => Number(point.revenue)),
        borderColor: '#1d4f7a',
        backgroundColor: 'rgb(29 79 122 / 12%)',
        pointBackgroundColor: '#1d4f7a',
        pointRadius: 4,
        tension: 0.3,
        fill: true,
      }],
    },
  }), [report])

  if (!currentUser || currentUser.role !== 'Admin') {
    return <Navigate to="/dashboard" replace />
  }

  if (isLoading) {
    return <LoadingState message="Loading reports…" />
  }

  if (error) {
    return <ErrorState message={error} onRetry={loadReports} />
  }

  const cards = [
    { label: "Today's revenue", value: currencyFormatter.format(Number(report.today_revenue)) },
    { label: 'Last 7 days', value: currencyFormatter.format(Number(report.weekly_revenue)) },
    { label: 'This month', value: currencyFormatter.format(Number(report.monthly_revenue)) },
    { label: 'Number of bills', value: report.bill_count.toLocaleString('en-IN') },
    { label: 'Average bill value', value: currencyFormatter.format(Number(report.average_bill_value)) },
  ]

  return (
    <div>
      <header className="page-heading">
        <h1>Reports</h1>
        <p>Revenue and billing performance based on saved invoices. Cancelled bills are not counted.</p>
      </header>
      <section className="report-summary" aria-label="Report summary">
        {cards.map((card) => (
          <article className="summary-card" key={card.label}>
            <span>{card.label}</span>
            <strong>{card.value}</strong>
          </article>
        ))}
      </section>
      <section className="report-charts">
        <article className="panel chart-panel">
          <div className="chart-heading">
            <h2>Daily revenue</h2>
            <p>Last seven calendar days</p>
          </div>
          <div className="chart-container">
            <Bar
              data={charts.daily}
              options={chartOptions}
              role="img"
              aria-label="Daily revenue for the last seven days"
            />
          </div>
        </article>
        <article className="panel chart-panel">
          <div className="chart-heading">
            <h2>Monthly revenue</h2>
            <p>Last six calendar months</p>
          </div>
          <div className="chart-container">
            <Line
              data={charts.monthly}
              options={chartOptions}
              role="img"
              aria-label="Monthly revenue for the last six months"
            />
          </div>
        </article>
      </section>
    </div>
  )
}

export default Reports

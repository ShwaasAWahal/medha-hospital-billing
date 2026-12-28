import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Modal from '../components/Modal.jsx'
import { ErrorState, LoadingState } from '../components/PageState.jsx'
import Pagination from '../components/Pagination.jsx'
import PatientPicker from '../components/PatientPicker.jsx'
import PrintableInvoice from '../components/PrintableInvoice.jsx'
import useDebouncedValue from '../hooks/useDebouncedValue.js'
import usePagedList from '../hooks/usePagedList.js'
import { getApiErrorMessage } from '../services/api.js'
import {
  cancelBill,
  getBill,
  searchBills,
  updateBill,
} from '../services/billService.js'
import { getSettings } from '../services/settingService.js'

const PAGE_SIZE = 8
const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
})
const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function BillEditForm({ bill, isSaving, error, onCancel, onSubmit }) {
  const [patient, setPatient] = useState(bill.patient)
  const [discount, setDiscount] = useState(String(Number(bill.discount_percent)))
  const [paymentMode, setPaymentMode] = useState(bill.payment_mode)
  const [paymentReference, setPaymentReference] = useState(bill.payment_reference ?? '')
  const paymentModes = ['Cash', 'Card', 'UPI']

  function handleSubmit(event) {
    event.preventDefault()
    onSubmit({
      patient_id: patient.id,
      discount: Number(discount) || 0,
      payment_mode: paymentMode,
      payment_reference: paymentReference.trim(),
    })
  }

  return (
    <form className="form-stack" onSubmit={handleSubmit} aria-busy={isSaving}>
      <PatientPicker selectedPatient={patient} onSelect={setPatient} disabled={isSaving} />
      <div className="form-grid">
        <label>
          Discount (%)
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            disabled={isSaving}
            required
          />
        </label>
        <label>
          Payment mode
          <select value={paymentMode} onChange={(event) => {
            setPaymentMode(event.target.value)
            setPaymentReference('')
          }} disabled={isSaving} required>
            {!paymentModes.includes(paymentMode) && <option value={paymentMode}>{paymentMode}</option>}
            {paymentModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
          </select>
        </label>
        {paymentMode !== 'Cash' && (
          <label className="full-width-field">
            {paymentMode} reference number (optional)
            <input
              value={paymentReference}
              onChange={(event) => setPaymentReference(event.target.value)}
              maxLength="100"
              autoComplete="off"
              disabled={isSaving}
            />
          </label>
        )}
      </div>
      <p className="form-note">Totals change only if you change the discount, using this bill's original tax rate. To correct services, cancel the bill and create a new one.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" onClick={onCancel} disabled={isSaving}>Cancel</Button>
        <Button type="submit" disabled={isSaving || !patient}>{isSaving ? 'Saving…' : 'Save changes'}</Button>
      </div>
    </form>
  )
}

function CancelBillForm({ bill, isSaving, error, onClose, onSubmit }) {
  const [reason, setReason] = useState('')

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(reason.trim())
      }}
      aria-busy={isSaving}
    >
      <p>
        Cancel bill <strong>{bill.invoice_number}</strong>? It stays in the records marked as
        cancelled and no longer counts as revenue. This cannot be undone.
      </p>
      <label>
        Reason
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          minLength="3"
          maxLength="255"
          placeholder="e.g. Wrong patient selected"
          disabled={isSaving}
          required
          autoFocus
        />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="form-actions">
        <Button variant="secondary" onClick={onClose} disabled={isSaving}>Keep bill</Button>
        <Button type="submit" variant="danger" disabled={isSaving || reason.trim().length < 3}>
          {isSaving ? 'Cancelling…' : 'Cancel bill'}
        </Button>
      </div>
    </form>
  )
}

function Bills() {
  const location = useLocation()
  const navigate = useNavigate()
  const { employee } = useOutletContext()
  const isAdmin = employee?.role === 'Admin'
  const [invoiceSearch, setInvoiceSearch] = useState('')
  const [patientSearch, setPatientSearch] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [sortOrder, setSortOrder] = useState('date-desc')
  const [currentPage, setCurrentPage] = useState(1)
  const [isViewOpen, setIsViewOpen] = useState(false)
  const [viewedBill, setViewedBill] = useState(null)
  const [isViewLoading, setIsViewLoading] = useState(false)
  const [editingBill, setEditingBill] = useState(null)
  const [billToCancel, setBillToCancel] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)
  const [operationError, setOperationError] = useState('')

  const {
    items: visibleBills,
    total,
    totalPages,
    isLoading,
    error: loadError,
    reload,
  } = usePagedList(
    searchBills,
    {
      invoice: useDebouncedValue(invoiceSearch),
      patient: useDebouncedValue(patientSearch),
      day: dateFilter || undefined,
      sort: sortOrder,
    },
    { page: currentPage, pageSize: PAGE_SIZE, errorMessage: 'Unable to load bills.' },
  )

  // "Edit this bill" on the New bill page opens the edit window here.
  const editBillId = location.state?.editBillId
  useEffect(() => {
    if (!editBillId) return undefined
    let isActive = true
    getBill(editBillId)
      .then((bill) => {
        if (!isActive) return
        setEditingBill(bill)
        navigate('/bills', { replace: true, state: null })
      })
      .catch(() => {
        // The bill can still be opened from the list.
      })
    return () => {
      isActive = false
    }
  }, [editBillId, navigate])

  function updateFilter(setter, value) {
    setter(value)
    setCurrentPage(1)
  }

  async function openBill(billId) {
    setIsViewOpen(true)
    setIsViewLoading(true)
    setViewedBill(null)
    setOperationError('')
    try {
      const [bill, settings] = await Promise.all([getBill(billId), getSettings()])
      setViewedBill({ ...bill, settings })
    } catch (error) {
      setOperationError(getApiErrorMessage(error, 'Unable to load bill.'))
    } finally {
      setIsViewLoading(false)
    }
  }

  async function saveBill(values) {
    setIsSaving(true)
    setOperationError('')
    try {
      await updateBill(editingBill.id, values)
      setEditingBill(null)
      setCurrentPage(1)
      await reload()
    } catch (error) {
      setOperationError(getApiErrorMessage(error, 'Unable to update bill.'))
    } finally {
      setIsSaving(false)
    }
  }

  async function confirmCancel(reason) {
    setIsCancelling(true)
    setOperationError('')
    try {
      await cancelBill(billToCancel.id, reason)
      setBillToCancel(null)
      await reload()
    } catch (error) {
      setOperationError(getApiErrorMessage(error, 'Unable to cancel bill.'))
    } finally {
      setIsCancelling(false)
    }
  }

  return (
    <div>
      <header className="page-heading heading-row">
        <div>
          <h1>Bills</h1>
          <p>Review invoices and payment details.</p>
        </div>
        <Link to="/bills/new" className="button button-primary">Create bill</Link>
      </header>
      <section className="panel">
        <div className="bill-filters">
          <label>
            Search invoice
            <input
              type="search"
              value={invoiceSearch}
              onChange={(event) => updateFilter(setInvoiceSearch, event.target.value)}
              placeholder="Invoice or reference number"
            />
          </label>
          <label>
            Search patient
            <input
              type="search"
              value={patientSearch}
              onChange={(event) => updateFilter(setPatientSearch, event.target.value)}
              placeholder="Name, code, or phone"
            />
          </label>
          <label>
            Bill date
            <input
              type="date"
              value={dateFilter}
              onChange={(event) => updateFilter(setDateFilter, event.target.value)}
            />
          </label>
          <label>
            Sort by
            <select value={sortOrder} onChange={(event) => updateFilter(setSortOrder, event.target.value)}>
              <option value="date-desc">Newest first</option>
              <option value="date-asc">Oldest first</option>
              <option value="invoice-asc">Invoice ascending</option>
              <option value="invoice-desc">Invoice descending</option>
              <option value="total-desc">Total: high to low</option>
              <option value="total-asc">Total: low to high</option>
            </select>
          </label>
        </div>

        {isLoading ? (
          <LoadingState message="Loading bills…" />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={reload} />
        ) : (
          <>
            <div className="table-meta">
              <span>{total} bills</span>
              {(invoiceSearch || patientSearch || dateFilter) && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setInvoiceSearch('')
                    setPatientSearch('')
                    setDateFilter('')
                    setCurrentPage(1)
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
            <div className="table-wrap">
              <table className="bills-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Patient</th>
                    <th>Phone</th>
                    <th>Date</th>
                    <th>Payment</th>
                    <th className="numeric">Total</th>
                    <th><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBills.length === 0 ? (
                    <tr><td colSpan="7" className="empty-state">No bills found.</td></tr>
                  ) : visibleBills.map((bill) => {
                    const { patient } = bill
                    return (
                      <tr key={bill.id}>
                        <td>
                          <strong>{bill.invoice_number}</strong>
                          {bill.cancelled_at && <span className="cancelled-badge">Cancelled</span>}
                        </td>
                        <td>
                          <span className="table-primary">{patient.full_name}</span>
                          <small>{patient.patient_code}</small>
                        </td>
                        <td>{patient.phone || '—'}</td>
                        <td>{dateFormatter.format(new Date(bill.created_at))}</td>
                        <td>
                          <span className="table-primary">{bill.payment_mode}</span>
                          {bill.payment_reference && <small>Ref: {bill.payment_reference}</small>}
                        </td>
                        <td className="numeric"><strong>{currencyFormatter.format(Number(bill.grand_total))}</strong></td>
                        <td>
                          <div className="table-actions">
                            <Button variant="ghost" onClick={() => openBill(bill.id)}>View</Button>
                            {!bill.cancelled_at && (
                              <Button
                                variant="ghost"
                                onClick={() => {
                                  setOperationError('')
                                  setEditingBill(bill)
                                }}
                              >
                                Edit
                              </Button>
                            )}
                            {isAdmin && !bill.cancelled_at && (
                              <Button
                                variant="danger-ghost"
                                onClick={() => {
                                  setOperationError('')
                                  setBillToCancel(bill)
                                }}
                              >
                                Cancel
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              label="Bill table pagination"
            />
          </>
        )}
      </section>

      <Modal
        isOpen={isViewOpen}
        title="Bill details"
        onClose={() => setIsViewOpen(false)}
        className="modal-wide"
      >
        {isViewLoading ? (
          <LoadingState message="Loading bill…" />
        ) : operationError ? (
          <p className="form-error" role="alert">{operationError}</p>
        ) : viewedBill && (
          <PrintableInvoice
            invoiceNumber={viewedBill.invoice_number}
            createdAt={viewedBill.created_at}
            patient={viewedBill.patient}
            items={viewedBill.items}
            subtotal={Number(viewedBill.subtotal)}
            discount={Number(viewedBill.discount)}
            tax={Number(viewedBill.tax)}
            taxRate={Number(viewedBill.tax_rate)}
            grandTotal={Number(viewedBill.grand_total)}
            paymentMode={viewedBill.payment_mode}
            paymentReference={viewedBill.payment_reference}
            cancelledAt={viewedBill.cancelled_at}
            cancellationReason={viewedBill.cancellation_reason}
            canPrint
            onPrint={() => window.print()}
            employeeName={viewedBill?.employee?.full_name}
            hospitalSettings={viewedBill.settings}
          />
        )}
      </Modal>

      <Modal
        isOpen={Boolean(editingBill)}
        title={`Edit ${editingBill?.invoice_number || 'bill'}`}
        onClose={() => {
          if (!isSaving) setEditingBill(null)
        }}
      >
        {editingBill && (
          <BillEditForm
            key={editingBill.id}
            bill={editingBill}
            isSaving={isSaving}
            error={operationError}
            onCancel={() => setEditingBill(null)}
            onSubmit={saveBill}
          />
        )}
      </Modal>

      <Modal
        isOpen={Boolean(billToCancel)}
        title="Cancel bill"
        onClose={() => {
          if (!isCancelling) setBillToCancel(null)
        }}
      >
        {billToCancel && (
          <CancelBillForm
            key={billToCancel.id}
            bill={billToCancel}
            isSaving={isCancelling}
            error={operationError}
            onClose={() => setBillToCancel(null)}
            onSubmit={confirmCancel}
          />
        )}
      </Modal>
    </div>
  )
}

export default Bills

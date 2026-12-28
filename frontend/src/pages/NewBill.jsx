import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import BillForm from '../components/BillForm.jsx'
import { ErrorState } from '../components/PageState.jsx'
import { getApiErrorMessage } from '../services/api.js'
import { createBill } from '../services/billService.js'
import { getServices } from '../services/serviceService.js'
import { getSettings } from '../services/settingService.js'

const configuredTaxRate = Number(import.meta.env.VITE_TAX_RATE_PERCENT ?? 18)
const TAX_RATE = Number.isFinite(configuredTaxRate) && configuredTaxRate >= 0
  ? configuredTaxRate
  : 18

let nextServiceId = 1

function createServiceRow() {
  return {
    id: `service-${nextServiceId++}`,
    service_name: '',
    quantity: '1',
    unit_price: '',
  }
}

// Identifies one bill across save attempts, so a retry cannot save it twice.
// crypto.randomUUID() is avoided because it is missing on plain-HTTP sites.
function createRequestKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function roundMoney(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function NewBill() {
  const location = useLocation()
  const navigate = useNavigate()
  const { employee } = useOutletContext()
  const isAdmin = employee?.role === 'Admin'
  const [selectedPatient, setSelectedPatient] = useState(() => {
    return location.state?.selectedPatient || null
  })

  useEffect(() => {
    if (location.state?.selectedPatient) {
      window.history.replaceState({}, document.title)
    }
  }, [location])
  const [loadError, setLoadError] = useState('')
  const [services, setServices] = useState(() => [createServiceRow()])
  const [availableServices, setAvailableServices] = useState([])
  const [hospitalSettings, setHospitalSettings] = useState(null)
  const [discount, setDiscount] = useState('0')
  const [paymentMode, setPaymentMode] = useState('')
  const [paymentReference, setPaymentReference] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedBill, setSavedBill] = useState(null)
  const [requestKey, setRequestKey] = useState(createRequestKey)

  const loadFormData = useCallback(async () => {
    setLoadError('')
    try {
      const [serviceData, settingsData] = await Promise.all([
        getServices(),
        getSettings(),
      ])
      setAvailableServices(serviceData)
      setHospitalSettings(settingsData)
    } catch (error) {
      setLoadError(getApiErrorMessage(error, 'Unable to load services or settings.'))
    }
  }, [])

  useEffect(() => {
    loadFormData()
  }, [loadFormData])

  const totals = useMemo(() => {
    const lineTotals = services.map((service) => roundMoney(
      (Number(service.quantity) || 0) * (Number(service.unit_price) || 0),
    ))
    const subtotal = roundMoney(lineTotals.reduce((sum, total) => sum + total, 0))
    const discountPercent = Math.max(0, Math.min(100, Number(discount) || 0))
    const discountAmount = roundMoney(subtotal * (discountPercent / 100))
    const taxableAmount = Math.max(0, subtotal - discountAmount)
    const currentTaxRate = hospitalSettings ? Number(hospitalSettings.tax_rate) : TAX_RATE
    const tax = roundMoney(taxableAmount * currentTaxRate / 100)

    return {
      lineTotals,
      subtotal,
      discount: discountAmount,
      tax,
      grandTotal: roundMoney(taxableAmount + tax),
    }
  }, [discount, services, hospitalSettings])

  function startNewBill() {
    setSelectedPatient(null)
    setServices([createServiceRow()])
    setDiscount('0')
    setPaymentMode('')
    setPaymentReference('')
    setSaveError('')
    setSavedBill(null)
    setRequestKey(createRequestKey())
  }

  function selectPatient(patient) {
    setSelectedPatient(patient)
    setSaveError('')
  }

  function changeService(serviceId, field, value) {
    setServices((current) => current.map((service) => (
      service.id === serviceId ? { ...service, [field]: value } : service
    )))
    setSaveError('')
  }

  function addService() {
    setServices((current) => [...current, createServiceRow()])
    setSaveError('')
  }

  function removeService(serviceId) {
    setServices((current) => current.filter((service) => service.id !== serviceId))
    setSaveError('')
  }

  function validateDraft() {
    if (!selectedPatient) return 'Select a patient.'
    if (services.some((service) => !service.service_name.trim())) {
      return 'Every service must have a name.'
    }
    if (services.some((service) => Number(service.quantity) <= 0)) {
      return 'Service quantity must be greater than zero.'
    }
    if (services.some((service) => service.unit_price === '' || Number(service.unit_price) < 0)) {
      return 'Service prices must be zero or greater.'
    }
    const discountPercent = Number(discount) || 0
    if (discountPercent < 0 || discountPercent > 100) {
      return 'Discount percentage must be between 0 and 100.'
    }
    if (!paymentMode) return 'Select a payment mode.'
    return ''
  }

  // Receptionists cannot type prices, so bring their draft up to date if an
  // admin changed the service list after this page was opened.
  async function refreshListPrices() {
    try {
      const latest = await getServices()
      const prices = new Map(latest.map((service) => [service.name, String(service.price)]))
      setAvailableServices(latest)
      setServices((current) => current.map((service) => ({
        ...service,
        unit_price: prices.get(service.service_name) ?? service.unit_price,
      })))
    } catch {
      // The save error is already shown.
    }
  }

  async function saveBill(event) {
    event.preventDefault()
    if (savedBill) return
    const validationError = validateDraft()
    if (validationError) {
      setSaveError(validationError)
      return
    }

    setIsSaving(true)
    setSaveError('')
    try {
      const bill = await createBill({
        patient_id: selectedPatient.id,
        discount: Number(discount) || 0,
        payment_mode: paymentMode,
        payment_reference: paymentReference.trim(),
        request_key: requestKey,
        items: services.map((service) => ({
          service_name: service.service_name.trim(),
          quantity: Number(service.quantity),
          unit_price: Number(service.unit_price),
        })),
      })
      setSavedBill(bill)
    } catch (error) {
      setSaveError(getApiErrorMessage(error, 'Unable to save bill.'))
      if (!isAdmin && error.response?.status === 400) await refreshListPrices()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div>
      <header className="page-heading">
        <h1>New bill</h1>
        <p>Create a patient invoice and add billable services.</p>
      </header>
      {loadError && <ErrorState message={loadError} onRetry={loadFormData} />}
      <BillForm
        selectedPatient={selectedPatient}
        onSelectPatient={selectPatient}
        services={services}
        availableServices={availableServices}
        onServiceChange={changeService}
        onAddService={addService}
        onRemoveService={removeService}
        discount={discount}
        onDiscountChange={(event) => {
          setDiscount(event.target.value)
          setSaveError('')
        }}
        paymentMode={paymentMode}
        onPaymentModeChange={(event) => {
          setPaymentMode(event.target.value)
          // A reference belongs to one payment method only.
          setPaymentReference('')
          setSaveError('')
        }}
        paymentReference={paymentReference}
        onPaymentReferenceChange={(event) => {
          setPaymentReference(event.target.value)
          setSaveError('')
        }}
        totals={totals}
        taxRate={savedBill ? Number(savedBill.tax_rate) : hospitalSettings ? Number(hospitalSettings.tax_rate) : TAX_RATE}
        savedBill={savedBill}
        isSaving={isSaving}
        error={saveError}
        onSubmit={saveBill}
        onStartNewBill={startNewBill}
        onEditSavedBill={() => navigate('/bills', { state: { editBillId: savedBill.id } })}
        onPrint={() => window.print()}
        canEditPrices={isAdmin}
        employeeName={employee?.full_name}
        hospitalSettings={hospitalSettings}
      />
    </div>
  )
}

export default NewBill

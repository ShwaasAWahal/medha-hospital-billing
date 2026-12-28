import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import BillForm from '../components/BillForm.jsx'
import { getApiErrorMessage } from '../services/api.js'
import { createBill } from '../services/billService.js'
import { getPatients } from '../services/patientService.js'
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
  const [patients, setPatients] = useState([])
  const [patientSearch, setPatientSearch] = useState('')
  const [selectedPatient, setSelectedPatient] = useState(() => {
    return location.state?.selectedPatient || null
  })

  useEffect(() => {
    if (location.state?.selectedPatient) {
      window.history.replaceState({}, document.title)
    }
  }, [location])
  const [isPatientLoading, setIsPatientLoading] = useState(true)
  const [patientError, setPatientError] = useState('')
  const [services, setServices] = useState(() => [createServiceRow()])
  const [availableServices, setAvailableServices] = useState([])
  const [hospitalSettings, setHospitalSettings] = useState(null)
  const [discount, setDiscount] = useState('0')
  const [paymentMode, setPaymentMode] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedBill, setSavedBill] = useState(null)
  const [requestKey, setRequestKey] = useState(createRequestKey)

  const loadPatients = useCallback(async () => {
    setIsPatientLoading(true)
    setPatientError('')
    try {
      const [patientData, serviceData, settingsData] = await Promise.all([
        getPatients(),
        getServices(),
        getSettings(),
      ])
      setPatients(patientData)
      setAvailableServices(serviceData)
      setHospitalSettings(settingsData)
    } catch (error) {
      setPatientError(getApiErrorMessage(error, 'Unable to load patient, service or settings data.'))
    } finally {
      setIsPatientLoading(false)
    }
  }, [])

  useEffect(() => {
    loadPatients()
  }, [loadPatients])

  const patientResults = useMemo(() => {
    const query = patientSearch.trim().toLowerCase()
    if (!query) return []
    return patients.filter((patient) => (
      patient.patient_code.toLowerCase().includes(query)
      || patient.full_name.toLowerCase().includes(query)
      || patient.phone?.toLowerCase().includes(query)
    )).slice(0, 6)
  }, [patientSearch, patients])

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
    setPatientSearch('')
    setServices([createServiceRow()])
    setDiscount('0')
    setPaymentMode('')
    setSaveError('')
    setSavedBill(null)
    setRequestKey(createRequestKey())
  }

  function selectPatient(patient) {
    setSelectedPatient(patient)
    setPatientSearch('')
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
      <BillForm
        patientSearch={patientSearch}
        onPatientSearchChange={(event) => setPatientSearch(event.target.value)}
        patientResults={patientResults}
        selectedPatient={selectedPatient}
        onSelectPatient={selectPatient}
        isPatientLoading={isPatientLoading}
        patientError={patientError}
        onRetryPatients={loadPatients}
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
        employeeName={employee?.full_name}
        hospitalSettings={hospitalSettings}
      />
    </div>
  )
}

export default NewBill

import { useEffect, useState } from 'react'
import useDebouncedValue from '../hooks/useDebouncedValue.js'
import { getApiErrorMessage } from '../services/api.js'
import { searchPatients } from '../services/patientService.js'
import Button from './Button.jsx'
import PatientSearch from './PatientSearch.jsx'

const MAX_RESULTS = 6

function PatientPicker({ selectedPatient, onSelect, disabled = false }) {
  const [searchText, setSearchText] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [found, setFound] = useState({ query: '', patients: [], error: '' })
  const query = searchText.trim()
  const debouncedQuery = useDebouncedValue(query)

  useEffect(() => {
    if (!debouncedQuery) return undefined
    let isActive = true
    searchPatients({ query: debouncedQuery, limit: MAX_RESULTS })
      .then((result) => ({ patients: result.items, error: '' }))
      .catch((error) => ({
        patients: [],
        error: getApiErrorMessage(error, 'Unable to search patients.'),
      }))
      .then((result) => {
        if (isActive) setFound({ query: debouncedQuery, ...result })
      })
    return () => {
      isActive = false
    }
  }, [debouncedQuery, attempt])

  if (selectedPatient) {
    return (
      <div className="selected-patient">
        <div>
          <strong>{selectedPatient.full_name}</strong>
          <span>{selectedPatient.patient_code} · {selectedPatient.phone || 'No phone'}</span>
        </div>
        <Button variant="ghost" onClick={() => onSelect(null)} disabled={disabled}>Change</Button>
      </div>
    )
  }

  // Never offer results for something other than what is typed now.
  const isSearching = Boolean(query) && found.query !== query

  return (
    <div className="patient-picker">
      <PatientSearch
        value={searchText}
        onChange={(event) => setSearchText(event.target.value)}
        placeholder="Search by code, name, or phone"
      />
      {isSearching && (
        <span className="inline-status" role="status">
          <span className="page-spinner" aria-hidden="true" /> Searching patients…
        </span>
      )}
      {query && !isSearching && (found.error ? (
        <div className="status-message error-message" role="alert">
          <span>{found.error}</span>
          <Button
            variant="secondary"
            onClick={() => {
              setFound({ query: '', patients: [], error: '' })
              setAttempt((current) => current + 1)
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <div className="patient-results">
          {found.patients.length ? found.patients.map((patient) => (
            <button
              type="button"
              key={patient.id}
              className="patient-result"
              disabled={disabled}
              onClick={() => {
                setSearchText('')
                onSelect(patient)
              }}
            >
              <strong>{patient.full_name}</strong>
              <span>{patient.patient_code} · {patient.phone || 'No phone'}</span>
            </button>
          )) : <p className="empty-state">No matching patients.</p>}
        </div>
      ))}
    </div>
  )
}

export default PatientPicker

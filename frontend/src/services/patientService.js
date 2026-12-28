import { requestData } from './api.js'

export async function searchPatients(params) {
  return requestData({ method: 'get', url: '/patients/search', params })
}

export async function createPatient(patient) {
  return requestData({ method: 'post', url: '/patients', data: patient })
}

export async function updatePatient(patientId, patient) {
  return requestData({
    method: 'put',
    url: `/patients/${encodeURIComponent(patientId)}`,
    data: patient,
  })
}

export async function deletePatient(patientId) {
  return requestData({
    method: 'delete',
    url: `/patients/${encodeURIComponent(patientId)}`,
  })
}

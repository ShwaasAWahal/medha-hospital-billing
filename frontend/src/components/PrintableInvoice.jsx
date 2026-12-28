import { useState } from 'react'
import Button from './Button.jsx'

const PRINT_SIZE_KEY = 'hospital_billing_invoice_print_size'
const PRINT_SIZES = [
  { value: 'small', label: 'Small', scale: 1 },
  { value: 'medium', label: 'Medium', scale: 1.4 },
  { value: 'large', label: 'Large', scale: 1.7 },
  { value: 'extra-large', label: 'Extra large', scale: 2 },
]
const DEFAULT_PRINT_SIZE = PRINT_SIZES[1]

// Remembered on this computer, because it depends on the printer and paper.
function savedPrintSize() {
  const saved = window.localStorage.getItem(PRINT_SIZE_KEY)
  return PRINT_SIZES.find((size) => size.value === saved) ?? DEFAULT_PRINT_SIZE
}

function formatJustDate(dateString) {
  if (!dateString) return '—'
  const date = new Date(dateString)
  const day = String(date.getDate()).padStart(2, '0')
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const month = months[date.getMonth()]
  const year = date.getFullYear()
  return `${day}/${month}/${year}`
}

function PrintableInvoice({
  invoiceNumber,
  createdAt,
  patient,
  items,
  subtotal,
  discount,
  tax,
  taxRate,
  grandTotal,
  paymentMode,
  paymentReference,
  canPrint,
  onPrint,
  hospitalSettings,
  cancelledAt,
  cancellationReason,
}) {
  const netAmount = subtotal - discount
  const [printSize, setPrintSize] = useState(savedPrintSize)

  function changePrintSize(event) {
    const size = PRINT_SIZES.find((option) => option.value === event.target.value)
    setPrintSize(size)
    window.localStorage.setItem(PRINT_SIZE_KEY, size.value)
  }

  const hospitalName = hospitalSettings?.name || import.meta.env.VITE_HOSPITAL_NAME || 'MEDHA HOSPITAL'
  const hospitalAddress = hospitalSettings
    ? `${hospitalSettings.address}, ${hospitalSettings.city}, ${hospitalSettings.state} - ${hospitalSettings.pin}`
    : import.meta.env.VITE_HOSPITAL_ADDRESS || 'Hospital Address, City, State - PIN'
  const hospitalPhone = hospitalSettings?.phone || import.meta.env.VITE_HOSPITAL_PHONE || '+91 XXXXX XXXXX'
  const hospitalEmail = hospitalSettings?.email || import.meta.env.VITE_HOSPITAL_EMAIL || 'billing@hospital.example'
  const hospitalGstin = hospitalSettings?.gstin || import.meta.env.VITE_HOSPITAL_GSTIN || 'GSTIN Placeholder'

  return (
    <div className="printable-invoice">
      <style>{`
        .legacy-print-layout {
          min-height: auto !important;
          border: 0 !important;
          border-radius: 0 !important;
          box-shadow: none !important;
          color: #000 !important;
          background: #fff !important;
          font-family: 'Courier New', Courier, monospace !important;
          padding: 10px 15px !important;
          line-height: 1.25 !important;
          font-size: 13px !important;
        }

        @media print {
          .invoice-sheet.legacy-print-layout {
            min-height: auto !important;
            height: auto !important;
            padding: 0 !important;
            zoom: var(--invoice-print-scale);
          }
        }
        
        .cancelled-legacy {
          margin-bottom: 8px !important;
          border: 2px solid #000 !important;
          padding: 6px !important;
          text-align: center !important;
          font-size: 13px !important;
          font-weight: bold !important;
        }

        .invoice-header-legacy {
          border-bottom: 2px solid #000 !important;
          padding-bottom: 6px !important;
          margin-bottom: 8px !important;
        }
        
        .hospital-info-legacy h2 {
          margin: 0 0 3px !important;
          font-size: 17px !important;
          font-weight: 700 !important;
          letter-spacing: 0.5px !important;
          text-transform: uppercase !important;
          color: #000 !important;
        }
        
        .hospital-address-legacy {
          margin: 0 0 2px !important;
          font-size: 11px !important;
          color: #000 !important;
        }
        
        .hospital-contact-legacy {
          margin: 0 !important;
          font-size: 11px !important;
          color: #000 !important;
        }
        
        .metadata-table-legacy {
          margin-bottom: 8px !important;
          border-bottom: 1.5px solid #000 !important;
          padding-bottom: 6px !important;
        }
        
        .info-table-grid {
          width: 100% !important;
          border-collapse: collapse !important;
        }
        
        .info-table-grid td {
          padding: 2px 4px !important;
          vertical-align: top !important;
          font-size: 11px !important;
          color: #000 !important;
          border: none !important;
        }
        
        .info-table-grid td.lbl {
          white-space: nowrap !important;
          font-weight: bold !important;
          width: 15% !important;
        }
        
        .info-table-grid td.val {
          width: 35% !important;
        }
        
        .items-table-legacy {
          margin-bottom: 8px !important;
        }
        
        .items-grid-legacy {
          width: 100% !important;
          border-collapse: collapse !important;
        }
        
        .items-grid-legacy th {
          border-top: 1.5px solid #000 !important;
          border-bottom: 1.5px solid #000 !important;
          padding: 4px 6px !important;
          font-weight: bold !important;
          text-align: left !important;
          font-size: 11px !important;
          color: #000 !important;
        }
        
        .items-grid-legacy td {
          padding: 4px 6px !important;
          font-size: 11px !important;
          vertical-align: top !important;
          color: #000 !important;
          border: none !important;
        }
        
        .items-grid-legacy th.numeric,
        .items-grid-legacy td.numeric {
          text-align: right !important;
        }
        
        .desc-col {
          width: 55% !important;
        }
        
        .rate-col {
          width: 15% !important;
        }
        
        .qty-col {
          width: 10% !important;
        }
        
        .amount-col {
          width: 20% !important;
        }
        
        .totals-row-legacy td {
          padding: 3px 6px !important;
          border: none !important;
        }
        
        .totals-row-legacy .totals-label {
          font-weight: bold !important;
          text-align: left !important;
          padding-left: 20px !important;
          white-space: nowrap !important;
        }
        
        .totals-row-legacy .totals-value {
          text-align: right !important;
          font-weight: bold !important;
        }
        
        .grand-total-row-legacy td {
          border-top: 1px solid #000 !important;
          border-bottom: 1.5px solid #000 !important;
          padding-top: 5px !important;
          padding-bottom: 5px !important;
        }
        
        .footer-legacy {
          display: flex !important;
          justify-content: space-between !important;
          align-items: flex-end !important;
          margin-top: 12px !important;
          padding-bottom: 5px !important;
        }
        
        .footer-left {
          flex: 1 !important;
        }
        
        .payment-mode-legacy {
          font-size: 12px !important;
          border: 1px solid #000 !important;
          padding: 4px 10px !important;
          display: inline-block !important;
          font-weight: bold !important;
          color: #000 !important;
        }
      `}</style>

      <div className="invoice-toolbar no-print">
        <span>{canPrint ? 'Invoice ready to print' : 'Save the bill to enable printing'}</span>
        <div className="invoice-print-controls">
          <label>
            Print size
            <select value={printSize.value} onChange={changePrintSize}>
              {PRINT_SIZES.map((size) => (
                <option key={size.value} value={size.value}>{size.label}</option>
              ))}
            </select>
          </label>
          <Button onClick={onPrint} disabled={!canPrint}>Print invoice</Button>
        </div>
      </div>

      <article
        className="invoice-sheet legacy-print-layout"
        style={{ '--invoice-print-scale': printSize.scale }}
        aria-label="Printable hospital invoice"
      >
        <header className="invoice-header-legacy">
          <div className="hospital-info-legacy">
            <h2>{hospitalName}</h2>
            <p className="hospital-address-legacy">{hospitalAddress}</p>
            <p className="hospital-contact-legacy">Phone: {hospitalPhone} | Email: {hospitalEmail} | GSTIN: {hospitalGstin}</p>
          </div>
        </header>

        {cancelledAt && (
          <div className="cancelled-legacy">
            CANCELLED on {formatJustDate(cancelledAt)}
            {cancellationReason && ` - ${cancellationReason}`}
          </div>
        )}

        <section className="metadata-table-legacy">
          <table className="info-table-grid">
            <tbody>
              <tr>
                <td className="lbl">Receipt No</td>
                <td className="val">: {invoiceNumber || 'DRAFT'}</td>
                <td className="lbl">Date</td>
                <td className="val">: {formatJustDate(createdAt)}</td>
              </tr>
              <tr>
                <td className="lbl">Name</td>
                <td className="val">: {patient?.full_name || '—'}</td>
                <td className="lbl">Age/Sex</td>
                <td className="val">: {patient ? `${patient.age} Yrs / ${patient.gender === 'Male' ? 'M' : patient.gender === 'Female' ? 'F' : patient.gender}` : '—'}</td>
              </tr>
              <tr>
                <td className="lbl">Reg. No</td>
                <td className="val">: {patient?.patient_code || '—'}</td>
                {/* <td className="lbl">Bill No</td>
                <td className="val">: {invoiceNumber || 'DRAFT'}</td> */}
              </tr>
              <tr>
                {/* <td className="lbl">UHID</td>
                <td className="val">: {patient?.patient_code || '—'}</td> */}
                <td className="lbl"></td>
                <td className="val"></td>
              </tr>
              <tr>
                <td className="lbl">Address</td>
                <td className="val" colSpan="3">: {patient?.address || '—'}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section className="items-table-legacy">
          <table className="items-grid-legacy">
            <thead>
              <tr>
                <th className="desc-col">Description</th>
                <th className="rate-col numeric">Rate</th>
                <th className="qty-col numeric">Qty</th>
                <th className="amount-col numeric">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="desc-col">{item.service_name}</td>
                  <td className="rate-col numeric">{Number(item.unit_price).toFixed(2)}</td>
                  <td className="qty-col numeric">{item.quantity}</td>
                  <td className="amount-col numeric">{Number(item.total).toFixed(2)}</td>
                </tr>
              ))}
              <tr className="totals-row-legacy">
                <td colSpan="1" className="blank-cell"></td>
                <td colSpan="2" className="totals-label">Total Amount (Rs.)</td>
                <td className="totals-value numeric">{Number(subtotal).toFixed(2)}</td>
              </tr>
              {Number(discount) > 0 && (
                <tr className="totals-row-legacy">
                  <td colSpan="1" className="blank-cell"></td>
                  <td colSpan="2" className="totals-label">Discount (Rs.)</td>
                  <td className="totals-value numeric">&minus; {Number(discount).toFixed(2)}</td>
                </tr>
              )}
              <tr className="totals-row-legacy">
                <td colSpan="1" className="blank-cell"></td>
                <td colSpan="2" className="totals-label">Net Amount (Rs.)</td>
                <td className="totals-value numeric">{Number(netAmount).toFixed(2)}</td>
              </tr>
              {Number(tax) > 0 && (
                <tr className="totals-row-legacy">
                  <td colSpan="1" className="blank-cell"></td>
                  <td colSpan="2" className="totals-label">Tax ({taxRate}%)</td>
                  <td className="totals-value numeric">{Number(tax).toFixed(2)}</td>
                </tr>
              )}
              <tr className="totals-row-legacy grand-total-row-legacy">
                <td colSpan="1" className="blank-cell"></td>
                <td colSpan="2" className="totals-label">{cancelledAt ? 'Cancelled Amount (Rs.)' : 'Paid Amount (Rs.)'}</td>
                <td className="totals-value numeric">{Number(grandTotal).toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <footer className="footer-legacy">
          <div className="footer-left">
            <div className="payment-mode-legacy">
              Mode of Payment: {paymentMode ? paymentMode.toUpperCase() : 'CASH'}
              {paymentReference && <><br />Ref No: {paymentReference}</>}
            </div>
          </div>
        </footer>
      </article>
    </div>
  )
}

export default PrintableInvoice

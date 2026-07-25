# MEDHA Hospital Billing System

A desktop billing and invoicing application built for **Medha Hospital**. It lets front-desk and admin staff register patients, generate itemized bills for hospital services, print professional invoices, and keep track of daily revenue — all from a single, easy-to-use app installed directly on the hospital's computer.

---

## 🧾 What This Software Does

Medha Hospital Billing is a complete, role-based hospital billing solution that replaces manual, paper-based invoicing with a fast digital workflow.

**Core features:**

- **Patient Management** — Register new patients with details like name, age, gender, phone number, and address. Each patient gets a unique patient code and can be searched instantly when creating a bill.
- **Service & Price Catalog** — Maintain a master list of hospital services (consultations, tests, procedures, room charges, etc.) along with their prices, so staff never have to type prices manually.
- **Bill Generation** — Create itemized bills by picking services and quantities for a patient. The system automatically calculates the subtotal, applies any discount, adds tax (GST), and computes the grand total.
- **Printable Invoices** — Every bill can be printed or saved as a clean, professional invoice with the hospital's name, address, and GSTIN, ready to hand to the patient.
- **Dashboard & Reports** — A dashboard gives a quick snapshot of billing activity, and a reports section helps staff review revenue and billing trends over time.
- **Employee & Role Management** (Admin only) — Admins can create staff accounts and assign roles:
  - **Admin** — Full access, including managing employees, services, hospital settings, and viewing audit logs.
  - **Receptionist** — Can manage patients and create/view bills, but cannot manage employees or system settings.
- **Hospital Settings** — Admins can configure the hospital's name, address, contact details, GSTIN, and tax rate, which automatically appear on every invoice.
- **Audit Logs** — Every important change (bills, patients, employees, services) is logged with who made the change and when, for accountability and record-keeping.
- **Secure Login** — Every staff member logs in with a username and password; passwords are securely hashed and sessions are protected using signed access tokens (JWT).

In short: it's a self-contained hospital billing counter — register a patient, pick their services, generate and print the bill — with proper access control and a paper trail behind it.

---

## ⚙️ How It Works

The application is built with a **client-server architecture**, packaged so hospital staff only ever interact with a simple installed desktop app.

| Layer | Technology | Purpose |
|---|---|---|
| **Desktop App (Frontend)** | Electron + React (Vite) | The window staff actually see and use — patient forms, billing screens, invoices, dashboard, reports |
| **Backend API** | Python + FastAPI | Handles logins, business logic, calculations (subtotal/tax/total), and talks to the database |
| **Database** | PostgreSQL (via SQLAlchemy) | Stores patients, bills, services, employees, hospital settings, and audit logs |
| **Authentication** | JWT (JSON Web Tokens) + bcrypt password hashing | Keeps staff logins secure and enforces Admin vs. Receptionist permissions |

**The flow, in practice:**

1. Staff opens the desktop app and logs in with their username and password.
2. The frontend (Electron/React window) sends requests to the backend API to fetch or update data — patients, services, bills, settings, etc.
3. The FastAPI backend validates the request, checks the staff member's role/permissions, applies billing calculations (tax, discount, totals), and reads/writes data in the PostgreSQL database.
4. Every create/update/delete action is recorded in the audit log for traceability.
5. Finished bills can be printed directly from the app as a formatted invoice for the patient.

Because the frontend is packaged with **Electron**, it runs as a normal desktop application (Windows/Mac/Linux) rather than requiring staff to open a web browser — while still talking to the backend API behind the scenes over the network.

---

## 💻 Installation (Recommended: from the Releases tab)

The easiest and recommended way to install the app is to download the pre-built installer from the **[Releases](../../releases)** tab of this repository — no coding or setup required.

**Steps:**

1. Go to the **[Releases](../../releases)** page of this repository.
2. Under the latest release, download the installer for your operating system:
   - **Windows** → the `.exe` installer
   - **macOS** → the `.dmg` file
   - **Linux** → the `.AppImage` file
3. Run the downloaded installer and follow the on-screen setup steps.
4. Launch **MEDHA Hospital Billing** from your desktop/applications menu like any other app.
5. Log in with the staff credentials provided by your hospital administrator.

> **Note:** The app will automatically check for and notify you of new updates once installed.

That's it — no need to install Python, Node.js, or set up a database manually. All of that is bundled and configured on the server side; the installer only sets up the app you interact with.

---

## 🔒 A Note on Security & Data

This software handles sensitive patient and billing information. Access is restricted by staff login and role permissions (Admin/Receptionist), and all sensitive actions are recorded in the audit log. Hospital administrators should ensure staff credentials are kept confidential and that only authorized personnel have access to Admin accounts.

---

## 📌 Project Info

- **Developed for:** Medha Hospital
- **Developer:** Shwaas A. Wahal
- **Tech Stack:** Electron, React, FastAPI, PostgreSQL, JWT

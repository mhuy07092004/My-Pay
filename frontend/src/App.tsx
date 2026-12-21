import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useParams } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { USE_MOCK } from './lib/mock/flag'
import { About } from './pages/About'
import { Feature } from './pages/Feature'
import { Landing } from './pages/Landing'
import { Login } from './pages/Login'
import { ResetPassword } from './pages/ResetPassword'
import { Pricing } from './pages/Pricing'
import { Dashboard } from './pages/dashboard/dashboard'
import { DashboardLayout } from './pages/dashboard/DashboardLayout'
import { Report } from './pages/dashboard/report'
import { Settings } from './pages/dashboard/settings'
import { Calculator } from './pages/dashboard/calculator'
import { Debt } from './pages/dashboard/debt'
import { Payslip } from './pages/dashboard/payslip'
import { Timesheet } from './pages/dashboard/timesheet'

function AuthLoading() {
  return (
    <div className="flex min-h-svh items-center justify-center bg-[#09090B] text-sm text-[#A1A1AA]">
      Loading…
    </div>
  )
}

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <AuthLoading />
  if (!user) {
    return <Navigate to="/login" replace />
  }
  return children
}

function RedirectIfAuthenticated({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <AuthLoading />
  if (user) {
    return <Navigate to="/dashboard" replace />
  }
  return children
}

function PeriodLink() {
  const { periodId } = useParams()
  return <Navigate to={`/dashboard/payslip?period=${periodId ?? ''}`} replace />
}

function MockDataBadge() {
  if (!USE_MOCK) return null
  return (
    <div className="pointer-events-none fixed top-2 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-[#C8E664] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#18181B]">
      MOCK DATA
    </div>
  )
}

function App() {
  return (
    <>
      <MockDataBadge />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/features" element={<Feature />} />
        <Route path="/about" element={<About />} />
        <Route
          path="/login"
          element={
            <RedirectIfAuthenticated>
              <Login />
            </RedirectIfAuthenticated>
          }
        />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route
          path="/dashboard"
          element={
            <RequireAuth>
              <DashboardLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="calendar" element={<Navigate to="/dashboard/timesheet" replace />} />
          <Route path="timesheet" element={<Timesheet />} />
          <Route path="payslip" element={<Payslip />} />
          <Route path="history" element={<Navigate to="/dashboard/payslip" replace />} />
          <Route path="calculator" element={<Calculator />} />
          <Route path="debt" element={<Debt />} />
          <Route path="timesheet/newshifts" element={<Navigate to="/dashboard/timesheet" replace />} />
          <Route path="timesheet/:periodId" element={<PeriodLink />} />
          <Route path="report" element={<Report />} />
          <Route path="settings" element={<Settings />} />
        </Route>
      </Routes>
    </>
  )
}

export default App

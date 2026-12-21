import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { ScrollbarAutohide } from '../components/scrollbar/scrollbar_autohide.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { PayDataProvider } from './context/PayDataContext.tsx'
import { TimesheetProvider } from './context/TimesheetContext.tsx'
import './i18n'
import './index.css'
import { AppErrorBoundary } from '../components/error_boundary.tsx'
import App from './App.tsx'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      retry: 1,
      refetchOnWindowFocus: true,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <ScrollbarAutohide />
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <PayDataProvider>
              <TimesheetProvider>
                <App />
              </TimesheetProvider>
            </PayDataProvider>
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
)

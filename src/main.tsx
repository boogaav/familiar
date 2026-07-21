import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PrivyProvider, usePrivy } from '@privy-io/react-auth'
import './index.css'
import App, { type AuthInfo } from './App.tsx'

// Privy gates creation. Without an app id (VITE_PRIVY_APP_ID) auth is OFF and
// the forge stays open — set the id locally in .env.local and on Pages via the
// PRIVY_APP_ID repo variable.
const PRIVY_APP_ID = (import.meta.env.VITE_PRIVY_APP_ID as string | undefined) ?? ''

function AuthedApp() {
  const { ready, authenticated, user, login, logout } = usePrivy()
  const auth: AuthInfo = {
    ready,
    authenticated,
    userId: user?.id ?? null,
    address: user?.wallet?.address ?? null,
    email: user?.email?.address ?? null,
    login,
    logout,
  }
  return <App auth={auth} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {PRIVY_APP_ID ? (
      <PrivyProvider
        appId={PRIVY_APP_ID}
        config={{
          appearance: { theme: 'dark', accentColor: '#b5ff3d' },
        }}
      >
        <AuthedApp />
      </PrivyProvider>
    ) : (
      <App auth={null} />
    )}
  </StrictMode>,
)

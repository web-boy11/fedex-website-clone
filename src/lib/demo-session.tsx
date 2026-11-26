import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from 'react'

// Demo-only session: picks a role, never collects credentials. Stored in
// sessionStorage so it lasts for the browser tab, and read after hydration.
export type DemoRole = 'customer' | 'admin'

type Session = {
  role: DemoRole | null
  ready: boolean
  signIn: (role: DemoRole) => void
  signOut: () => void
}

const KEY = 'concept-demo-role'
const SESSION_EVENT = 'concept-demo-session-change'
const SessionContext = createContext<Session | null>(null)

function subscribeSession(cb: () => void) {
  window.addEventListener(SESSION_EVENT, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(SESSION_EVENT, cb)
    window.removeEventListener('storage', cb)
  }
}

function getRoleSnapshot(): DemoRole | null {
  const stored = window.sessionStorage.getItem(KEY)
  return stored === 'customer' || stored === 'admin' ? stored : null
}

export function DemoSessionProvider({ children }: { children: ReactNode }) {
  const role = useSyncExternalStore(subscribeSession, getRoleSnapshot, () => null)
  const ready = useSyncExternalStore(
    subscribeSession,
    () => true,
    () => false,
  )

  const signIn = useCallback((r: DemoRole) => {
    window.sessionStorage.setItem(KEY, r)
    window.dispatchEvent(new Event(SESSION_EVENT))
  }, [])
  const signOut = useCallback(() => {
    window.sessionStorage.removeItem(KEY)
    window.dispatchEvent(new Event(SESSION_EVENT))
  }, [])

  return (
    <SessionContext.Provider value={{ role, ready, signIn, signOut }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useDemoSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useDemoSession must be used inside DemoSessionProvider')
  return ctx
}

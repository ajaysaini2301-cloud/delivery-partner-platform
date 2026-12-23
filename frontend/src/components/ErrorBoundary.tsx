import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface State {
  failed: boolean
}

/** Last-resort guard so a rendering bug shows a recovery screen instead of a blank page. */
class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled UI error', error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4">
        <section role="alert" className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-xl shadow-slate-200/60">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Something went wrong</h1>
          <p className="mt-3 text-sm leading-6 text-slate-500">
            The page hit an unexpected error. Your data is safe. Reload to try again.
          </p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-6 rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200">
            Reload page
          </button>
        </section>
      </div>
    )
  }
}

export default ErrorBoundary

import { Link } from 'react-router-dom'

function NotFoundPage() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#FAF7F3] px-4">
      <section className="w-full max-w-md rounded-3xl border border-[#F1E8DF] bg-white p-8 text-center shadow-[0_12px_36px_rgba(120,72,30,0.08)]">
        <p className="text-sm font-semibold text-[#C2410C]">404</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">Page not found</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">The page you are looking for does not exist or has moved.</p>
        <Link to="/" className="mt-6 inline-flex rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20">
          Back to home
        </Link>
      </section>
    </div>
  )
}

export default NotFoundPage

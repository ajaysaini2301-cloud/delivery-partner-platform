import { Link } from 'react-router-dom'
import { CustomerIcon } from '../../components/customer/CustomerIcons'
import StatusFilterList from '../../components/delivery/StatusFilterList'
import { customerService } from '../../services/deliveryService'

function CustomerRequestsPage() {
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#F25C05]">My Orders</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">
            My delivery orders
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Track active deliveries and review your past orders.
          </p>
        </div>
        <Link
          to="/customer/requests/new"
          className="inline-flex items-center gap-2 rounded-xl bg-[#F25C05] px-4 py-2.5 text-sm font-bold text-white shadow-[0_6px_16px_rgba(242,92,5,0.22)] transition hover:bg-[#DC5200] focus:outline-none focus:ring-4 focus:ring-[#F25C05]/20"
        >
          <CustomerIcon name="book" className="h-4 w-4" />
          New request
        </Link>
      </header>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_2px_10px_rgba(15,23,42,0.04)] sm:p-5">
        <StatusFilterList
          tone="customer"
          load={customerService.listRequests}
          basePath="/customer/requests"
          emptyMessage="No requests here yet. Create a request to find a partner for your work."
        />
      </section>
    </div>
  )
}

export default CustomerRequestsPage

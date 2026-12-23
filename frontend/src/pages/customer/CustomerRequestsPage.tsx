import { Link } from 'react-router-dom'
import StatusFilterList from '../../components/delivery/StatusFilterList'
import { customerService } from '../../services/deliveryService'

function CustomerRequestsPage() {
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">My delivery requests</h1>
        <Link to="/customer/requests/new"
          className="rounded-xl bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-800 focus:outline-none focus:ring-4 focus:ring-indigo-200">
          New request
        </Link>
      </div>
      <StatusFilterList load={customerService.listRequests} basePath="/customer/requests"
        emptyMessage="No requests here yet. Create a request to get an item delivered." />
    </div>
  )
}

export default CustomerRequestsPage

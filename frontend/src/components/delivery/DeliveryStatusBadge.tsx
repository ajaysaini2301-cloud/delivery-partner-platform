import type { DeliveryStatus } from '../../types/delivery'
import { STATUS_LABELS, STATUS_STYLES } from '../../utils/deliveryPresentation'

function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  )
}

export default DeliveryStatusBadge

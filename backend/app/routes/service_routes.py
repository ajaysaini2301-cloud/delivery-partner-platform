"""HTTP routes for the Partner's own service (one service per Partner account)."""

from flask import Blueprint, g, request

from app.routes.delivery_routes import _respond
from app.services import catalog_service
from app.utils.route_guards import require_partner_onboarding

partner_service_bp = Blueprint("partner_service", __name__, url_prefix="/api/partner/service")


# Allowed before KYC approval so the service can be reviewed early; matching needs both approvals.
@partner_service_bp.get("")
@require_partner_onboarding
@_respond
def get_own_service():
    return catalog_service.get_own_service(g.account)


@partner_service_bp.put("")
@require_partner_onboarding
@_respond
def save_own_service():
    return catalog_service.save_own_service(g.account, request.get_json(silent=True))


SERVICE_BLUEPRINTS = (partner_service_bp,)

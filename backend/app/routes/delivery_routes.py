"""HTTP routes for availability, delivery requests, offers, negotiation, chat and notifications.

Handlers stay thin: authorization via route guards, business rules in services.
"""

from functools import wraps
from io import BytesIO

from flask import Blueprint, g, jsonify, request, send_file

from app.services import (
    availability_service,
    catalog_service,
    delivery_service,
    message_service,
    review_service,
    service_request_service,
)
from app.services.authorization import AuthError
from app.services.delivery_common import DeliveryError
from app.utils.route_guards import require_approved_partner, require_authenticated, require_customer
from app.utils.upload_validation import (
    MAX_REQUEST_ATTACHMENT_BYTES,
    UploadValidationError,
    read_bounded_stream,
)

availability_bp = Blueprint("availability", __name__, url_prefix="/api/partner")
customer_bp = Blueprint("customer_requests", __name__, url_prefix="/api/customer")
partner_jobs_bp = Blueprint("partner_jobs", __name__, url_prefix="/api/partner")
deliveries_bp = Blueprint("deliveries", __name__, url_prefix="/api/deliveries")
notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/notifications")


def _body():
    payload = request.get_json(silent=True)
    return payload if isinstance(payload, dict) else {}


def _respond(view):
    """Translate service errors into the standard {"error": code} response."""

    @wraps(view)
    def wrapped(*args, **kwargs):
        try:
            response = view(*args, **kwargs)
        except (DeliveryError, AuthError) as exc:
            return jsonify({"error": exc.code}), exc.status
        if isinstance(response, tuple):
            body, status = response
            return _no_store(jsonify(body)), status
        return _no_store(jsonify(response))

    return wrapped


def _no_store(response):
    response.headers["Cache-Control"] = "private, no-store"
    return response


# ---- Partner availability (approved Partner, active partner role)
@availability_bp.get("/availability")
@require_approved_partner
@_respond
def get_availability():
    return availability_service.get_availability(g.account)


@availability_bp.put("/availability")
@require_approved_partner
@_respond
def set_availability():
    return availability_service.set_availability(g.account, _body())


@availability_bp.put("/work-schedule")
@require_approved_partner
@_respond
def save_work_schedule():
    return availability_service.save_work_schedule(g.account, _body())


@availability_bp.put("/location")
@require_approved_partner
@_respond
def update_location():
    return availability_service.update_location(g.account, _body())


# ---- Customer
@customer_bp.get("/services")
@require_customer
@_respond
def service_options():
    return catalog_service.service_options(g.account, request.args.get("service_mode"))


@customer_bp.get("/services/search")
@require_customer
@_respond
def search_services():
    return catalog_service.search_services(
        g.account, request.args.get("q"), request.args.get("service_mode"),
        request.args.get("latitude"), request.args.get("longitude"), request.args.get("radius_km"),
    )


@customer_bp.get("/partners/nearby")
@require_customer
@_respond
def nearby_partners():
    return availability_service.nearby_partners(
        g.account.user_id,
        request.args.get("latitude"), request.args.get("longitude"), request.args.get("radius_km"),
    )


@customer_bp.post("/requests")
@require_customer
@_respond
def create_request():
    return delivery_service.create_request(g.account, _body()), 201


@customer_bp.get("/requests")
@require_customer
@_respond
def list_requests():
    return delivery_service.list_customer_requests(
        g.account, request.args.get("status"), request.args.get("limit"), request.args.get("offset")
    )


@customer_bp.post("/requests/<int:request_id>/attachments")
@require_customer
def upload_request_attachment(request_id: int):
    upload = request.files.get("attachment")
    if upload is None or not upload.filename:
        return jsonify({"error": "attachment_required"}), 400
    try:
        data = read_bounded_stream(upload.stream, MAX_REQUEST_ATTACHMENT_BYTES)
        payload = delivery_service.add_request_attachment(
            g.account, request_id, data, upload.filename, upload.mimetype
        )
    except (DeliveryError, UploadValidationError) as exc:
        return jsonify({"error": exc.code}), exc.status
    response = jsonify(payload)
    response.headers["Cache-Control"] = "private, no-store"
    return response, 201


@customer_bp.post("/requests/<int:request_id>/offers")
@require_customer
@_respond
def add_offers(request_id: int):
    return delivery_service.add_offers(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/broadcast")
@require_customer
@_respond
def broadcast(request_id: int):
    return delivery_service.broadcast(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/cancel")
@require_customer
@_respond
def cancel(request_id: int):
    return delivery_service.cancel_request(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/release")
@require_customer
@_respond
def release(request_id: int):
    return delivery_service.release_partner(g.account, request_id, _body())


@customer_bp.get("/requests/<int:request_id>/matches")
@require_customer
@_respond
def request_matches(request_id: int):
    return delivery_service.get_matches(g.account, request_id, request.args.get("radius_km"))


@customer_bp.get("/requests/<int:request_id>/partners")
@require_customer
@_respond
def service_partners(request_id: int):
    return delivery_service.list_service_partners(g.account, request_id, request.args)


@customer_bp.post("/requests/<int:request_id>/select-partner")
@require_customer
@_respond
def select_service_partner(request_id: int):
    return delivery_service.select_service_partner(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/send")
@require_customer
@_respond
def send_to_partners(request_id: int):
    return delivery_service.send_to_partners(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/select")
@require_customer
@_respond
def select_partner(request_id: int):
    return service_request_service.select_partner(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/offers/<int:offer_id>/remove")
@require_customer
@_respond
def remove_offer(request_id: int, offer_id: int):
    return service_request_service.remove_pending_offer(g.account, request_id, offer_id)


@customer_bp.post("/requests/<int:request_id>/confirm-completion")
@require_customer
@_respond
def confirm_completion(request_id: int):
    return service_request_service.confirm_completion(g.account, request_id)


@customer_bp.post("/requests/<int:request_id>/report-issue")
@require_customer
@_respond
def report_issue(request_id: int):
    return service_request_service.report_issue(g.account, request_id, _body())


@customer_bp.post("/requests/<int:request_id>/review")
@require_customer
@_respond
def submit_review(request_id: int):
    return review_service.submit_review(g.account, request_id, _body())


# ---- Partner offers and job execution
@partner_jobs_bp.get("/offers")
@require_approved_partner
@_respond
def list_offers():
    return delivery_service.list_partner_offers(
        g.account, request.args.get("status"), request.args.get("limit"), request.args.get("offset")
    )


@partner_jobs_bp.get("/offers/<int:offer_id>")
@require_approved_partner
@_respond
def get_offer(offer_id: int):
    return service_request_service.get_partner_offer(g.account, offer_id)


@partner_jobs_bp.post("/offers/<int:offer_id>/withdraw-interest")
@require_approved_partner
@_respond
def withdraw_interest(offer_id: int):
    return service_request_service.withdraw_interest(g.account, offer_id)


@partner_jobs_bp.post("/offers/<int:offer_id>/accept")
@require_approved_partner
@_respond
def accept_offer(offer_id: int):
    return delivery_service.accept_offer(g.account, offer_id, _body())


@partner_jobs_bp.post("/offers/<int:offer_id>/decline")
@require_approved_partner
@_respond
def decline_offer(offer_id: int):
    return delivery_service.decline_offer(g.account, offer_id)


@partner_jobs_bp.get("/deliveries")
@require_approved_partner
@_respond
def list_deliveries():
    return delivery_service.list_partner_deliveries(
        g.account, request.args.get("status"), request.args.get("limit"), request.args.get("offset")
    )


@partner_jobs_bp.post("/deliveries/<int:request_id>/withdraw")
@require_approved_partner
@_respond
def withdraw(request_id: int):
    return delivery_service.withdraw_partner(g.account, request_id, _body())


@partner_jobs_bp.post("/deliveries/<int:request_id>/start")
@require_approved_partner
@_respond
def start_work(request_id: int):
    return service_request_service.start_work(g.account, request_id)


@partner_jobs_bp.post("/deliveries/<int:request_id>/progress")
@require_approved_partner
@_respond
def post_progress(request_id: int):
    return service_request_service.post_progress(g.account, request_id, _body())


@partner_jobs_bp.post("/deliveries/<int:request_id>/submit-completion")
@require_approved_partner
@_respond
def submit_completion(request_id: int):
    return service_request_service.submit_completion(g.account, request_id, _body())


@partner_jobs_bp.post("/deliveries/<int:request_id>/pickup")
@require_approved_partner
@_respond
def pickup(request_id: int):
    return delivery_service.mark_picked_up(g.account, request_id, _body())


@partner_jobs_bp.post("/deliveries/<int:request_id>/complete")
@require_approved_partner
@_respond
def complete(request_id: int):
    return delivery_service.complete_delivery(g.account, request_id, _body())


@partner_jobs_bp.post("/deliveries/<int:request_id>/fail")
@require_approved_partner
@_respond
def fail(request_id: int):
    return delivery_service.report_failure(g.account, request_id, _body())


@partner_jobs_bp.get("/conversations")
@require_approved_partner
@_respond
def list_conversations():
    return message_service.list_partner_conversations(g.account)


# ---- Shared by both parties of a delivery (participation enforced in the service)
@deliveries_bp.get("/<int:request_id>")
@require_authenticated
@_respond
def get_delivery(request_id: int):
    return delivery_service.get_delivery(g.account, request_id)


@deliveries_bp.get("/<int:request_id>/attachments/<int:attachment_id>")
@require_authenticated
def get_request_attachment(request_id: int, attachment_id: int):
    try:
        data, mime_type = delivery_service.get_request_attachment(g.account, request_id, attachment_id)
    except DeliveryError as exc:
        return jsonify({"error": exc.code}), exc.status
    response = send_file(BytesIO(data), mimetype=mime_type, as_attachment=False, max_age=0)
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@deliveries_bp.post("/<int:request_id>/price")
@require_authenticated
@_respond
def propose_price(request_id: int):
    return delivery_service.propose_price(g.account, request_id, _body())


@deliveries_bp.post("/<int:request_id>/confirm")
@require_authenticated
@_respond
def confirm_price(request_id: int):
    return delivery_service.confirm_price(g.account, request_id)


@deliveries_bp.get("/<int:request_id>/messages")
@require_authenticated
@_respond
def list_messages(request_id: int):
    return message_service.list_messages(
        g.account, request_id, request.args.get("after_id"), request.args.get("partner_id")
    )


@deliveries_bp.post("/<int:request_id>/messages")
@require_authenticated
@_respond
def send_message(request_id: int):
    return message_service.send_message(g.account, request_id, _body()), 201


@deliveries_bp.post("/<int:request_id>/agreement")
@require_authenticated
@_respond
def propose_terms(request_id: int):
    return service_request_service.propose_terms(g.account, request_id, _body())


@deliveries_bp.post("/<int:request_id>/agreement/accept")
@require_authenticated
@_respond
def accept_terms(request_id: int):
    return service_request_service.accept_terms(g.account, request_id, _body())


@deliveries_bp.post("/<int:request_id>/report")
@require_authenticated
@_respond
def report_problem(request_id: int):
    return review_service.report_problem(g.account, request_id, _body()), 201


# ---- Notifications
@notifications_bp.get("")
@require_authenticated
@_respond
def list_notifications():
    return message_service.list_notifications(g.account, request.args.get("unread_only"), request.args.get("limit"))


@notifications_bp.post("/read")
@require_authenticated
@_respond
def mark_read():
    return message_service.mark_notifications_read(g.account, _body())

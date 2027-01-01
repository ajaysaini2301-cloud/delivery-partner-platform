"""Integration tests: Partner-created services (one per account), Admin service approval,
requirement-to-Partner matching, sending to one / up to five Partners or broadcasting,
Customer confirmation, versioned agreements, on-site execution, reviews and reports."""

import pytest

from app.services.authorization import ADMIN_SESSION_COOKIE, admin_token_hash
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_account,
    create_admin_account,
    create_test_app,
    patch_database,
    with_session,
)
from test_delivery_flow import NEAR, PUNE, approved_partner as delivery_partner, customer, go_online, make_request

FAR = (19.0760, 72.8777)  # Mumbai, ~120 km from Pune


@pytest.fixture
def env(monkeypatch, test_db_connection):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def insert_profile(connection, user_id, *, approval="approved"):
    kyc = {"approved": "approved", "pending": "submitted"}[approval]
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles (user_id, date_of_birth, gender, address_line, city, state, pincode,
                                             kyc_status, approval_status)
               VALUES (%s, '1990-01-01', 'male', '1 Test Road', 'Pune', 'Maharashtra', '411001', %s, %s)""",
            (user_id, kyc, approval),
        )


def admin_client(app, connection, suffix):
    admin = create_admin_account(connection, suffix)
    token = f"admin-session-token-{suffix}"
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO admin_sessions (admin_user_id, session_token_hash, expires_at) VALUES (%s, %s, NOW() + INTERVAL '1 hour')",
            (admin.user_id, admin_token_hash(token)),
        )
    client = app.test_client()
    client.set_cookie(ADMIN_SESSION_COOKIE, token)
    return client


def service_body(**overrides):
    body = {
        "service_name": "Electrician", "service_mode": "on_site",
        "description": "Home wiring, ceiling fan and light installation, switchboard repair (bijli ka kaam).",
        "experience_years": 6, "price_amount": "300", "price_unit": "per_visit",
        "service_radius_km": 15, "base_address": "Shivaji Nagar, Pune",
        "base_latitude": NEAR[0], "base_longitude": NEAR[1], "working_hours": "Mon-Sat 9am-7pm",
        "max_concurrent_jobs": 3, "accepting_work": True,
    }
    body.update(overrides)
    return body


def service_partner(app, connection, admin, suffix, *, approve=True, kyc="approved", **overrides):
    account = create_account(connection, suffix, roles=("partner",),
                             active_role="partner" if kyc == "approved" else None, full_name=f"Ravi {suffix}")
    insert_profile(connection, account.user_id, approval=kyc)
    saved = with_session(app, account.token).put("/api/partner/service", json=service_body(**overrides))
    assert saved.status_code == 200, saved.get_json()
    # Service approval requires KYC approval; pending-KYC fixtures intentionally keep it pending.
    if approve and kyc == "approved":
        service_id = saved.get_json()["service"]["id"]
        assert admin.post(f"/api/admin/services/{service_id}/review", json={"action": "approve"}).status_code == 200
        # Only Online + Available Partners can receive or accept requests.
        go_online(app, account)
    return account


def work_body(**overrides):
    body = {
        "service_mode": "on_site", "title": "Install three ceiling fans",
        "details": "Need an electrician to install three new ceiling fans; wiring points already exist.",
        "work_address": "Flat 12, Lake View, FC Road, Pune", "work_locality": "FC Road",
        "work_latitude": PUNE[0], "work_longitude": PUNE[1], "timing_mode": "flexible", "budget": "1500",
    }
    body.update(overrides)
    return body


def create_work(app, cust, **overrides):
    response = with_session(app, cust.token).post("/api/customer/requests", json=work_body(**overrides))
    assert response.status_code == 201, response.get_json()
    return response.get_json()


def offer_for(app, partner, request_id):
    items = with_session(app, partner.token).get("/api/partner/offers?status=all").get_json()["items"]
    return next(item for item in items if item["request_id"] == request_id)


def test_partner_owns_one_service_with_review_rules(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "ps-admin")
    partner = create_account(test_db_connection, "ps-own", roles=("partner",), active_role=None)
    client = with_session(env, partner.token)
    assert client.get("/api/partner/service").get_json()["service"] is None
    assert client.put("/api/partner/service", json=service_body()).get_json() == {"error": "partner_profile_required"}
    insert_profile(test_db_connection, partner.user_id, approval="pending")
    for overrides, code in (
        ({"service_mode": "teleport"}, "invalid_service_mode"),
        ({"service_name": "x"}, "invalid_service_name"),
        ({"description": "too short"}, "invalid_description"),
        ({"price_unit": None}, "invalid_price"),
        ({"price_unit": "per_century"}, "invalid_price"),
        ({"base_latitude": None, "base_longitude": None}, "invalid_location"),
        ({"capabilities": {"vehicle_type": "car"}}, "invalid_capabilities"),
        ({"max_concurrent_jobs": 0}, "invalid_capacity"),
    ):
        response = client.put("/api/partner/service", json=service_body(**overrides))
        assert response.status_code == 400 and response.get_json() == {"error": code}, overrides

    # Created before KYC approval; starts pending.
    created = client.put("/api/partner/service", json=service_body()).get_json()
    service = created["service"]
    assert service["approval_status"] == "pending" and service["service_name"] == "Electrician"
    # One service per account: saving again updates the same service.
    again = client.put("/api/partner/service", json=service_body(service_name="Electrician and AC repair")).get_json()
    assert again["service"]["id"] == service["id"]
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM partner_services WHERE partner_id = %s", (partner.user_id,))
        assert cursor.fetchone()[0] == 1

    assert admin.post(f"/api/admin/services/{service['id']}/review", json={"action": "reject"}).get_json() == {
        "error": "invalid_reason"}
    rejected = admin.post(f"/api/admin/services/{service['id']}/review",
                          json={"action": "reject", "reason": "Name and description do not match"}).get_json()
    assert rejected["approval_status"] == "rejected" and rejected["allowed_actions"] == []
    assert client.get("/api/partner/service").get_json()["service"]["review_reason"] == "Name and description do not match"
    better = "Electrical installation and repair for homes: fans, lights, switchboards and wiring."
    # Fixing the description re-submits it for review (D4).
    resubmitted = client.put("/api/partner/service", json=service_body(description=better)).get_json()
    assert resubmitted["service"]["approval_status"] == "pending"
    # Service approval is blocked until KYC is approved.
    blocked = admin.post(f"/api/admin/services/{service['id']}/review", json={"action": "approve"})
    assert blocked.status_code == 409 and blocked.get_json() == {"error": "kyc_approval_required"}
    assert admin.get(f"/api/admin/services/{service['id']}").get_json()["allowed_actions"] == ["reject"]
    assert admin.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "under_review"},
    ).status_code == 200
    combined = admin.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "approved"},
    )
    assert combined.status_code == 200, combined.get_json()
    assert combined.get_json()["application"]["service"]["approval_status"] == "approved"
    approved = admin.get(f"/api/admin/services/{service['id']}").get_json()
    assert approved["approval_status"] == "approved"
    assert [h["to_status"] for h in approved["history"]] == ["approved", "rejected"]

    # Price, area and availability changes keep the approval; mode changes need re-approval.
    kept = client.put("/api/partner/service", json=service_body(
        description=better, price_amount="350", service_radius_km=20, accepting_work=False)).get_json()
    assert kept["service"]["approval_status"] == "approved" and kept["service"]["price_amount"] == "350.00"
    moved = client.put("/api/partner/service", json=service_body(description=better, service_mode="pickup_drop")).get_json()
    assert moved["service"]["approval_status"] == "pending"
    admin.post(f"/api/admin/services/{service['id']}/review", json={"action": "approve"})
    suspended = admin.post(f"/api/admin/services/{service['id']}/review",
                           json={"action": "suspend", "reason": "Reported as inappropriate"}).get_json()
    assert suspended["approval_status"] == "suspended" and suspended["allowed_actions"] == ["approve"]

    listed = admin.get("/api/admin/services?status=suspended").get_json()
    assert [i["id"] for i in listed["items"]] == [service["id"]] and listed["items"][0]["partner_name"] == "Partner Test"
    assert with_session(env, partner.token).get("/api/admin/services").status_code == 401
    cust = customer(test_db_connection, "ps-cust")
    assert with_session(env, cust.token).get("/api/partner/service").status_code == 403
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) FROM notifications WHERE user_id = %s AND event_type LIKE 'service_%%'",
                       (partner.user_id,))
        assert cursor.fetchone()[0] >= 4


def test_combined_kyc_and_service_approval_flow(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "comb-admin")
    partner = create_account(test_db_connection, "comb-partner", roles=("partner",), active_role=None)
    insert_profile(test_db_connection, partner.user_id, approval="pending")
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "UPDATE partner_profiles SET kyc_status = 'draft', submitted_at = NULL WHERE user_id = %s",
            (partner.user_id,),
        )
    client = with_session(env, partner.token)
    draft_state = client.get("/api/partner/service").get_json()
    assert draft_state["service"] is None and draft_state["kyc_status"] == "draft"
    before_submit = client.put("/api/partner/service", json=service_body())
    assert before_submit.status_code == 409
    assert before_submit.get_json() == {"error": "kyc_submission_required"}

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """UPDATE partner_profiles
               SET kyc_status = 'submitted', submitted_at = NOW()
               WHERE user_id = %s""",
            (partner.user_id,),
        )
    created = client.put("/api/partner/service", json=service_body())
    assert created.status_code == 200, created.get_json()
    service_id = created.get_json()["service"]["id"]
    assert created.get_json()["service"]["approval_status"] == "pending"
    assert created.get_json()["kyc_status"] == "submitted"

    detail = admin.get(f"/api/admin/partner-applications/{partner.user_id}").get_json()["application"]
    assert detail["service"]["id"] == service_id
    assert detail["service"]["service_name"] == "Electrician"
    assert detail["service"]["approval_status"] == "pending"
    assert detail["service"]["allowed_actions"] == ["reject"]

    assert admin.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "under_review"},
    ).status_code == 200
    approved = admin.post(
        f"/api/admin/partner-applications/{partner.user_id}/review",
        json={"target_status": "approved", "reason": "  KYC and service verified  "},
    )
    assert approved.status_code == 200, approved.get_json()
    approved_body = approved.get_json()
    assert approved_body["review"]["service_review"]["to_status"] == "approved"
    assert approved_body["application"]["kyc"]["status"] == "approved"
    assert approved_body["application"]["service"]["approval_status"] == "approved"
    assert approved_body["application"]["service"]["review_reason"] == "KYC and service verified"

    # After combined approval the partner can keep updating the service; reviewed edits
    # need re-approval, which is now allowed because KYC is approved.
    kept = client.put(
        "/api/partner/service",
        json=service_body(price_amount="450", service_radius_km=20),
    ).get_json()
    assert kept["service"]["approval_status"] == "approved"
    changed = client.put(
        "/api/partner/service",
        json=service_body(service_name="Electrician Pro", price_amount="450", service_radius_km=20),
    ).get_json()
    assert changed["service"]["approval_status"] == "pending"
    reapproved = admin.post(f"/api/admin/services/{service_id}/review", json={"action": "approve"})
    assert reapproved.status_code == 200 and reapproved.get_json()["approval_status"] == "approved"
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT COUNT(*) FROM partner_service_reviews
               WHERE partner_service_id = %s AND to_status = 'approved'""",
            (service_id,),
        )
        assert cursor.fetchone()[0] == 2
        cursor.execute(
            """SELECT COUNT(*) FROM notifications
               WHERE user_id = %s AND event_type = 'service_approved'""",
            (partner.user_id,),
        )
        assert cursor.fetchone()[0] == 2


def test_matching_uses_approved_relevant_services_in_area(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "pm-admin")
    good = service_partner(env, test_db_connection, admin, "pm-good")
    service_partner(env, test_db_connection, admin, "pm-pending", approve=False)
    service_partner(env, test_db_connection, admin, "pm-plumber", service_name="Plumber",
                    description="Leak repair, tap and pipe fitting, drain cleaning and water tank work.")
    service_partner(env, test_db_connection, admin, "pm-far", base_latitude=FAR[0], base_longitude=FAR[1])
    service_partner(env, test_db_connection, admin, "pm-paused", accepting_work=False)
    service_partner(env, test_db_connection, admin, "pm-nokyc", kyc="pending")
    delivery_partner(test_db_connection, "pm-delivery")
    cust = customer(test_db_connection, "pm-cust")
    cust_client = with_session(env, cust.token)

    created = create_work(env, cust)
    assert created["status"] == "open" and created["offers"] == [] and created["assignment_mode"] is None
    assert created["service_mode"] == "on_site" and "send_to_partners" in created["allowed_actions"]
    assert "broadcast" not in created["allowed_actions"]
    matches = cust_client.get(f"/api/customer/requests/{created['id']}/matches").get_json()
    assert [p["partner_id"] for p in matches["partners"]] == [good.user_id]
    card = matches["partners"][0]
    assert card["service_name"] == "Electrician" and {"fan", "fans"} & set(card["matched_words"])
    assert card["experience_years"] == 6 and card["kyc_verified"] is True and card["price_amount"] == "300.00"
    assert card["has_profile_photo"] is False
    assert "latitude" not in card and "email" not in card and card["offer_status"] is None

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """UPDATE partner_profiles
               SET profile_photo_storage_key = 'profile-photos/public-card.png',
                   profile_photo_mime_type = 'image/png',
                   profile_photo_size_bytes = 1,
                   profile_photo_updated_at = NOW()
               WHERE user_id = %s""",
            (good.user_id,),
        )
    with_photo = cust_client.get(f"/api/customer/requests/{created['id']}/matches").get_json()
    assert with_photo["partners"][0]["has_profile_photo"] is True

    unrelated = create_work(env, cust, title="Need a birthday cake baked",
                            details="Chocolate cake for twenty people delivered at home.")
    assert cust_client.get(f"/api/customer/requests/{unrelated['id']}/matches").get_json()["partners"] == []
    other = customer(test_db_connection, "pm-other")
    assert with_session(env, other.token).get(f"/api/customer/requests/{created['id']}/matches").status_code == 404


def test_single_partner_flow_decline_then_accept_and_complete(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "ss-admin")
    first = service_partner(env, test_db_connection, admin, "ss-first")
    second = service_partner(env, test_db_connection, admin, "ss-second")
    cust = customer(test_db_connection, "ss-cust")
    cust_client = with_session(env, cust.token)
    request_id = create_work(env, cust)["id"]

    sent = cust_client.post(f"/api/customer/requests/{request_id}/send", json={"mode": "single", "partner_ids": [first.user_id]})
    assert sent.status_code == 200 and sent.get_json()["request"]["send_limits"]["remaining"] == 0
    assert cust_client.post(f"/api/customer/requests/{request_id}/send",
                            json={"mode": "single", "partner_ids": [second.user_id]}).get_json() == {"error": "live_offer_exists"}
    assert cust_client.post(f"/api/customer/requests/{request_id}/send",
                            json={"mode": "multiple", "partner_ids": [second.user_id]}).get_json() == {"error": "send_mode_locked"}
    offer = offer_for(env, first, request_id)
    assert offer["accept_behaviour"] == "reserve" and offer["work_locality"] == "FC Road" and "work_address" not in offer
    assert with_session(env, first.token).post(f"/api/partner/offers/{offer['offer_id']}/decline").status_code == 200

    # After a decline the Customer chooses another Partner.
    cust_client.post(f"/api/customer/requests/{request_id}/send", json={"mode": "single", "partner_ids": [second.user_id]})
    second_client = with_session(env, second.token)
    offer2 = offer_for(env, second, request_id)
    accepted = second_client.post(f"/api/partner/offers/{offer2['offer_id']}/accept", json={"amount": "1400"}).get_json()
    assert accepted["status"] == "reserved" and accepted["agreement"]["pending"]["price"] == "1400.00"
    assert accepted["work_address"].startswith("Flat 12")
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert detail["partner_service"]["service_name"] == "Electrician" and "accept_terms" in detail["allowed_actions"]
    confirmed = cust_client.post(f"/api/deliveries/{request_id}/agreement/accept", json={"version": 1}).get_json()
    assert confirmed["status"] == "confirmed" and confirmed["agreed_price"] == "1400.00"
    second_client.post(f"/api/partner/deliveries/{request_id}/start")
    second_client.post(f"/api/partner/deliveries/{request_id}/submit-completion", json={"note": "Done"})
    done = cust_client.post(f"/api/customer/requests/{request_id}/confirm-completion").get_json()
    assert done["status"] == "completed"
    assert cust_client.post(f"/api/customer/requests/{request_id}/review", json={"rating": 5}).status_code == 200
    summary = second_client.get("/api/partner/service").get_json()
    assert summary["reviews"]["rating_count"] == 1 and summary["completed_jobs"] == 1


def test_multiple_partners_accept_then_customer_confirms_one(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "sm-admin")
    partners = [service_partner(env, test_db_connection, admin, f"sm-{i}") for i in range(3)]
    cust = customer(test_db_connection, "sm-cust")
    cust_client = with_session(env, cust.token)
    request_id = create_work(env, cust)["id"]
    too_many = cust_client.post(f"/api/customer/requests/{request_id}/send",
                                json={"mode": "multiple", "partner_ids": [1, 2, 3, 4, 5, 6]})
    assert too_many.get_json() == {"error": "invalid_partner_selection"}
    sent = cust_client.post(f"/api/customer/requests/{request_id}/send",
                            json={"mode": "multiple", "partner_ids": [p.user_id for p in partners]}).get_json()
    assert sent["offers_sent"] == 3
    assert sent["request"]["send_limits"] == {"mode": "multiple", "live": 3, "max": 5, "remaining": 2}

    a, b, c = partners
    oa, ob, oc = (offer_for(env, p, request_id) for p in partners)
    assert oa["accept_behaviour"] == "interest"
    ra = with_session(env, a.token).post(f"/api/partner/offers/{oa['offer_id']}/accept",
                                         json={"amount": "1300", "message": "Today"})
    assert ra.get_json()["offer_status"] == "interested" and ra.get_json()["can_message"] is True
    with_session(env, b.token).post(f"/api/partner/offers/{ob['offer_id']}/accept", json={})
    with_session(env, c.token).post(f"/api/partner/offers/{oc['offer_id']}/decline")
    # Accepting Partners can talk to the Customer before confirmation.
    assert with_session(env, a.token).post(f"/api/deliveries/{request_id}/messages",
                                           json={"body": "Which floor?"}).status_code == 201
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert "select_partner" in detail["allowed_actions"]
    statuses = {o["partner_id"]: o["status"] for o in detail["offers"]}
    assert statuses == {a.user_id: "interested", b.user_id: "interested", c.user_id: "declined"}

    chosen = cust_client.post(f"/api/customer/requests/{request_id}/select", json={"offer_id": ob["offer_id"]}).get_json()
    assert chosen["status"] == "reserved" and chosen["counterpart"]["id"] == b.user_id
    assert offer_for(env, a, request_id)["offer_status"] == "standby"
    proposed = with_session(env, b.token).post(f"/api/deliveries/{request_id}/agreement",
                                               json={"price": "1250", "scope": "Install three ceiling fans"}).get_json()
    version = proposed["agreement"]["pending"]["version"]
    confirmed = cust_client.post(f"/api/deliveries/{request_id}/agreement/accept", json={"version": version}).get_json()
    assert confirmed["status"] == "confirmed"
    assert offer_for(env, a, request_id)["offer_status"] == "closed"

    # Release after agreement needs a reason; Partners who had accepted can be confirmed again.
    assert cust_client.post(f"/api/customer/requests/{request_id}/release", json={}).get_json() == {"error": "reason_required"}
    reopened = cust_client.post(f"/api/customer/requests/{request_id}/release",
                                json={"reason": "Partner unavailable"}).get_json()
    assert reopened["status"] == "open"
    assert {o["partner_id"]: o["status"] for o in reopened["offers"]}[a.user_id] == "interested"


def test_customer_can_confirm_or_remove_pending_offers(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "cp-admin")
    partners = [service_partner(env, test_db_connection, admin, f"cp-{i}") for i in range(3)]
    cust = customer(test_db_connection, "cp-cust")
    cust_client = with_session(env, cust.token)
    request_id = create_work(env, cust)["id"]
    sent = cust_client.post(f"/api/customer/requests/{request_id}/send",
                            json={"mode": "multiple", "partner_ids": [p.user_id for p in partners]})
    assert sent.status_code == 200
    offer_ids = {p.user_id: offer_for(env, p, request_id)["offer_id"] for p in partners}

    pending = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert "select_partner" in pending["allowed_actions"]
    assert pending["send_limits"] == {"mode": "multiple", "live": 3, "max": 5, "remaining": 2}

    removed = cust_client.post(
        f"/api/customer/requests/{request_id}/offers/{offer_ids[partners[1].user_id]}/remove"
    )
    assert removed.status_code == 200
    after_remove = removed.get_json()
    assert {o["partner_id"]: o["status"] for o in after_remove["offers"]}[partners[1].user_id] == "declined"
    assert after_remove["send_limits"]["live"] == 2
    again = cust_client.post(
        f"/api/customer/requests/{request_id}/offers/{offer_ids[partners[1].user_id]}/remove"
    )
    assert again.status_code == 409 and again.get_json() == {"error": "offer_not_available"}

    # Confirming a Partner who has not replied reserves the request for them.
    chosen = cust_client.post(f"/api/customer/requests/{request_id}/select",
                              json={"offer_id": offer_ids[partners[0].user_id]})
    assert chosen.status_code == 200
    chosen_detail = chosen.get_json()
    assert chosen_detail["status"] == "reserved" and chosen_detail["counterpart"]["id"] == partners[0].user_id
    partner_view = with_session(env, partners[0].token).get(
        f"/api/partner/offers/{offer_ids[partners[0].user_id]}"
    ).get_json()
    assert partner_view["is_connected"] is True

    proposed = with_session(env, partners[0].token).post(
        f"/api/deliveries/{request_id}/agreement",
        json={"price": "1400", "scope": "Install three ceiling fans"},
    ).get_json()
    version = proposed["agreement"]["pending"]["version"]
    confirmed = cust_client.post(f"/api/deliveries/{request_id}/agreement/accept", json={"version": version})
    assert confirmed.get_json()["status"] == "confirmed"

    # Removing a pending invitation in single mode frees the slot to invite another Partner.
    second_request = create_work(env, cust)["id"]
    assert cust_client.post(f"/api/customer/requests/{second_request}/send",
                            json={"mode": "single", "partner_ids": [partners[2].user_id]}).status_code == 200
    second_offer = offer_for(env, partners[2], second_request)["offer_id"]
    assert cust_client.post(
        f"/api/customer/requests/{second_request}/offers/{second_offer}/remove"
    ).status_code == 200
    resent = cust_client.post(f"/api/customer/requests/{second_request}/send",
                             json={"mode": "single", "partner_ids": [partners[1].user_id]})
    assert resent.status_code == 200 and resent.get_json()["offers_sent"] == 1


def test_partner_conversations_inbox_is_private_and_keeps_completed_chat(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "cv-admin")
    p1 = service_partner(env, test_db_connection, admin, "cv-1")
    p2 = service_partner(env, test_db_connection, admin, "cv-2")
    c1, c2 = customer(test_db_connection, "cv-c1"), customer(test_db_connection, "cv-c2")
    c1_client, c2_client = with_session(env, c1.token), with_session(env, c2.token)
    p1_client, p2_client = with_session(env, p1.token), with_session(env, p2.token)

    shared_request = create_work(env, c1, title="Fix ceiling fans")["id"]
    assert c1_client.post(f"/api/customer/requests/{shared_request}/send",
                          json={"mode": "multiple", "partner_ids": [p1.user_id, p2.user_id]}).status_code == 200
    o1, o2 = offer_for(env, p1, shared_request)["offer_id"], offer_for(env, p2, shared_request)["offer_id"]
    assert p1_client.post(f"/api/partner/offers/{o1}/accept", json={}).get_json()["offer_status"] == "interested"
    assert p2_client.post(f"/api/partner/offers/{o2}/accept", json={}).get_json()["offer_status"] == "interested"
    assert p1_client.post(f"/api/deliveries/{shared_request}/messages",
                          json={"body": "P1 can visit today"}).status_code == 201
    assert p2_client.post(f"/api/deliveries/{shared_request}/messages",
                          json={"body": "P2 can visit tomorrow"}).status_code == 201
    assert c1_client.post(f"/api/deliveries/{shared_request}/messages",
                          json={"body": "P1, bring a ladder", "partner_id": p1.user_id}).status_code == 201

    p1_inbox = p1_client.get("/api/partner/conversations").get_json()["items"]
    assert len(p1_inbox) == 1
    assert p1_inbox[0]["request_id"] == shared_request and p1_inbox[0]["customer_id"] == c1.user_id
    assert p1_inbox[0]["customer_name"] == "Cat cv-c1" and p1_inbox[0]["title"] == "Fix ceiling fans"
    assert p1_inbox[0]["status"] == "open" and p1_inbox[0]["can_send"] is True
    assert p1_inbox[0]["has_job_access"] is False
    assert p1_inbox[0]["last_message"] == "P1, bring a ladder" and p1_inbox[0]["last_message_mine"] is False
    p2_inbox = p2_client.get("/api/partner/conversations").get_json()["items"]
    assert [item["request_id"] for item in p2_inbox] == [shared_request]
    assert p2_inbox[0]["last_message"] == "P2 can visit tomorrow" and p2_inbox[0]["last_message_mine"] is True

    # Another Customer's request is visible only to their own Partner thread.
    other_request = create_work(env, c2, title="Repair wiring")["id"]
    assert c2_client.post(f"/api/customer/requests/{other_request}/send",
                          json={"mode": "single", "partner_ids": [p2.user_id]}).status_code == 200
    other_offer = offer_for(env, p2, other_request)["offer_id"]
    accepted = p2_client.post(f"/api/partner/offers/{other_offer}/accept", json={"amount": "1800"})
    assert accepted.get_json()["status"] == "reserved"
    assert c2_client.post(f"/api/deliveries/{other_request}/messages",
                          json={"body": "Please bring a tester"}).status_code == 201
    other_history = p2_client.get(f"/api/deliveries/{other_request}/messages").get_json()
    assert other_history["messages"][-1]["body"] == "Please bring a tester"
    p2_items = p2_client.get("/api/partner/conversations").get_json()["items"]
    assert [item["request_id"] for item in p2_items] == [other_request, shared_request]
    assert p1_client.get("/api/partner/conversations").get_json()["items"] == p1_inbox
    assert p1_client.get(f"/api/deliveries/{other_request}/messages").status_code == 404
    assert c2_client.get("/api/partner/conversations").status_code == 403

    # Completed jobs keep their chat log available read-only.
    version = c2_client.get(f"/api/deliveries/{other_request}").get_json()["agreement"]["pending"]["version"]
    assert c2_client.post(f"/api/deliveries/{other_request}/agreement/accept",
                          json={"version": version}).get_json()["status"] == "confirmed"
    assert p2_client.post(f"/api/partner/deliveries/{other_request}/start").status_code == 200
    assert p2_client.post(f"/api/partner/deliveries/{other_request}/submit-completion",
                          json={"note": "Fixed"}).status_code == 200
    assert c2_client.post(f"/api/customer/requests/{other_request}/confirm-completion").get_json()["status"] == "completed"

    completed_inbox = p2_client.get("/api/partner/conversations").get_json()["items"]
    assert len(completed_inbox) == 2
    assert completed_inbox[0]["request_id"] == other_request
    assert completed_inbox[0]["status"] == "completed" and completed_inbox[0]["can_send"] is False
    assert completed_inbox[0]["has_job_access"] is True
    assert completed_inbox[0]["last_message"] == "Please bring a tester"
    history = p2_client.get(f"/api/deliveries/{other_request}/messages").get_json()
    assert history["can_send"] is False and [m["body"] for m in history["messages"]] == ["Please bring a tester"]
    assert p2_client.post(f"/api/deliveries/{other_request}/messages",
                          json={"body": "Still there?"}).get_json() == {"error": "chat_not_available"}


def test_pickup_drop_multiple_send_and_busy_rules(env, test_db_connection):
    first, second = delivery_partner(test_db_connection, "pd-1"), delivery_partner(test_db_connection, "pd-2")
    go_online(env, first)
    go_online(env, second)
    offline = delivery_partner(test_db_connection, "pd-off")
    cust = customer(test_db_connection, "pd-cust")
    cust_client = with_session(env, cust.token)
    created = make_request(env, cust, assignment_mode=None)  # no immediate send
    assert created["offers"] == [] and {"send_to_partners", "broadcast"} <= set(created["allowed_actions"])
    matches = cust_client.get(f"/api/customer/requests/{created['id']}/matches").get_json()["partners"]
    assert {p["partner_id"] for p in matches} == {first.user_id, second.user_id}
    assert cust_client.post(f"/api/customer/requests/{created['id']}/send",
                            json={"mode": "multiple", "partner_ids": [offline.user_id]}).get_json() == {
        "error": "partner_not_available"}
    cust_client.post(f"/api/customer/requests/{created['id']}/send",
                     json={"mode": "multiple", "partner_ids": [first.user_id, second.user_id]})
    o1, o2 = offer_for(env, first, created["id"]), offer_for(env, second, created["id"])
    assert with_session(env, first.token).post(f"/api/partner/offers/{o1['offer_id']}/accept",
                                               json={"amount": "200"}).get_json() == {"error": "amount_not_supported"}
    with_session(env, first.token).post(f"/api/partner/offers/{o1['offer_id']}/accept", json={})
    with_session(env, second.token).post(f"/api/partner/offers/{o2['offer_id']}/accept", json={})
    chosen = cust_client.post(f"/api/customer/requests/{created['id']}/select", json={"offer_id": o2["offer_id"]}).get_json()
    # The Customer's price is on the table, so the Partner confirms it (existing price workflow).
    assert chosen["status"] == "reserved" and "confirm_price" not in chosen["allowed_actions"]
    assert with_session(env, second.token).get("/api/partner/availability").get_json()["status"] == "busy"
    confirmed = with_session(env, second.token).post(f"/api/deliveries/{created['id']}/confirm").get_json()
    assert confirmed["status"] == "confirmed"
    assert offer_for(env, first, created["id"])["offer_status"] == "closed"

    # Busy Partners are not matched for other requests; on-site requests cannot be broadcast.
    second_request = make_request(env, cust, assignment_mode=None)
    assert [p["partner_id"] for p in cust_client.get(
        f"/api/customer/requests/{second_request['id']}/matches").get_json()["partners"]] == [first.user_id]
    work = create_work(env, cust)
    assert cust_client.post(f"/api/customer/requests/{work['id']}/send", json={"mode": "broadcast"}).get_json() == {
        "error": "broadcast_not_available"}


def test_on_site_capacity_is_rechecked_when_accepting(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "sc-admin")
    partner = service_partner(env, test_db_connection, admin, "sc-partner", max_concurrent_jobs=1)
    c1, c2 = customer(test_db_connection, "sc-c1"), customer(test_db_connection, "sc-c2")
    r1, r2 = create_work(env, c1)["id"], create_work(env, c2)["id"]
    for cust, request_id in ((c1, r1), (c2, r2)):
        sent = with_session(env, cust.token).post(f"/api/customer/requests/{request_id}/send",
                                                  json={"mode": "single", "partner_ids": [partner.user_id]})
        assert sent.status_code == 200, sent.get_json()
    client = with_session(env, partner.token)
    assert client.post(f"/api/partner/offers/{offer_for(env, partner, r1)['offer_id']}/accept", json={}).status_code == 200
    second = client.post(f"/api/partner/offers/{offer_for(env, partner, r2)['offer_id']}/accept", json={})
    assert second.status_code == 409 and second.get_json() == {"error": "partner_at_capacity"}
    c3 = customer(test_db_connection, "sc-c3")
    r3 = create_work(env, c3)["id"]
    assert with_session(env, c3.token).get(f"/api/customer/requests/{r3}/matches").get_json()["partners"] == []


def test_reports_and_admin_review(env, test_db_connection):
    partner = delivery_partner(test_db_connection, "rp-partner")
    partner_client = go_online(env, partner)
    cust = customer(test_db_connection, "rp-cust")
    cust_client = with_session(env, cust.token)
    created = make_request(env, cust, pricing_mode="fixed", assignment_mode="single", partner_ids=[partner.user_id])
    request_id = created["id"]
    assert cust_client.post(f"/api/deliveries/{request_id}/report", json={"reason": "Nobody accepted this yet"}).get_json() == {
        "error": "report_not_allowed"}
    offer_id = partner_client.get("/api/partner/offers").get_json()["items"][0]["offer_id"]
    partner_client.post(f"/api/partner/offers/{offer_id}/accept")
    confirmed = partner_client.post(f"/api/deliveries/{request_id}/confirm").get_json()
    assert confirmed["action_requirements"] == {"withdraw": "reason_required"}
    report = partner_client.post(f"/api/deliveries/{request_id}/report", json={"reason": "Customer was rude at the door"})
    assert report.status_code == 201
    admin = admin_client(env, test_db_connection, "rp-admin")
    listed = admin.get("/api/admin/reports?status=open").get_json()
    assert listed["total"] == 1 and listed["items"][0]["service_label"] == "Pickup & drop"
    reviewed = admin.post(f"/api/admin/reports/{report.get_json()['report_id']}/review", json={"note": "Spoke to both"})
    assert reviewed.get_json()["status"] == "reviewed"

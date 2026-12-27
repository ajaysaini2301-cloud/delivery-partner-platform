"""Integration tests: Customer service search and automatic sending to all eligible
Partners offering the selected service (migration 011)."""

import pytest

from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_test_app,
    patch_database,
    with_session,
)
from test_delivery_flow import (
    FAR,
    NEAR,
    PUNE,
    approved_partner,
    customer,
    go_online,
    request_body,
)
from test_service_requests import (
    admin_client,
    create_work,
    offer_for,
    service_partner,
    work_body,
)


@pytest.fixture
def env(monkeypatch, test_db_connection):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def test_customer_service_search_filters_and_auto_sends_all_eligible(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "srch-admin")
    near_partners = []
    for i in range(6):
        overrides = {} if i == 0 else {"service_name": ("electrician" if i == 1 else "ELECTRICIAN")}
        near_partners.append(service_partner(env, test_db_connection, admin, f"srch-{i}", **overrides))
    service_partner(env, test_db_connection, admin, "srch-paused", accepting_work=False)
    service_partner(env, test_db_connection, admin, "srch-pending", approve=False)
    service_partner(env, test_db_connection, admin, "srch-far", base_latitude=FAR[0], base_longitude=FAR[1])
    service_partner(env, test_db_connection, admin, "srch-nokyc", kyc="pending")
    service_partner(
        env, test_db_connection, admin, "srch-plumber", service_name="Plumber",
        description="Leak repair, tap and pipe fitting, drain cleaning and water tank work.",
    )
    cust = customer(test_db_connection, "srch-cust")
    cust_client = with_session(env, cust.token)

    # Requirement search groups case/spacing variants into one service_key.
    found = cust_client.get("/api/customer/services/search", query_string={
        "q": "fan wiring", "service_mode": "on_site",
    }).get_json()
    assert found["query"] == "fan wiring" and found["service_mode"] == "on_site"
    assert [item["service_key"] for item in found["items"]] == ["electrician"]
    electrician = found["items"][0]
    assert electrician["service_name"] == "Electrician" and electrician["service_mode_label"] == "On-site work"
    assert electrician["partner_count"] == 7  # six near + one far (coords omitted -> no distance filter)
    assert electrician["price_from"] == "300.00" and electrician["price_unit"] == "per_visit"
    assert "fan" in electrician["description"] or "wiring" in electrician["description"]

    # With coordinates only Partners in range are counted (far Partner is ~120 km away).
    near_only = cust_client.get("/api/customer/services/search", query_string={
        "q": "fan wiring", "service_mode": "on_site", "latitude": PUNE[0], "longitude": PUNE[1],
        "radius_km": 10,
    }).get_json()
    assert near_only["radius_km"] == 10.0
    assert near_only["items"][0]["partner_count"] == 6

    plumber = cust_client.get("/api/customer/services/search", query_string={
        "q": "tap leak", "service_mode": "on_site", "latitude": PUNE[0], "longitude": PUNE[1],
    }).get_json()
    assert [(item["service_key"], item["partner_count"]) for item in plumber["items"]] == [("plumber", 1)]

    assert cust_client.get("/api/customer/services/search", query_string={
        "q": "fan wiring", "service_mode": "pickup_drop",
    }).get_json()["items"] == []

    # Validation and authorization.
    assert cust_client.get("/api/customer/services/search", query_string={
        "q": "fan", "service_mode": "teleport",
    }).get_json() == {"error": "invalid_service_mode"}
    assert cust_client.get("/api/customer/services/search", query_string={
        "q": "fan", "latitude": PUNE[0],
    }).get_json() == {"error": "invalid_location"}
    assert env.test_client().get("/api/customer/services/search?q=fan").status_code == 401
    assert with_session(env, near_partners[0].token).get("/api/customer/services/search?q=fan").status_code == 403

    # Unknown service and service_key + manual mode combinations are rejected.
    missing = cust_client.post("/api/customer/requests", json=work_body(service_key="Unknown service"))
    assert missing.status_code == 409 and missing.get_json() == {"error": "service_not_available"}
    conflict = cust_client.post("/api/customer/requests", json=work_body(
        service_key="electrician", assignment_mode="selected", partner_ids=[near_partners[0].user_id],
    ))
    assert conflict.status_code == 409 and conflict.get_json() == {"error": "service_auto_send_only"}

    # Selecting the service creates the request and sends it to every eligible offering Partner,
    # even when that is more than the manual five-Partner cap.
    created = create_work(env, cust, service_key="  ELECTRICIAN  ")
    assert created["service_key"] == "electrician" and created["service_name"] == "Electrician"
    assert created["assignment_mode"] == "selected"
    assert created["send_limits"] == {"mode": "service", "live": 6, "max": None, "remaining": 0}
    assert "send_to_partners" not in created["allowed_actions"] and "broadcast" not in created["allowed_actions"]
    assert {o["partner_id"] for o in created["offers"]} == {p.user_id for p in near_partners}
    assert len(created["offers"]) == 6 and all(o["source"] == "service" for o in created["offers"])
    assert all(o["status"] == "pending" for o in created["offers"])

    request_id = created["id"]
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert detail["service_key"] == "electrician" and detail["service_name"] == "Electrician"
    last_event = detail["events"][-1]
    assert last_event["event_type"] == "offers_sent"
    assert last_event["details"]["offers_sent"] == 6
    assert last_event["details"]["assignment_mode"] == "selected"
    assert last_event["details"]["service_name"] == "Electrician"

    # Manual sending is not allowed for a service-selected request.
    blocked = cust_client.post(f"/api/customer/requests/{request_id}/send",
                               json={"mode": "multiple", "partner_ids": [near_partners[0].user_id]})
    assert blocked.status_code == 409 and blocked.get_json() == {"error": "service_auto_send_only"}

    # Partners who offer the service accept as interested; the Customer then confirms one.
    offers = [offer_for(env, partner, request_id) for partner in near_partners]
    assert all(o["source"] == "service" and o["service_name"] == "Electrician" for o in offers)
    assert all(o["accept_behaviour"] == "interest" for o in offers)
    interested = with_session(env, near_partners[0].token).post(
        f"/api/partner/offers/{offers[0]['offer_id']}/accept", json={"amount": "1500"},
    )
    assert interested.get_json()["offer_status"] == "interested"
    assert with_session(env, near_partners[1].token).post(
        f"/api/partner/offers/{offers[1]['offer_id']}/accept", json={},
    ).get_json()["offer_status"] == "interested"
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert "select_partner" in detail["allowed_actions"]
    chosen = cust_client.post(f"/api/customer/requests/{request_id}/select",
                              json={"offer_id": offers[0]["offer_id"]}).get_json()
    assert chosen["status"] == "reserved" and chosen["counterpart"]["id"] == near_partners[0].user_id


def test_pickup_drop_service_search_and_auto_broadcast(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "pks-admin")
    parcel_a = approved_partner(test_db_connection, "pks-a")
    parcel_b = approved_partner(test_db_connection, "pks-b")
    parcel_offline = approved_partner(test_db_connection, "pks-off")
    parcel_far = approved_partner(test_db_connection, "pks-far")
    go_online(env, parcel_a, NEAR)
    go_online(env, parcel_b, NEAR)
    go_online(env, parcel_far, FAR)
    truck = service_partner(
        env, test_db_connection, admin, "pks-truck", service_mode="pickup_drop",
        service_name="Truck Mover",
        description="Furniture and appliance transport, house shifting and packing.",
        price_amount="2000", price_unit="per_job",
    )
    go_online(env, truck, NEAR)
    cust = customer(test_db_connection, "pks-cust")
    cust_client = with_session(env, cust.token)

    found = cust_client.get("/api/customer/services/search", query_string={
        "q": "documents parcel", "service_mode": "pickup_drop",
        "latitude": PUNE[0], "longitude": PUNE[1], "radius_km": 10,
    }).get_json()
    assert [(i["service_key"], i["partner_count"]) for i in found["items"]] == [("parcel delivery", 2)]
    assert found["items"][0]["service_name"] == "Parcel delivery"
    assert found["items"][0]["service_mode_label"] == "Pickup & drop"

    everywhere = cust_client.get("/api/customer/services/search", query_string={
        "q": "parcel document", "service_mode": "pickup_drop",
    }).get_json()
    assert everywhere["items"][0]["partner_count"] == 3  # far online Partner counted without coordinates

    truck_found = cust_client.get("/api/customer/services/search", query_string={
        "q": "furniture shifting", "service_mode": "pickup_drop",
        "latitude": PUNE[0], "longitude": PUNE[1],
    }).get_json()
    assert [(i["service_key"], i["partner_count"]) for i in truck_found["items"]] == [("truck mover", 1)]

    # On-site requests cannot select a pickup-drop service.
    wrong_mode = cust_client.post("/api/customer/requests", json=work_body(service_key="parcel delivery"))
    assert wrong_mode.status_code == 409 and wrong_mode.get_json() == {"error": "service_not_available"}
    conflict = cust_client.post("/api/customer/requests", json=request_body(
        service_key="truck mover", assignment_mode="open",
    ))
    assert conflict.status_code == 409 and conflict.get_json() == {"error": "service_auto_send_only"}

    body = request_body(
        service_key="  Parcel   Delivery ", assignment_mode=None, product_description="Documents envelope",
    )
    created = cust_client.post("/api/customer/requests", json=body).get_json()
    assert created["service_key"] == "parcel delivery" and created["service_name"] == "Parcel delivery"
    assert created["assignment_mode"] == "open"
    assert created["send_limits"] == {"mode": "service", "live": 2, "max": None, "remaining": 0}
    assert "broadcast" not in created["allowed_actions"] and "send_to_partners" not in created["allowed_actions"]
    request_id = created["id"]
    assert {o["partner_id"] for o in created["offers"]} == {parcel_a.user_id, parcel_b.user_id}
    assert all(o["source"] == "service" and o["status"] == "pending" for o in created["offers"])
    assert offer_for(env, parcel_a, request_id)["accept_behaviour"] == "reserve"

    # A Partner of another pickup-drop service does not receive this request, even after refreshing
    # location (which runs the online-Partner auto-offer scan).
    truck_client = with_session(env, truck.token)
    assert all(o["request_id"] != request_id for o in truck_client.get("/api/partner/offers?status=all").get_json()["items"])
    assert truck_client.put("/api/partner/location", json={"latitude": NEAR[0], "longitude": NEAR[1]}).status_code == 200
    assert all(o["request_id"] != request_id for o in truck_client.get("/api/partner/offers?status=all").get_json()["items"])

    # An eligible Partner who comes online later receives the open service request.
    online_client = go_online(env, parcel_offline, NEAR)
    late_offers = [o for o in online_client.get("/api/partner/offers").get_json()["items"]
                   if o["request_id"] == request_id]
    assert len(late_offers) == 1 and late_offers[0]["source"] == "service"
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert len(detail["offers"]) == 3

    # Pickup-drop keeps first-acceptance-wins for automatically sent service requests.
    first_offer = offer_for(env, parcel_a, request_id)
    second_offer = offer_for(env, parcel_b, request_id)
    accepted = with_session(env, parcel_a.token).post(
        f"/api/partner/offers/{first_offer['offer_id']}/accept",
    )
    assert accepted.status_code == 200 and accepted.get_json()["status"] == "reserved"
    loser = with_session(env, parcel_b.token).post(f"/api/partner/offers/{second_offer['offer_id']}/accept")
    assert loser.status_code == 409 and loser.get_json() == {"error": "request_no_longer_available"}

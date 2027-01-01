"""Integration tests: Customer service search and single-Partner selection
(migration 011, single-partner workflow)."""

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


def test_customer_service_search_and_single_partner_selection(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "srch-admin")
    near_partners = []
    for i in range(6):
        overrides = {} if i == 0 else {"service_name": ("electrician" if i == 1 else "ELECTRICIAN")}
        near_partners.append(service_partner(env, test_db_connection, admin, f"srch-{i}", **overrides))
    paused = service_partner(env, test_db_connection, admin, "srch-paused", accepting_work=False)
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

    # Selecting the service creates an open request; no Partner is contacted until the
    # Customer picks one from the service Partner list after posting.
    created = create_work(env, cust, service_key="  ELECTRICIAN  ")
    assert created["service_key"] == "electrician" and created["service_name"] == "Electrician"
    assert created["assignment_mode"] == "single"
    assert created["send_limits"] == {"mode": "service", "live": 0, "max": None, "remaining": 0}
    assert "send_to_partners" not in created["allowed_actions"] and "broadcast" not in created["allowed_actions"]
    assert created["offers"] == []

    request_id = created["id"]
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert detail["service_key"] == "electrician" and detail["service_name"] == "Electrician"
    assert [event["event_type"] for event in detail["events"]] == ["request_created"]

    # Manual sending is not allowed for a service-selected request.
    blocked = cust_client.post(f"/api/customer/requests/{request_id}/send",
                               json={"mode": "multiple", "partner_ids": [near_partners[0].user_id]})
    assert blocked.status_code == 409 and blocked.get_json() == {"error": "service_auto_send_only"}

    # All approved Partners offering the service in their area are listed with privacy-safe
    # profile cards; Partners who cannot take work stay visible but cannot be selected.
    listing = cust_client.get(f"/api/customer/requests/{request_id}/partners").get_json()
    assert listing["service_key"] == "electrician" and listing["service_name"] == "Electrician"
    assert listing["active_offer"] is None
    by_id = {item["partner_id"]: item for item in listing["partners"]}
    assert len(by_id) == 7  # six near eligible Partners + one paused Partner (far is outside area)
    for partner in near_partners:
        card = by_id[partner.user_id]
        assert card["selectable"] is True and card["ineligible_reason"] is None
        assert card["display_name"] == "Ravi"
        assert card["city"] == "Pune" and card["state"] == "Maharashtra"
        assert set(card).isdisjoint({"email", "mobile", "phone"})
    assert by_id[paused.user_id]["selectable"] is False
    assert by_id[paused.user_id]["ineligible_reason"] == "service_not_active"

    # The Customer selects one Partner; the request becomes a single active selection.
    first = near_partners[0]
    selected = cust_client.post(f"/api/customer/requests/{request_id}/select-partner",
                                json={"partner_id": first.user_id})
    assert selected.status_code == 200, selected.get_json()
    selected_body = selected.get_json()
    offer_id = selected_body["offer_id"]
    assert selected_body["request"]["assignment_mode"] == "single"
    assert selected_body["request"]["send_limits"] == {"mode": "service", "live": 1, "max": None, "remaining": 0}
    assert [(o["partner_id"], o["status"], o["source"]) for o in selected_body["request"]["offers"]] == [
        (first.user_id, "pending", "selected")
    ]
    again = cust_client.post(f"/api/customer/requests/{request_id}/select-partner",
                             json={"partner_id": near_partners[1].user_id})
    assert again.status_code == 409 and again.get_json() == {"error": "offer_already_active"}

    listing = cust_client.get(f"/api/customer/requests/{request_id}/partners").get_json()
    assert listing["active_offer"]["partner_id"] == first.user_id
    assert listing["active_offer"]["status"] == "pending"
    by_id = {item["partner_id"]: item for item in listing["partners"]}
    assert by_id[first.user_id]["selectable"] is False
    assert by_id[first.user_id]["ineligible_reason"] == "offer_pending"
    assert by_id[near_partners[1].user_id]["ineligible_reason"] == "offer_already_active"

    # The selected Partner accepts as the single Partner and the request is reserved.
    offer = offer_for(env, first, request_id)
    assert offer["source"] == "selected" and offer["accept_behaviour"] == "reserve"
    accepted = with_session(env, first.token).post(
        f"/api/partner/offers/{offer_id}/accept", json={"amount": "1500"},
    )
    assert accepted.status_code == 200, accepted.get_json()
    assert accepted.get_json()["status"] == "reserved"
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert detail["status"] == "reserved" and detail["counterpart"]["id"] == first.user_id


def test_customer_service_dropdown_lists_every_approved_service(env, test_db_connection):
    admin = admin_client(env, test_db_connection, "opt-admin")
    active = service_partner(env, test_db_connection, admin, "opt-active")
    paused = service_partner(
        env, test_db_connection, admin, "opt-paused",
        service_name="Window Cleaning", accepting_work=False,
        description="Window and glass cleaning for flats and offices.",
    )
    service_partner(
        env, test_db_connection, admin, "opt-pending", approve=False,
        service_name="Pet Grooming at Home",
        description="At-home pet grooming and bath for small dogs.",
    )
    service_partner(
        env, test_db_connection, admin, "opt-truck", service_mode="pickup_drop",
        service_name="Truck Mover",
        description="Furniture and appliance transport, house shifting and packing.",
    )
    cust = customer(test_db_connection, "opt-cust")
    cust_client = with_session(env, cust.token)

    on_site = cust_client.get("/api/customer/services", query_string={"service_mode": "on_site"}).get_json()
    assert on_site["service_mode"] == "on_site"
    assert [(item["service_key"], item["service_name"]) for item in on_site["items"]] == [
        ("electrician", "Electrician"), ("window cleaning", "Window Cleaning"),
    ]
    assert on_site["items"][0] == {
        "service_key": "electrician", "service_name": "Electrician",
        "service_mode": "on_site", "service_mode_label": "On-site work",
    }

    # Paused services still appear; pending services and other modes do not.
    assert cust_client.get("/api/customer/services").get_json()["items"] == [
        {"service_key": "electrician", "service_name": "Electrician",
         "service_mode": "on_site", "service_mode_label": "On-site work"},
        {"service_key": "truck mover", "service_name": "Truck Mover",
         "service_mode": "pickup_drop", "service_mode_label": "Pickup & drop"},
        {"service_key": "window cleaning", "service_name": "Window Cleaning",
         "service_mode": "on_site", "service_mode_label": "On-site work"},
    ]
    assert cust_client.get("/api/customer/services", query_string={
        "service_mode": "teleport",
    }).get_json() == {"error": "invalid_service_mode"}
    assert env.test_client().get("/api/customer/services").status_code == 401
    assert with_session(env, active.token).get("/api/customer/services").status_code == 403

    # A listed service can always be submitted; the Partner list explains who is unavailable.
    created = create_work(env, cust, service_key="window cleaning")
    assert created["service_key"] == "window cleaning" and created["service_name"] == "Window Cleaning"
    assert created["assignment_mode"] == "single" and created["offers"] == []
    listing = cust_client.get(f"/api/customer/requests/{created['id']}/partners").get_json()
    assert [(item["partner_id"], item["selectable"], item["ineligible_reason"])
            for item in listing["partners"]] == [(paused.user_id, False, "service_not_active")]

    # Unapproved services are not offered by the dropdown and cannot be submitted.
    rejected = cust_client.post("/api/customer/requests", json=work_body(service_key="pet grooming at home"))
    assert rejected.status_code == 409 and rejected.get_json() == {"error": "service_not_available"}


def test_pickup_drop_service_search_and_single_partner_selection(env, test_db_connection):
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
    # Without coordinates the catalog lists every approved service; availability is checked
    # on the Partner selection screen after posting.
    assert everywhere["items"][0]["partner_count"] == 4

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
    assert created["assignment_mode"] == "single"
    assert created["send_limits"] == {"mode": "service", "live": 0, "max": None, "remaining": 0}
    assert "broadcast" not in created["allowed_actions"] and "send_to_partners" not in created["allowed_actions"]
    assert created["offers"] == []
    request_id = created["id"]
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert [event["event_type"] for event in detail["events"]] == ["request_created"]

    # Only Online + Available Partners in their service area are selectable after posting.
    listing = cust_client.get(f"/api/customer/requests/{request_id}/partners").get_json()
    by_id = {item["partner_id"]: item for item in listing["partners"]}
    assert set(by_id) == {parcel_a.user_id, parcel_b.user_id}
    assert all(item["selectable"] for item in by_id.values())

    # A Partner of another pickup-drop service never receives this request, even after refreshing
    # location (which runs the online-Partner auto-offer scan).
    truck_client = with_session(env, truck.token)
    assert all(o["request_id"] != request_id for o in truck_client.get("/api/partner/offers?status=all").get_json()["items"])
    assert truck_client.put("/api/partner/location", json={"latitude": NEAR[0], "longitude": NEAR[1]}).status_code == 200
    assert all(o["request_id"] != request_id for o in truck_client.get("/api/partner/offers?status=all").get_json()["items"])

    # First choice declines; the request stays open and the Customer picks the next Partner.
    selected = cust_client.post(f"/api/customer/requests/{request_id}/select-partner",
                                json={"partner_id": parcel_a.user_id})
    assert selected.status_code == 200, selected.get_json()
    first_offer_id = selected.get_json()["offer_id"]
    assert offer_for(env, parcel_a, request_id)["accept_behaviour"] == "reserve"
    declined = with_session(env, parcel_a.token).post(f"/api/partner/offers/{first_offer_id}/decline")
    assert declined.status_code == 200 and declined.get_json()["status"] == "declined"
    listing = cust_client.get(f"/api/customer/requests/{request_id}/partners").get_json()
    by_id = {item["partner_id"]: item for item in listing["partners"]}
    assert listing["active_offer"] is None
    assert by_id[parcel_a.user_id]["selectable"] is False
    assert by_id[parcel_a.user_id]["ineligible_reason"] == "offer_declined"
    assert by_id[parcel_b.user_id]["selectable"] is True

    # No auto-broadcast: a Partner who comes online later does not receive the single-partner request.
    online_client = go_online(env, parcel_offline, NEAR)
    late_offers = [o for o in online_client.get("/api/partner/offers").get_json()["items"]
                   if o["request_id"] == request_id]
    assert late_offers == []

    selected = cust_client.post(f"/api/customer/requests/{request_id}/select-partner",
                                json={"partner_id": parcel_b.user_id})
    assert selected.status_code == 200, selected.get_json()
    second_offer = offer_for(env, parcel_b, request_id)
    assert second_offer["offer_id"] == selected.get_json()["offer_id"]
    accepted = with_session(env, parcel_b.token).post(
        f"/api/partner/offers/{second_offer['offer_id']}/accept",
    )
    assert accepted.status_code == 200 and accepted.get_json()["status"] == "reserved"
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert detail["status"] == "reserved" and detail["counterpart"]["id"] == parcel_b.user_id
    assert detail["assignment_mode"] == "single"
    blocked = cust_client.post(f"/api/customer/requests/{request_id}/select-partner",
                               json={"partner_id": parcel_a.user_id})
    assert blocked.status_code == 409 and blocked.get_json() == {"error": "request_not_open"}

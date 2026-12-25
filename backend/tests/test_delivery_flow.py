"""Integration tests: availability, requests, matching, negotiation, chat and delivery execution."""

import pytest

from partner_test_helpers import TEST_SECRET_KEY, create_account, create_test_app, patch_database, with_session

PUNE = (18.5204, 73.8567)
NEAR = (18.5300, 73.8600)      # ~1 km from PUNE
FAR = (19.0760, 72.8777)       # Mumbai, ~120 km


@pytest.fixture
def env(monkeypatch, test_db_connection):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def approved_partner(connection, suffix):
    account = create_account(connection, suffix, roles=("partner",), active_role="partner", full_name=f"Pat {suffix}")
    with connection.cursor() as cursor:
        cursor.execute(
            """INSERT INTO partner_profiles (user_id, date_of_birth, gender, address_line, city, state, pincode,
                                             kyc_status, approval_status)
               VALUES (%s, '1990-01-01', 'male', '1 Test Road', 'Pune', 'Maharashtra', '411001', 'approved', 'approved')""",
            (account.user_id,),
        )
        # Delivery matching requires the Partner's own Admin-approved pickup-drop service (migration 010).
        cursor.execute(
            """INSERT INTO partner_services (partner_id, service_name, description, service_mode,
                                             service_radius_km, approval_status)
               VALUES (%s, 'Parcel delivery', 'Same-day parcel and document delivery across the city.',
                       'pickup_drop', 50, 'approved')""",
            (account.user_id,),
        )
    return account


def customer(connection, suffix):
    return create_account(connection, suffix, roles=("customer",), active_role="customer", full_name=f"Cat {suffix}")


def go_online(app, account, where=NEAR):
    client = with_session(app, account.token)
    response = client.put("/api/partner/availability", json={"status": "online", "latitude": where[0], "longitude": where[1]})
    assert response.status_code == 200, response.get_json()
    return client


def request_body(**overrides):
    body = {
        "product_description": "Two boxes of sweets", "pickup_address": "Shop 4, FC Road, Pune",
        "pickup_latitude": PUNE[0], "pickup_longitude": PUNE[1], "drop_address": "12 Lake View Road, Pune",
        "timing_mode": "now", "pricing_mode": "negotiable", "price": "120.00", "assignment_mode": "open",
    }
    body.update(overrides)
    return body


def make_request(app, cust, **overrides):
    response = with_session(app, cust.token).post("/api/customer/requests", json=request_body(**overrides))
    assert response.status_code == 201, response.get_json()
    return response.get_json()


def test_availability_requires_approved_partner_and_location(env, test_db_connection):
    pending = create_account(test_db_connection, "avail-pending", roles=("partner",), active_role=None)
    assert with_session(env, pending.token).get("/api/partner/availability").status_code == 403
    cust = customer(test_db_connection, "avail-cust")
    assert with_session(env, cust.token).get("/api/partner/availability").status_code == 403

    partner = approved_partner(test_db_connection, "avail-ok")
    client = with_session(env, partner.token)
    assert client.get("/api/partner/availability").get_json()["status"] == "offline"
    assert client.put("/api/partner/availability", json={"status": "online"}).get_json() == {"error": "invalid_location"}
    assert client.put("/api/partner/availability", json={"status": "busy"}).get_json() == {"error": "invalid_availability"}
    assert client.put("/api/partner/location", json={"latitude": 1, "longitude": 1}).get_json() == {"error": "partner_not_online"}
    online = go_online(env, partner).get("/api/partner/availability").get_json()
    assert online["status"] == "online" and online["location"]["is_fresh"] is True
    assert client.put("/api/partner/location", json={"latitude": 18.6, "longitude": 73.9}).status_code == 200
    assert client.put("/api/partner/availability", json={"status": "offline"}).get_json()["status"] == "offline"


def test_nearby_discovery_is_private_and_radius_limited(env, test_db_connection):
    near, far = approved_partner(test_db_connection, "disc-near"), approved_partner(test_db_connection, "disc-far")
    go_online(env, near, NEAR)
    go_online(env, far, FAR)
    approved_partner(test_db_connection, "disc-offline")
    cust = customer(test_db_connection, "disc-cust")
    response = with_session(env, cust.token).get(f"/api/customer/partners/nearby?latitude={PUNE[0]}&longitude={PUNE[1]}&radius_km=10")
    partners = response.get_json()["partners"]
    assert [p["partner_id"] for p in partners] == [near.user_id]
    assert set(partners[0]) == {"partner_id", "display_name", "distance_km"}
    assert partners[0]["display_name"] == "Pat"
    assert with_session(env, cust.token).get("/api/customer/partners/nearby?latitude=999&longitude=1").status_code == 400


def test_full_delivery_flow_with_negotiation_chat_and_codes(env, test_db_connection):
    partner = approved_partner(test_db_connection, "flow-partner")
    partner_client = go_online(env, partner)
    cust = customer(test_db_connection, "flow-cust")
    cust_client = with_session(env, cust.token)
    created = make_request(env, cust, assignment_mode="single", partner_ids=[partner.user_id])
    assert created["status"] == "open" and [o["status"] for o in created["offers"]] == ["pending"]

    offers = partner_client.get("/api/partner/offers").get_json()["items"]
    assert len(offers) == 1 and "pickup_latitude" not in offers[0]
    accepted = partner_client.post(f"/api/partner/offers/{offers[0]['offer_id']}/accept")
    assert accepted.status_code == 200 and accepted.get_json()["status"] == "reserved"
    request_id = created["id"]

    # Customer offered 120 -> Partner counters 150 -> Customer counters 140 -> Partner confirms.
    assert partner_client.post(f"/api/deliveries/{request_id}/price", json={"amount": "150"}).status_code == 200
    assert partner_client.post(f"/api/deliveries/{request_id}/price", json={"amount": "160"}).get_json() == {"error": "not_your_turn"}
    assert cust_client.post(f"/api/deliveries/{request_id}/price", json={"amount": "140.00"}).status_code == 200
    assert cust_client.post(f"/api/deliveries/{request_id}/confirm").get_json() == {"error": "not_your_turn"}
    confirmed = partner_client.post(f"/api/deliveries/{request_id}/confirm").get_json()
    assert confirmed["status"] == "confirmed" and confirmed["agreed_price"] == "140.00"
    assert "pickup_code" not in confirmed
    assert cust_client.post(f"/api/deliveries/{request_id}/price", json={"amount": "100"}).get_json() == {"error": "price_locked_or_unavailable"}

    assert cust_client.post(f"/api/deliveries/{request_id}/messages", json={"body": "Ring the bell"}).status_code == 201
    chat = partner_client.get(f"/api/deliveries/{request_id}/messages").get_json()["messages"]
    assert [m["body"] for m in chat] == ["Ring the bell"] and chat[0]["mine"] is False

    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    pickup_code, delivery_code = detail["pickup_code"], detail["delivery_code"]
    wrong = "000000" if pickup_code != "000000" else "111111"
    assert partner_client.post(f"/api/partner/deliveries/{request_id}/pickup", json={"code": wrong}).get_json() == {"error": "invalid_code"}
    assert partner_client.post(f"/api/partner/deliveries/{request_id}/complete", json={"code": delivery_code}).status_code == 409
    assert partner_client.post(f"/api/partner/deliveries/{request_id}/pickup", json={"code": pickup_code}).get_json()["status"] == "picked_up"
    assert partner_client.post(f"/api/partner/deliveries/{request_id}/complete", json={"code": wrong}).get_json() == {"error": "invalid_code"}
    done = partner_client.post(f"/api/partner/deliveries/{request_id}/complete", json={"code": delivery_code}).get_json()
    assert done["status"] == "completed"
    types = [e["event_type"] for e in done["events"]]
    assert types[0] == "request_created" and types[-1] == "completed"

    notes = cust_client.get("/api/notifications").get_json()
    assert notes["unread_count"] >= 3
    assert cust_client.post("/api/notifications/read", json={}).get_json()["unread_count"] == 0
    # Partner is free again after completion.
    assert partner_client.get("/api/partner/availability").get_json()["status"] == "online"


def test_first_acceptance_wins_and_others_see_closed(env, test_db_connection):
    first, second = approved_partner(test_db_connection, "race-1"), approved_partner(test_db_connection, "race-2")
    c1, c2 = go_online(env, first), go_online(env, second)
    cust = customer(test_db_connection, "race-cust")
    created = make_request(env, cust)
    assert len(created["offers"]) == 2
    offer1 = c1.get("/api/partner/offers").get_json()["items"][0]["offer_id"]
    offer2 = c2.get("/api/partner/offers").get_json()["items"][0]["offer_id"]
    assert c1.post(f"/api/partner/offers/{offer1}/accept").status_code == 200
    loser = c2.post(f"/api/partner/offers/{offer2}/accept")
    assert loser.status_code == 409 and loser.get_json() == {"error": "request_no_longer_available"}
    assert c2.get("/api/partner/offers").get_json()["items"] == []
    # Loser cannot read the delivery.
    assert c2.get(f"/api/deliveries/{created['id']}").status_code == 404
    # Winner withdraws: the request reopens and the loser's offer is revived.
    assert c1.post(f"/api/partner/deliveries/{created['id']}/withdraw").status_code == 200
    reopened = with_session(env, cust.token).get(f"/api/deliveries/{created['id']}").get_json()
    assert reopened["status"] == "open"
    assert len(c2.get("/api/partner/offers").get_json()["items"]) == 1


def test_partner_busy_with_active_job_and_fixed_price_rules(env, test_db_connection):
    partner = approved_partner(test_db_connection, "busy-partner")
    client = go_online(env, partner)
    cust = customer(test_db_connection, "busy-cust")
    first = make_request(env, cust, pricing_mode="fixed")
    second = make_request(env, cust, pricing_mode="fixed")
    offers = {o["request_id"]: o["offer_id"] for o in client.get("/api/partner/offers").get_json()["items"]}
    assert client.post(f"/api/partner/offers/{offers[first['id']]}/accept").status_code == 200
    assert client.put("/api/partner/availability", json={"status": "offline"}).get_json() == {"error": "active_delivery_in_progress"}
    assert client.get("/api/partner/availability").get_json()["status"] == "busy"
    again = client.post(f"/api/partner/offers/{offers[second['id']]}/accept")
    assert again.status_code == 409 and again.get_json() == {"error": "partner_busy"}
    counter = client.post(f"/api/deliveries/{first['id']}/price", json={"amount": "200"})
    assert counter.get_json() == {"error": "fixed_price_no_counteroffer"}
    assert client.post(f"/api/deliveries/{first['id']}/confirm").get_json()["agreed_price"] == "120.00"


def test_validation_and_authorization(env, test_db_connection):
    cust = customer(test_db_connection, "val-cust")
    other = customer(test_db_connection, "val-other")
    client = with_session(env, cust.token)
    for overrides, code in (
        ({"price": "5"}, "invalid_price"), ({"price": "10.555"}, "invalid_price"),
        ({"pickup_latitude": 120}, "invalid_location"), ({"timing_mode": "scheduled", "scheduled_at": "2000-01-01T00:00:00Z"}, "invalid_timing"),
        ({"pricing_mode": "haggle"}, "invalid_pricing_mode"), ({"assignment_mode": "selected"}, "invalid_partner_selection"),
        ({"product_description": "x"}, "invalid_product"),
    ):
        response = client.post("/api/customer/requests", json=request_body(**overrides))
        assert response.status_code == 400 and response.get_json() == {"error": code}, overrides
    assert client.post("/api/customer/requests", json=request_body(assignment_mode="selected", partner_ids=[999999])).status_code == 409
    created = make_request(env, cust)
    assert with_session(env, other.token).get(f"/api/deliveries/{created['id']}").status_code == 404
    assert with_session(env, other.token).post(f"/api/customer/requests/{created['id']}/cancel", json={}).status_code == 404
    assert env.test_client().get("/api/notifications").status_code == 401
    partner = approved_partner(test_db_connection, "val-partner")
    assert with_session(env, partner.token).post("/api/customer/requests", json=request_body()).status_code == 403
    cancelled = client.post(f"/api/customer/requests/{created['id']}/cancel", json={"reason": "changed mind"})
    assert cancelled.get_json()["status"] == "cancelled"
    assert client.post(f"/api/customer/requests/{created['id']}/cancel", json={}).status_code == 409


def test_partner_going_online_receives_existing_open_requests(env, test_db_connection):
    near = approved_partner(test_db_connection, "late-near")
    far = approved_partner(test_db_connection, "late-far")
    cust = customer(test_db_connection, "late-cust")
    created = make_request(env, cust)
    assert created["offers"] == []

    near_client = go_online(env, near, NEAR)
    offers = near_client.get("/api/partner/offers").get_json()["items"]
    assert len(offers) == 1 and offers[0]["request_id"] == created["id"]
    detail = with_session(env, cust.token).get(f"/api/deliveries/{created['id']}").get_json()
    assert [offer["partner_id"] for offer in detail["offers"]] == [near.user_id]
    assert detail["events"][-1]["event_type"] == "offers_sent"

    far_client = go_online(env, far, FAR)
    assert far_client.get("/api/partner/offers").get_json()["items"] == []
    near_client.put("/api/partner/location", json={"latitude": NEAR[0], "longitude": NEAR[1]})
    assert len(near_client.get("/api/partner/offers").get_json()["items"]) == 1


def test_broadcast_revives_expired_offer_and_updates_radius(env, test_db_connection):
    partner = approved_partner(test_db_connection, "revive-partner")
    client = go_online(env, partner)
    cust = customer(test_db_connection, "revive-cust")
    created = make_request(env, cust)
    assert len(client.get("/api/partner/offers").get_json()["items"]) == 1

    with test_db_connection.cursor() as cursor:
        cursor.execute(
            "UPDATE delivery_offers SET expires_at = NOW() - INTERVAL '1 minute' WHERE request_id = %s",
            (created["id"],),
        )
    assert client.get("/api/partner/offers").get_json()["items"] == []
    again = with_session(env, cust.token).post(
        f"/api/customer/requests/{created['id']}/broadcast", json={"radius_km": 20}
    )
    assert again.status_code == 200 and again.get_json()["offers_sent"] == 1
    offers = client.get("/api/partner/offers").get_json()["items"]
    assert len(offers) == 1 and offers[0]["request_id"] == created["id"]
    with test_db_connection.cursor() as cursor:
        cursor.execute("SELECT broadcast_radius_km FROM delivery_requests WHERE id = %s", (created["id"],))
        assert cursor.fetchone()[0] == 20.0


def test_lazy_expiry_releases_reservation_and_expires_requests(env, test_db_connection):
    partner = approved_partner(test_db_connection, "exp-partner")
    client = go_online(env, partner)
    cust = customer(test_db_connection, "exp-cust")
    created = make_request(env, cust)
    offer_id = client.get("/api/partner/offers").get_json()["items"][0]["offer_id"]
    client.post(f"/api/partner/offers/{offer_id}/accept")
    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE delivery_requests SET reservation_expires_at = NOW() - INTERVAL '1 minute' WHERE id = %s", (created["id"],))
    reopened = with_session(env, cust.token).get(f"/api/deliveries/{created['id']}").get_json()
    assert reopened["status"] == "open" and reopened["counterpart"] is None
    assert "reservation_expired" in [e["event_type"] for e in reopened["events"]]
    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE delivery_requests SET expires_at = NOW() - INTERVAL '1 minute' WHERE id = %s", (created["id"],))
    assert with_session(env, cust.token).get(f"/api/deliveries/{created['id']}").get_json()["status"] == "expired"
    assert client.get("/api/partner/offers").get_json()["items"] == []


def test_location_coordinate_validation_and_missing_locations(env, test_db_connection):
    cust = customer(test_db_connection, "loc-val-cust")
    client = with_session(env, cust.token)
    invalid_coordinates = (
        {"pickup_latitude": 91},
        {"pickup_latitude": -90.1},
        {"pickup_longitude": 181},
        {"pickup_longitude": -180.1},
        {"pickup_latitude": True},
        {"pickup_longitude": "not-a-number"},
        {"pickup_latitude": None},
        {"pickup_longitude": ""},
        {"pickup_latitude": "", "pickup_longitude": ""},
        {"drop_latitude": PUNE[0]},
        {"drop_longitude": PUNE[1]},
        {"drop_latitude": PUNE[0], "drop_longitude": None},
        {"drop_latitude": None, "drop_longitude": PUNE[1]},
        {"drop_latitude": 90.5, "drop_longitude": PUNE[1]},
        {"drop_latitude": PUNE[0], "drop_longitude": -181},
        {"drop_latitude": False, "drop_longitude": PUNE[1]},
    )
    for overrides in invalid_coordinates:
        response = client.post("/api/customer/requests", json=request_body(**overrides))
        assert response.status_code == 400 and response.get_json() == {"error": "invalid_location"}, overrides
    for removed in (
        ("pickup_latitude",),
        ("pickup_longitude",),
        ("pickup_latitude", "pickup_longitude"),
    ):
        body = request_body()
        for field in removed:
            body.pop(field)
        response = client.post("/api/customer/requests", json=body)
        assert response.status_code == 400 and response.get_json() == {"error": "invalid_location"}, removed
    for overrides in ({"pickup_address": "abc"}, {"drop_address": ""}):
        response = client.post("/api/customer/requests", json=request_body(**overrides))
        assert response.status_code == 400 and response.get_json() == {"error": "invalid_address"}, overrides
    # Existing API clients that omit drop coordinates remain accepted; the booking UI requires both points.
    legacy = make_request(env, cust)
    assert (legacy["pickup_latitude"], legacy["pickup_longitude"]) == PUNE
    assert legacy["drop_latitude"] is None and legacy["drop_longitude"] is None


def test_location_coordinates_persist_and_are_scoped_to_assigned_parties(env, test_db_connection):
    partner = approved_partner(test_db_connection, "loc-map-partner")
    other_partner = approved_partner(test_db_connection, "loc-map-other")
    partner_client = go_online(env, partner)
    go_online(env, other_partner, FAR)
    cust = customer(test_db_connection, "loc-map-cust")
    other_cust = customer(test_db_connection, "loc-map-other-cust")
    drop = (18.5312, 73.8445)

    created = make_request(
        env,
        cust,
        drop_latitude=drop[0],
        drop_longitude=drop[1],
        assignment_mode="single",
        partner_ids=[partner.user_id],
    )
    assert (created["pickup_latitude"], created["pickup_longitude"]) == PUNE
    assert (created["drop_latitude"], created["drop_longitude"]) == drop
    anonymous = env.test_client()
    assert anonymous.get(f"/api/deliveries/{created['id']}").status_code == 401
    assert anonymous.get("/api/partner/offers").status_code == 401
    with test_db_connection.cursor() as cursor:
        cursor.execute(
            """SELECT pickup_latitude, pickup_longitude, drop_latitude, drop_longitude
               FROM delivery_requests WHERE id = %s""",
            (created["id"],),
        )
        assert cursor.fetchone() == (*PUNE, *drop)

    offers = partner_client.get("/api/partner/offers").get_json()["items"]
    assert len(offers) == 1
    assert not ({"pickup_latitude", "pickup_longitude", "drop_latitude", "drop_longitude"} & set(offers[0]))
    assert partner_client.get(f"/api/deliveries/{created['id']}").status_code == 404

    accepted = partner_client.post(f"/api/partner/offers/{offers[0]['offer_id']}/accept")
    assert accepted.status_code == 200
    partner_detail = accepted.get_json()
    assert (partner_detail["pickup_latitude"], partner_detail["pickup_longitude"]) == PUNE
    assert (partner_detail["drop_latitude"], partner_detail["drop_longitude"]) == drop

    owner_detail = with_session(env, cust.token).get(f"/api/deliveries/{created['id']}").get_json()
    assert (owner_detail["drop_latitude"], owner_detail["drop_longitude"]) == drop
    assert with_session(env, other_cust.token).get(f"/api/deliveries/{created['id']}").status_code == 404
    assert with_session(env, other_partner.token).get(f"/api/deliveries/{created['id']}").status_code == 404

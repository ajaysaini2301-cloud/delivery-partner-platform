"""Tests for optional customer request attachments: upload, privacy and partner visibility."""

import io

import pytest

from app.utils.upload_validation import (
    MAX_REQUEST_ATTACHMENT_BYTES,
    UploadValidationError,
    validate_request_attachment,
)
from partner_test_helpers import (
    TEST_SECRET_KEY,
    create_test_app,
    image_bytes,
    patch_database,
    pdf_bytes,
    with_session,
)
from test_delivery_flow import approved_partner, customer, go_online, make_request


@pytest.fixture
def env(monkeypatch, test_db_connection, tmp_path):
    monkeypatch.setenv("SECRET_KEY", TEST_SECRET_KEY)
    monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", str(tmp_path / "private"))
    patch_database(monkeypatch, test_db_connection)
    return create_test_app(monkeypatch)


def upload_attachment(client, request_id, data, filename="item.png", mimetype="image/png"):
    return client.post(
        f"/api/customer/requests/{request_id}/attachments",
        data={"attachment": (io.BytesIO(data), filename, mimetype)},
        content_type="multipart/form-data",
    )


def test_request_attachment_validation_accepts_photos_and_pdf_only():
    assert validate_request_attachment(image_bytes("PNG"), "item.png", "image/png").extension == ".png"
    assert validate_request_attachment(image_bytes("JPEG"), "item.jpg", "image/jpeg").extension == ".jpg"
    assert validate_request_attachment(image_bytes("WEBP"), "item.webp", "image/webp").extension == ".webp"
    assert validate_request_attachment(pdf_bytes(), "estimate.pdf", "application/pdf").extension == ".pdf"

    for data, filename, mime, code, status in (
        (image_bytes("PNG"), "item.gif", "image/gif", "unsupported_file_type", 415),
        (image_bytes("PNG"), "item.jpg", "image/jpeg", "invalid_file_content", 400),
        (image_bytes("PNG"), "item.pdf", "application/pdf", "invalid_file_content", 400),
        (pdf_bytes(), "item.png", "image/png", "invalid_file_content", 400),
        (pdf_bytes(), "item.pdf", "application/pdf", "file_too_large", 413),
        (image_bytes("PNG"), "item.jpg", "image/png", "unsupported_file_type", 415),
        (b"", "item.png", "image/png", "invalid_file_content", 400),
    ):
        if code == "file_too_large":
            data = pdf_bytes() + b"0" * MAX_REQUEST_ATTACHMENT_BYTES
        with pytest.raises(UploadValidationError) as exc:
            validate_request_attachment(data, filename, mime)
        assert (exc.value.code, exc.value.status) == (code, status), filename


def test_request_attachments_upload_visibility_and_limits(env, test_db_connection, tmp_path):
    partner = approved_partner(test_db_connection, "att-partner")
    partner_client = go_online(env, partner)
    outsider = approved_partner(test_db_connection, "att-outsider")
    go_online(env, outsider)
    outsider_client = with_session(env, outsider.token)
    other_customer = customer(test_db_connection, "att-customer")
    other_customer_client = with_session(env, other_customer.token)

    cust = customer(test_db_connection, "att-owner")
    cust_client = with_session(env, cust.token)
    created = make_request(env, cust, assignment_mode="single", partner_ids=[partner.user_id])
    request_id = created["id"]
    assert created["attachments"] == []

    first = image_bytes("PNG")
    uploaded = upload_attachment(cust_client, request_id, first)
    assert uploaded.status_code == 201, uploaded.get_json()
    payload = uploaded.get_json()
    attachment_id = payload["attachment"]["id"]
    assert payload["attachments"] == [
        {"id": attachment_id, "mime_type": "image/png", "file_name": "item.png"}
    ]
    stored = list((tmp_path / "private" / "request-attachments").iterdir())
    assert len(stored) == 1 and stored[0].read_bytes() == first

    # PDF documents are accepted alongside images.
    pdf = pdf_bytes()
    uploaded_pdf = upload_attachment(cust_client, request_id, pdf, "scope.pdf", "application/pdf")
    assert uploaded_pdf.status_code == 201, uploaded_pdf.get_json()
    pdf_id = uploaded_pdf.get_json()["attachment"]["id"]
    assert uploaded_pdf.get_json()["attachments"][-1] == {
        "id": pdf_id, "mime_type": "application/pdf", "file_name": "scope.pdf"
    }

    # Customer sees attachments on the request detail.
    detail = cust_client.get(f"/api/deliveries/{request_id}").get_json()
    assert [item["id"] for item in detail["attachments"]] == [attachment_id, pdf_id]

    # Partner with an offer sees attachments in the offer detail and can fetch bytes.
    offers = partner_client.get("/api/partner/offers").get_json()["items"]
    offer = next(item for item in offers if item["request_id"] == request_id)
    offer_detail = partner_client.get(f"/api/partner/offers/{offer['offer_id']}").get_json()
    assert [item["id"] for item in offer_detail["attachments"]] == [attachment_id, pdf_id]
    fetched = partner_client.get(f"/api/deliveries/{request_id}/attachments/{attachment_id}")
    assert fetched.status_code == 200 and fetched.data == first
    assert fetched.mimetype == "image/png"
    assert fetched.headers["Cache-Control"] == "private, no-store"
    fetched_pdf = partner_client.get(f"/api/deliveries/{request_id}/attachments/{pdf_id}")
    assert fetched_pdf.status_code == 200 and fetched_pdf.data == pdf
    assert fetched_pdf.mimetype == "application/pdf"

    # Outsiders (another partner or customer) cannot read or upload.
    assert outsider_client.get(f"/api/deliveries/{request_id}/attachments/{attachment_id}").status_code == 404
    assert other_customer_client.get(f"/api/deliveries/{request_id}/attachments/{attachment_id}").status_code == 404
    assert upload_attachment(outsider_client, request_id, first).status_code == 403
    assert upload_attachment(other_customer_client, request_id, first).status_code == 404

    # Rejects unsupported, spoofed and oversize files without touching storage.
    assert upload_attachment(cust_client, request_id, image_bytes("PNG"), "item.gif", "image/gif").get_json() == {
        "error": "unsupported_file_type"
    }
    assert upload_attachment(cust_client, request_id, image_bytes("PNG"), "fake.pdf", "application/pdf").get_json() == {
        "error": "invalid_file_content"
    }
    too_big = upload_attachment(
        cust_client, request_id, b"x" * (MAX_REQUEST_ATTACHMENT_BYTES + 1), "big.pdf", "application/pdf"
    )
    assert too_big.status_code == 413 and too_big.get_json() == {"error": "file_too_large"}
    assert len(list((tmp_path / "private" / "request-attachments").iterdir())) == 2

    # Up to 5 attachments per request; the 6th is rejected and no extra file remains.
    for fmt, ext, mime in (("JPEG", "jpg", "image/jpeg"), ("WEBP", "webp", "image/webp"), ("PNG", "png", "image/png")):
        response = upload_attachment(cust_client, request_id, image_bytes(fmt), f"extra.{ext}", mime)
        assert response.status_code == 201, response.get_json()
    assert len(cust_client.get(f"/api/deliveries/{request_id}").get_json()["attachments"]) == 5
    sixth = upload_attachment(cust_client, request_id, pdf_bytes(), "sixth.pdf", "application/pdf")
    assert sixth.status_code == 409 and sixth.get_json() == {"error": "too_many_attachments"}
    assert len(list((tmp_path / "private" / "request-attachments").iterdir())) == 5

    # Attachments lock once the request leaves open/reserved.
    locked_customer = customer(test_db_connection, "att-locked")
    locked_client = with_session(env, locked_customer.token)
    locked_request = make_request(env, locked_customer, assignment_mode="open")
    with test_db_connection.cursor() as cursor:
        cursor.execute("UPDATE delivery_requests SET status = 'cancelled' WHERE id = %s", (locked_request["id"],))
    locked = upload_attachment(locked_client, locked_request["id"], image_bytes("PNG"))
    assert locked.status_code == 409 and locked.get_json() == {"error": "request_attachments_locked"}
    assert len(list((tmp_path / "private" / "request-attachments").iterdir())) == 5

    # Missing file or missing request return stable errors.
    assert cust_client.post(
        f"/api/customer/requests/{request_id}/attachments",
        data={},
        content_type="multipart/form-data",
    ).get_json() == {"error": "attachment_required"}
    missing = upload_attachment(cust_client, 999999, image_bytes("PNG"))
    assert missing.status_code == 404
    assert len(list((tmp_path / "private" / "request-attachments").iterdir())) == 5
    unauthenticated = env.test_client().get(f"/api/deliveries/{request_id}/attachments/{attachment_id}")
    assert unauthenticated.status_code == 401

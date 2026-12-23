"""Unit tests for bounded upload reading and content validation."""

import io

import pytest

from app.utils import upload_storage
from app.utils.upload_validation import (
    MAX_KYC_DOCUMENT_BYTES,
    MAX_PROFILE_PHOTO_BYTES,
    UploadValidationError,
    read_bounded_stream,
    validate_kyc_document,
    validate_profile_photo,
)
from partner_test_helpers import image_bytes, pdf_bytes


def _expect_error(code, status, callback):
    with pytest.raises(UploadValidationError) as exc:
        callback()
    assert (exc.value.code, exc.value.status) == (code, status)


def test_valid_pdf_and_image_documents_are_accepted():
    assert validate_kyc_document(pdf_bytes(), "proof.pdf", "application/pdf").mime_type == "application/pdf"
    assert validate_kyc_document(image_bytes("PNG"), "proof.png", "image/png").extension == ".png"
    assert validate_kyc_document(image_bytes("JPEG"), "proof.jpeg", "image/jpeg").extension == ".jpg"


def test_profile_photo_accepts_webp_but_kyc_document_does_not():
    assert validate_profile_photo(image_bytes("WEBP"), "photo.webp", "image/webp").extension == ".webp"
    _expect_error(
        "unsupported_file_type",
        415,
        lambda: validate_kyc_document(image_bytes("WEBP"), "proof.webp", "image/webp"),
    )


@pytest.mark.parametrize(
    "filename,mime,data",
    [
        ("proof.txt", "text/plain", b"plain text"),
        ("proof.svg", "image/svg+xml", b"<svg></svg>"),
        ("proof.pdf", "image/png", pdf_bytes()),
        ("proof.jpg", "image/jpeg", b"not an image"),
        ("proof.pdf", "application/pdf", b"%PDF-1.4\nnot a real pdf"),
        ("proof.png", "image/png", b"not a png"),
    ],
)
def test_extension_mime_and_content_mismatches_are_rejected(filename, mime, data):
    with pytest.raises(UploadValidationError) as exc:
        validate_kyc_document(data, filename, mime)
    assert exc.value.code in {"unsupported_file_type", "invalid_file_content"}


def test_corrupt_or_truncated_images_are_rejected():
    truncated_png = image_bytes("PNG")[:-12]
    _expect_error(
        "invalid_file_content",
        400,
        lambda: validate_profile_photo(truncated_png, "photo.png", "image/png"),
    )


def test_empty_and_oversize_files_are_rejected_without_echoing_content():
    _expect_error("invalid_file_content", 400, lambda: validate_kyc_document(b"", "doc.pdf", "application/pdf"))
    oversized = b"x" * (MAX_KYC_DOCUMENT_BYTES + 1)
    _expect_error("file_too_large", 413, lambda: validate_kyc_document(oversized, "doc.pdf", "application/pdf"))
    photo_oversized = b"x" * (MAX_PROFILE_PHOTO_BYTES + 1)
    _expect_error("file_too_large", 413, lambda: validate_profile_photo(photo_oversized, "p.png", "image/png"))


def test_bounded_stream_stops_one_byte_past_limit():
    assert read_bounded_stream(io.BytesIO(b"abc"), 3) == b"abc"
    _expect_error(
        "file_too_large",
        413,
        lambda: read_bounded_stream(io.BytesIO(b"abcd"), 3),
    )
    _expect_error(
        "invalid_file_content",
        400,
        lambda: read_bounded_stream(io.BytesIO(b""), 3),
    )


def test_private_storage_rejects_public_web_roots_before_writing(monkeypatch, tmp_path):
    backend = tmp_path / "backend"
    monkeypatch.setattr(upload_storage, "_BACKEND_ROOT", backend)
    public_targets = (
        tmp_path / "frontend" / "public" / "uploads",
        tmp_path / "frontend" / "dist" / "uploads",
        backend / "app" / "static" / "uploads",
    )
    for target in public_targets:
        monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", str(target))
        with pytest.raises(upload_storage.PrivateStorageError):
            upload_storage.save_private_file("kyc", b"private content", ".pdf")
        assert not target.exists()


def test_private_storage_saves_randomized_key_outside_public_roots(monkeypatch, tmp_path):
    backend = tmp_path / "backend"
    monkeypatch.setattr(upload_storage, "_BACKEND_ROOT", backend)
    monkeypatch.setenv("PRIVATE_UPLOAD_ROOT", "private_uploads")
    key = upload_storage.save_private_file("profile-photos", b"photo content", ".png")
    saved = backend / "private_uploads" / key
    assert key.startswith("profile-photos/") and key.endswith(".png")
    assert saved.read_bytes() == b"photo content"
    assert ".." not in key and len(key.split("/", 1)[1].split(".", 1)[0]) >= 32

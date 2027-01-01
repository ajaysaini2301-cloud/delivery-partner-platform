"""Bounded upload reading and extension/MIME/content validation.

Client-provided extensions and MIME types are never trusted on their own:
every accepted file must also match its binary signature and parse as the
declared format. Error messages contain stable codes only, never file data.
"""

from __future__ import annotations

import io
import warnings
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from pypdf.errors import PdfReadError

MAX_KYC_DOCUMENT_BYTES = 5 * 1024 * 1024
MAX_PROFILE_PHOTO_BYTES = 2 * 1024 * 1024
MAX_REQUEST_ATTACHMENT_BYTES = 10 * 1024 * 1024
MAX_PDF_PAGES = 20
MAX_IMAGE_DIMENSION = 10_000
Image.MAX_IMAGE_PIXELS = 25_000_000

_PDF = "application/pdf"
_JPEG = "image/jpeg"
_PNG = "image/png"
_WEBP = "image/webp"

_DOCUMENT_MIMES = frozenset({_PDF, _JPEG, _PNG})
_PHOTO_MIMES = frozenset({_JPEG, _PNG, _WEBP})
_ATTACHMENT_MIMES = frozenset({_PDF, _JPEG, _PNG, _WEBP})

_FORMATS = {
    _PDF: {"extensions": frozenset({".pdf"}), "canonical_extension": ".pdf", "kind": "pdf"},
    _JPEG: {"extensions": frozenset({".jpg", ".jpeg"}), "canonical_extension": ".jpg", "kind": "image", "format": "JPEG"},
    _PNG: {"extensions": frozenset({".png"}), "canonical_extension": ".png", "kind": "image", "format": "PNG"},
    _WEBP: {"extensions": frozenset({".webp"}), "canonical_extension": ".webp", "kind": "image", "format": "WEBP"},
}


class UploadValidationError(Exception):
    def __init__(self, code: str, status: int):
        self.code = code
        self.status = status
        super().__init__(code)


@dataclass(frozen=True)
class ValidatedUpload:
    mime_type: str
    extension: str


class _InvalidContent(Exception):
    pass


def read_bounded_stream(stream, max_bytes: int) -> bytes:
    """Read an uploaded stream with a hard cap so oversize files stay bounded."""
    data = stream.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise UploadValidationError("file_too_large", 413)
    if not data:
        raise UploadValidationError("invalid_file_content", 400)
    return data


def _validate_pdf(data: bytes) -> None:
    if not data.startswith(b"%PDF-"):
        raise _InvalidContent()
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
        if reader.is_encrypted:
            raise _InvalidContent()
        pages = reader.pages
        if not 1 <= len(pages) <= MAX_PDF_PAGES:
            raise _InvalidContent()
        for page in pages:
            _ = page.mediabox
    except _InvalidContent:
        raise
    except (PdfReadError, OSError, ValueError, TypeError, KeyError, IndexError, AttributeError, EOFError):
        raise _InvalidContent() from None


def _validate_image(data: bytes, expected_format: str) -> None:
    signatures = {
        "JPEG": data.startswith(b"\xff\xd8\xff"),
        "PNG": data.startswith(b"\x89PNG\r\n\x1a\n"),
        "WEBP": len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    }
    if not signatures.get(expected_format, False):
        raise _InvalidContent()

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                if image.format != expected_format:
                    raise _InvalidContent()
                if getattr(image, "is_animated", False):
                    raise _InvalidContent()
                width, height = image.size
                if not (1 <= width <= MAX_IMAGE_DIMENSION and 1 <= height <= MAX_IMAGE_DIMENSION):
                    raise _InvalidContent()
                image.verify()
            with Image.open(io.BytesIO(data)) as image:
                image.load()
    except _InvalidContent:
        raise
    except (UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning,
            OSError, ValueError, SyntaxError, EOFError, MemoryError, OverflowError):
        raise _InvalidContent() from None


def _validate_upload(
    data: bytes,
    filename: str | None,
    declared_mime: str | None,
    *,
    allowed_mimes: frozenset[str],
    max_bytes: int,
) -> ValidatedUpload:
    if not isinstance(data, (bytes, bytearray)) or not data:
        raise UploadValidationError("invalid_file_content", 400)
    data = bytes(data)
    if len(data) > max_bytes:
        raise UploadValidationError("file_too_large", 413)
    if not isinstance(filename, str) or not isinstance(declared_mime, str):
        raise UploadValidationError("unsupported_file_type", 415)

    mime_type = declared_mime.split(";", 1)[0].strip().lower()
    if mime_type not in allowed_mimes:
        raise UploadValidationError("unsupported_file_type", 415)

    safe_name = Path(filename.replace("\\", "/")).name
    extension = Path(safe_name).suffix.lower()
    format_info = _FORMATS[mime_type]
    if extension not in format_info["extensions"]:
        raise UploadValidationError("unsupported_file_type", 415)

    try:
        if format_info["kind"] == "pdf":
            _validate_pdf(data)
        else:
            _validate_image(data, format_info["format"])
    except _InvalidContent:
        raise UploadValidationError("invalid_file_content", 400) from None

    return ValidatedUpload(mime_type=mime_type, extension=format_info["canonical_extension"])


def validate_kyc_document(data: bytes, filename: str | None, declared_mime: str | None) -> ValidatedUpload:
    return _validate_upload(
        data,
        filename,
        declared_mime,
        allowed_mimes=_DOCUMENT_MIMES,
        max_bytes=MAX_KYC_DOCUMENT_BYTES,
    )


def validate_profile_photo(data: bytes, filename: str | None, declared_mime: str | None) -> ValidatedUpload:
    return _validate_upload(
        data,
        filename,
        declared_mime,
        allowed_mimes=_PHOTO_MIMES,
        max_bytes=MAX_PROFILE_PHOTO_BYTES,
    )


def validate_request_attachment(data: bytes, filename: str | None, declared_mime: str | None) -> ValidatedUpload:
    return _validate_upload(
        data,
        filename,
        declared_mime,
        allowed_mimes=_ATTACHMENT_MIMES,
        max_bytes=MAX_REQUEST_ATTACHMENT_BYTES,
    )

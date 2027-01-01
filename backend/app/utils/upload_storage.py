"""Private filesystem storage for KYC documents and profile photos.

Files live outside the frontend/public tree under a configurable root. Database
rows store only randomized relative storage keys; no public URL is generated.
"""

from __future__ import annotations

import logging
import os
import re
import secrets
from pathlib import Path

_BACKEND_ROOT = Path(__file__).resolve().parents[2]
_ALLOWED_SUBDIRS = frozenset({"kyc", "profile-photos", "request-attachments"})
_FILE_NAME_PATTERN = re.compile(r"^[a-f0-9]{32,64}\.[a-z0-9]{1,5}$")
_EXTENSION_PATTERN = re.compile(r"^\.[a-z0-9]{1,5}$")

logger = logging.getLogger(__name__)


class PrivateStorageError(Exception):
    """Storage failure without path or configuration details."""


def _public_web_roots() -> tuple[Path, ...]:
    project_root = _BACKEND_ROOT.parent
    return (
        _BACKEND_ROOT / "app" / "static",
        project_root / "frontend" / "public",
        project_root / "frontend" / "dist",
    )


def _upload_root() -> Path:
    configured = os.getenv("PRIVATE_UPLOAD_ROOT", "").strip()
    root = Path(configured) if configured else Path("private_uploads")
    if not root.is_absolute():
        root = _BACKEND_ROOT / root
    try:
        root = root.resolve()
        if any(root.is_relative_to(public_root.resolve()) for public_root in _public_web_roots()):
            raise PrivateStorageError("storage_location_not_private")
        root.mkdir(parents=True, exist_ok=True)
    except PrivateStorageError:
        raise
    except OSError as exc:
        raise PrivateStorageError("storage_unavailable") from exc
    return root


def _resolve_existing_file(storage_key: str) -> Path:
    if not isinstance(storage_key, str) or "\\" in storage_key or storage_key.startswith("/"):
        raise PrivateStorageError("invalid_storage_key")
    parts = storage_key.split("/")
    if len(parts) != 2 or parts[0] not in _ALLOWED_SUBDIRS or not _FILE_NAME_PATTERN.fullmatch(parts[1]):
        raise PrivateStorageError("invalid_storage_key")
    try:
        root = _upload_root()
        path = (root / parts[0] / parts[1]).resolve()
        if not path.is_relative_to(root) or not path.is_file():
            raise PrivateStorageError("file_not_found")
    except PrivateStorageError:
        raise
    except OSError as exc:
        raise PrivateStorageError("file_not_found") from exc
    return path


def save_private_file(subdirectory: str, data: bytes, extension: str) -> str:
    """Atomically store bytes under a random key and return the relative key."""
    if subdirectory not in _ALLOWED_SUBDIRS or not _EXTENSION_PATTERN.fullmatch(extension):
        raise PrivateStorageError("invalid_storage_target")
    root = _upload_root()
    target_dir = root / subdirectory
    try:
        target_dir.mkdir(parents=True, exist_ok=True)
        for _ in range(3):
            file_name = f"{secrets.token_hex(24)}{extension}"
            target_path = target_dir / file_name
            if not target_path.exists():
                break
        else:
            raise PrivateStorageError("storage_collision")

        temp_path = target_dir / f".{secrets.token_hex(16)}.tmp"
        descriptor = os.open(temp_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            with os.fdopen(descriptor, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, target_path)
        except Exception:
            try:
                temp_path.unlink(missing_ok=True)
            except OSError:
                pass
            raise
    except PrivateStorageError:
        raise
    except OSError as exc:
        raise PrivateStorageError("storage_write_failed") from exc
    return f"{subdirectory}/{file_name}"


def read_private_file(storage_key: str) -> bytes:
    path = _resolve_existing_file(storage_key)
    try:
        return path.read_bytes()
    except OSError as exc:
        raise PrivateStorageError("file_read_failed") from exc


def delete_private_file(storage_key: str) -> None:
    """Best-effort cleanup; never leak storage paths in logs."""
    try:
        path = _resolve_existing_file(storage_key)
        path.unlink(missing_ok=True)
    except PrivateStorageError:
        return
    except OSError:
        logger.warning("Unable to remove a superseded private upload file")

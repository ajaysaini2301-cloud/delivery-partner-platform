"""Partner onboarding profile operations and profile-photo handling."""

from __future__ import annotations

import re
from datetime import date

from app.services.authorization import AccountContext
from app.utils.db_connection import get_db_connection
from app.utils.upload_storage import (
    PrivateStorageError,
    delete_private_file,
    read_private_file,
    save_private_file,
)
from app.utils.upload_validation import validate_profile_photo

PROFILE_REQUIRED_FIELDS = (
    "date_of_birth",
    "gender",
    "address_line",
    "city",
    "state",
    "pincode",
)
PROFILE_COMPLETION_FIELDS = PROFILE_REQUIRED_FIELDS + ("profile_photo",)
EDITABLE_KYC_STATUSES = ("not_submitted", "draft", "resubmission_required")
READ_ONLY_ACCOUNT_FIELDS = frozenset({"full_name", "email", "mobile"})
_GENDERS = frozenset({"male", "female", "other"})
_PINCODE_PATTERN = re.compile(r"^[1-9][0-9]{5}$")
_PLACE_ALLOWED_PUNCTUATION = frozenset(" .'-&")
_PROFILE_COLUMNS = """
    date_of_birth, gender, address_line, city, state, pincode,
    profile_photo_storage_key IS NOT NULL AS has_profile_photo,
    kyc_status, approval_status, created_at, updated_at
"""


class PartnerProfileError(Exception):
    def __init__(self, code: str, status: int = 400):
        self.code = code
        self.status = status
        super().__init__(code)


def _iso(value) -> str | None:
    return value.isoformat() if value is not None else None


def _latest_adult_birth_date(today: date | None = None) -> date:
    today = today or date.today()
    try:
        return date(today.year - 18, today.month, today.day)
    except ValueError:
        return date(today.year - 18, 2, 28)


def _has_control_characters(value: str) -> bool:
    return any(ord(character) < 32 or ord(character) == 127 for character in value)


def _valid_place_name(value: str) -> bool:
    if not 2 <= len(value) <= 100 or not value[0].isalpha():
        return False
    return all(character.isalpha() or character in _PLACE_ALLOWED_PUNCTUATION for character in value)


def validate_profile_data(data: object) -> dict:
    """Validate allowlisted profile fields; account identity fields stay read-only."""
    if not isinstance(data, dict):
        raise PartnerProfileError("invalid_profile_data", 400)
    if READ_ONLY_ACCOUNT_FIELDS.intersection(data.keys()):
        raise PartnerProfileError("account_fields_read_only", 400)
    if set(data.keys()) != set(PROFILE_REQUIRED_FIELDS):
        raise PartnerProfileError("invalid_profile_data", 400)
    if any(not isinstance(data[field], str) for field in PROFILE_REQUIRED_FIELDS):
        raise PartnerProfileError("invalid_profile_data", 400)

    raw_dob = data["date_of_birth"].strip()
    try:
        date_of_birth = date.fromisoformat(raw_dob)
    except ValueError:
        raise PartnerProfileError("invalid_profile_data", 400) from None
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw_dob):
        raise PartnerProfileError("invalid_profile_data", 400)
    if date_of_birth < date(1900, 1, 1) or date_of_birth > _latest_adult_birth_date():
        raise PartnerProfileError("invalid_profile_data", 400)

    gender = data["gender"].strip().lower()
    if gender not in _GENDERS:
        raise PartnerProfileError("invalid_profile_data", 400)

    address_line = data["address_line"].strip()
    if (
        not 5 <= len(address_line) <= 255
        or _has_control_characters(address_line)
        or sum(character.isalnum() for character in address_line) < 3
    ):
        raise PartnerProfileError("invalid_profile_data", 400)

    city = data["city"].strip()
    state = data["state"].strip()
    if not _valid_place_name(city) or not _valid_place_name(state):
        raise PartnerProfileError("invalid_profile_data", 400)

    pincode = data["pincode"].strip()
    if not _PINCODE_PATTERN.fullmatch(pincode):
        raise PartnerProfileError("invalid_profile_data", 400)

    return {
        "date_of_birth": date_of_birth,
        "gender": gender,
        "address_line": address_line,
        "city": city,
        "state": state,
        "pincode": pincode,
    }


def compute_profile_completion(has_profile_photo: bool | None) -> dict:
    """Compute completion from a stored row; None means no profile row exists."""
    if has_profile_photo is None:
        missing = list(PROFILE_COMPLETION_FIELDS)
    elif has_profile_photo:
        missing = []
    else:
        missing = ["profile_photo"]
    completed = len(PROFILE_COMPLETION_FIELDS) - len(missing)
    return {
        "completed": not missing,
        "percentage": round(completed * 100 / len(PROFILE_COMPLETION_FIELDS)),
        "missing_fields": missing,
        "required_fields": list(PROFILE_COMPLETION_FIELDS),
    }


def is_profile_editable(kyc_status: str | None) -> bool:
    return kyc_status is None or kyc_status in EDITABLE_KYC_STATUSES


def build_profile_payload(conn, account: AccountContext) -> dict:
    row = conn.execute(
        f"SELECT {_PROFILE_COLUMNS} FROM partner_profiles WHERE user_id = %s",
        (account.user_id,),
    ).fetchone()
    if row is None:
        return {
            "account": {
                "full_name": account.full_name,
                "email": account.email,
                "mobile": account.mobile,
            },
            "profile": None,
            "profile_completion": compute_profile_completion(None),
            "kyc": {"status": "not_submitted", "approval_status": "pending"},
        }

    (
        date_of_birth,
        gender,
        address_line,
        city,
        state,
        pincode,
        has_profile_photo,
        kyc_status,
        approval_status,
        created_at,
        updated_at,
    ) = row
    return {
        "account": {
            "full_name": account.full_name,
            "email": account.email,
            "mobile": account.mobile,
        },
        "profile": {
            "date_of_birth": date_of_birth.isoformat(),
            "gender": gender,
            "address_line": address_line,
            "city": city,
            "state": state,
            "pincode": pincode,
            "has_profile_photo": has_profile_photo,
            "editable": is_profile_editable(kyc_status),
            "created_at": _iso(created_at),
            "updated_at": _iso(updated_at),
        },
        "profile_completion": compute_profile_completion(has_profile_photo),
        "kyc": {"status": kyc_status, "approval_status": approval_status},
    }


def get_my_profile(account: AccountContext) -> dict:
    with get_db_connection() as conn:
        return build_profile_payload(conn, account)


def update_profile(account: AccountContext, data: object) -> dict:
    values = validate_profile_data(data)
    with get_db_connection() as conn:
        with conn.transaction():
            conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (account.user_id,)).fetchone()
            existing = conn.execute(
                "SELECT kyc_status FROM partner_profiles WHERE user_id = %s FOR UPDATE",
                (account.user_id,),
            ).fetchone()
            if existing is None:
                conn.execute(
                    """INSERT INTO partner_profiles
                           (user_id, date_of_birth, gender, address_line, city, state, pincode)
                       VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                    (
                        account.user_id,
                        values["date_of_birth"],
                        values["gender"],
                        values["address_line"],
                        values["city"],
                        values["state"],
                        values["pincode"],
                    ),
                )
            else:
                if existing[0] not in EDITABLE_KYC_STATUSES:
                    raise PartnerProfileError("kyc_locked", 409)
                conn.execute(
                    """UPDATE partner_profiles
                       SET date_of_birth = %s, gender = %s, address_line = %s,
                           city = %s, state = %s, pincode = %s, updated_at = NOW()
                       WHERE user_id = %s""",
                    (
                        values["date_of_birth"],
                        values["gender"],
                        values["address_line"],
                        values["city"],
                        values["state"],
                        values["pincode"],
                        account.user_id,
                    ),
                )
            return build_profile_payload(conn, account)


def upload_profile_photo(
    account: AccountContext,
    file_data: bytes,
    filename: str | None,
    declared_mime: str | None,
) -> dict:
    validated = validate_profile_photo(file_data, filename, declared_mime)
    new_key = None
    old_key = None
    try:
        new_key = save_private_file("profile-photos", bytes(file_data), validated.extension)
        with get_db_connection() as conn:
            with conn.transaction():
                conn.execute("SELECT id FROM users WHERE id = %s FOR UPDATE", (account.user_id,)).fetchone()
                row = conn.execute(
                    """SELECT kyc_status, profile_photo_storage_key
                       FROM partner_profiles WHERE user_id = %s FOR UPDATE""",
                    (account.user_id,),
                ).fetchone()
                if row is None:
                    raise PartnerProfileError("profile_required", 409)
                if row[0] not in EDITABLE_KYC_STATUSES:
                    raise PartnerProfileError("kyc_locked", 409)
                old_key = row[1]
                conn.execute(
                    """UPDATE partner_profiles
                       SET profile_photo_storage_key = %s,
                           profile_photo_mime_type = %s,
                           profile_photo_size_bytes = %s,
                           profile_photo_updated_at = NOW(),
                           updated_at = NOW()
                       WHERE user_id = %s""",
                    (new_key, validated.mime_type, len(file_data), account.user_id),
                )
                payload = build_profile_payload(conn, account)
        if old_key and old_key != new_key:
            delete_private_file(old_key)
        return payload
    except Exception:
        if new_key:
            delete_private_file(new_key)
        raise


def get_profile_photo(account: AccountContext) -> tuple[bytes, str]:
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT profile_photo_storage_key, profile_photo_mime_type
               FROM partner_profiles WHERE user_id = %s""",
            (account.user_id,),
        ).fetchone()
    if row is None or not row[0] or not row[1]:
        raise PartnerProfileError("profile_photo_not_found", 404)
    try:
        data = read_private_file(row[0])
    except PrivateStorageError:
        raise PartnerProfileError("profile_photo_not_found", 404) from None
    return data, row[1]


def get_public_profile_photo(partner_id: int) -> tuple[bytes, str]:
    """Photo of an approved, active Partner for signed-in Customers to view."""
    with get_db_connection() as conn:
        row = conn.execute(
            """SELECT p.profile_photo_storage_key, p.profile_photo_mime_type
               FROM partner_profiles p
               JOIN users u ON u.id = p.user_id
               WHERE p.user_id = %s AND p.approval_status = 'approved'
                 AND u.account_status = 'active'""",
            (partner_id,),
        ).fetchone()
    if row is None or not row[0] or not row[1]:
        raise PartnerProfileError("profile_photo_not_found", 404)
    try:
        data = read_private_file(row[0])
    except PrivateStorageError:
        raise PartnerProfileError("profile_photo_not_found", 404) from None
    return data, row[1]

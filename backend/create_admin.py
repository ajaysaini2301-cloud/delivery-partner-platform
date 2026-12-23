"""Interactive CLI to provision a trusted internal Admin account.

This command is the only supported way to create an Admin account. It prompts
for details without accepting the password as a command-line argument and never
prints the password or its hash.
"""

import sys
from getpass import getpass

from app.services.admin_service import AdminError, provision_admin
from app.utils.db_connection import close_db_pool, init_db_pool


def _prompt(label: str) -> str:
    return input(label).strip()


def main() -> int:
    try:
        init_db_pool()
        full_name = _prompt("Admin full name: ")
        email = _prompt("Admin email: ")
        mobile = _prompt("Admin mobile: ")
        password = getpass("Admin password (12-256 characters): ")
        confirmation = getpass("Confirm admin password: ")
        if password != confirmation:
            print("Passwords do not match. No Admin account was created.", file=sys.stderr)
            return 1
        admin = provision_admin(full_name, email, mobile, password)
        print(f"Admin account created: id={admin['id']} email={admin['email']}")
        return 0
    except (EOFError, KeyboardInterrupt):
        print("\nCancelled. No Admin account was created.", file=sys.stderr)
        return 1
    except AdminError as exc:
        print(f"Could not create Admin account: {exc.code}", file=sys.stderr)
        return 1
    finally:
        close_db_pool()


if __name__ == "__main__":
    raise SystemExit(main())

"""Flask decorators built on the reusable authorization primitives."""

from functools import wraps
from typing import Callable

from flask import g, jsonify, request

from app.services import authorization
from app.services.authorization import AuthError, SESSION_COOKIE


def _guard(check: Callable[[authorization.AccountContext], None] | None):
    def decorator(view):
        @wraps(view)
        def wrapped(*args, **kwargs):
            try:
                account = authorization.authenticate(request.cookies.get(SESSION_COOKIE))
                if check is not None:
                    check(account)
            except AuthError as exc:
                return jsonify({"error": exc.code}), exc.status
            g.account = account
            return view(*args, **kwargs)

        return wrapped

    return decorator


require_authenticated = _guard(None)
require_customer = _guard(authorization.require_customer)
require_partner_onboarding = _guard(authorization.require_partner_onboarding)
require_approved_partner = _guard(authorization.require_approved_partner)


def require_admin(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        try:
            admin = authorization.authenticate_admin(
                request.cookies.get(authorization.ADMIN_SESSION_COOKIE)
            )
        except AuthError as exc:
            return jsonify({"error": exc.code}), exc.status
        g.admin = admin
        return view(*args, **kwargs)

    return wrapped

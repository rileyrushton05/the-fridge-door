"""Credential lookups: the hashes stay in the database, asked for one at a time.

Revision ID: 20261130_0007
Revises: 20261119_0006
Create Date: 2026-11-30

Why: the web app reads `users` to find who is signing in, and until now
every such read, on every request, carried `password_hash` and
`recovery_code_hash` with it. A bug that returned user rows (an export, a
serialised object in an error report, a query that forgot its columns)
would hand over every account's hashes. The aim is that the app's role
cannot read those two columns at all; a later migration revokes the access.
This one adds what the app needs instead, so code already running is
unaffected and the new code has everything it uses before it deploys.

What changes:

- `users.has_recovery_code`, so the Account page can say whether a code
  exists without reading it. Filled in from `recovery_code_hash` here; the
  app keeps the two in step, and the later migration adds a check that
  they agree (not now: code already running sets the hash alone).
- Two functions, in Postgres only, owned by the migrating role and run with
  its rights (SECURITY DEFINER), the only way the app will reach the hashes:
  - `password_hash_for_login(login_email)`: one account's password hash, for
    the app to check with argon2, which Postgres cannot do itself.
  - `account_with_recovery_code(login_email, presented_hash)`: the id of the
    account if the email and the code's hash match, else NULL. The
    comparison happens here, so the stored hash never leaves the database.

  Each follows Postgres's rules for writing SECURITY DEFINER functions
  safely: a fixed `search_path` with `pg_temp` last, the table named with
  its schema, no dynamic SQL, and EXECUTE revoked from PUBLIC in the same
  transaction that creates it, then granted to the app's role alone.

What this does not stop: someone able to run arbitrary SQL as the app's role
can still call the first function once per email. It closes the bulk read,
not every read.

On SQLite, altering `users` can rebuild it, and a rebuild silently drops
the case-insensitive email index (see migration 20261119_0005), so both
directions recreate it there.

How the upgrade can fail: it cannot, short of the column or a function
already existing.
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "20261130_0007"
down_revision = "20261119_0006"
branch_labels = None
depends_on = None

ROLE = "meal_planner_app"

_PASSWORD_HASH = "password_hash_for_login(text)"
_RECOVERY_CODE = "account_with_recovery_code(text, text)"

# Each function by its signature. The tests build their schema from the
# models rather than by replaying migrations, and create these from here
# (tests/conftest.py) so there is one copy of the SQL.
#
# Arguments are named unlike any column: in a SQL function a column of the
# same name would take precedence over the argument.
FUNCTIONS = {
    _PASSWORD_HASH: """
        CREATE FUNCTION password_hash_for_login(login_email text)
        RETURNS text
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = pg_catalog, public, pg_temp
        AS $$
            SELECT password_hash
            FROM public.users
            WHERE lower(email) = lower(login_email)
        $$
        """,
    _RECOVERY_CODE: """
        CREATE FUNCTION account_with_recovery_code(
            login_email text, presented_hash text
        )
        RETURNS integer
        LANGUAGE sql
        STABLE
        SECURITY DEFINER
        SET search_path = pg_catalog, public, pg_temp
        AS $$
            SELECT id
            FROM public.users
            WHERE lower(email) = lower(login_email)
              AND recovery_code_hash = presented_hash
        $$
        """,
}


def upgrade() -> None:
    with op.batch_alter_table("users") as batch:
        batch.add_column(
            sa.Column(
                "has_recovery_code",
                sa.Boolean(),
                server_default=sa.false(),
                nullable=False,
            )
        )
    op.execute("UPDATE users SET has_recovery_code = (recovery_code_hash IS NOT NULL)")
    _restore_email_index()

    if op.get_bind().dialect.name != "postgresql":
        return  # SQLite has no roles: the app reads the columns directly there.

    for function, definition in FUNCTIONS.items():
        op.execute(definition)
        # New functions are executable by PUBLIC unless revoked.
        op.execute(f"REVOKE ALL ON FUNCTION {function} FROM PUBLIC")
        op.execute(f"GRANT EXECUTE ON FUNCTION {function} TO {ROLE}")


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute(f"DROP FUNCTION {_RECOVERY_CODE}")
        op.execute(f"DROP FUNCTION {_PASSWORD_HASH}")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("has_recovery_code")
    _restore_email_index()


def _restore_email_index() -> None:
    """Recreate the index a SQLite rebuild of `users` drops. A no-op where
    it exists, and on Postgres, which alters tables in place."""
    if op.get_bind().dialect.name != "sqlite":
        return
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_users_lower_email ON users (lower(email))"
    )

"""Hashes write-only: the app's role can no longer read the credential columns.

Revision ID: 20261201_0008
Revises: 20261130_0007
Create Date: 2026-12-01

Why: since migration 20261130_0007 the app reaches `users.password_hash` and
`users.recovery_code_hash` only through two database functions, one account
at a time. Its role could still read the columns, so a bug or an injected
query could still select every hash at once. This takes that away: the
database itself now refuses.

What changes:

- On Postgres, the runtime role's SELECT on `users` becomes column by
  column: every column except the two hashes. It keeps INSERT, UPDATE and
  DELETE on the whole table, so it can still set a new password or code,
  and reads them only through the functions, which run with the owner's
  rights. A column added to `users` later is unreadable to the role until
  its migration grants it; readiness and tests/test_rls.py both catch a
  missing grant.
- A check that `has_recovery_code` agrees with `recovery_code_hash`. The
  flag is filled in again first: code running before the deploy that
  followed 20261130_0007 set a code's hash without the flag.

Order: this takes something away, so it runs after the deploy that stops
needing it (docs/operations.md, "Deploy first, then migrate"). The running
code reads neither hash, and its readiness check accepts column grants.

On SQLite, adding the check rebuilds `users`, which drops the
case-insensitive email index (see migration 20261119_0005), so both
directions recreate it there.

How the upgrade can fail: only if a row still disagreed after the refill,
which the refill rules out.
"""

from __future__ import annotations

from alembic import op

revision = "20261201_0008"
down_revision = "20261130_0007"
branch_labels = None
depends_on = None

ROLE = "meal_planner_app"

#: Every column of `users` at this revision except the two hashes.
READABLE = (
    "id",
    "email",
    "has_recovery_code",
    "is_guest",
    "created_at",
    "updated_at",
    "last_seen_at",
)

_FLAG_MATCHES = "ck_users_recovery_code_flag_matches"


def upgrade() -> None:
    op.execute("UPDATE users SET has_recovery_code = (recovery_code_hash IS NOT NULL)")
    with op.batch_alter_table("users") as batch:
        batch.create_check_constraint(
            op.f(_FLAG_MATCHES),
            "has_recovery_code = (recovery_code_hash IS NOT NULL)",
        )
    _restore_email_index()

    if op.get_bind().dialect.name != "postgresql":
        return  # SQLite has no roles.

    # Revoking the table's SELECT also revokes any column grants, so the
    # columns are granted after it, in the same transaction.
    op.execute(f"REVOKE SELECT ON users FROM {ROLE}")
    op.execute(f"GRANT SELECT ({', '.join(READABLE)}) ON users TO {ROLE}")


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        # Revokes the column grants too.
        op.execute(f"REVOKE SELECT ON users FROM {ROLE}")
        op.execute(f"GRANT SELECT ON users TO {ROLE}")
    with op.batch_alter_table("users") as batch:
        batch.drop_constraint(op.f(_FLAG_MATCHES), type_="check")
    _restore_email_index()


def _restore_email_index() -> None:
    """Recreate the index a SQLite rebuild of `users` drops. A no-op where
    it exists, and on Postgres, which alters tables in place."""
    if op.get_bind().dialect.name != "sqlite":
        return
    op.execute(
        "CREATE UNIQUE INDEX IF NOT EXISTS uq_users_lower_email ON users (lower(email))"
    )

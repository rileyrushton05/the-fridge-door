"""Which meal of the day a plan is for.

Revision ID: 20261222_0009
Revises: 20261201_0008
Create Date: 2026-12-22

Why: a day held one meal, so only dinners could be planned. This makes room
for breakfast and lunch; nothing offers them yet.

What changes, on `weekly_plans`:

- `slot`: breakfast, lunch or dinner, held to those by a check. Everything
  planned until now was a dinner, which is also the database's default.
- The unique index gains `slot`: one meal per person, week, day and slot,
  where it was one per day.

Order: migrate first, then deploy. Code already running never names the
column, so what it writes becomes a dinner, and it still finds one row per
day because nothing writes the other slots yet.

Row-level security needs nothing: the policies are about whose row it is,
and the role's grants on this table cover new columns.

How the upgrade can fail: it cannot, short of the column already existing.
The downgrade refuses while any breakfast or lunch is planned, since the old
schema has nowhere to put it.
"""

from __future__ import annotations

import sqlalchemy as sa
import sqlmodel
from alembic import op

revision = "20261222_0009"
down_revision = "20261201_0008"
branch_labels = None
depends_on = None

_ONE_PER_DAY = "uq_weekly_plans_user_id_week_start_date_day_of_week"
_ONE_PER_SLOT = "uq_weekly_plans_user_id_week_start_date_day_of_week_slot"
_SLOT_VALID = "ck_weekly_plans_slot_valid"


def upgrade() -> None:
    with op.batch_alter_table("weekly_plans") as batch:
        batch.add_column(
            sa.Column(
                "slot",
                sqlmodel.sql.sqltypes.AutoString(),
                server_default="dinner",
                nullable=False,
            )
        )
        batch.create_check_constraint(
            op.f(_SLOT_VALID), "slot IN ('breakfast', 'lunch', 'dinner')"
        )
    # The new index before the old one goes, so a day is never unguarded.
    op.create_index(
        _ONE_PER_SLOT,
        "weekly_plans",
        ["user_id", "week_start_date", "day_of_week", "slot"],
        unique=True,
    )
    op.drop_index(_ONE_PER_DAY, table_name="weekly_plans")


def downgrade() -> None:
    others = (
        op.get_bind()
        .execute(sa.text("SELECT count(*) FROM weekly_plans WHERE slot <> 'dinner'"))
        .scalar_one()
    )
    if others:
        raise RuntimeError(
            f"{others} planned breakfast or lunch rows have no place in the old "
            "schema, which holds one meal a day. Remove them first."
        )
    op.create_index(
        _ONE_PER_DAY,
        "weekly_plans",
        ["user_id", "week_start_date", "day_of_week"],
        unique=True,
    )
    op.drop_index(_ONE_PER_SLOT, table_name="weekly_plans")
    with op.batch_alter_table("weekly_plans") as batch:
        batch.drop_constraint(op.f(_SLOT_VALID), type_="check")
        batch.drop_column("slot")

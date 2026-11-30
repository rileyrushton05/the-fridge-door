"""Read-only checks of the database contract this application needs."""

from __future__ import annotations

from collections.abc import Sequence

from sqlalchemy import (
    Boolean,
    ColumnElement,
    Connection,
    Engine,
    Table,
    and_,
    case,
    func,
    literal,
    or_,
    select,
    true,
    union_all,
)
from sqlmodel import SQLModel

# Importing the models registers the application's tables, as app.db does
# before create_tables().
from app.models import REFERENCE_TABLES, is_write_only
from app.repositories import CREDENTIAL_LOOKUPS

_TABLE_PRIVILEGES = ("SELECT", "INSERT", "UPDATE", "DELETE")


def check_database_ready(engine: Engine) -> None:
    """Check the modeled schema and the current connection's privileges.

    Probes fetch no application rows, change no data, and need no access to
    migration history. Additional columns from newer migrations are allowed.
    """
    tables = SQLModel.metadata.sorted_tables
    postgres = engine.dialect.name == "postgresql"
    with engine.connect() as connection:
        if postgres:
            _set_probe_timeouts(connection)
        _check_schema(connection, tables, postgres=postgres)
        if postgres:
            _check_postgres_permissions(connection, tables)


def _check_schema(
    connection: Connection, tables: Sequence[Table], *, postgres: bool
) -> None:
    # Each subquery names every modeled column but returns no rows. UNION
    # batches the checks into one round trip, even on a remote database.
    # On Postgres the app's role cannot read write-only columns, so they are
    # left out here and checked by the permission probe instead.
    probes = [
        select(literal(1)).select_from(
            select(*(c for c in table.columns if not (postgres and is_write_only(c))))
            .limit(0)
            .subquery()
        )
        for table in tables
    ]
    connection.execute(union_all(*probes)).close()


def _set_probe_timeouts(connection: Connection) -> None:
    # Local to this transaction; returning the connection to the pool rolls
    # them back, including when the probe fails.
    connection.execute(
        select(
            func.set_config("statement_timeout", "5s", True),
            func.set_config("lock_timeout", "2s", True),
        )
    ).close()


def _check_postgres_permissions(
    connection: Connection, tables: Sequence[Table]
) -> None:
    # Shared reference data (the catalogue) is read-only to the app, so it
    # needs SELECT and nothing more; everything else, the full set.
    reference = {model.__table__.name for model in REFERENCE_TABLES}  # type: ignore[attr-defined]
    privileges: list[ColumnElement[bool]] = []
    for table in tables:
        write_only = [c for c in table.columns if is_write_only(c)]
        for privilege in ("SELECT",) if table.name in reference else _TABLE_PRIVILEGES:
            if privilege == "SELECT" and write_only:
                # Granted column by column, every column but the write-only
                # ones (migration 20261201_0008). Also true where the whole
                # table is granted, so this holds before that migration too.
                privileges.extend(
                    func.has_column_privilege(
                        table.fullname, column.name, "SELECT", type_=Boolean
                    )
                    for column in table.columns
                    if not is_write_only(column)
                )
            else:
                privileges.append(
                    func.has_table_privilege(table.fullname, privilege, type_=Boolean)
                )
        # Written but never read; naming a missing column is an error, so
        # this also checks they exist.
        privileges.extend(
            func.has_column_privilege(
                table.fullname, column.name, privilege, type_=Boolean
            )
            for column in write_only
            for privilege in ("INSERT", "UPDATE")
        )
    # How the app reaches the write-only credential columns.
    privileges.extend(
        func.has_function_privilege(signature, "EXECUTE", type_=Boolean)
        for signature in CREDENTIAL_LOOKUPS
    )
    for table in tables:
        if table.name in reference:
            continue  # never inserts, so needs no sequence
        column = table.autoincrement_column
        if column is not None:
            sequence = func.pg_get_serial_sequence(table.fullname, column.name)
            privileges.append(
                func.has_sequence_privilege(sequence, "USAGE", type_=Boolean)
            )

    row_security_active = or_(
        *(func.row_security_active(table.fullname, type_=Boolean) for table in tables)
    )
    privileges.append(
        case(
            (
                row_security_active,
                func.has_function_privilege(
                    "current_app_user_id()", "EXECUTE", type_=Boolean
                ),
            ),
            else_=true(),
        )
    )
    # NULL (for example, a missing ID sequence) must fail just like false.
    if connection.execute(select(and_(*privileges))).scalar_one() is not True:
        raise RuntimeError("Required database permissions are missing.")

"""Shared fixtures.

Tests run against SQLite by default: a fresh temporary file per test, no
server required. Setting TEST_DATABASE_URL points the same suite at Postgres
instead, which is how CI proves the code is genuinely portable rather than
accidentally SQLite-shaped.

Isolation comes from constructing :class:`~app.db.Database` with an explicit
URL, and from setting that URL in the environment so code building its own
Database (the API) picks it up too. Nothing patches module internals.
"""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

import pytest
from database_safety import assert_disposable, check_test_database_settings
from per_request import PerRequest
from sqlalchemy import Engine, text
from sqlmodel import SQLModel

from app.db import DATABASE_URL_ENV_VAR, Database
from app.migrations import stamp_head
from app.models import persisted_id
from app.repositories import (
    IngredientRepository,
    MealRepository,
    UserRepository,
    WeeklyPlanRepository,
)
from server.deps import reset_services_cache

#: Point the suite at a real Postgres. Unset means local SQLite files.
TEST_DATABASE_URL_ENV_VAR = "TEST_DATABASE_URL"
#: Set to "1" where a Postgres run is the point, so a missing URL fails.
REQUIRE_TEST_DATABASE_ENV_VAR = "REQUIRE_TEST_DATABASE"

#: The migration that defines the database functions the app calls.
CREDENTIAL_LOOKUPS = (
    Path(__file__).parent.parent
    / "migrations/versions/20261130_0007_credential_lookups.py"
)


def pytest_configure(config) -> None:
    """Refuse to start against a database that is not a disposable test one."""
    check_test_database_settings(
        url=os.getenv(TEST_DATABASE_URL_ENV_VAR),
        required=os.getenv(REQUIRE_TEST_DATABASE_ENV_VAR) == "1",
    )


@pytest.fixture(autouse=True)
def db(tmp_path, monkeypatch) -> Database:
    """A Database isolated to this test, never the app's own data/data.db."""
    shared_url = os.getenv(TEST_DATABASE_URL_ENV_VAR)
    url = shared_url or f"sqlite:///{tmp_path / 'test.db'}"

    monkeypatch.setenv(DATABASE_URL_ENV_VAR, url)

    # The API caches its engine per process, which would otherwise leak one
    # test's connection - and data - into the next.
    reset_services_cache()

    database = Database(url)
    if shared_url:
        # A server-backed database persists between tests, unlike a temp
        # file, so it has to be emptied explicitly. Checked again here, right
        # before the drop, in case the variable changed after startup.
        assert_disposable(shared_url)
        SQLModel.metadata.drop_all(database.engine)

    # Built straight from the models rather than by replaying migrations,
    # which would cost a full DDL run per test. The stamp then tells the
    # application's startup upgrade there is nothing left to apply, and CI
    # separately asserts the migrations and models agree.
    database.create_tables()
    if shared_url:
        _create_credential_lookups(database.engine)
    stamp_head(url)
    yield database

    reset_services_cache()


def _create_credential_lookups(engine: Engine) -> None:
    """The functions login and recovery call, which the models cannot
    declare, created from the migration's own SQL.

    Dropped first: `drop_all` removes tables, not functions, so a database
    reused between runs would otherwise keep whatever an earlier run left
    and hide a missing one. No grants: these tests connect as the owner, and
    tests/test_rls.py checks the grants on a schema the migrations build.
    """
    spec = importlib.util.spec_from_file_location(
        "credential_lookups", CREDENTIAL_LOOKUPS
    )
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    with engine.begin() as connection:
        for signature, definition in migration.FUNCTIONS.items():
            connection.execute(text(f"DROP FUNCTION IF EXISTS {signature}"))
            connection.execute(text(definition))


def _new_account(db: Database) -> int:
    with db.transaction() as session:
        return persisted_id(UserRepository(session).create(is_guest=False))


@pytest.fixture
def user_id(db: Database) -> int:
    """The account the repository fixtures act as."""
    return _new_account(db)


@pytest.fixture
def other_user_id(db: Database) -> int:
    """A second account, for proving one cannot see the other's data."""
    return _new_account(db)


# Each call on these runs in its own transaction, as one API request would
# (see per_request.py).


@pytest.fixture
def meals(db: Database, user_id: int) -> MealRepository:
    return PerRequest(db, lambda s: MealRepository(s, user_id=user_id))  # type: ignore[return-value]


@pytest.fixture
def ingredients(db: Database, user_id: int) -> IngredientRepository:
    return PerRequest(db, lambda s: IngredientRepository(s, user_id=user_id))  # type: ignore[return-value]


@pytest.fixture
def plans(db: Database, user_id: int) -> WeeklyPlanRepository:
    return PerRequest(db, lambda s: WeeklyPlanRepository(s, user_id=user_id))  # type: ignore[return-value]

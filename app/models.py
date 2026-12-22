"""SQLModel tables and the domain enums they use.

Deliberately omits ``from __future__ import annotations``: SQLModel reads
these annotations at class-creation time to build the columns, and
stringifying them breaks that.

There are no ORM ``Relationship`` declarations. Every read that needs a
meal with its ingredients is an explicit join in
:mod:`app.repositories`, which is what keeps a week's grocery list to one
query instead of lazy-loading one per row.

Database conventions (see docs/conventions.md): plural snake_case table
names; every constraint named through the metadata naming convention;
invariants enforced by named check and unique constraints rather than only
in Python; every foreign key indexed and given a deliberate ``ondelete``;
``created_at`` and ``updated_at`` on every table, set by the database.
tests/test_conventions.py holds the schema to all of this.
"""

from datetime import date, datetime
from enum import StrEnum
from typing import Any, Protocol

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    false,
    func,
    text,
    true,
)
from sqlalchemy.orm import deferred
from sqlmodel import Field, SQLModel
from sqlmodel.sql.sqltypes import AutoString

#: Gives every constraint and index a stable, predictable name, so a
#: migration can refer to one by name and the database never invents its
#: own (Postgres would say `meal_pkey`, SQLite nothing at all).
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}
SQLModel.metadata.naming_convention = NAMING_CONVENTION


class _HasId(Protocol):
    id: int | None


def persisted_id(row: _HasId) -> int:
    """The primary key of a row that has been flushed or loaded.

    SQLModel types ``id`` as ``int | None`` because a row has no key until
    the database assigns one. Past that point a missing key is a bug, and
    this says so rather than letting ``None`` travel on into a query or a
    response.
    """
    if row.id is None:
        raise RuntimeError(f"{type(row).__name__} has no id; was it flushed?")
    return row.id


class DayOfWeek(StrEnum):
    """The seven days. Declaration order is display order, so `list(DayOfWeek)`
    is the single source of truth for "Monday first"."""

    MONDAY = "Monday"
    TUESDAY = "Tuesday"
    WEDNESDAY = "Wednesday"
    THURSDAY = "Thursday"
    FRIDAY = "Friday"
    SATURDAY = "Saturday"
    SUNDAY = "Sunday"


class MealSlot(StrEnum):
    """Which meal of the day a plan is for, in the order they are eaten."""

    BREAKFAST = "breakfast"
    LUNCH = "lunch"
    DINNER = "dinner"


def _timestamp(*, onupdate: bool = False) -> Any:
    """A timezone-aware timestamp the database fills in.

    A server default rather than a Python one, so a row inserted by any
    writer - a migration, a script, psql - gets one too.
    """
    return Field(
        default=None,
        sa_column_kwargs={
            "server_default": func.now(),
            "nullable": False,
            **({"onupdate": func.now()} if onupdate else {}),
        },
        # SQLModel's annotation only admits a type here, but an instance is
        # what carries timezone=True, and SQLModel accepts one at runtime.
        sa_type=DateTime(timezone=True),  # pyright: ignore[reportArgumentType]
    )


class _Timestamps(SQLModel):
    created_at: datetime | None = _timestamp()
    updated_at: datetime | None = _timestamp(onupdate=True)


#: The `Column.info` key marking a column the app's database role may write
#: but not read (migration 20261201_0008). Readiness and the tests find
#: such columns by it.
WRITE_ONLY = "write_only"


def is_write_only(column: Column[Any]) -> bool:
    """Whether the app's role is denied reading this column."""
    return bool(column.info.get(WRITE_ONLY))


#: The two credential columns, declared here so the mapper can defer them
#: (`User.__mapper_args__`). Their types are what SQLModel gives `str | None`.
_PASSWORD_HASH = Column(
    "password_hash", AutoString(), nullable=True, info={WRITE_ONLY: True}
)
_RECOVERY_CODE_HASH = Column(
    "recovery_code_hash", AutoString(), nullable=True, info={WRITE_ONLY: True}
)


class User(_Timestamps, table=True):
    """Someone using the app.

    Three kinds, told apart by these columns rather than a type column:

    - a **guest** (`is_guest`): no credentials, identified only by a session
      cookie, deleted after a period without a visit;
    - an **account** (email and password hash): a guest who signed up keeps
      the same row, so everything they made comes with them;
    - an **unclaimed owner** (neither): the account the accounts migration
      gave the data that existed before accounts. Not a guest, so it is never
      cleaned up; it gains credentials when claimed.

    The password and recovery-code hashes are never loaded with a user:
    they are deferred, and reading one through a user raises rather than
    quietly querying it. The repository asks for them one at a time,
    through the database functions that are the only way the app's role
    reaches them (migration 20261130_0007). On Postgres the role cannot
    read the columns at all (migration 20261201_0008), so no query that
    returns users carries anyone's hashes, wherever its results end up.
    """

    __tablename__: str = "users"  # pyright: ignore[reportIncompatibleVariableOverride]
    __mapper_args__ = {
        "properties": {
            "password_hash": deferred(_PASSWORD_HASH, raiseload=True),
            "recovery_code_hash": deferred(_RECOVERY_CODE_HASH, raiseload=True),
        }
    }
    __table_args__ = (
        # Case-insensitively unique: "Riley@x.com" and "riley@x.com" are one
        # person. NULLs (guests) do not collide with each other.
        Index("uq_users_lower_email", text("lower(email)"), unique=True),
        CheckConstraint(
            "(email IS NULL) = (password_hash IS NULL)", name="credentials_complete"
        ),
        CheckConstraint("NOT is_guest OR email IS NULL", name="guests_have_no_email"),
        # Only an account with a login can recover it.
        CheckConstraint(
            "recovery_code_hash IS NULL OR email IS NOT NULL",
            name="recovery_code_needs_login",
        ),
        # The flag the app reads in place of the hash cannot drift from it.
        CheckConstraint(
            "has_recovery_code = (recovery_code_hash IS NOT NULL)",
            name="recovery_code_flag_matches",
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    #: NULL for guests and the unclaimed owner.
    email: str | None = None
    #: NULL exactly when email is. Write-only through a user (see above).
    password_hash: str | None = Field(default=None, sa_column=_PASSWORD_HASH)
    #: SHA-256 of the recovery code (app/security.py), which only the person
    #: was ever shown. NULL for guests, and for accounts that have not made
    #: one yet (those from before recovery codes existed). Write-only through
    #: a user, like the password hash.
    recovery_code_hash: str | None = Field(default=None, sa_column=_RECOVERY_CODE_HASH)
    #: Whether `recovery_code_hash` is set, readable without reading it
    #: (migration 20261130_0007). Kept in step by the repository, and held
    #: to it by a check (migration 20261201_0008).
    has_recovery_code: bool = Field(
        default=False, sa_column_kwargs={"server_default": false()}
    )
    is_guest: bool = Field(default=True, sa_column_kwargs={"server_default": true()})
    #: Drives guest cleanup.
    last_seen_at: datetime | None = _timestamp()


class Session(_Timestamps, table=True):
    """A signed-in browser. The cookie holds a random token; only its
    SHA-256 is stored, so a copy of this table cannot be replayed."""

    __tablename__: str = "sessions"  # pyright: ignore[reportIncompatibleVariableOverride]

    token_hash: str = Field(primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE", index=True)
    expires_at: datetime = Field(
        sa_type=DateTime(timezone=True),  # pyright: ignore[reportArgumentType]
        index=True,
    )


#: The longest meal name the API accepts.
MAX_MEAL_NAME_LENGTH = 200


class Meal(_Timestamps, table=True):
    """A recipe: a name, the servings it yields, and its ingredients."""

    __tablename__: str = "meals"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        # Unique per person, ignoring case: two people can both have
        # "Spaghetti Bolognese", one person cannot have it twice. Its leading
        # column also serves every lookup by owner.
        Index(
            "uq_meals_user_id_lower_name", "user_id", text("lower(name)"), unique=True
        ),
        CheckConstraint("servings >= 1", name="servings_positive"),
    )

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE")
    name: str
    servings: int = 1


class Category(StrEnum):
    """Where an item is in a supermarket, so a grocery list can follow the
    aisles. Declaration order is shopping order."""

    PRODUCE = "produce"
    MEAT = "meat"
    DAIRY = "dairy"
    BAKERY = "bakery"
    PANTRY = "pantry"
    FROZEN = "frozen"


class Measure(StrEnum):
    """How an item is naturally measured: by weight, by volume, or by count
    ("3 eggs")."""

    MASS = "mass"
    VOLUME = "volume"
    COUNT = "count"


def _in(column: str, values: type[StrEnum]) -> str:
    listed = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({listed})"


class CatalogItem(_Timestamps, table=True):
    """A common grocery item, shared by everyone: the canonical name a
    person's own ingredient can be linked to, so it can be grouped by aisle
    and, later, priced.

    Reference data, not anyone's: loaded from app/catalog.csv by
    `python -m app.jobs sync-catalog`, and read-only to the web app.
    """

    __tablename__: str = "catalog_items"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        CheckConstraint(_in("category", Category), name="category_known"),
        CheckConstraint(_in("measure", Measure), name="measure_known"),
        CheckConstraint(
            "each_grams IS NULL OR each_grams > 0", name="each_grams_positive"
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    name: str
    #: `catalog_key(name)`: how the sync job recognises an item it loaded
    #: before, so a fix to its spelling or category updates it in place.
    name_key: str = Field(unique=True)
    category: str
    measure: str
    #: The typical weight of one, for count items ("1 onion" is about 150 g).
    each_grams: int | None = None


class CatalogAlias(_Timestamps, table=True):
    """A spelling that means a catalogue item: its own name, plurals and
    other names ("mince" -> Beef Mince). Matching an ingredient is then one
    lookup by key."""

    __tablename__: str = "catalog_aliases"  # pyright: ignore[reportIncompatibleVariableOverride]

    #: `catalog_key(spelling)`. Unique across the catalogue, so a spelling
    #: never means two items.
    alias_key: str = Field(primary_key=True)
    catalog_item_id: int = Field(
        foreign_key="catalog_items.id", ondelete="CASCADE", index=True
    )


class Ingredient(_Timestamps, table=True):
    """A shopping item in one person's kitchen, shared by their meals.

    Per person rather than global: a shared table would let one person's
    spelling become everyone's, and would suggest strangers' ingredients in
    the autocomplete.
    """

    __tablename__: str = "ingredients"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        Index(
            "uq_ingredients_user_id_lower_name",
            "user_id",
            text("lower(name)"),
            unique=True,
        ),
    )

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE")
    name: str
    #: The catalogue item this is, when its name or an alias matches. Set when
    #: the ingredient is created and by the sync job; NULL for anything the
    #: catalogue does not know, which simply stays private and unpriced.
    #: SET NULL: an item dropped from the catalogue leaves the ingredient.
    catalog_item_id: int | None = Field(
        default=None, foreign_key="catalog_items.id", ondelete="SET NULL", index=True
    )


class MealIngredient(_Timestamps, table=True):
    """Pairs a meal with an ingredient, and how much of it."""

    __tablename__: str = "meal_ingredients"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (CheckConstraint("qty > 0", name="qty_positive"),)

    #: Deleting a meal deletes its ingredient lines with it.
    meal_id: int = Field(foreign_key="meals.id", ondelete="CASCADE", primary_key=True)
    #: An ingredient still on a meal cannot be deleted out from under it.
    #: NO ACTION, not RESTRICT: RESTRICT is checked the moment a row goes,
    #: so deleting an account - which cascades to its meals and ingredients
    #: in whatever order the database picks - failed on SQLite whenever the
    #: ingredients went first. NO ACTION is checked at the end of the
    #: statement, by which time the meal's lines are gone too.
    #: Declared through SQLAlchemy because SQLModel's `ondelete` only admits
    #: CASCADE, SET NULL and RESTRICT.
    ingredient_id: int = Field(
        sa_column_args=[ForeignKey("ingredients.id", ondelete="NO ACTION")],
        primary_key=True,
        index=True,
    )
    qty: float
    #: Empty for count-based items ("2 onions").
    unit: str = Field(default="", sa_column_kwargs={"server_default": ""})


class WeeklyPlan(_Timestamps, table=True):
    """The meal assigned to one slot of one day of one week, for one person.

    Keyed by (user, week, day, slot), so planning next week never overwrites
    this one and two people can both plan a Monday. A row with no meal is a
    slot deliberately cleared, as distinct from one never set (no row).
    """

    __tablename__: str = "weekly_plans"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        Index(
            "uq_weekly_plans_user_id_week_start_date_day_of_week_slot",
            "user_id",
            "week_start_date",
            "day_of_week",
            "slot",
            unique=True,
        ),
        CheckConstraint(
            "day_of_week IN (" + ", ".join(f"'{day.value}'" for day in DayOfWeek) + ")",
            name="day_of_week_valid",
        ),
        CheckConstraint(
            "slot IN (" + ", ".join(f"'{slot.value}'" for slot in MealSlot) + ")",
            name="slot_valid",
        ),
        CheckConstraint("servings IS NULL OR servings >= 1", name="servings_positive"),
    )

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE")
    week_start_date: date
    day_of_week: str
    #: Dinner unless told otherwise, in the database too: every plan made
    #: before there were slots was one.
    slot: str = Field(
        default=MealSlot.DINNER.value,
        sa_column_kwargs={"server_default": MealSlot.DINNER.value},
    )
    #: Deleting a meal clears the days it was planned on, keeping the row.
    meal_id: int | None = Field(
        default=None, foreign_key="meals.id", ondelete="SET NULL", index=True
    )
    #: Servings planned for this day. None means use the recipe unscaled.
    servings: int | None = None


class CheckState(StrEnum):
    """Where a grocery line stands in this week's shop, besides still to get."""

    #: Ticked off: in the basket.
    BASKET = "basket"
    #: Already in the cupboard: not to buy this week.
    HAVE = "have"


class GroceryCheck(_Timestamps, table=True):
    """A grocery line ticked off, or marked as already at home, for one
    week. A line with no row is still to get.

    Keyed by the line's `key` (app/groceries.py) rather than an id: a
    grocery list is derived, not stored, so its lines have nothing else to
    be known by. The key is the ingredient's name and unit, so a tick
    survives a meal being changed or the page being reloaded, on any device.
    """

    __tablename__: str = "grocery_checks"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (CheckConstraint(_in("state", CheckState), name="state_known"),)

    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE", primary_key=True)
    week_start_date: date = Field(primary_key=True)
    item_key: str = Field(primary_key=True)
    state: str


def grocery_key(name: str, unit: str, *, extra: bool) -> str:
    """A grocery line's `GroceryCheck.item_key`: its name and unit, so a
    tick holds while the amount changes, and is the same on every device.
    An extra is told apart from a meal's line of the same name: it is a line
    of its own, and its tick goes with it when it is removed."""
    if extra:
        return f"+{name.casefold()}"
    return f"{name.casefold()}|{unit}"


class GroceryExtra(_Timestamps, table=True):
    """Something on one week's list that no planned meal needs: milk,
    bin bags. One per name per week; adding it again changes its amount."""

    __tablename__: str = "grocery_extras"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        Index(
            "uq_grocery_extras_user_id_week_start_date_lower_name",
            "user_id",
            "week_start_date",
            text("lower(name)"),
            unique=True,
        ),
        CheckConstraint("qty IS NULL OR qty > 0", name="qty_positive"),
    )

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE")
    week_start_date: date
    name: str
    #: None when no amount was given ("milk").
    qty: float | None = None
    unit: str = Field(default="", sa_column_kwargs={"server_default": ""})
    #: The catalogue item it is, for its aisle; matched when it is added.
    catalog_item_id: int | None = Field(
        default=None, foreign_key="catalog_items.id", ondelete="SET NULL", index=True
    )


class GroceryUsual(_Timestamps, table=True):
    """Something bought most weeks, kept so a week's list can have all of
    them added in one go."""

    __tablename__: str = "grocery_usuals"  # pyright: ignore[reportIncompatibleVariableOverride]
    __table_args__ = (
        Index(
            "uq_grocery_usuals_user_id_lower_name",
            "user_id",
            text("lower(name)"),
            unique=True,
        ),
        CheckConstraint("qty IS NULL OR qty > 0", name="qty_positive"),
    )

    id: int | None = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE")
    name: str
    qty: float | None = None
    unit: str = Field(default="", sa_column_kwargs={"server_default": ""})


class GrocerySettings(_Timestamps, table=True):
    """How one person likes their grocery list. No row: the defaults."""

    __tablename__: str = "grocery_settings"  # pyright: ignore[reportIncompatibleVariableOverride]

    user_id: int = Field(foreign_key="users.id", ondelete="CASCADE", primary_key=True)
    #: The aisles in the order their shop is laid out, comma-separated
    #: `Category` values, every one exactly once (checked by the API).
    aisle_order: str


class RateLimit(_Timestamps, table=True):
    """Recent attempts at one throttled thing, such as logins to one account
    from one network. See app/ratelimit.py for the rules.

    `subject` is a keyed hash (HMAC) of what is being limited, never the
    email or IP address itself: comparing is all the throttle needs, and a
    plain hash of an IPv4 address can be reversed by trying all four
    billion. Belongs to no user, so it has no row-level security policy.
    """

    __tablename__: str = "rate_limits"  # pyright: ignore[reportIncompatibleVariableOverride]

    #: Which rule, e.g. "login-account".
    scope: str = Field(primary_key=True)
    subject: str = Field(primary_key=True)
    #: Attempts counted since `window_started_at`.
    hits: int = 0
    window_started_at: datetime = Field(
        sa_type=DateTime(timezone=True),  # pyright: ignore[reportArgumentType]
    )
    #: Refused until then. NULL: not blocked.
    blocked_until: datetime | None = Field(
        default=None,
        sa_type=DateTime(timezone=True),  # pyright: ignore[reportArgumentType]
    )


#: Every table, so callers needing the full list do not have to keep one.
ALL_TABLES: tuple[type[SQLModel], ...] = (
    User,
    Session,
    Meal,
    Ingredient,
    MealIngredient,
    WeeklyPlan,
    RateLimit,
    CatalogItem,
    CatalogAlias,
    GroceryCheck,
    GroceryExtra,
    GroceryUsual,
    GrocerySettings,
)

#: Shared reference data: the web app's role may read these and nothing
#: more (app/readiness.py, tests/test_rls.py).
REFERENCE_TABLES: tuple[type[SQLModel], ...] = (CatalogItem, CatalogAlias)

__all__ = [
    "ALL_TABLES",
    "MAX_MEAL_NAME_LENGTH",
    "NAMING_CONVENTION",
    "REFERENCE_TABLES",
    "CatalogAlias",
    "CatalogItem",
    "Category",
    "CheckState",
    "DayOfWeek",
    "GroceryCheck",
    "GroceryExtra",
    "GrocerySettings",
    "GroceryUsual",
    "Ingredient",
    "Meal",
    "MealIngredient",
    "MealSlot",
    "Measure",
    "RateLimit",
    "Session",
    "User",
    "WeeklyPlan",
    "grocery_key",
    "persisted_id",
]

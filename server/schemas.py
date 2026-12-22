"""Request and response shapes for the HTTP API.

Kept separate from the SQLModel tables so the wire format can evolve
independently of the database, and so responses never leak columns that
happen to exist but are nobody's business.
"""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import MAX_MEAL_NAME_LENGTH, Category, CheckState, DayOfWeek, MealSlot
from app.parsing import Confidence


class RequestSchema(BaseModel):
    """Base for every request body. Unknown fields are a 422 rather than
    silently dropped, so a misspelt field fails loudly instead of being
    replaced by its default."""

    model_config = ConfigDict(extra="forbid")


class ResponseSchema(BaseModel):
    """Base for every response body.

    Documented in serialization mode, where a field with a default is still
    required: the server always sends it. Otherwise the generated TypeScript
    would mark `meal_id` or `ingredients` optional, and every client read
    would need a check for a value that is never missing.
    """

    model_config = ConfigDict(
        json_schema_mode_override="serialization",
        json_schema_serialization_defaults_required=True,
    )


class IngredientAmount(ResponseSchema):
    """One ingredient attached to a meal, with how much of it."""

    ingredient_id: int
    name: str
    qty: float
    unit: str


class MealRead(ResponseSchema):
    """A meal and everything needed to render it."""

    id: int
    name: str
    servings: int
    ingredients: list[IngredientAmount] = Field(default_factory=list)


#: The most lines read or saved at once. A long recipe has 30; this bounds
#: the work one request can ask for.
MAX_INGREDIENT_LINES = 100
#: The longest line read. Matches the longest ingredient name, so whatever
#: a line reads as can be saved.
MAX_LINE_LENGTH = 200


class MealUpdate(RequestSchema):
    name: str = Field(min_length=1, max_length=MAX_MEAL_NAME_LENGTH)
    servings: int = Field(default=1, ge=1)

    @field_validator("name")
    @classmethod
    def _strip(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Meal name cannot be blank.")
        return stripped


class MealCreate(MealUpdate):
    """A new meal, optionally with its ingredients: an imported recipe is
    created whole, in one request and one transaction."""

    ingredients: list[IngredientAdd] = Field(
        default_factory=list, max_length=MAX_INGREDIENT_LINES
    )


class IngredientAdd(RequestSchema):
    name: str = Field(min_length=1, max_length=200)
    # Greater than zero: an ingredient with no amount cannot be shopped for.
    qty: float = Field(gt=0)
    unit: str = Field(default="", max_length=50)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Ingredient name cannot be blank.")
        return stripped

    @field_validator("unit")
    @classmethod
    def _strip_unit(cls, value: str) -> str:
        return value.strip()


class IngredientUpdate(RequestSchema):
    qty: float = Field(gt=0)
    unit: str = Field(default="", max_length=50)


class IngredientList(RequestSchema):
    """A meal's whole ingredient list, replacing the one it has."""

    ingredients: list[IngredientAdd] = Field(max_length=MAX_INGREDIENT_LINES)


class IngredientText(RequestSchema):
    """Ingredient lines as a person typed or pasted them, one per line."""

    text: str = Field(max_length=MAX_INGREDIENT_LINES * (MAX_LINE_LENGTH + 2))

    @field_validator("text")
    @classmethod
    def _bounded(cls, value: str) -> str:
        lines = value.splitlines()
        if sum(1 for line in lines if line.strip()) > MAX_INGREDIENT_LINES:
            raise ValueError(f"Paste up to {MAX_INGREDIENT_LINES} lines at a time.")
        for number, line in enumerate(lines, start=1):
            if len(line.strip()) > MAX_LINE_LENGTH:
                raise ValueError(
                    f"Line {number} is longer than {MAX_LINE_LENGTH} characters."
                )
        return value


class ParsedIngredient(ResponseSchema):
    """One line as read, for a person to check before it is saved."""

    #: The line as given, spacing tidied.
    text: str
    #: None when no amount could be read.
    qty: float | None
    unit: str
    #: The catalogue item's name when matched; otherwise the line's words.
    name: str
    #: How it is prepared or described ("finely diced"). Not saved.
    prep: str
    catalog_item: str | None
    confidence: Confidence
    #: Why the confidence is not high, as sentences to show.
    warnings: list[str]


class ParsedIngredients(ResponseSchema):
    lines: list[ParsedIngredient]


class RecipeLink(RequestSchema):
    """A recipe page to import."""

    url: str = Field(min_length=1, max_length=2000)


class ImportedRecipe(ResponseSchema):
    """A recipe read from a page, for a person to check before it becomes a
    meal. Nothing is saved until they do."""

    #: "" when the page gave none.
    name: str
    #: None when the page did not say.
    servings: int | None
    #: Where the page was found, after any redirects.
    url: str
    lines: list[ParsedIngredient]


class IngredientSuggestion(ResponseSchema):
    """A name the ingredient field offers, and the unit to fill in with it."""

    name: str
    unit: str


class _DayFields(BaseModel):
    """One meal of one day of a week. A null meal_id clears it."""

    #: The enum, so an unknown day is a 422 rather than a stored row that
    #: no client knows how to render.
    day: DayOfWeek
    #: Dinner when left out, as it is by pages loaded before slots existed.
    slot: MealSlot = MealSlot.DINNER
    meal_id: int | None = None
    servings: int | None = Field(default=None, ge=1)


class DayAssignment(_DayFields, ResponseSchema):
    """A meal of a day as the API returns it: every field present."""


class DayAssignmentWrite(_DayFields, RequestSchema):
    """A meal of a day as a client sends it: strict about unknown fields,
    lenient about omitted ones, which default to a cleared dinner."""


class WeekPlanWrite(RequestSchema):
    days: list[DayAssignmentWrite]


class WeekPlanRead(ResponseSchema):
    week_start: date
    days: list[DayAssignment]


class PlanSuggestions(ResponseSchema):
    """Meals suggested for a week's empty days; saved only once the page
    applies them. Days with nothing to suggest are left out."""

    week_start: date
    days: list[DayAssignment]


class GroceryLine(ResponseSchema):
    """One shopping line. qty stays numeric so clients can sort or price it;
    counted things arrive already rounded up to whole ones."""

    #: What a tick is saved against (PUT .../checks); stable while the
    #: amount changes.
    key: str
    name: str
    #: Null only for an extra added with no amount ("milk").
    qty: float | None
    unit: str
    #: The amount as shown: "1.5 kg", "2 cloves"; "" when there is none.
    display: str
    #: The aisle, from the catalogue; null for an item it does not know.
    #: Lines arrive in the person's aisle order, unknown last.
    category: Category | None
    #: In the basket, or already at home; null while still to get.
    state: CheckState | None
    #: Set for something added by hand rather than by a planned meal.
    extra_id: int | None


class GroceryUsualRead(ResponseSchema):
    id: int
    name: str
    qty: float | None
    unit: str
    display: str


class GroceryList(ResponseSchema):
    """A week's shopping, and what the page needs to change it."""

    week_start: date
    lines: list[GroceryLine]
    usuals: list[GroceryUsualRead]
    #: Every aisle once, in the order this person's shop is laid out.
    aisle_order: list[Category]


class GroceryCheckWrite(RequestSchema):
    """Tick a line off (basket), mark it as at home (have), or put it back
    to get (null)."""

    key: str = Field(min_length=1, max_length=MAX_LINE_LENGTH + 20)
    state: CheckState | None


class GroceryItemText(RequestSchema):
    """Something to buy as a person types it: "2 L milk", "bin bags"."""

    text: str = Field(min_length=1, max_length=MAX_LINE_LENGTH)


class AisleOrder(RequestSchema):
    aisle_order: list[Category]

    @field_validator("aisle_order")
    @classmethod
    def _every_aisle_once(cls, value: list[Category]) -> list[Category]:
        if sorted(value) != sorted(Category):
            raise ValueError("List every aisle exactly once.")
        return value


class TemplateIngredientRead(ResponseSchema):
    name: str
    qty: float
    unit: str


class TemplateRead(ResponseSchema):
    name: str
    servings: int
    ingredients: list[TemplateIngredientRead]
    good_for: list[MealSlot]


class MealTimes(ResponseSchema):
    """The meals of the day one of the user's meals suits."""

    meal_id: int
    good_for: list[MealSlot]


class AppState(ResponseSchema):
    """Everything the UI needs for one week, in a single response.

    The point of this endpoint is latency: the Streamlit version issued a
    separate query per section on every interaction, which is unnoticeable
    against a local file and painful across a network. One request, one
    round trip.
    """

    week_start: date
    meals: list[MealRead]
    #: For the ingredient field: the user's own ingredients, then catalogue
    #: items they have not used yet.
    ingredient_suggestions: list[IngredientSuggestion]
    plan: list[DayAssignment]
    templates: list[TemplateRead]
    #: From the built-in meals and from how each has been planned
    #: (app/meal_times.py). A meal nothing is known about is left out.
    meal_times: list[MealTimes]


class Credentials(RequestSchema):
    """An email and password, for signup and login.

    The bounds here only keep request bodies sane. The rules a password must
    meet at signup are checked in app/security.py, which can say exactly
    what is wrong, rather than with a generic validation error.
    """

    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024)


class Account(ResponseSchema):
    """Who is signed in. No id: the client never needs it, and a numeric id
    would tell anyone signing up roughly how many accounts exist."""

    email: str | None
    is_guest: bool
    #: Whether a forgotten password could be recovered. False for guests, and
    #: for accounts from before recovery codes, which should make one.
    has_recovery_code: bool


class SignedUp(Account):
    """The account just signed up to, or recovered, with its new recovery
    code. The code is in this one response and nowhere else, not even the
    database (which keeps a hash): the client must show it to be saved."""

    recovery_code: str


class Recovery(RequestSchema):
    """A forgotten password replaced, proven with the recovery code."""

    email: str = Field(min_length=1, max_length=320)
    recovery_code: str = Field(min_length=1, max_length=64)
    new_password: str = Field(min_length=1, max_length=1024)


class PasswordConfirmation(RequestSchema):
    password: str = Field(min_length=1, max_length=1024)


class RecoveryCode(ResponseSchema):
    """A new recovery code; the one before it no longer works."""

    recovery_code: str


class SessionsEnded(ResponseSchema):
    """How many other browsers were signed out."""

    ended: int


class GuestStart(RequestSchema):
    """Optional: ask for sample meals, planned in the week containing this
    date and around it, so that day has a meal. Send the browser's own date
    today, since the server cannot know its zone."""

    sample_week: date | None = None


class SamplesCleared(ResponseSchema):
    """The sample meals just deleted. Any day they were planned on is empty."""

    meal_ids: list[int]


class AccountDeletion(RequestSchema):
    """Confirmation for deleting an account. An account with a login sends
    its password; a guest, who has none, sends nothing."""

    password: str | None = Field(default=None, max_length=1024)


class ExportedIngredient(ResponseSchema):
    name: str
    qty: float
    unit: str


class ExportedMeal(ResponseSchema):
    name: str
    servings: int
    ingredients: list[ExportedIngredient]


class ExportedDay(ResponseSchema):
    week_start: date
    day: DayOfWeek
    #: Added in place, as `groceries` was: older readers ignore it.
    slot: MealSlot
    meal: str
    #: None when the day uses the recipe's own servings.
    servings: int | None


class ExportedAccount(ResponseSchema):
    email: str | None
    is_guest: bool
    created_at: datetime | None


class ExportedGroceryItem(ResponseSchema):
    name: str
    #: None when no amount was given ("milk").
    qty: float | None
    unit: str


class ExportedExtra(ExportedGroceryItem):
    week_start: date


class ExportedTick(ResponseSchema):
    week_start: date
    #: The line's name and unit as the app keys it ("pasta|g"); a leading
    #: "+" marks one of that week's extras.
    item: str
    state: CheckState


class ExportedGroceries(ResponseSchema):
    usuals: list[ExportedGroceryItem]
    extras: list[ExportedExtra]
    ticks: list[ExportedTick]
    aisle_order: list[Category]


class AccountExport(ResponseSchema):
    """Everything the app holds that is the caller's own, in a form a person
    can read and another program can import: names rather than internal
    ids, which mean nothing outside this database.

    Not included, because they are not content: the password hash, session
    tokens, and throttle records, which are keyed hashes of an email or
    network and expire on their own.
    """

    format: str = "meal-planner-export"
    version: int = 1
    exported_at: datetime
    account: ExportedAccount
    meals: list[ExportedMeal]
    plans: list[ExportedDay]
    #: Added in place, without a new version: older readers ignore it.
    groceries: ExportedGroceries

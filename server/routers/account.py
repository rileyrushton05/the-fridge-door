"""Leaving, and taking your data with you: export and account deletion."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Body, Response, status
from fastapi.responses import JSONResponse

from app.models import CheckState
from app.repositories import UserRepository
from server.deps import AuthDep, CurrentUserDep, ServicesDep, TransactionDep
from server.routers.auth import clear_session_cookie, forget_device
from server.schemas import (
    AccountDeletion,
    AccountExport,
    ExportedAccount,
    ExportedDay,
    ExportedExtra,
    ExportedGroceries,
    ExportedGroceryItem,
    ExportedIngredient,
    ExportedMeal,
    ExportedTick,
    PasswordConfirmation,
    RecoveryCode,
    SessionsEnded,
)

router = APIRouter(prefix="/api/account", tags=["account"])


@router.get("/export", response_model=AccountExport)
def export_account(
    current: CurrentUserDep, services: ServicesDep, session: TransactionDep
) -> JSONResponse:
    """Everything that is yours, as a JSON file to download: the account,
    every meal with its ingredients, every planned meal, and the grocery
    list's usuals, extras, ticks and aisle order."""
    user = UserRepository(session).get(current.id)
    meals = services.meals.list_all_with_ingredients()
    names = {meal.id: meal.name for meal, _ in meals}
    now = datetime.now(UTC)

    export = AccountExport(
        exported_at=now,
        account=ExportedAccount(
            email=current.email,
            is_guest=current.is_guest,
            created_at=user.created_at if user is not None else None,
        ),
        meals=[
            ExportedMeal(
                name=meal.name,
                servings=meal.servings,
                ingredients=[
                    ExportedIngredient(
                        name=ingredient.name, qty=link.qty, unit=link.unit
                    )
                    for link, ingredient in ingredients
                ],
            )
            for meal, ingredients in meals
        ],
        plans=[
            ExportedDay(
                week_start=day.week_start_date,
                day=day.day_of_week,  # pyright: ignore[reportArgumentType]
                slot=day.slot,  # pyright: ignore[reportArgumentType]
                meal=names[day.meal_id],
                servings=day.servings,
            )
            for day in services.plans.list_planned()
            if day.meal_id in names
        ],
        groceries=ExportedGroceries(
            usuals=[
                ExportedGroceryItem(name=u.name, qty=u.qty, unit=u.unit)
                for u in services.groceries.usuals()
            ],
            extras=[
                ExportedExtra(
                    week_start=e.week_start_date, name=e.name, qty=e.qty, unit=e.unit
                )
                for e in services.groceries.every_extra()
            ],
            ticks=[
                ExportedTick(
                    week_start=c.week_start_date,
                    item=c.item_key,
                    state=CheckState(c.state),
                )
                for c in services.groceries.every_check()
            ],
            aisle_order=services.groceries.aisle_order(),
        ),
    )
    filename = f"the-fridge-door-export-{now.date().isoformat()}.json"
    return JSONResponse(
        export.model_dump(mode="json"),
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/recovery-code")
def replace_recovery_code(
    payload: PasswordConfirmation, current: CurrentUserDep, auth: AuthDep
) -> RecoveryCode:
    """A new recovery code, confirmed with the password; the old one stops
    working. For a code that was lost, or never made."""
    return RecoveryCode(
        recovery_code=auth.replace_recovery_code(current, payload.password)
    )


@router.post("/sign-out-others")
def sign_out_others(current: CurrentUserDep, auth: AuthDep) -> SessionsEnded:
    """Sign out every other browser signed in to this account; this one
    stays signed in. For a computer left signed in, or a session someone
    else may have."""
    return SessionsEnded(ended=auth.sign_out_others(current))


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(
    current: CurrentUserDep,
    auth: AuthDep,
    payload: Annotated[AccountDeletion | None, Body()] = None,
) -> Response:
    """Delete the account and everything in it, for good, and sign out.

    An account with a login confirms with its password; a wrong one is a
    401 invalid-credentials, throttled with login. A guest needs nothing.
    """
    auth.delete_account(current, payload.password if payload is not None else None)
    response = Response(status_code=status.HTTP_204_NO_CONTENT)
    clear_session_cookie(response)
    forget_device(response)
    return response

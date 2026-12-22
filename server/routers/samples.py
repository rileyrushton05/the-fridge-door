"""Starting afresh from the sample week a new guest is given."""

from __future__ import annotations

from fastapi import APIRouter

from app.samples import clear_samples
from server.deps import ServicesDep
from server.schemas import SamplesCleared

router = APIRouter(prefix="/api/samples", tags=["samples"])


@router.delete("", response_model=SamplesCleared)
def delete_samples(services: ServicesDep) -> SamplesCleared:
    """Delete the sample meals and take them off the plan, all or nothing.

    Meals the caller added, and samples they have changed, are kept. Safe to
    repeat: with no samples left it deletes nothing.
    """
    return SamplesCleared(meal_ids=clear_samples(services.meals))

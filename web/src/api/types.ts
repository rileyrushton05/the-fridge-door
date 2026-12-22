/**
 * The API's types, under the names the app uses.
 *
 * Every type here is generated: `schema.ts` is produced from the committed
 * OpenAPI document (docs/openapi.json), which is exported from the Pydantic
 * models. After changing a model or route:
 *
 *     python scripts/export_openapi.py      (repo root)
 *     npm run generate:api                  (web/)
 *
 * CI fails if either file is stale, so a renamed field or a changed
 * nullability breaks the build instead of surfacing as `undefined`.
 */

import { type components, dayOfWeekValues, mealSlotValues } from "./schema";

type Schemas = components["schemas"];

/** The seven days, Monday first, exactly as the API's enum declares them. */
export type Day = Schemas["DayOfWeek"];
export const DAYS: readonly Day[] = dayOfWeekValues;

/** Breakfast, lunch and dinner, in the order they are eaten. */
export type MealSlot = Schemas["MealSlot"];
export const MEAL_SLOTS: readonly MealSlot[] = mealSlotValues;
/** Which meals of the day one meal suits, where that is known. */
export type MealTimes = Schemas["MealTimes"];

export type IngredientAmount = Schemas["IngredientAmount"];
/** An ingredient as sent to be saved: a name, an amount and its unit. */
export type IngredientLine = Schemas["IngredientAdd"];
/** A name the ingredient field offers, with the unit to fill in. */
export type IngredientSuggestion = Schemas["IngredientSuggestion"];
/** One pasted line as the server read it, for a person to check. */
export type ParsedIngredient = Schemas["ParsedIngredient"];
/** A recipe read from a web page, to be checked before it becomes a meal. */
export type ImportedRecipe = Schemas["ImportedRecipe"];
export type Meal = Schemas["MealRead"];
export type DayAssignment = Schemas["DayAssignment"];
export type DayAssignmentWrite = Schemas["DayAssignmentWrite"];
export type GroceryLine = Schemas["GroceryLine"];
/** A supermarket aisle; grocery lines arrive in the person's aisle order. */
export type Category = Schemas["Category"];
/** In the basket, or already at home. */
export type CheckState = Schemas["CheckState"];
export type GroceryUsual = Schemas["GroceryUsualRead"];
/** A week's list with what the page needs to change it. */
export type GroceryList = Schemas["GroceryList"];
export type TemplateIngredient = Schemas["TemplateIngredientRead"];
export type MealTemplate = Schemas["TemplateRead"];
/** Everything needed to render one week, fetched in a single request. */
export type AppState = Schemas["AppState"];
export type WeekPlan = Schemas["WeekPlanRead"];
/** Meals suggested for a week's empty days, not yet saved. */
export type PlanSuggestions = Schemas["PlanSuggestions"];
/** Who is signed in: a guest (no email) or an account. */
export type Account = Schemas["Account"];
/** An account just signed up to or recovered, with its new recovery code:
 *  in this response only, to be shown once. */
export type SignedUp = Schemas["SignedUp"];
export type RecoveryCode = Schemas["RecoveryCode"];
/** How many other browsers were signed out. */
export type SessionsEnded = Schemas["SessionsEnded"];
/** The sample meals just deleted. */
export type SamplesCleared = Schemas["SamplesCleared"];
/** A download of everything that is the caller's own. */
export type AccountExport = Schemas["AccountExport"];
/** The body of every error response (RFC 9457). */
export type Problem = Schemas["Problem"];

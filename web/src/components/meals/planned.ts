import { DAYS, type DayAssignment } from "@/api/types";

/** The days a meal is planned on, as "Mon", "Sat", in week order; once each,
 *  even for a day that has it for both lunch and dinner. */
export function plannedDays(plan: readonly DayAssignment[], mealId: number): string[] {
  const days = new Set(plan.filter((p) => p.meal_id === mealId).map((p) => p.day));
  return DAYS.filter((day) => days.has(day)).map((day) => day.slice(0, 3));
}

import { MFL_SEASON } from "../../../shared/utilities";
import { db } from "../../db";
import {
  mflvAwardCategories,
  mflvAwardEvents,
  mflvAwardResults,
  mflvAwardSuppressions,
} from "../../db/schema";

export async function seedEvent(
  name: string,
  kind: "nominations" | "winners",
  announcedOn: string
): Promise<number> {
  const [row] = await db
    .insert(mflvAwardEvents)
    .values({ season: MFL_SEASON, name, kind, announcedOn })
    .returning({ id: mflvAwardEvents.id });
  if (!row) throw new Error("Seed failed: mflvAwardEvents insert returned no row");
  return row.id;
}

export async function seedCategory(
  eventId: number,
  label: string,
  points: number,
  wikiCategories: string[] = []
) {
  await db.insert(mflvAwardCategories).values({ eventId, label, points, wikiCategories });
}

export async function seedResult(
  eventId: number,
  r: {
    category: string;
    nominee: string;
    filmTitle: string | null;
    filmLink?: string | null;
    isWin?: boolean;
    source?: "wikipedia" | "manual";
  }
) {
  await db.insert(mflvAwardResults).values({
    eventId,
    category: r.category,
    nomineeText: r.nominee,
    filmTitle: r.filmTitle,
    filmLink: r.filmLink ?? null,
    isWin: r.isWin ?? false,
    source: r.source ?? "wikipedia",
  });
}

export async function seedSuppression(eventId: number, category: string, nomineeText: string) {
  await db
    .insert(mflvAwardSuppressions)
    .values({ eventId, category, nomineeText, reason: "test", createdBy: "test" });
}

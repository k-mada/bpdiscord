import { db } from "../../db";
import {
  mflvBomReleases,
  mflvBoxOffice,
  mflvBoxOfficeOverrides,
  mflvBoxOfficeWeekends,
} from "../../db/schema";

export async function seedRelease(releaseId: string, title: string, releaseStart: string) {
  await db.insert(mflvBomReleases).values({ releaseId, title, releaseStart });
}

export async function seedDaily(releaseId: string, date: string, grossToDate: number) {
  await db.insert(mflvBoxOffice).values({ releaseId, date, grossToDate, isEstimate: false });
}

export async function seedWeekendTop(weekendEnd: string, releaseId: string) {
  await db
    .insert(mflvBoxOfficeWeekends)
    .values({ weekendEnd, releaseId, weekendGross: 1, isEstimate: false });
}

export async function seedOverride(filmSlug: string, onDate: string, grossToDate: number) {
  await db
    .insert(mflvBoxOfficeOverrides)
    .values({ filmSlug, onDate, grossToDate, reason: "test", createdBy: "test" });
}

import { Request, Response } from "express";
import { normalizeLbusername } from "../lib/lbusername";
import {
  dbGetUserRatings,
  dbGetUserProfile,
  dbGetAllUsernames,
  dbGetFilmsByUser,
  dbGetUserWatchedCount,
  dbGetDiaryYearLogs,
} from "./dataController";
import { projectDiaryPace } from "../lib/diaryPace";

export async function getFilmRatings(
  req: Request,
  res: Response
): Promise<void> {
  const { filmSlug } = req.params;

  if (!filmSlug) {
    res.status(400).json({ error: "Film slug is required" });
    return;
  }

  console.log(`Retrieving ratings from database for user: ${filmSlug}`);

  try {
    const dbResult = await dbGetUserRatings(filmSlug);
    if (dbResult.success && dbResult.data && dbResult.data.length > 0) {
      const ratings = dbResult.data.map((item) => ({
        rating: item.rating,
        count: item.count,
      }));

      res.json({
        message: "User ratings retrieved from database",
        data: {
          filmSlug,
          ratings,
          timestamp: new Date().toISOString(),
          source: "database",
          success: true,
        },
      });
      return;
    }
  } catch (error) {
    console.error("Error in getFilmRatings:", error);
    res.status(500).json({
      error: `Failed to get film ratings: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getUserRatings(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeLbusername(req.params.username);

  if (!username) {
    res.status(400).json({ error: "Username is required" });
    return;
  }

  console.log(`Retrieving ratings from database for user: ${username}`);

  try {
    const dbResult = await dbGetUserRatings(username);

    if (dbResult.success && dbResult.data && dbResult.data.length > 0) {
      const ratings = dbResult.data.map((item: any) => ({
        rating: item.rating,
        count: item.count,
      }));

      res.json({
        message: "User ratings retrieved from database",
        data: {
          username,
          ratings,
          timestamp: new Date().toISOString(),
          source: "database",
          success: true,
        },
      });
      return;
    }

    res.status(404).json({
      error: `No ratings found in database for user: ${username}`,
      message:
        "Trigger a refresh from /fetcher (or admin refresh-rankings) to populate.",
    });
  } catch (error) {
    console.error("Error in getUserRatings:", error);
    res.status(500).json({
      error: `Failed to get user ratings: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getUserProfile(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeLbusername(req.params.username);

  if (!username) {
    res.status(400).json({ error: "Username is required" });
    return;
  }

  console.log(`Retrieving profile from database for user: ${username}`);

  try {
    const profileResult = await dbGetUserProfile(username);

    if (profileResult.success && profileResult.data) {
      res.json({
        message: "User profile retrieved from database",
        data: {
          username: profileResult.data.username,
          displayName: profileResult.data.displayName,
          followers: profileResult.data.followers,
          following: profileResult.data.following,
          numberOfLists: profileResult.data.numberOfLists,
          source: "database",
          success: true,
        },
      });
      return;
    }

    res.status(404).json({
      error: `No profile found in database for user: ${username}`,
      message:
        "Trigger a refresh from /fetcher (or admin refresh-rankings) to populate.",
    });
  } catch (error) {
    console.error("Error in getUserProfile:", error);
    res.status(500).json({
      error: `Failed to get user profile: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getUserComplete(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeLbusername(req.params.username);

  if (!username) {
    res.status(400).json({ error: "Username is required" });
    return;
  }

  console.log(`Retrieving complete user data from database for: ${username}`);

  try {
    const [profileResult, ratingsResult, watchedResult] = await Promise.all([
      dbGetUserProfile(username),
      dbGetUserRatings(username),
      dbGetUserWatchedCount(username),
    ]);

    const hasProfile = profileResult.success && profileResult.data;
    const hasRatings =
      ratingsResult.success &&
      ratingsResult.data &&
      ratingsResult.data.length > 0;

    if (hasProfile && hasRatings) {
      const ratings = ratingsResult.data!.map((item: any) => ({
        rating: item.rating,
        count: item.count,
      }));

      const totalRatings = ratings.reduce(
        (sum: number, rating: any) => sum + rating.count,
        0
      );

      // Watched ⊇ rated, so clamp — a stale distribution must never render
      // "watched < rated".
      const totalWatched = watchedResult.success
        ? Math.max(watchedResult.data ?? 0, totalRatings)
        : totalRatings;

      res.json({
        message: "Complete user data retrieved from database",
        data: {
          username: profileResult.data!.username,
          displayName: profileResult.data!.displayName,
          followers: profileResult.data!.followers,
          following: profileResult.data!.following,
          numberOfLists: profileResult.data!.numberOfLists,
          totalRatings,
          totalWatched,
          ratings,
          source: "database",
          success: true,
        },
      });
      return;
    }

    const missingData = [];
    if (!hasProfile) missingData.push("profile");
    if (!hasRatings) missingData.push("ratings");

    res.status(404).json({
      error: `Incomplete user data in database for user: ${username}`,
      missing: missingData,
      message:
        "Trigger a refresh from /fetcher (or admin refresh-rankings) to populate.",
    });
  } catch (error) {
    console.error("Error in getUserComplete:", error);
    res.status(500).json({
      error: `Failed to get complete user data: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getAllUsers(req: Request, res: Response): Promise<void> {
  console.log("Retrieving all users from database");

  try {
    const result = await dbGetAllUsernames();

    if (result.success && result.data) {
      res.json({
        message: "Users retrieved successfully",
        data: result.data,
      });
    } else {
      res.status(500).json({
        error: result.error || "Failed to retrieve users",
      });
    }
  } catch (error) {
    console.error("Error in getAllUsers:", error);
    res.status(500).json({
      error: `Failed to get users: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getFilmsByUser(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeLbusername(req.params.username);

  if (!username) {
    res.status(400).json({ error: "Username is required" });
    return;
  }
  try {
    const result = await dbGetFilmsByUser(username);
    if (result.success && result.data) {
      res.json({
        message: "Films retrieved successfully",
        data: result.data,
      });
      return;
    }
    res.status(500).json({
      error: result.error || "Failed to get films",
    });
  } catch (error) {
    console.error("Error in getFilmsByUser:", error);
    res.status(500).json({
      error: `Failed to get films: ${
        error instanceof Error ? error.message : "Unknown error"
      }`,
    });
  }
}

export async function getUserDiaryPace(
  req: Request,
  res: Response
): Promise<void> {
  const username = normalizeLbusername(req.params.username);
  if (!username) {
    res.status(400).json({ success: false, error: "Username is required" });
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const result = await dbGetDiaryYearLogs(username, today);
  if (!result.success) {
    res.status(500).json({ success: false, error: "Failed to load diary pace" });
    return;
  }

  const pace = result.data
    ? projectDiaryPace({ year: Number(today.slice(0, 4)), ...result.data })
    : null;
  res.json({ success: true, data: pace });
}

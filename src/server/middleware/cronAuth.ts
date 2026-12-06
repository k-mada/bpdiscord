import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const digest = (value: string) => createHash("sha256").update(value).digest();

export function verifyCronSecret(req: Request, res: Response, next: NextFunction): void {
  const secret = process.env.CRON_SECRET;
  const header = req.headers.authorization;
  if (!secret || !header || !timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

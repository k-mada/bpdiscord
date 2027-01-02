import { createHash, timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const digest = (value: string) => createHash("sha256").update(value).digest();

function verifyBearerSecret(envVar: "CRON_SECRET" | "WORKER_SHARED_SECRET") {
  return (req: Request, res: Response, next: NextFunction): void => {
    const secret = process.env[envVar];
    const header = req.headers.authorization;
    if (!secret || !header || !timingSafeEqual(digest(header), digest(`Bearer ${secret}`))) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  };
}

export function verifyCronSecret(req: Request, res: Response, next: NextFunction): void {
  verifyBearerSecret("CRON_SECRET")(req, res, next);
}

export function verifyWorkerSecret(req: Request, res: Response, next: NextFunction): void {
  verifyBearerSecret("WORKER_SHARED_SECRET")(req, res, next);
}

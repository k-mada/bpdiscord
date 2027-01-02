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

const cronSecret = verifyBearerSecret("CRON_SECRET");
const workerSecret = verifyBearerSecret("WORKER_SHARED_SECRET");

// Declared functions, not the closures: route wiring tests match middleware by name.
export function verifyCronSecret(req: Request, res: Response, next: NextFunction): void {
  cronSecret(req, res, next);
}

export function verifyWorkerSecret(req: Request, res: Response, next: NextFunction): void {
  workerSecret(req, res, next);
}

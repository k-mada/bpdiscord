import { Router } from "express";
import { verifyWorkerSecret } from "../middleware/cronAuth";
import { enrichFilmsBatch } from "../controllers/internalEnrichController";

const router = Router();

router.post("/enrich-films", verifyWorkerSecret, enrichFilmsBatch);

export default router;

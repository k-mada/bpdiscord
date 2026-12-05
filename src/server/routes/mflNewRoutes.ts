import { Router } from "express";
import rateLimit from "express-rate-limit";
import { handleValidationErrors } from "../middleware/errorHandler";
import { getStandings } from "../controllers/mflNewController";

const router = Router();

const mflNewLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 200,
  skip: () => process.env.NODE_ENV !== "production",
  message: { error: "Too many MFL requests, please try again later." },
});

router.get(
  "/standings",
  [mflNewLimiter, handleValidationErrors],
  getStandings,
);

export default router;

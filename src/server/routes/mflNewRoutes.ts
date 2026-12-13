import { Router } from "express";
import rateLimit from "express-rate-limit";
import { authenticateToken, authorizeAdmin } from "../middleware/auth";
import { verifyCronSecret } from "../middleware/cronAuth";
import { handleValidationErrors } from "../middleware/errorHandler";
import {
  validateFilmSlugParam,
  validateIntParam,
  validateUUIDParam,
} from "../middleware/validation";
import { getStandings } from "../controllers/mflNewController";
import { getFilm } from "../controllers/mflNewFilmsController";
import {
  getMember,
  getUnmappedTitles,
  getBoxOfficeFlags,
} from "../controllers/mflNewMembersController";
import {
  cancelMflvJob,
  getMflvJob,
  listLatestMflvJobs,
  scheduleBoxOffice,
  scheduleVultureSnapshot,
  triggerMflvJob,
} from "../controllers/mflNewJobsController";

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

router.get(
  "/members/:playerId",
  [mflNewLimiter, ...validateIntParam("playerId"), handleValidationErrors],
  getMember,
);

router.get(
  "/films/:filmSlug",
  [mflNewLimiter, ...validateFilmSlugParam, handleValidationErrors],
  getFilm,
);

router.post(
  "/internal/schedule/vulture-snapshot",
  verifyCronSecret,
  scheduleVultureSnapshot,
);

router.post("/internal/schedule/box-office", verifyCronSecret, scheduleBoxOffice);

router.get("/admin/jobs", authenticateToken, authorizeAdmin, listLatestMflvJobs);

router.get(
  "/admin/unmapped-titles",
  authenticateToken,
  authorizeAdmin,
  getUnmappedTitles,
);

router.get(
  "/admin/box-office-flags",
  authenticateToken,
  authorizeAdmin,
  getBoxOfficeFlags,
);

router.get(
  "/admin/jobs/:id",
  authenticateToken,
  authorizeAdmin,
  ...validateUUIDParam,
  handleValidationErrors,
  getMflvJob,
);

router.post(
  "/admin/jobs/:id/cancel",
  authenticateToken,
  authorizeAdmin,
  ...validateUUIDParam,
  handleValidationErrors,
  cancelMflvJob,
);

router.post(
  "/admin/jobs/:kind",
  authenticateToken,
  authorizeAdmin,
  triggerMflvJob,
);

export default router;

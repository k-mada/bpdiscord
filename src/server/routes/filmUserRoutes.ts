import { Router } from "express";
import {
  getUserRatings,
  getUserProfile,
  getUserComplete,
  getAllUsers,
  getFilmsByUser,
  getUserDiaryPace,
} from "../controllers/filmUserController";

const router = Router();

router.get("/:username/ratings", getUserRatings);
router.get("/:username/profile", getUserProfile);
router.get("/:username/complete", getUserComplete);
router.get("/", getAllUsers);
router.get("/:username/films", getFilmsByUser);
router.get("/:username/diary-pace", getUserDiaryPace);

export default router;

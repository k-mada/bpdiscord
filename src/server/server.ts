// .env loading must happen before any module that reads process.env at
// import time (e.g. config/database, db/index). Side-effect import.
import "./loadEnv";

import express, { Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import authRoutes from "./routes/authRoutes";
import userAdminRoutes from "./routes/userAdminRoutes";
import mflRoutes from "./routes/mflRoutes";
import mflNewRoutes from "./routes/mflNewRoutes";
import comparisonRoutes from "./routes/comparisonRoutes";
import filmUserRoutes from "./routes/filmUserRoutes";
import filmRoutes from "./routes/filmRoutes";
import statsRoutes from "./routes/statsRoutes";
import eventRoutes from "./routes/eventRoutes";
import graphRoutes from "./routes/graphRoutes";
import adminRoutes from "./routes/adminRoutes";
import scrapeUserRoutes from "./routes/scrapeUserRoutes";
import embedRoutes from "./routes/embedRoutes";
import ogRoutes from "./routes/ogRoutes";
import internalRoutes from "./routes/internalRoutes";
import { globalErrorHandler } from "./middleware/errorHandler";
import { ApiResponse } from "../shared/types";

const app = express();
const PORT: number = parseInt(process.env.PORT || "3001", 10);

// Security middleware
app.use(helmet());
// CORS configuration with dynamic origin handling
const corsOptions = {
  origin: (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
  ) => {
    // Allow requests with no origin (like mobile apps or Postman)
    if (!origin) {
      return callback(null, true);
    }

    if (process.env.NODE_ENV === "production") {
      const allowedOrigins = [];

      if (process.env.FRONTEND_URL) {
        allowedOrigins.push(process.env.FRONTEND_URL);
      }

      if (process.env.VERCEL_URL) {
        allowedOrigins.push(`https://${process.env.VERCEL_URL}`);
      }

      // Regex patterns for Vercel domains
      const allowedPatterns = [
        /^https:\/\/.*\.vercel\.app$/,
        /^https:\/\/bpdiscord.*\.vercel\.app$/,
        /^https:\/\/.*-k-madas-projects\.vercel\.app$/,
        // Add your custom domain when you get one:
        // /^https:\/\/yourdomain\.com$/,
      ];

      const exactMatch = allowedOrigins.includes(origin);
      const patternMatch = allowedPatterns.some((pattern) =>
        pattern.test(origin),
      );
      const isAllowed = exactMatch || patternMatch;

      // Debug logging for CORS issues
      if (!isAllowed) {
        console.warn(`CORS blocked origin: ${origin}`);
        console.warn(`Allowed origins:`, allowedOrigins);
        console.warn(`VERCEL_URL:`, process.env.VERCEL_URL);
      }

      return callback(null, isAllowed);
    } else {
      // Development: allow localhost
      const allowedOrigins = [
        "http://localhost:3000", // Original CRA port
        "http://localhost:3001", // Server port
        "http://localhost:5173", // Vite dev server port
        "http://localhost:5174", // Vite dev server fallback port
        "http://127.0.0.1:3000",
        "http://127.0.0.1:3001",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
      ];
      return callback(null, allowedOrigins.includes(origin));
    }
  },
  credentials: true,
};

app.set("trust proxy", 1); //

app.use(cors(corsOptions));

// Rate limiting
const limiter = rateLimit({
  windowMs: 10 * 60 * 1000, //  minutes
  max: 500, // Limit each IP to 500 requests per windowMs
  message: { error: "Too many requests, please try again later." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Own limiter, ahead of the shared one: the local worker shares an IP with the admin's 2s job poll.
const internalLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 1000, standardHeaders: true, legacyHeaders: false });
app.use("/api/internal", internalLimiter, express.json(), internalRoutes);
app.use("/api/", limiter);
app.use(express.json({ limit: "10mb" }));

// Health check endpoint
app.get("/api/health", (req: Request, res: Response): void => {
  const response: ApiResponse = {
    message: "Server is running!",
    data: {
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || "development",
    },
  };
  res.json(response);
});

// Routes
app.use("/api/auth", authRoutes);
app.use("/api/admin/users", userAdminRoutes);
app.use("/api/comparison", comparisonRoutes);
app.use("/api/film-users", filmUserRoutes);
app.use("/api/films", filmRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/mfl", mflRoutes);
app.use("/api/mfl-new", mflNewRoutes);
app.use("/api/events", eventRoutes);
app.use("/api/actor-graph", graphRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/scrape-user", scrapeUserRoutes);
app.use("/api/og", ogRoutes);
// Page paths: only link-preview bots get here, routed by user agent in vercel.json.
app.use(embedRoutes);

// Error handling middleware
app.use(globalErrorHandler);

// 404 handler
app.use((req: Request, res: Response): void => {
  const response: ApiResponse = { error: "Route not found" };
  res.status(404).json(response);
});

const server = app.listen(PORT, (): void => {
  console.log(
    `🚀 Secure TypeScript server running on http://localhost:${PORT}`,
  );
  console.log(`📊 Health check: http://localhost:${PORT}/api/health`);
  console.log(`🌍 Environment: ${process.env.NODE_ENV || "development"}`);
});

// Without this the port stays bound on Ctrl+C and the next `yarn dev` hits
// EADDRINUSE. The .unref()'d timer force-exits if close stalls on a hung conn.
const shutdown = (signal: string): void => {
  console.log(`\n${signal} received — closing HTTP server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

export default app;

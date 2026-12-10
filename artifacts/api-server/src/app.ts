import express, { type ErrorRequestHandler, type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getErrorCode, isDatabaseConnectionErrorCode } from "./lib/error-code";

const app: Express = express();
const configuredOrigins = (process.env.FRONTEND_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const allowedOrigins = new Set([
  "https://de-bites.netlify.app",
  "https://de-bite.onrender.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  ...configuredOrigins,
]);

app.use(cors({
  credentials: true,
  origin(origin, callback) {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
}));

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(express.json({ limit: "7mb" }));
app.use(express.urlencoded({ extended: true, limit: "7mb" }));

app.use("/api", router);

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const errorCode = getErrorCode(error);
  const databaseUnavailable = isDatabaseConnectionErrorCode(errorCode);
  logger.error(
    { errorCode, error },
    databaseUnavailable
      ? "Database request failed"
      : "Unhandled API request error",
  );
  res.status(databaseUnavailable ? 503 : 500).json({
    error: databaseUnavailable
      ? "Database temporarily unavailable"
      : "Internal server error",
  });
};

app.use(errorHandler);

export default app;

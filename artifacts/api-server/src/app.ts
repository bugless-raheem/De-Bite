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

const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (req.path === "/api/admin/menu/images/upload") {
    const parserErrorType =
      typeof error === "object" &&
      error !== null &&
      "type" in error &&
      typeof error.type === "string"
        ? error.type
        : undefined;
    if (parserErrorType === "entity.too.large" || parserErrorType === "entity.parse.failed") {
      const tooLarge = parserErrorType === "entity.too.large";
      const status = tooLarge ? 413 : 400;
      logger.warn({
        stage: "request_body",
        status,
        message: tooLarge ? "Image request body exceeds the allowed limit" : "Malformed JSON image request",
      }, "Menu image request rejected");
      res.status(status).json({
        error: tooLarge ? "Image request is too large" : "Invalid image request body",
      });
      return;
    }

    logger.error({
      stage: "request",
      status: 500,
      message: "Menu image request failed before upload validation",
    }, "Menu image request failed");
    res.status(500).json({ error: "Image upload request failed" });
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

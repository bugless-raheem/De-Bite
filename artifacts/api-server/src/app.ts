import express, { type ErrorRequestHandler, type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { getErrorCode, isDatabaseConnectionErrorCode } from "./lib/error-code";

const app: Express = express();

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
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const errorCode = getErrorCode(error);
  const databaseUnavailable = isDatabaseConnectionErrorCode(errorCode);
  logger.error(
    { errorCode },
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

import app from "./app";
import { logger } from "./lib/logger";
import { warmMenuCache } from "./routes/menu";
import { pool } from "@workspace/db";
import { getErrorCode, isDatabaseConnectionErrorCode } from "./lib/error-code";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

pool.on("error", (error) => {
  logger.error(
    { errorCode: getErrorCode(error) },
    "Unexpected PostgreSQL pool error",
  );
});

async function startServer() {
  if (process.env.NODE_ENV === "production") {
    if (!process.env.SESSION_SECRET?.trim()) {
      logger.error("SESSION_SECRET is required in production");
      process.exitCode = 1;
      return;
    }
    if (!process.env.ADMIN_PASSWORD?.trim()) {
      logger.error("ADMIN_PASSWORD is required in production");
      process.exitCode = 1;
      return;
    }
  }
  try {
    await pool.query("SELECT 1");
  } catch (error) {
    const errorCode = getErrorCode(error);
    logger.error(
      { errorCode },
      isDatabaseConnectionErrorCode(errorCode)
        ? "PostgreSQL connection failed. Check DATABASE_URL and database availability."
        : "PostgreSQL startup check failed.",
    );
    await pool.end();
    process.exitCode = 1;
    return;
  }

  app.listen(port, (err) => {
    if (err) {
      logger.error({ err }, "Error listening on port");
      process.exit(1);
    }

    logger.info({ port }, "Server listening");
    void warmMenuCache().catch((error: unknown) => {
      logger.error(
        { errorCode: getErrorCode(error) },
        "Menu cache warmup failed",
      );
    });
  });
}

void startServer();

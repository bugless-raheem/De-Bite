export function getDatabaseUrl(value = process.env.DATABASE_URL): string {
  if (!value) {
    throw new Error(
      "DATABASE_URL must be set before connecting to PostgreSQL.",
    );
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    const schemeEnd = value.indexOf("://");
    const authority = schemeEnd >= 0 ? value.slice(schemeEnd + 3) : "";
    const credentialSeparator = authority.lastIndexOf("@");
    if (
      credentialSeparator >= 0 &&
      authority.slice(credentialSeparator + 1).startsWith("://")
    ) {
      throw new Error(
        "DATABASE_URL is missing the PostgreSQL host after '@'. Use the complete connection URI from your database provider.",
      );
    }

    throw new Error(
      "DATABASE_URL must be a valid PostgreSQL URI. Percent-encode reserved characters in the username and password.",
    );
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error(
      "DATABASE_URL must use the postgres:// or postgresql:// scheme.",
    );
  }

  if (!url.hostname) {
    throw new Error("DATABASE_URL must include a PostgreSQL hostname.");
  }

  return value;
}

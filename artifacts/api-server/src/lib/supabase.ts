type SupabaseServiceRequestOptions = RequestInit & {
  prefer?: string;
};

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
  }

  return { url, serviceRoleKey };
}

export async function supabaseServiceRequest<T>(
  path: string,
  options: SupabaseServiceRequestOptions = {},
): Promise<T> {
  const { url, serviceRoleKey } = getSupabaseConfig();
  const { prefer, headers: requestHeaders, ...requestInit } = options;
  const response = await fetch(`${url}/rest/v1/${path}`, {
    ...requestInit,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      Accept: "application/json",
      ...(requestInit.body ? { "Content-Type": "application/json" } : {}),
      ...(prefer ? { Prefer: prefer } : {}),
      ...requestHeaders,
    },
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${error.slice(0, 240)}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
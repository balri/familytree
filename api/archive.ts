import process from "node:process";
import { get } from "@vercel/blob";
import { AuthClient } from "@supabase/auth-js";

const archivePath = "family-archive.ged";

function unauthorized(): Response {
  return new Response("Unauthorized", {
    status: 401,
    headers: {
      "Cache-Control": "no-store",
      "WWW-Authenticate": "Bearer",
    },
  });
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method !== "GET") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { Allow: "GET" },
      });
    }

    const supabaseUrl = process.env.VITE_SUPABASE_URL;
    const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      return new Response("Authentication is not configured", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const token = request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return unauthorized();

    const auth = new AuthClient({
      url: `${supabaseUrl}/auth/v1`,
      headers: { apikey: supabaseAnonKey },
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    });
    const { data, error } = await auth.getUser(token);
    if (error) {
      if ([400, 401, 403, 404].includes(error.status ?? 0)) return unauthorized();
      return new Response("Unable to validate sign-in", {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (!data.user) return unauthorized();

    const blob = await get(archivePath, { access: "private" });
    if (!blob) {
      return new Response("Family archive not found", { status: 404 });
    }

    return new Response(blob.stream, {
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "text/plain; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
      },
    });
  },
};

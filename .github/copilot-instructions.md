# Copilot instructions

## Project structure

- This is a React, TypeScript, and Vite GEDCOM viewer. Keep UI changes in `src/` and the archive endpoint in `api/archive.ts`.
- `src/gedcom.ts` owns GEDCOM parsing and display labels. Preserve GEDCOM record IDs and references when changing its behavior.
- `api/archive.ts` serves the private Vercel Blob archive at the neutral pathname `family-archive.ged`.

## Privacy and authentication

- Treat GEDCOM contents and family details as private. Never add GEDCOM data, identifying archive filenames, credentials, or environment values to tracked files.
- The `.gitignore` excludes `*.ged` and `.env*`. Keep the archive in private Vercel Blob storage; do not include it in the static build.
- Every archive request, including local development, must validate a Supabase bearer token before reading Blob storage. Do not add an authentication bypass.
- Use only the Supabase public URL and anon/publishable key in the browser. Never expose a service-role key or the Blob access token.
- The API uses `@supabase/auth-js` directly because the project runs on Node 20, which may not provide the native WebSocket required by the full Supabase client.

## Validation

- Run `npm test -- --run` for tests and `npm run build` for type-checking and the production build.
- Run `npm run lint` for ESLint checks.
- Use `vercel dev --listen 127.0.0.1:3000` to exercise API routes locally; `npm run dev` alone does not run them.
- Update the README when changing setup, deployment, archive storage, or authentication behavior.

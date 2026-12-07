# Kinship family archive

A React viewer where invited family members can sign in and explore a private GEDCOM archive stored in Vercel Blob. The GEDCOM is ignored by Git and is not included in the static site build.

## Run locally

```sh
npm install
vercel dev --listen 127.0.0.1:3000
```

Local `vercel dev` uses the same Supabase sign-in requirement as deployed environments. Configure the Vercel Development environment variables and invite a user before testing. The dev server binds to localhost; do not expose it to an untrusted network. For local API access, use `vercel dev` rather than `npm run dev` alone. Pull the Vercel Development environment with `vercel env pull` after configuring the variables described below.

Create a production build with `npm run build`. The GEDCOM is not copied into `dist`.

## Pre-commit checks

Husky runs lint-staged to format staged TypeScript, React, CSS, HTML, JSON, and Markdown files, then runs ESLint, the production build, and the test suite. `npm install` installs the hook.

## Deploy to Vercel

The included `vercel.json` configures Vercel to run `npm install`, `npm run build`, and serve `dist`. Vercel automatically detects the Vite project.

**Configure invite-only sign-in and private storage:**

1. Link this folder to the Vercel project with `vercel link`.
2. Create a Supabase project and configure email/password sign-in. Disable public sign-ups. Set the Supabase Site URL to the production site and allow the local Vercel dev URL (usually `http://localhost:3000/**`) and production URL as redirects.
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the Vercel Development, Preview, and Production environments. These are Supabase's public project URL and anon key; do not use a service-role key.
4. Create and connect a **private** [Vercel Blob store](https://vercel.com/docs/vercel-blob/private-storage): `vercel blob create-store family-archive --access private --yes`.
5. Upload the local GEDCOM file directly to that store with a neutral pathname: `vercel blob put "PATH_TO_LOCAL_GEDCOM" --access private --pathname family-archive.ged`. Replace `PATH_TO_LOCAL_GEDCOM` with the local file path; the pathname stored in Blob is `family-archive.ged`. If the archive is already stored under another pathname, upload it at this new pathname, verify the app can open it, then remove the old Blob object.
6. Connect the Blob store to the Vercel project’s Development, Preview, and Production environments. Run `vercel env pull` for local development.
7. Deploy, then invite users from **Authentication → Users**. They can open the invitation link to sign in and use **Change password** to set their password. They can request a password reset from the sign-in screen later. The archive function verifies each Supabase access token before it reads the private Blob; requests without a valid sign-in receive HTTP 401.

The app does not store passwords or password hashes; Supabase Auth manages credentials and sessions. The page shell is public, but it contains no family records; `/api/archive` validates each session before serving the GEDCOM. The `.gitignore` excludes `*.ged` and `.env*`. The Blob upload sends the GEDCOM to Vercel, but it does not add the file to Git or the site’s static build. This workspace has not been deployed or used to upload the file.

## About the file format

The supplied archive declares GEDCOM 5.5. GEDCOM 7.0 is a newer published version, but migration can lose unsupported extensions or legacy details. Keep the original file as an untouched backup. If you choose to migrate it, use a genealogy application that supports both versions and compare the resulting records before replacing the original. This viewer reads the original file directly and does not convert or modify it.

# 4S Client Management

Arabic, responsive customer-management app for 4S. The browser app uses Supabase
Auth and PostgreSQL; customer records are not stored in browser local storage.
No sample customer records are included.

## Features

- Email/password sign-in, sign-out, and password-reset links.
- Customer records with status, behavior notes, visits, cancellations, hotel,
  coordinates, and notes.
- Search, status/behavior filters, sorting, summary cards, WhatsApp and Maps links.
- Local risk checks against the center's own records. A match is a review signal,
  not proof of identity or behavior.
- JSON backup restore and filtered CSV export.
- Row-level security: only explicitly approved, active app users can access CRM
  records. The public sign-up setting alone does not grant data access.

## Supabase setup

1. Create a Supabase project and open its SQL Editor.
2. Run [`supabase/schema.sql`](supabase/schema.sql).
   If you already created `public.clients` before the behavior field was added,
   run [`supabase/migrations/20261225_add_clients_behavior.sql`](supabase/migrations/20261225_add_clients_behavior.sql)
   instead to update that existing table without removing its records.
3. In **Authentication → Providers**, enable email/password sign-in. Disable
   public sign-ups; create or invite staff accounts from the Supabase dashboard.
4. Approve each account by running this in the SQL Editor, replacing the email:

   ```sql
   insert into public.app_users (user_id, email, role, is_active)
   select id, email, 'admin', true
   from auth.users
   where lower(email) = lower('owner@example.com')
   on conflict (user_id) do update
     set email = excluded.email, role = excluded.role, is_active = true;
   ```

   Repeat with role `'staff'` for other staff. Only manage this table through the
   Supabase dashboard/SQL Editor; app users cannot grant themselves access.
5. Copy `.env.example` to `.env.local` and set the Supabase project URL and
   **publishable/anon key**. Never put a Supabase `service_role` or secret key in
   a `VITE_` variable or in this repository.
6. Configure the Supabase Auth site URL and redirect URLs for local development
   and your production domain.

## Run locally

```sh
npm install
npm run dev
```

For a production build:

```sh
npm run build
npm run preview
```

## Deploy from GitHub

The repository includes a GitHub Actions workflow that builds and publishes the
app to GitHub Pages after every push to `main`.

1. Open **Settings → Pages** in the GitHub repository and select **GitHub
   Actions** as the source.
2. Open **Settings → Secrets and variables → Actions → Variables** and add:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. Push to `main` or run **Actions → Build and deploy → Run workflow**.
4. Use the published GitHub Pages URL in the Supabase Auth redirect allowlist.

Import this private repository into Vercel (or another static Vite host), set
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in its project environment, and
deploy. Apply the same production URL in Supabase Auth's redirect allowlist.
These browser environment values are public by design; row-level security is
what protects the database.

## Privacy

Customer phone numbers, locations, and notes are sensitive. Keep this repository
private, restrict Supabase project access, use individual staff accounts, and
export backups only to approved storage. Do not enter sensitive personal details
that are unnecessary to provide the service.

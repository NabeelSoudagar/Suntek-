# Daymark

Daymark is a task and time tracker built with React, Vite, Node.js, Express, and Supabase. It provides email/password authentication, private task management, a live timer, session history, and daily productivity summaries.

**Live demo** — Deployment requires a Supabase project and a Render service. Follow the deployment steps below.

## Local setup

1. Install Node.js 22.12 or newer and npm.
2. Create a Supabase project and run [the migration](supabase/migrations/001_tracker.sql) in its SQL Editor.
3. Copy `.env.example` to `.env`. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` from the project's Connect dialog. A legacy `anon` key also works.
4. In Supabase Auth URL Configuration, set the site URL to `http://localhost:5173` for local development. Add that exact address to the allowed redirect URLs when using the same Supabase project for production.
5. Install dependencies and start the app.

   ```sh
   npm ci
   npm run dev
   ```

6. Open [http://localhost:5173](http://localhost:5173), create an account, and confirm your email if prompted. Vite proxies the API to port 3000 by default.

Run `npm run build` followed by `npm start` to serve the production build locally. Open port 3000 and add that origin to the allowed redirect URLs if testing email confirmation there.

For email confirmation on a hosted Supabase project, the built-in sender only delivers to project team members. Use a team email for local smoke testing or configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) to test signup with other addresses.

## How it works

- Add a task by typing it in your own words. Edit its title, description, and status from the task list.
- Start tracking from any task. Starting a pending task moves it to In progress. Each account can run one timer at a time, and the timer survives a page reload. Stop it to close the session.
- The daily summary uses the browser's local day and counts the portion of each session that falls within that day. Task totals include all sessions, including elapsed time on a running session.
- Deleting a task removes its sessions. Finished sessions can also be removed individually.
- Supabase Auth handles email verification and sessions. Express validates the access token on protected API requests. PostgreSQL row-level security and a task ownership foreign key enforce account isolation at the database layer. PostgreSQL sets start and stop timestamps and prevents overlapping active timers through a unique index.

## REST API

All application endpoints below require a Supabase access token in the `Authorization: Bearer <token>` header. JSON request bodies use `Content-Type: application/json`.

| Method | Endpoint | Request fields |
| --- | --- | --- |
| GET | `/api/tasks` | |
| GET | `/api/tasks/:id` | |
| POST | `/api/tasks` | `title`, optional `description` and `status` |
| PATCH | `/api/tasks/:id` | Any of `title`, `description`, `status` |
| DELETE | `/api/tasks/:id` | |
| POST | `/api/tasks/:id/start` | |
| POST | `/api/tasks/:id/stop` | `logId` from the active session |
| GET | `/api/logs` | Optional query parameter `taskId` |
| GET | `/api/logs/:id` | |
| POST | `/api/logs` | `task_id`, `started_at`, `ended_at` |
| PATCH | `/api/logs/:id` | `started_at`, `ended_at` for a finished session |
| DELETE | `/api/logs/:id` | |

Statuses are `pending`, `in_progress`, and `completed`. Manual timestamps are ISO 8601 with an explicit offset. The API returns 400 for validation failures, 401 for missing or invalid authentication, 404 for missing or inaccessible records, and 409 when a timer is already running.

## Deploy to Render

1. Apply the migration to the production Supabase project.
2. In Render, create a Blueprint from this GitHub repository. [Render Blueprint documentation](https://render.com/docs/infrastructure-as-code).
3. Set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` when prompted. The Blueprint builds the React assets and starts the Node.js service. `/api/health` provides the health check.
4. Set the Supabase Auth site URL and allowed redirect URL to the deployed HTTPS origin. [Supabase redirect URL documentation](https://supabase.com/docs/guides/auth/redirect-urls).
5. Configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) so reviewers can receive signup confirmation emails.
6. Verify sign-up, sign-in, sign-out, and a complete timer session at the deployed URL. Add that URL to the Live demo section above. Use a second account to verify that the first account's task and log IDs return 404.

## Structure

| Path | Contents |
| --- | --- |
| `src/` | React authentication, dashboard, timer, and daily summaries |
| `server/` | Express application, auth middleware, and REST routes |
| `supabase/migrations/` | PostgreSQL schema, constraints, and authorization policies |
| `render.yaml` | Deployment configuration |


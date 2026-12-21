# Notes App

Cohort 10 MERN (Node.js and React) assignment for Muhammad Zain Abbas.

Notes App is a private notebook built with React, Node.js, and MySQL. Sign up, log in, create or edit a formatted note, and delete it from your dashboard. Open Profile to view or edit your name and email or log out. Changing your email requires your current password and invalidates links sent to the old email. Use **Forgot password?** on the login screen to request a reset link by email.

[Open Notes App](https://zainabbas-notes-app.up.railway.app/) · [Review the assignment submission](https://github.com/ZainAbbas-dev/cohort-10-mern-17827-muhammad/pull/1)

## Stack

- React and Vite with a responsive white and light-blue dashboard
- Tiptap for headings, bold, italic, strikethrough, lists, and quotes
- Node.js, Express, MySQL, and the mysql2 driver
- Pino structured logs, centralized API error handling, Mocha/Chai, and Jest
- GitHub Actions and SonarQube

## Run locally

Use Node.js 24 LTS and MySQL 8.4. Docker Compose can start a local MySQL database with the development values in `.env.example`.

```sh
npm ci
docker compose up -d --wait mysql
```

Copy `.env.example` to `.env`. Use `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in Bash. If you have MySQL already, create a database and grant a dedicated user access to it, then set `DATABASE_URL`. Tables are created at startup.

```sh
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) for development. Vite proxies API calls to port 3000. To run the built frontend and the API from one server, run `npm run build` followed by `npm start`, then open [http://localhost:3000](http://localhost:3000).

| Setting | Purpose |
| --- | --- |
| `DATABASE_URL` | MySQL connection URL including the database. Percent-encode special characters in credentials. |
| `PORT` | Express listening port. Defaults to 3000. |
| `NODE_ENV` | Use `production` behind HTTPS to apply Secure cookies and HSTS. |
| `TRUST_PROXY_HOPS` | Number of trusted reverse proxy hops. Defaults to 0 for a direct local connection. |
| `LOG_LEVEL` | Pino level. Defaults to `info`. |
| `TEST_DATABASE_URL` | Connection URL for a dedicated MySQL test database. |
| `APP_ORIGIN` | Public origin used in password reset links. Defaults to the Railway public domain when available. |
| `BREVO_API_KEY` | Server-side Brevo API key for sending password reset emails. |
| `BREVO_SENDER_EMAIL` | Email address verified as a sender in Brevo. |
| `RESEND_API_KEY` | Server-side Resend sending key for password reset emails. |
| `RESET_EMAIL_FROM` | Address on a domain verified with Resend, such as `Notes App <notes@example.com>`. |

## API and storage

JSON mutation requests include the `X-Notes-Client: web` header. Authentication uses an HttpOnly, SameSite cookie. MySQL stores password hashes and session token hashes. Sessions expire after seven days and are revoked on logout. Note reads, updates, and deletes use both the authenticated user ID and note ID. Rich-text HTML is sanitized by the API before storage.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check the application and its database connection |
| POST | `/api/auth/signup` | Register and start a session using `name`, `email`, and `password` |
| POST | `/api/auth/login` | Start a session using `email` and `password` |
| POST | `/api/auth/forgot-password` | Request a reset link by email. The response is the same for registered and unregistered addresses. |
| POST | `/api/auth/reset-password` | Set a new password using a valid reset token and sign out existing sessions. |
| GET | `/api/auth/me` | Return the signed-in profile |
| PATCH | `/api/auth/me` | Update the signed-in user's name and email. Supply `currentPassword` when changing email. |
| POST | `/api/auth/logout` | End the current session |
| GET | `/api/notes` | List the current user's notes |
| POST | `/api/notes` | Create a note using `title` and HTML `content` |
| GET | `/api/notes/:id` | Read an owned note |
| PUT | `/api/notes/:id` | Replace an owned note's title and content |
| DELETE | `/api/notes/:id` | Delete an owned note |

The schema in `server/schema.sql` defines `users`, `sessions`, `notes`, and `password_resets`. Reset tokens are stored as hashes, expire after 30 minutes, and can be used once. Pino writes JSON logs to standard output. Request logs include request ID, method, path, status, and response time. Activity logs include signup, login, logout, password resets, and note changes. Error logs record exception categories and request context. Passwords, cookies, reset tokens, and note bodies stay out of the logs.

## Tests and code quality

```sh
npm test
npm run test:mysql
npm run build
```

- Mocha and Chai cover authentication and note services, Express controllers, exception handling, logging, and the MySQL data access layer.
- Jest exercises the React signup and login flows, note create and edit, rich-text formatting, cancel, delete, and connection errors.
- The MySQL integration suite requires `TEST_DATABASE_URL` and checks persisted CRUD, account isolation, and session expiry and revocation against actual MySQL. Use a dedicated database. The tests remove the accounts they create.
- GitHub Actions runs the unit suites, the MySQL integration suite, the build, and a production container smoke test. Use a feature branch and open a pull request to `main`.

### SonarQube

Create a SonarQube project with key `notes-app`. In **Quality Profiles**, use **Sonar way** or **Sonar way comprehensive**, depending on your server version, for JavaScript/TypeScript and CSS. The JavaScript profile includes rules for cognitive complexity and unsafe code patterns. To customize rules, extend Sonar way and assign the derived profile to this project. Scanner settings set the source and test paths, import both LCOV reports, and wait for the quality gate.

After generating coverage with `npm test` and `npm run test:mysql`, set `SONAR_HOST_URL` and `SONAR_TOKEN` in your environment and run `npx --yes @sonar/scan@5.1.0`. For a SonarQube server reachable from GitHub Actions, set repository variable `SONAR_HOST_URL` and secret `SONAR_TOKEN` to enable scans on `main`.

## Deployment

Railway production builds the [`deployment/production` branch](https://github.com/ZainAbbas-dev/cohort-10-mern-17827-muhammad/tree/deployment/production) in this cohort repository. The assignment review uses `feature/notes-app` in PR #1. The separate deployment branch keeps the live app available if the review branch is deleted after the evaluator merges it.

The Dockerfile builds React and serves it from Express alongside the API. Deploy the repository to Railway with a managed MySQL service in the same project. Set `DATABASE_URL` to the MySQL service's private URL, such as `${{MySQL.MYSQL_URL}}` if that service is named `MySQL`. Append `?allowPublicKeyRetrieval=true` to that private MySQL URL so the driver can complete MySQL authentication on the private network. Set `TRUST_PROXY_HOPS=1` for Railway's HTTP ingress and use the HTTPS public domain for the web service. Railway reads `railway.toml` and checks `/api/health` before routing traffic.

The production smoke test verified the [health endpoint](https://zainabbas-notes-app.up.railway.app/api/health), test account registration, formatted-note persistence, and password reset through a real inbox. It also confirmed that the new password worked and that the old password, old session, and used reset link were rejected.

### Password reset email

The live service sends password reset emails through Brevo. For a separate deployment, set `BREVO_API_KEY` as a sealed Railway variable and set `BREVO_SENDER_EMAIL` to the address verified in your Brevo account. [Brevo sender verification](https://help.brevo.com/hc/en-us/articles/208836149-Create-a-new-sender-From-name-and-From-email)

To use Resend, set `RESEND_API_KEY` and `RESET_EMAIL_FROM` with a [verified sending domain](https://resend.com/docs/dashboard/domains/introduction). When both providers are configured, the app uses Brevo. For a custom public domain or local development, set `APP_ORIGIN` to the exact origin that should appear in reset links.

To verify delivery, register a test account with an inbox you control. Request the reset link from the login screen, open the received link, set a new password, and log in with it.

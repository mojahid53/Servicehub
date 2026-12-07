# ServiceHub Go backend

ServiceHub's server, written in Go. It serves the `/api/...` routes the React frontend calls, plus the built frontend itself. All data lives in `data.json` and `uploads/` in the project root.

It replaced the original Express/TypeScript `server.ts`, keeping the same routes, JSON and password format, so all existing accounts and data still work.

## Requirements

- Go 1.26 or newer
- The installed `node_modules/` folder (React, Tailwind and the other frontend packages)
- Node.js is optional

## Run it with Go only (no Node.js)

Run this from the project root (PowerShell). It builds the frontend, starts the server and opens the browser:

```powershell
go -C backend-go run ./cmd/build-frontend -root ..; if ($?) { go -C backend-go run . -root .. -open }
```

Or run the two steps separately:

```sh
go -C backend-go run ./cmd/build-frontend -root ..   # builds the React app into dist/
go -C backend-go run . -root .. -open                 # starts http://localhost:3000 and opens it
```

The build is only needed after changing anything in `src/` or `index.html`. If port 3000 is busy, the server moves to the next free port and prints the link to open.

`cmd/build-frontend` replaces `vite build`. It bundles the TypeScript/React code with esbuild's Go library (the same bundler Vite uses), and it compiles Tailwind CSS by running Tailwind's own compiler inside goja, a JavaScript engine written in Go.

## Run it with npm (if Node.js is installed)

Run these from the project root.

**Everything in one command** (Go build + server, opens the browser):

```sh
npm run dev
```

**Production-style**, with Vite building the frontend:

```sh
npm run build        # once, and after any frontend change
npm start            # http://localhost:3000
```

**Development** (frontend hot reload), in two terminals:

```sh
npm run go:vite      # Vite dev server on :5173
npm run go:dev       # Go on :3000, proxies the frontend to Vite
```

Open http://localhost:3000 in both cases.

**Without npm:**

```sh
go -C backend-go run . -root ..
```

**As a single executable:**

```sh
go -C backend-go build -o ../servicehub-server.exe .
./servicehub-server.exe
```

## Settings

These are read from the environment or from `.env` in the project root.

| Variable | Meaning |
|---|---|
| `PORT` | Port to listen on (default `3000`) |
| `ADMIN_PASSWORD` | Fixed password for the `admin` account. If unset, the in-app admin PIN setup is used (default `admin123`). |
| `COMPANY_PAYMENT_NUMBER` | Default bKash/Nagad number shown to customers |
| `VITE_DEV_URL` | Same as the `-vite` flag |

## Files

| File | Contents |
|---|---|
| `main.go` | Startup, `.env`, route table, frontend serving |
| `store.go` | `data.json` load/save, seed data, password hashing, lookups |
| `models.go` | Data types (match `src/types.ts`) |
| `httpx.go` | JSON/multipart bodies, cookies, sessions, CSRF, role guards |
| `jsutil.go` | Helpers that copy JavaScript behaviour (`String()`, `Number()`, `.trim()`, `.length`) so validation matches the frontend's expectations |
| `handlers_auth.go` | Bootstrap, login, registration, profile, upload serving |
| `handlers_panels.go` | Customer and worker panels |
| `handlers_admin.go` | Admin panel, public reviews |
| `handlers_sync.go` | Cloud sync, data reset, Go-project zip |
| `gobundle/` | Embedded files for the "Go Project" page |
| `cmd/build-frontend/` | Node-free frontend build (esbuild + Tailwind via goja) |

## Tests

```sh
npm run go:test      # or: go -C backend-go test ./...
```

The tests drive the HTTP API end to end. They cover registration, a full job lifecycle, uploads, permissions and admin tools. They also check that your current `data.json` loads and re-saves without losing anything.

## Editing the Go Project page files

The files shown on the "Go Project" page, and zipped by its download button, live in `gobundle/files.json`. Edit that file directly, then restart the server (or rebuild the `.exe`), because the file is embedded into the program at build time.

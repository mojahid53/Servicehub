<div align="center">
  <img src="public/brand/servicehub-logo.png" alt="ServiceHub" width="320" />

  <h3>Managed home technicians in Sylhet</h3>

  <p>
    Customers describe a problem, the ServiceHub office sets one fixed price,<br />
    and an NID-verified technician is sent to do the job.
  </p>
</div>

---

## About

ServiceHub is a home-repair service for the Sylhet Division of Bangladesh, covering electrical work, AC, plumbing, masonry, tiling and appliance repair. Unlike an open marketplace, the company manages every job. The admin desk reviews each request, sets the final price, chooses a verified technician and confirms payment.

The site works in **English and Bangla**.

## How a job works

1. **Request:** the customer picks a service and area, describes the problem, adds a photo if they want, and chooses a visit time.
2. **Price:** the admin sets one final price, and the customer accepts it or cancels.
3. **Dispatch:** the admin assigns an available technician with the right skill, and a dispatch SMS is prepared for them.
4. **Work:** the technician starts the job, and the technician and the customer both confirm when it's done.
5. **Payment:** the customer pays by cash, bKash or Nagad, and the admin confirms the payment.
6. **Review:** the customer rates the service, and reviews appear on the homepage.

## Features

**Customers**
- Sign up with a Bangladeshi mobile number
- Book a technician with an optional photo of the problem
- Choose a visit date and time (only from now onwards)
- Accept or cancel the quoted price, and follow each job's status
- Pay by cash, bKash or Nagad, and leave a review

**Technicians**
- Sign up with NID card photo, skills, experience and work history
- Start working once the admin approves the account
- Switch between Available and Busy
- See assigned jobs, mark them started and completed, and track earnings

**Admin**
- Dashboard with live figures for users, jobs, payments and revenue
- Approve or reject technicians after checking their NID
- Price, reject, assign and reassign service requests
- Confirm payments or mark jobs paid
- Block or remove users, and manage the list of services and Sylhet areas
- Set the company bKash/Nagad number shown to customers
- Back up and restore data with Firebase cloud sync, and reset data when needed
- Activity log of every admin action and dispatch SMS

> SMS messages are recorded in the admin panel but not actually sent yet. Connecting a gateway such as BulkSMSBD or SSL Wireless only needs `SendSMS` in `backend-go/store.go` to be changed.

## Tech stack

| Part | Technology |
|---|---|
| Frontend | React 19, TypeScript, Tailwind CSS 4 |
| Server | Go (standard library `net/http`) |
| Data | `data.json` file and `uploads/` folder |
| Cloud backup | Firebase Firestore (optional, from the admin panel) |
| Frontend build | esbuild and Tailwind, run from Go (Node.js only for the one-time `npm install`) |

## Getting started

**You need:** [Go 1.26+](https://go.dev/dl/) and, for the first setup only, [Node.js](https://nodejs.org/).

**1. Get the code and install the frontend packages (once):**

```powershell
git clone https://github.com/mojahid53/Servicehub.git
cd Servicehub
npm install --legacy-peer-deps
```

`node_modules/` is not stored in the repository, so this step is needed once after cloning. The `--legacy-peer-deps` flag is required: without it npm stops on an esbuild version conflict. After this, Node.js is no longer needed to build or run the site.

**2. Build and start** from the project folder in PowerShell:

```powershell
go -C backend-go run ./cmd/build-frontend -root ..; if ($?) { go -C backend-go run . -root .. -open }
```

This builds the website, starts the server and opens **http://localhost:3000** in your browser. Press `Ctrl + C` in the terminal to stop it.

You only need to rebuild the website (the first part of the command) after changing files in `src/` or `index.html`. To just start the server:

```powershell
go -C backend-go run . -root .. -open
```

If port 3000 is already in use, the server picks the next free port and prints the link to open.

<details>
<summary>Other ways to run it</summary>

**As a single program:** build it once, then double-click `servicehub-server.exe` or run:

```powershell
go -C backend-go build -o ..\servicehub-server.exe .
.\servicehub-server.exe -open
```

**With Node.js installed:** `npm run dev` does the same as the command above. For live reloading while editing the frontend, run `npm run go:vite` and `npm run go:dev` in two terminals.

</details>

## Signing in

| Role | Phone | Password |
|---|---|---|
| Admin | `admin` | Set on first start through the admin PIN setup, or with `ADMIN_PASSWORD` (see below) |
| Sample customer | `01711000001` | `customer123` |
| Sample technician | `01811000001` | `worker123` |

The sample accounts come with the starter data. Remove them before going live.

## Configuration

Settings can be placed in a `.env` file in the project folder:

| Setting | What it does |
|---|---|
| `PORT` | Port for the website (default `3000`) |
| `ADMIN_PASSWORD` | Fixed password for the admin account. If not set, the admin chooses a PIN on first sign-in. |
| `COMPANY_PAYMENT_NUMBER` | Default bKash/Nagad number, until the admin sets one in the panel |

Contact details on the homepage (emails and office address) are in `src/siteContact.ts`. The phone number shown there is the bKash/Nagad number from the admin settings.

## Project structure

```
├── src/                  React frontend (pages, components, translations)
├── public/               Logo, icons and images
├── backend-go/           Go server, frontend build tool and tests
├── data.json             All app data (users, jobs, payments, reviews)
├── uploads/              Uploaded NID, profile and problem photos
└── dist/                 Built website (created by the build command)
```

The `main.go`, `store.go`, `handlers_*.go`, `templates/` and `static/` files in the project root are an earlier, separate Go version of ServiceHub that uses server-rendered pages on port 8080. It runs with `go run .` or `START_SERVICEHUB.bat`; see `README_WINDOWS.txt`. The current app is the one in `backend-go/`.

Back up `data.json` and `uploads/` regularly: together they hold all of the app's data.

## Testing

```powershell
go -C backend-go test ./...
```

The tests go through the whole flow over HTTP: registration, booking, pricing, dispatch, completion, payment and reviews, plus permission checks and admin tools.

For more detail on the server, see [backend-go/README.md](backend-go/README.md).

## Contact

**ServiceHub**, Zindabazar, Kotwali, Sylhet

- mojahidul3474@gmail.com
- musfiqurrahmanmoin@gmail.com

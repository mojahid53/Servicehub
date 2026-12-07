============================================================
ServiceHub - Go Standard-Library Edition (Windows Guide)
============================================================

FASTEST WAY (1-CLICK LAUNCHER):
1. Install Go (1.21 or newer) from https://go.dev/dl/
2. Right-click servicehub-go.zip -> Extract All... so you have
   a normal folder named "servicehub".
3. Open the "servicehub" folder and double-click:
     START_SERVICEHUB.bat
4. Your browser will automatically open http://localhost:8080

------------------------------------------------------------
MANUAL TERMINAL WAY (PowerShell or Command Prompt):
------------------------------------------------------------
1. Open PowerShell or Command Prompt inside the "servicehub" folder:
     cd path\to\servicehub

2. Run the server (IMPORTANT: use the dot "." - NOT "go run main.go"):
     go run .

   Why "go run ."?
   Because ServiceHub is split across main.go, store.go, i18n.go,
   handlers_auth.go, handlers_customer.go, handlers_worker.go, and
   handlers_admin.go. Running "go run main.go" alone misses the
   other files.

3. Optional configuration (PowerShell):
     $env:ADMIN_PASSWORD="yourStrongPassword"
     $env:COMPANY_PAYMENT_NUMBER="01700-112233"
     $env:PORT="8080"
     go run .

4. Open your browser to:
     http://localhost:8080

Default Seed Accounts (created automatically in data.json):
- Admin:    Phone: admin        | Password: admin123 (or ADMIN_PASSWORD)
- Customer: Phone: 01711000001  | Password: customer123
- Worker:   Phone: 01811000001  | Password: worker123 (Approved)
- Worker:   Phone: 01811000003  | Password: worker123 (Pending NID Approval)

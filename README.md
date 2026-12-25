# Wage Ledger

Double-click **Start-Wage-Ledger.cmd** on Windows, or run `node server.cjs` with Node.js 24 or newer and open http://127.0.0.1:8765. If the browser opens before the server starts, refresh once.

| Role | Demo password |
| --- | --- |
| Worker | worker-demo |
| Contractor | contractor-demo |

1. Open a regular browser window and sign in as the worker.
2. Open a private window and sign in as the contractor. Use Refresh records to see changes made in the other window.
3. Set the rate as contractor, then add a workday as worker. Confirm or dispute it from the contractor view. Download a CSV from either view.

The app serves one shared demo ledger on this PC and stores it in data/ledger.sqlite. Demo credentials are built in and accepted only by the loopback server. Use sample data. Restarting the server preserves the ledger and requires signing in again.


# Uniforms Inventory: Roadmap

Target: live by 22 Dec 2026, cutover of the stock data on 30 Nov 2026.

## Phase 1: v1.0 local app (delivered 23 Nov 2026), done

Local sign-in, stock by size, deliveries with a stock check, returns, purchases, adjustments, stock count, employee history, reports with Excel export, daily backups.

## v2.0: v1.0 and Antigravity merged (delivered 26 Nov 2026), done

Customer, site, contract and OP manager masters, formula rates, requests with partial fulfilment, POs with partial GRNs, printable DC and PO, budgets and billing, dashboard v2, stock register, optional Antigravity history import.

## v3.0: workflows, roles, mail and cloud (built 26 Nov 2026), in review

- Four roles enforced by the server; Microsoft sign-in in the cloud, local sign-in on one PC
- OP manager approval, global default and per-customer override, Approvals inbox
- Mail engine: 6 mail types, Outbox with draft first or auto-send, Email log, Graph sending from a shared mailbox
- Server-side PO and DC PDFs from Settings
- Reorder page, one shared quantity formula, draft POs per vendor, 5-step PO progress, daily 08:00 IST check and digest
- Inventory budget card with reasons; ROL and approvals cards
- Excel templates and import with preview and undo; go-live reset
- Azure Static Web Apps Free plan (USD 0) with managed Functions, SharePoint storage with ETag protection, GitHub auto-deploy

Waiting for: IT setup (see `docs/IT_Note_Azure_SharePoint.md`), your PO and DC templates (to match the PDF layout), and the 30 Nov stock, masters and users data (to load with Data import).

## Next: go-live (by 22 Dec 2026)

1. IT completes the setup note and hands back the values in its last table.
2. Go-live reset on 30 Nov 2026, then import customers and sites, vendors, users and opening stock as on 30 Nov.
3. Match the PO and DC PDFs to your templates.
4. All mail types are on Auto-send from go-live (any type can be set back to "Draft first" in Settings).

## Later (optional)

- Attach request mails, invoices and courier slips to documents (stored in SharePoint)
- Entitlement limits per employee (for example 2 sets a year), with warnings
- QR labels on stock bins for faster counting
- Monthly consumption and budget report mailed to management

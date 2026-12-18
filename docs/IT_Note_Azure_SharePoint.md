# Uniforms Inventory v4.1: IT setup note (Azure Static Web Apps Free plan, SharePoint, Exchange Online)

Version 3.0.1, 27 Nov 2026. For the IT team. Hosting is the **Azure Static Web Apps Free plan** in the company's existing Azure subscription: the monthly cost is **USD 0**. Every step is numbered and the commands can be copied as they are after you replace the values in angle brackets, for example `<tenant-id>`.

## 1. Purpose

Uniforms Inventory tracks uniform stock by item and size, requests from sites, OP manager approval, delivery challans (DC), purchase orders (PO), goods receipts (GRN), returns and budgets. Version 3.0.1 is ready to run in the company Microsoft 365 tenant and the existing Azure subscription:

1. Staff sign in with their Microsoft work account through the built-in Entra ID sign-in of Static Web Apps. Only people listed in the app's Users and roles page get in; everyone else sees an Access denied page. The two first admins, admin.che@upsfm.com and yoganandan.p@upsfm.com, are already in that list.
2. All data is one JSON file in a SharePoint document library. Daily copies and PDF copies of POs and DCs are kept in the same library.
3. Mails (approval requests, store requests, dispatch notices with the DC PDF, POs to vendors with the PO PDF, approval results, the daily reorder digest) are sent through Microsoft Graph from one shared mailbox.
4. Every change pushed to the `main` branch on GitHub is tested and deployed automatically. After this setup IT is not needed for updates.

The app also keeps working on one Windows computer without any of this (local mode, `Start Uniforms.bat`), as a fallback.

## 2. Architecture

```
 Staff browser (phone or PC)
        |  HTTPS
        v
 Azure Static Web Apps (FREE plan, existing company subscription, USD 0)
   - web app (static files)
   - preconfigured Microsoft Entra ID sign-in (/.auth/login/aad), no app registration needed for sign-in
   - route rules: every page and /api/* need a signed-in user
   - managed API: Azure Functions, Node 20 (same code as the local server)
   - the API lets in only e-mails that are active users in Users and roles (Access denied otherwise)
        |  Microsoft Graph, app-only (client secret of the "Uniforms Inventory" app registration,
        |  kept in the Static Web App environment variables)
        |     Sites.Selected  -> write on ONE SharePoint site only
        |     Mail.Send       -> limited to ONE shared mailbox by an Exchange application access policy
        v
 SharePoint site "Uniforms Inventory", library "Uniforms Data"
   Data/uniforms-db.json     the database (written with If-Match, never overwritten blindly)
   Backups/                  daily copies, pre-upgrade copies, conflict copies
   Documents/                PDF copies of POs and DCs
 Exchange Online shared mailbox  uniforms.stores@<domain>

 GitHub (private repository)
   - "Deploy to Azure Static Web Apps": on push to main: install, typecheck, build, tests, deploy
   - "Daily reorder check (08:00 IST)": calls POST /api/jobs/daily with a secret key
```

How the data stays safe with several users at once: each API request reads the current file version (ETag), applies the change and writes the whole file with `If-Match`. If another request wrote first, SharePoint answers 412; the app reloads the newer file and runs the request again (up to 4 times). Mails are sent only after the data is saved, so a retried request never mails twice.

## 3. Prerequisites and who does what

| Who | Needs | Does |
|---|---|---|
| Azure admin | Contributor on the existing company subscription | Resource group, Static Web App (Free plan), app settings |
| Entra admin (Global admin or Privileged role admin) | Can grant admin consent | App registration for Graph only, secret, API permissions, consent |
| SharePoint admin | SharePoint admin role | Site, library, folders, grant the app write on this one site |
| Exchange admin | Exchange admin role | Shared mailbox, mail-enabled security group, application access policy |
| App owner (Business Excellence) | GitHub account | Private repository, repository secrets, more users in the app |

Tools on the admin PC: Azure CLI (`az`), PowerShell 7 with the modules `Microsoft.Graph` (or `PnP.PowerShell`) and `ExchangeOnlineManagement`, and git.

```powershell
winget install Microsoft.AzureCLI
Install-Module Microsoft.Graph -Scope CurrentUser
Install-Module ExchangeOnlineManagement -Scope CurrentUser
```

## 4. Names used in this note

| Thing | Suggested name |
|---|---|
| Resource group | rg-uniforms-prod |
| Static Web App | swa-uniforms-prod |
| Region | East Asia (Static Web Apps is not offered in Central India; the data stays in SharePoint in your tenant) |
| App registration | Uniforms Inventory |
| SharePoint site | https://<tenant>.sharepoint.com/sites/UniformsInventory |
| Document library | Uniforms Data |
| Shared mailbox | uniforms.stores@<domain> |
| Mail-enabled security group | uniforms-mail-senders@<domain> |
| GitHub repository | <org>/uniforms-inventory (private) |

## 5. Monthly cost: USD 0

| Item | Cost |
|---|---|
| Azure Static Web Apps, **Free plan**, in the company's existing subscription; managed Functions included | USD 0 |
| Bandwidth | 100 GB per month included in the Free plan; this app uses far less (a few GB) |
| SharePoint storage, shared mailbox | included in Microsoft 365 (a shared mailbox up to 50 GB needs no licence) |
| Entra app registration | free |
| GitHub private repository and Actions | free plan includes 2,000 Actions minutes per month; one deploy takes about 5 minutes, the daily job under 1 minute |
| Application Insights | not used; logs come from the GitHub run logs, `/api/health` and the in-app Email log |
| **Total** | **USD 0 per month** |

## 5a. Why the Free plan is enough, and its limits

| Free plan limit | How this app fits |
|---|---|
| Managed Functions only (no "bring your own" Function app) | The API is built as managed Functions in `api/` (Node 20, HTTP only). |
| No managed identity for the managed Functions | The app uses the client secret of the "Uniforms Inventory" app registration for Graph (SharePoint and mail). It is kept only in the Static Web App environment variables (step 10), never in the code. |
| No timer triggers in managed Functions | The daily 08:00 IST reorder check and backup run from GitHub Actions (cron) calling `POST /api/jobs/daily` with a secret key. |
| 100 GB bandwidth per month | The web app is a few MB of static files; daily use by stores and sites is a few GB a month at most. |
| 250 MB app size (static files + API) | dist + api together are well under this; the deploy workflow stops if they reach 240 MB. |
| Custom identity providers (own Entra app registration, tenant lock) need the Standard plan | Not used. The preconfigured Entra ID provider is used; see "Sign-in on the Free plan" below. |
| No SLA, 2 custom domains, 3 staging environments | Acceptable for this internal app. One custom domain is enough. |
| Managed API requests time out after 45 seconds | Every API call is short (a few seconds at most, including PDF and SharePoint writes). |

**Sign-in on the Free plan.** The preconfigured Microsoft Entra ID provider accepts any Microsoft account (work accounts of any company and personal accounts) at the sign-in page. The app itself keeps outsiders out: on every API call the server reads the signed-in e-mail from `x-ms-client-principal`; if it is not an active user in Users and roles the answer is 403 and the page shows "Access denied". No data is shown before that check. If the company later wants the Microsoft sign-in page itself limited to the company tenant (and "Assignment required" for a staff group), that needs the **Standard plan** (about USD 9 a month) and a custom identity provider in `staticwebapp.config.json`; it can be switched later without changing the data.

Check the current plan limits on the Azure Static Web Apps "Quotas" and "Plans" pages before creating the app.

## 6. Create the Azure resources

1. Sign in and choose the subscription.

```powershell
az login
az account set --subscription "<subscription-name-or-id>"
```

2. Create the resource group.

```powershell
az group create --name rg-uniforms-prod --location centralindia
```

3. Create the Static Web App on the **Free** plan, without a source repository (the repository has its own workflow file).

```powershell
az staticwebapp create --name swa-uniforms-prod --resource-group rg-uniforms-prod --location eastasia --sku Free
```

4. Note the default host name. It is the app address until a custom domain is added.

```powershell
az staticwebapp show --name swa-uniforms-prod --resource-group rg-uniforms-prod --query defaultHostname -o tsv
```

5. Note the deployment token. It becomes the GitHub secret `AZURE_STATIC_WEB_APPS_API_TOKEN` in step 11.

```powershell
az staticwebapp secrets list --name swa-uniforms-prod --resource-group rg-uniforms-prod --query properties.apiKey -o tsv
```

6. Optional: custom domain, for example uniforms.<domain>. Add a CNAME record to the default host name, then:

```powershell
az staticwebapp hostname set --name swa-uniforms-prod --resource-group rg-uniforms-prod --hostname uniforms.<domain>
```

Static Web Apps has no "always on" setting and no managed identity for its managed Functions. The app therefore uses the client secret of the app registration (step 7) for Microsoft Graph. Sign-in needs nothing to set up: the Free plan's preconfigured Entra ID provider is used.

## 7. Entra ID app registration (SharePoint and mail only)

One app registration is used for the app-only Graph access (SharePoint and mail). On the Free plan it is **not** used for sign-in, so it needs no redirect URI.

1. Create it, single tenant.

```powershell
$app = az ad app create --display-name "Uniforms Inventory" --sign-in-audience AzureADMyOrg | ConvertFrom-Json
$appId = $app.appId
az ad sp create --id $appId
$appId
```

2. Create a client secret (valid 12 months; put a reminder in the calendar to renew it, see section 15).

```powershell
az ad app credential reset --id $appId --display-name "swa-uniforms-prod" --years 1 --query password -o tsv
```

3. Add the Microsoft Graph application permissions. The IDs are the fixed Microsoft Graph app role IDs: `883ea226-0bf2-4a8f-9f9d-92c9162a727d` is **Sites.Selected** and `b633e1c5-b582-4048-a93e-9f11b44c7e96` is **Mail.Send**.

```powershell
az ad app permission add --id $appId --api 00000003-0000-0000-c000-000000000000 --api-permissions 883ea226-0bf2-4a8f-9f9d-92c9162a727d=Role b633e1c5-b582-4048-a93e-9f11b44c7e96=Role
az ad app permission admin-consent --id $appId
```

4. Check in the Entra admin centre (App registrations > Uniforms Inventory > API permissions) that exactly these two application permissions show "Granted": **Sites.Selected** and **Mail.Send**. Sites.Selected gives no access to any site until step 8.3. Mail.Send is limited to the shared mailbox in step 9.

5. Note the tenant ID (needed for the Graph token, step 10).

```powershell
az account show --query tenantId -o tsv
```

## 8. SharePoint site and library

1. In the SharePoint admin centre create a team site without a Microsoft 365 group (or a communication site) named Uniforms Inventory, address `/sites/UniformsInventory`. Owners: the app owner and IT. Members: nobody else needs access; the app reaches the file itself.

2. In the site create a document library named **Uniforms Data** with three folders: **Data**, **Backups**, **Documents**. Keep versioning on (the default keeps 500 major versions); it is a second safety net for the data file.

3. Give the app write access to this one site only (Sites.Selected). Either with Microsoft Graph PowerShell:

```powershell
Connect-MgGraph -Scopes "Sites.FullControl.All"
$site = Get-MgSite -SiteId "<tenant>.sharepoint.com:/sites/UniformsInventory"
New-MgSitePermission -SiteId $site.Id -BodyParameter @{ roles = @("write"); grantedToIdentities = @(@{ application = @{ id = "<app-id>"; displayName = "Uniforms Inventory" } }) }
Get-MgSitePermission -SiteId $site.Id
```

or with PnP PowerShell:

```powershell
Connect-PnPOnline -Url "https://<tenant>.sharepoint.com/sites/UniformsInventory" -Interactive
Grant-PnPAzureADAppSitePermission -AppId "<app-id>" -DisplayName "Uniforms Inventory" -Site "https://<tenant>.sharepoint.com/sites/UniformsInventory" -Permissions Write
```

4. The app creates `Data/uniforms-db.json` on its first start if it is not there. To start with the current data instead, upload the local `data\db.json` from the app computer to the Data folder and rename it `uniforms-db.json` before the first deploy.

## 9. Shared mailbox and the mail limit

1. Connect to Exchange Online.

```powershell
Connect-ExchangeOnline
```

2. Create the shared mailbox (skip if it exists). Give the stores team Full Access and Send As if they should also read replies.

```powershell
New-Mailbox -Shared -Name "Uniforms Stores" -DisplayName "Uniforms Stores" -PrimarySmtpAddress uniforms.stores@<domain>
Add-MailboxPermission -Identity uniforms.stores@<domain> -User <stores.person@domain> -AccessRights FullAccess
```

3. Create a mail-enabled security group that contains only this mailbox.

```powershell
New-DistributionGroup -Name "Uniforms Mail Senders" -Type Security -PrimarySmtpAddress uniforms-mail-senders@<domain> -Members uniforms.stores@<domain>
```

4. Limit the app's Mail.Send to that group (application access policy).

```powershell
New-ApplicationAccessPolicy -AppId <app-id> -PolicyScopeGroupId uniforms-mail-senders@<domain> -AccessRight RestrictAccess -Description "Uniforms Inventory may send only as the Uniforms Stores mailbox"
```

5. Test it. The first must say Granted, the second (any other mailbox) Denied. The policy can take up to 1 hour to apply.

```powershell
Test-ApplicationAccessPolicy -Identity uniforms.stores@<domain> -AppId <app-id>
Test-ApplicationAccessPolicy -Identity <any.other.user@domain> -AppId <app-id>
```

Microsoft also offers "RBAC for Applications" in Exchange Online as the newer way to scope Mail.Send. Application access policies still work and are what this note uses.

## 10. App settings of the Static Web App

1. Set the environment variables (Azure portal > the Static Web App > Settings > Environment variables, or the command below).

```powershell
az staticwebapp appsettings set --name swa-uniforms-prod --resource-group rg-uniforms-prod --setting-names `
  STORAGE=sharepoint `
  SP_HOST=<tenant>.sharepoint.com `
  SP_SITE_PATH=/sites/UniformsInventory `
  "SP_LIBRARY=Uniforms Data" `
  AUTH_MODE=swa `
  AZURE_TENANT_ID=<tenant-id> `
  AZURE_CLIENT_ID=<app-id> `
  AZURE_CLIENT_SECRET=<client-secret> `
  MAIL_PROVIDER=graph `
  MAIL_SENDER=uniforms.stores@<domain> `
  APP_URL=https://<app-host> `
  JOB_KEY=<long-random-value> `
  BOOTSTRAP_ADMIN_EMAILS=admin.che@upsfm.com,yoganandan.p@upsfm.com `
  LOG_FORMAT=json
```

| Setting | Value | Why |
|---|---|---|
| STORAGE | sharepoint | data in SharePoint |
| SP_HOST | <tenant>.sharepoint.com | SharePoint host |
| SP_SITE_PATH | /sites/UniformsInventory | the site from step 8 |
| SP_LIBRARY | Uniforms Data | the library from step 8 |
| AUTH_MODE | swa | trust the Static Web Apps sign-in header (only in this mode) |
| AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET | tenant id, app id, secret | app-only Graph token for SharePoint and mail (no managed identity on the Free plan, so the secret is kept here) |
| MAIL_PROVIDER | graph | send mail; set `outbox` to stop all sending (mails then wait in the Outbox) |
| MAIL_SENDER | uniforms.stores@<domain> | the shared mailbox |
| APP_URL | https://<app-host> | links in mails |
| JOB_KEY | 32 or more random characters | protects the daily job endpoint |
| BOOTSTRAP_ADMIN_EMAILS | admin.che@upsfm.com,yoganandan.p@upsfm.com | safety net: they become Admin on first sign-in if they are not in Users yet (they already are by default); remove after setup |
| LOG_FORMAT | json | structured logs |

A random value for JOB_KEY:

```powershell
-join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
```

## 11. GitHub repository, secrets and workflows

1. Create a private repository, for example `<org>/uniforms-inventory`, and push the app folder (without `node_modules`, `dist`, `data`; the `.gitignore` already excludes them).

```powershell
cd "<path to Uniforms Inventory App>"
git init -b main
git add .
git commit -m "Uniforms Inventory v3.0"
git remote add origin https://github.com/<org>/uniforms-inventory.git
git push -u origin main
```

2. Add repository secrets (Settings > Secrets and variables > Actions > New repository secret):

| Secret | Value |
|---|---|
| AZURE_STATIC_WEB_APPS_API_TOKEN | deployment token from step 6.5 |
| APP_URL | https://<app-host> |
| JOB_KEY | the same value as the JOB_KEY app setting |

3. The two workflows are already in the repository:
   - `.github/workflows/azure-static-web-apps.yml`: on every push to main: `npm ci`, typecheck, build, all tests, prepare `api/`, check the Free plan fits (no custom identity provider, dist + api under 250 MB), deploy with `Azure/static-web-apps-deploy`.
   - `.github/workflows/daily-rol-check.yml`: every day at 02:30 UTC (08:00 IST) calls `POST https://<app-host>/api/jobs/daily` with the JOB_KEY. It writes the daily backup, runs the reorder check and creates the "items reached reorder level" digest mail when that is switched on in Settings. GitHub may start scheduled runs a few minutes late; the job runs once per IST day, so late or repeated runs do no harm.

## 12. First deploy

1. Run the deploy workflow: push to main, or Actions > Deploy to Azure Static Web Apps > Run workflow. It takes about 5 minutes. A red step means nothing was deployed; open the step log.
2. Open https://<app-host>. You are sent to the Microsoft sign-in page. Sign in as admin.che@upsfm.com or yoganandan.p@upsfm.com (both are Admin users by default). The first time, Microsoft asks to consent to share your name and e-mail with the app; accept.
3. In the app, open Users and roles and add the other users (or load them with Settings > Data import > Users and roles), including the storekeepers. Then remove BOOTSTRAP_ADMIN_EMAILS from the app settings.

## 13. Smoke test checklist

| # | Check | Expected |
|---|---|---|
| 1 | https://<app-host>/api/health while signed in | `"ok":true`, `"storage":"sharepoint"`, `"version":"3.0.1"` |
| 2 | Sign in with a Microsoft account that is not in Users and roles (for example a personal account) | Access denied page with the e-mail shown; no data visible |
| 3 | Footer of the side menu | v3.0.1 . SharePoint |
| 4 | Create an OP manager (Customers > OP managers) | Data/uniforms-db.json in SharePoint has a new modified time |
| 5 | Settings > Mail shows all six types on Auto-send; issue a DC and dispatch it | The requester and the OP manager receive the mail from the shared mailbox with the DC PDF; Email log shows Sent; Documents has the PDF |
| 6 | Outbox: open a draft, click Send | Mail arrives; status Sent |
| 7 | Sign in as an OP manager | Sees only own sites; Approvals inbox works |
| 8 | Sign in as a Storekeeper and open Users and roles by its address /users | "Your role cannot open this page"; the API answers 403 |
| 9 | Actions > Daily reorder check > Run workflow | Green; Reorder page shows "Last daily check" with today's time |
| 10 | Backups folder after the daily job | db-YYYY-MM-DD.json for today |

## 14. Backup and restore

1. Automatic: a copy of the database every day in `Backups/db-YYYY-MM-DD.json` (the last 30 are kept), a copy before every data upgrade (`db-before-schema3-*.json`), a copy before "Delete all transactions" and before the go-live reset, and SharePoint version history of `Data/uniforms-db.json`.
2. By hand: an admin can download the whole database in Settings > Data and backup > Download backup.
3. Restore: in the SharePoint library either use Version history on `Data/uniforms-db.json` > Restore, or download the wanted backup file, rename it `uniforms-db.json` and upload it into the Data folder (replace). The app notices the new file version on the next request; no restart is needed.
4. Conflict copies: if the data file is changed outside the app while it is running, the app never overwrites it. It reloads the newer file and keeps its own unsaved copy as `Backups/conflict-<time>.json`; admins see a red banner. Compare the two and restore if needed.

## 15. Rollback, secret renewal, monitoring

1. Rollback of a bad release: in GitHub revert the commit (or push the previous version) to main; the workflow deploys it in about 5 minutes. Data is not touched by a deploy.
2. Stop all outgoing mail at once: set the app setting MAIL_PROVIDER=outbox. Mails then wait in the Outbox.
3. Client secret renewal (yearly, before it expires): run step 7.2 again, then update AZURE_CLIENT_SECRET in the app settings. SharePoint and mail stop working when the secret expires (sign-in does not depend on it).
4. Monitoring: the app does not use Application Insights (to stay at USD 0). Use the GitHub Actions run logs (deploy and daily job) and the Static Web App's environment overview in the Azure portal. The API writes JSON log lines (request, status, time). `GET /api/health` shows version, storage, last save time and conflict state. In the app, the Email log shows every mail with its status and error.

## 16. Security notes

1. Sign-in uses the Free plan's preconfigured Microsoft Entra ID provider, which accepts any Microsoft account at the sign-in page. Access is decided by the server: the e-mail in `x-ms-client-principal` must be an active user in Users and roles, otherwise every API call answers 403 and the page shows Access denied. Route rules require a signed-in user for every page and every `/api/*` route except `/api/jobs/*`, which needs the JOB_KEY. Limiting the sign-in page itself to the company tenant needs the Standard plan (section 5a).
2. Roles are enforced by the API on every request from the Users and roles list in the app (Admin, Operations Manager, Storekeeper, Requester). Hiding buttons in the browser is only for convenience.
3. The sign-in header `x-ms-client-principal` is trusted only when AUTH_MODE=swa. Static Web Apps sets it for its managed API.
4. Graph access is application-only and least privilege: Sites.Selected with write on one site, and Mail.Send limited to one shared mailbox by the application access policy. No other permissions are requested.
5. Secrets are kept only in the Static Web App settings and GitHub secrets, never in the code.
6. All traffic is HTTPS. Data at rest is in SharePoint under the tenant's existing retention, DLP and backup policies.

## 17. How updates reach the app after IT setup (no IT needed)

1. The app owner changes the app (for example with Claude Code in the local folder) and tests it locally with `Start Uniforms.bat`.
2. The change is committed and pushed to the `main` branch of the GitHub repository.
3. GitHub Actions installs, typechecks, builds and runs all tests. If any test fails, nothing is deployed.
4. If all pass, the workflow deploys the new version to the Static Web App. Users get it on their next page load. The data file in SharePoint is not changed by a deploy; data upgrades run inside the app and keep a copy first.
5. IT is needed again only to renew the client secret once a year, to change permissions, or to add a custom domain.

## 18. Values IT hands back to the app owner

| Value | Example | Filled in |
|---|---|---|
| Tenant ID | 00000000-0000-0000-0000-000000000000 | |
| Client (app) ID of "Uniforms Inventory" (Graph only) | 00000000-0000-0000-0000-000000000000 | |
| Client secret expiry date | 30 Nov 2027 | |
| SharePoint site URL | https://<tenant>.sharepoint.com/sites/UniformsInventory | |
| Document library name | Uniforms Data | |
| Shared mailbox address | uniforms.stores@<domain> | |
| Static Web App name, resource group and plan | swa-uniforms-prod, rg-uniforms-prod, Free | |
| App URL | https://<app-host> | |
| GitHub repository | <org>/uniforms-inventory | |
| Confirmed: Sites.Selected write granted on the site (8.3) | yes / no | |
| Confirmed: Test-ApplicationAccessPolicy Granted for the shared mailbox and Denied for another mailbox (9.5) | yes / no | |

## 19. What changes for IT with v4.0

Nothing new has to be created in Azure, Entra ID, SharePoint or Exchange. v4.0 deploys like v3 (push to the repository).

- **App settings**: unchanged. Keep `BOOTSTRAP_ADMIN_EMAILS` (the admins created on first Microsoft sign-in; v4 no longer has admin e-mails written in the code) and `JOB_KEY`.
- **Roles**: the app now has Admin, Help Desk, Shift Incharge / Supervisor and HR Recruiter, with a permission matrix kept in the data. Access is still decided by the app's Users list (the Microsoft account must be listed); Entra ID groups are not used.
- **SharePoint**: uploaded files (signed delivery challans, photos, joining documents; PDF / PNG / JPG / WebP up to 8 MB) are stored in the same library, folder `Documents/`, next to the PO and DC PDF copies. Files of 3.5 MB or more and the data file above 3.5 MB use a Graph upload session. The existing `Sites.Selected` write permission on the site covers this.
- **Daily job**: the same 08:00 IST GitHub schedule now also refreshes reminders and sends each user one daily digest mail through the shared mailbox (at most one per user per day). Expect up to one extra mail per active user per day; the admin can switch the digest off or limit it to some roles in Settings.
- **Security**: the app sends a Content Security Policy and no-framing headers, limits sign-in attempts in local mode, accepts session tokens only in the Authorization header, and removes money fields from answers for roles without the "see amounts" permission.
- **Upgrade**: the data is upgraded to schema 4 on the first start after deploy; an untouched copy is kept in `Backups/db-before-schema4-<date>.json`. Rollback = redeploy v3.0.2 and restore that file as `Data/uniforms-db.json`.

## 20. What changes for IT with v4.1

Nothing new has to be created in Azure, Entra ID, SharePoint or Exchange. v4.1 deploys like v4.0 (push to the repository).

- **App settings**: unchanged for the cloud. `SESSION_SECRET` (at least 16 random characters) is new but only used in local mode (`Start Uniforms.bat`), where sign-in sessions are kept across restarts as HMAC-SHA256 keys; without it the app creates a random secret once in `data/.session-secret`. In cloud mode sign-in stays with the Static Web Apps Microsoft sign-in and no session file is written.
- **Roles**: a fifth role, Store Manager. Only Admin and Store Manager see inventory (permission "see inventory"); the server removes stock figures from every answer for the other roles. After the upgrade the admin moves the storekeeper(s) to Store Manager on the Users page.
- **Mail**: the daily reorder digest and vendor purchase order mails go to admins and Store Managers only (plus the storekeeper e-mails in Settings).
- **Upgrade**: the data is upgraded to schema 5 on the first start after deploy; an untouched copy is kept in `Backups/db-before-schema5-<date>.json`. Rollback = redeploy v4.0.0 and restore that file as `Data/uniforms-db.json`.
- **History load**: the April to December 2026 history from the stores workbook is loaded once on the PC with `node scripts/data-load-2026.mjs --commit --go-live` (local data). For the cloud copy, upload the resulting `data/db.json` as `Data/uniforms-db.json` in the library, or run the load before the first cloud deploy.

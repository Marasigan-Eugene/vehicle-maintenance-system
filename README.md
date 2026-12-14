# Vehicle Maintenance Management System (VMMS) — starter project

A responsive browser-based fleet maintenance system using HTML/CSS/JavaScript and Supabase. It includes login, shared vehicle inventory, maintenance history, dashboard summaries and date-based PMS alerts. The email reminder Edge Function is included separately and requires deployment/configuration.

## 1. Create the Supabase project
1. Create a project at https://supabase.com/.
2. Open **SQL Editor**, paste `supabase-schema.sql`, and run it.
3. In **Project Settings → API**, copy the Project URL and the anon/publishable key.
4. Copy `config.example.js` to `config.js`; replace the two placeholder values. Do not use the `service_role` key in the browser.

## 2. Create employee accounts
1. In Supabase **Authentication → Users**, invite employees or create accounts with email/password.
2. The database trigger creates a `profiles` row with the `employee` role.
3. To make an administrator, run the commented UPDATE statement at the bottom of `supabase-schema.sql`, replacing the email address.
4. `viewer` users can read the records but cannot add or edit them. Change a profile's role to `viewer` in the Supabase Table Editor.

## 3. Run locally
Because the app uses Supabase from the browser, serve the folder with a local web server (do not open `index.html` as a file). For example, from this folder:

```bash
python -m http.server 8000
```

Then open http://localhost:8000. Ensure `config.js` exists.

## 4. Publish on GitHub Pages
1. Create a private or organization-approved GitHub repository and upload the website files: `index.html`, `styles.css`, `app.js`, and your configured `config.js`.
2. Enable GitHub Pages in repository Settings → Pages.
3. Add the published site URL to Supabase Authentication → URL Configuration → Site URL and Redirect URLs.
4. Keep `config.js` limited to the Supabase URL and public anon/publishable key. RLS policies protect the data; never publish service-role or email API secrets.

## 5. Configure daily email reminders
The browser app calculates and displays upcoming / overdue PMS alerts when users open or refresh the dashboard. For emails when nobody is logged in, deploy `supabase/functions/send-maintenance-reminders/index.ts` as a Supabase Edge Function.

Set Edge Function secrets:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (Edge Function secret only; never in frontend files)
- `RESEND_API_KEY`
- `REMINDER_FROM_EMAIL` (a verified sender on your Resend account)
- `REMINDER_FUNCTION_SECRET` (a long random secret used to protect the function)

Invoke the function once daily using Supabase Cron/pg_cron + pg_net or an external scheduler, sending `Authorization: Bearer <REMINDER_FUNCTION_SECRET>`. Test with a manual POST first. The included function emails admin and employee accounts with upcoming/overdue vehicle PMS. For organizations with more than 1,000 users, implement paginated recipient retrieval.

## 6. Important operational notes
- The sample interval selector supports 3, 6 and 12 months, but the system should follow the vehicle manufacturer's schedule and your organization's approved maintenance policy.
- The app currently supports vehicle create/edit and maintenance record creation. Deletion, attachments, advanced report exports, audit log, and per-department access controls are planned enhancements.
- The SQL policies allow authenticated employees to read shared fleet data and employees/admins to add or edit vehicles and service records. Only admins can delete. Review the policies with your organization's IT/security administrator before production use.
- Email reminders are only sent after the Edge Function is deployed, secrets are configured, and a daily scheduler is set up. Website alerts are generated from the vehicle's next PMS date.

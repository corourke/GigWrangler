# Branded sign-in emails: dashboard checklist

Supabase Auth sends the sign-up, invitation, password reset, sign-in link and email-change emails. These steps send them through Resend under the GigWrangler name, using the branded templates in [`supabase/templates/`](../../supabase/templates/) (issue #498, PR #499).

Everything here is done by hand in the Supabase dashboard, once per project. **Do dev first** (`qcrzwsazasaojqoqxwnr`), check it, then do **prod** (`hqnnhtxcxedisasvtbqv`) only when Cameron decides to.

Don't use `supabase config push` for this. On a hosted project it would also push the local-only settings in `supabase/config.toml`.

The values below are placeholders. Don't write real addresses or keys into this repo, which is public.

## Before you start

- [ ] In Resend, the sending domain is verified, and you know the sender address the `server` function already uses: the `RESEND_FROM_EMAIL` secret, `<sender@your-verified-domain>` below. Use the **same** address here, so all GigWrangler mail comes from one sender.
- [ ] In Resend → **API Keys**, create a key for Supabase Auth: `<resend-api-key>`. A separate key per project (dev and prod) keeps test mail apart and can be revoked on its own (see [deployment.md](./deployment.md), "identical digests in dev and prod"). Copy it once; Resend won't show it again.

## 1. SMTP settings

Supabase dashboard → the project → **Authentication** → **Emails** → **SMTP Settings** (in older dashboards, **Project Settings** → **Authentication** → **SMTP Settings**). Turn on **Enable custom SMTP**, then:

| Field | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | `<resend-api-key>` |
| Sender name | `GigWrangler` |
| Sender email | `<sender@your-verified-domain>` (the same as `RESEND_FROM_EMAIL`) |

- [ ] Save.

## 2. Templates

Same page, **Templates** (older dashboards: **Authentication** → **Email Templates**). For each template: open it, set the **Subject**, replace the **Body** with the whole HTML of the file from `main` (copy it as it is; it uses only Supabase placeholders such as `{{ .ConfirmationURL }}`), and save.

| Dashboard template | File | Subject |
|---|---|---|
| Confirm signup | `supabase/templates/confirmation.html` | Confirm your GigWrangler account |
| Invite user | `supabase/templates/invite.html` | You're invited to GigWrangler |
| Magic link | `supabase/templates/magic_link.html` | Your GigWrangler sign-in link |
| Change email address | `supabase/templates/email_change.html` | Confirm your new GigWrangler email address |
| Reset password | `supabase/templates/recovery.html` | Reset your GigWrangler password |

- [ ] Confirm signup
- [ ] Invite user
- [ ] Magic link
- [ ] Change email address
- [ ] Reset password

## 3. Check it (dev)

Use an inbox you own.

- [ ] **Reset password** from the sign-in page: the email arrives from "GigWrangler", with the subject above, and its button opens the password reset.
- [ ] **Sign up** with a new address: the confirmation email arrives, and its link confirms the account.
- [ ] Any other template you changed: send one and check the subject, sender and link.
- [ ] If nothing arrives, check the Auth logs in Supabase (**Logs** → **Auth**) and **Emails** in Resend for the send and any error.

## 4. Prod

Only with Cameron, and after dev checks out: repeat steps 1 and 2 on the prod project with the prod key, then send one password reset to your own inbox.

## Undo

Turning off **Enable custom SMTP** returns to Supabase's built-in sender. Its limits are low, so do this only to get past a problem. The templates stay as they are until you change them.

---
title: Inviting members
description: Invite someone by email with a role, add an existing user, and manage pending invitations.
sidebar:
  order: 3
---

Admins and Managers can invite people to the organization by email, and can add
people who already have a GigWrangler account. Both start from **Team → Add Team
Member**. If the person doesn't need to sign in at all, see
**Adding people without a login** instead.

## Inviting someone new

1. Open **Team** and select **Add Team Member**.
2. Select the **Invite New** tab.
3. Enter an **Email Address**. **First Name** and **Last Name** are optional.
4. Choose a **Role**: **Admin**, **Manager**, **Staff** or **Viewer**. Managers
   aren't offered **Admin**.
5. Select **Send Invitation**.

GigWrangler sends an email to that address with a link to join. You see "Invitation
sent!" and the dialog closes. The person appears right away in **Active Members**
with **Pending** under **Last Login**, so you can assign them to gigs before they
accept.

If the email can't be sent, you see "Invitation created, but the email couldn't be
sent" instead. The person is still on the team. Ask them to sign up for GigWrangler
with that address; they join the team once they confirm their email.

If you see "Invitation sent, but check the password step", the email went out but the
person may not be asked to choose a password when they accept. Send the invitation
again (see [Managing pending invitations](#managing-pending-invitations)) to make sure
they are.

Invitations are limited, for each person who sends them and for each organization.
Past a limit, you see "… Try again later." and no invitation is created.

![The Add Team Member dialog on the Invite New tab, filled in with a first name, last name, email address and the Staff role, above Send Invitation](../../../assets/screenshots/team/invitations-invite-dialog.png)

If the email address already belongs to an active GigWrangler user, the invitation
is refused with a message. Use the **Existing User** tab instead.

## What the invitee does

The invitee follows the link in the email ("Accept the invitation and choose a
password"). First they see **Choose your password**: "Choose a password to sign in
with from now on." They enter a password of at least 10 characters and confirm it.
This step can't be skipped: if they close the tab or refresh, it comes back the next
time they follow the link. A password reset also sets it. Once they've chosen a
password, they're never asked for it again.

If GigWrangler doesn't have their name yet, they add it next (see
[Getting into an organization](/getting-started/organizations/)). They then see
"Invitation Accepted!", with "You've successfully joined" your organization, and
a **Go to Dashboard** button.

An invitation link works once. Followed again, or after it expires, it shows **Link
Expired or Invalid**: "This invitation link has already been used or has expired. If
you've set a password, sign in. If not, reset your password with your email address."
**Sign in** opens the sign-in page, and **Forgot password** opens its password reset.
If neither works, invite them again to send a new link.

![The Invitation Accepted screen: "You're all set, Ingrid! You've successfully joined Demo Sound & Lighting." above Go to Dashboard](../../../assets/screenshots/team/invitations-accepted.png)

## Adding someone who already has an account

1. Select **Add Team Member**, then the **Existing User** tab.
2. Enter at least two characters in **Search Users** (name or email).
3. Choose the person from the results. People already in your organization don't
   appear.
4. Choose a **Role** (Managers aren't offered **Admin**), then select **Add User**.

They're added straight away, with no email and nothing to accept.

## Managing pending invitations

Admins and Managers see a **Pending Invitations** table below **Active Members**
whenever an invitation is waiting. It shows **Email**, **Role**, **Invited By** and
**Expires**. An invitation expires 30 days after it is sent.

- **To resend:** invite the same email address again. GigWrangler shows "Invitation
  resent!", sends another email and extends the expiry by 30 days from now.
  To change their role before they accept, invite them again with the new role: the
  invitation and their place on the team both take it. This also works after you've
  cancelled the invitation. A Manager can't change the role of a pending Admin.
  Invitations sent before invited people chose their own password don't ask for one:
  resend them so the person sets a password when they accept.
- **To cancel:** open the row's **⋯** menu → **Cancel Invitation**, then select
  **Yes, Cancel** (or **No, Keep It**).

Cancelling removes the invitation only. The person stays in **Active Members** until
you remove them with **Remove from Team**.

![The Pending Invitations table with one invitation: the email address, the Staff role, who invited them and when it expires](../../../assets/screenshots/team/invitations-pending-table.png)

## Related

- [Roles & access](/reference/roles-and-access/)
- [Getting into an organization](/getting-started/organizations/)

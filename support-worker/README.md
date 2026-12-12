# BlockSeen support Worker

Receives tickets from `docs/support.html`, checks Cloudflare Turnstile, and emails them to
`contact@huythedev.com` with the Cloudflare Email Service `send_email` binding. Stores nothing.
Recipient and sender are locked in `wrangler.toml`.

## One-time setup (Cloudflare dashboard)

1. **DMARC first.** Check whether `_dmarc.huythedev.com` has a TXT record. If it does not, add
   `v=DMARC1; p=none; rua=mailto:contact@huythedev.com` before step 3. Onboarding adds
   `p=reject` when no DMARC record exists, which can bounce Google Workspace mail.
2. **Verify the destination.** Add `contact@huythedev.com` as a verified destination address and
   click the link Cloudflare emails you. Do **not** enable Email Routing for the apex or let it
   replace the MX records: Google Workspace must keep receiving `huythedev.com` mail.
3. **Onboard sending.** Compute → Email Service → Email Sending → Onboard Domain →
   `huythedev.com`. It adds MX/SPF/DKIM on `cf-bounce.huythedev.com` only.
4. **Turnstile.** Turnstile → Add widget, hostname `huythedev.com`, mode Managed.
   Keep the site key and the secret key.

## Deploy

```sh
cd support-worker
npx wrangler login
npx wrangler secret put TURNSTILE_SECRET   # paste the Turnstile secret key
npx wrangler deploy                        # serves https://support-api.huythedev.com
```

Then set `SITEKEY` at the top of `docs/support.js` to the Turnstile site key and push.
Until `SITEKEY` is set, "Send ticket" falls back to opening the visitor's mail app.

## Check

```sh
curl -i -X OPTIONS https://support-api.huythedev.com/ticket -H "Origin: https://huythedev.com"   # 204
```

Then send a test ticket from https://huythedev.com/blockseen/support.html.
Logs: `npx wrangler tail`.

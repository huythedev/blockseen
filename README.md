# BlockSeen — Hide Seen, Stories, Typing & Online (Chrome MV3)

> **Current Build Status: `VERIFIED (BOUNDED)` (`v0.2.0`, Messenger/FB verified `2026-12-02`, Instagram & TikTok verified `2026-12-11`)**  
> Verified with live positive control + independent sender-side checks on `messenger.com` (standard & E2EE chats) and desktop `facebook.com` messaging, with `Window Focus Interception` both ON and OFF, and normal outgoing message sending (`Sending -> Sent`). Remaining untested edge cases (such as same-session account switching) are documented in [docs/TEST_REPORT.md](docs/TEST_REPORT.md).

BlockSeen is a lightweight, zero-dependency Chrome Manifest V3 privacy extension that lets you read messages and browse anonymously across **Messenger**, **Facebook**, **Instagram**, and **TikTok**—with **independent per-platform tabs**, **EN/VI localization**, and **Light/Dark mode**—while keeping messaging, encrypted (`E2EE` / `MAW`) history hydration, delivery acknowledgements, media playback, and keyboard input completely native.

---

## 1. Installation & Build Commands

### Chrome Web Store (Recommended)
Install directly from the Chrome Web Store: [BlockSeen — Hide Seen for Messenger](https://chromewebstore.google.com/detail/blockseen-%E2%80%94-hide-seen-for/nigkghhidkiliplpdbiddbjjdganhfja)

### Load Unpacked in Chrome (From Source)
An unpacked build is compiled into `dist/` (and packaged at `releases/blockseen-v0.2.0-verified.zip` via `npm run package`):

1. Open Google Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `dist/` folder in this repository:
   ```text
   dist/
   ```
4. **Reload any already-open `messenger.com`, `facebook.com`, `instagram.com`, or `tiktok.com` tabs once** so `document_start` hooks attach before page scripts and worker bridges initialize.

### Rebuild, Validate, Test, and Package from Source
Requires Node.js `>= 20` (tested on `v22.21.1`) and `zip`. **Zero `npm install` or third-party dependencies are required:**

```sh
cd blockseen
npm run build      # Rebuilds dist/ bundles and PNG icons from src/
npm run validate   # Verifies MV3 manifest, minimal permissions, and privacy rules
npm test           # Rebuilds dist/ and runs all 28 automated regression tests
npm run package    # Builds, validates, and creates releases/blockseen-v0.2.0-verified.zip + .sha256
```

---

## 2. Supported vs. Unsupported Surfaces

| Surface | Support Level | Notes |
| --- | --- | --- |
| `https://www.messenger.com/*` (`/t/*` and `/e2ee/t/*`) | **Primary Target (Verified `2026-12-02`)** | Full 4-layer interception: `window.__d` pre-enqueue + direct receipt modules, `Worker`/`MessagePort` MAW bridges, MQTT/HTTP transport sanitizer, and focus guard. |
| `https://www.fbsbx.com/maw_proxy_page` (matched via `https://www.fbsbx.com/*`) | **Supported Subframe (Verified `2026-12-02`)** | Covers Meta's cross-origin encrypted MAW proxy iframe (`all_frames: true`). Non-MAW paths on `www.fbsbx.com` exit immediately with zero hooks installed. |
| `https://www.facebook.com/*`, `https://web.facebook.com/*` | **Secondary Target (Verified `2026-12-02`)** | Covers `/messages/*` and feed Messenger mini-chats. Non-messaging routes (e.g. `/watch`) keep native focus so video players never stall. |
| Message Requests (`/requests`, `folder=message_requests`) | **Native Bypass (Intentional)** | Keeps native focus and hydration untouched so pending/filtered message requests load reliably. |
| `https://*.instagram.com/*` | **Supported (Verified `2026-12-11`)** | Verified anonymous DM read receipts, Stories/Highlights/Reels views, typing indicators, and online status via transport & Worker/MessagePort guards. |
| `https://*.tiktok.com/*` | **Supported (Verified `2026-12-11`)** | Verified DM read-receipt suppression over Frontier WebSocket (`wss://im-ws-*.tiktok.com/ws/v2`) + HTTP protobuf fallback, plus Stories/profile views, typing indicators, and online status on TikTok Web. |
| `m.facebook.com`, `mbasic.facebook.com`, WhatsApp Web, Native Apps | **Unsupported** | Explicitly labelled **Unsupported** in popup UI. |

---

## 3. Controls & Per-Platform Behavior (`v0.2.0`)

The toolbar popup separates **Facebook / Messenger**, **Instagram**, and **TikTok** into dedicated tabs with **independent per-platform settings** (auto-selecting the active tab's platform when opened), plain-language dynamic **ON / OFF** explanations, **English / Vietnamese** flag switch, and **Light / Dark** theme toggle:

### Per-Platform Privacy Shields (Facebook, Instagram & TikTok)
- **Hide "Seen" in chats / DMs** *(Default: ON)* — Suppresses outgoing read receipts across standard & E2EE Messenger/FB chats, Instagram Direct (`direct_v2/.../seen`), and TikTok Direct (`mark_read`).
- **Anonymous Stories, Reels & Profiles** *(Default: OFF)* — Blocks outgoing view-tracking mutations and endpoints (`StoriesUpdateSeenStateMutation`, `PolarisStoriesV3SeenMutation`, `/stories/reel/seen`, TikTok story & profile view reports) while keeping media queries & playback untouched.
- **Hide Typing Indicator** *(Default: OFF)* — Suppresses outgoing typing packets (`/ajax/messaging/typ.php`, Lightspeed Task `3`, Instagram `indicate_activity`, TikTok `send_typing`) while keeping `MAWBridgeTypingIndicatorSenderId` and `MAWSecureTypingState` 100% native so E2EE chats never break.
- **Hide Online / Active Status** *(Default: OFF)* — Suppresses outgoing presence/active pings (Lightspeed Task `123`, MQTT `foreground_state`, `/ajax/presence/reconnect.php`, Instagram `co_presence`, TikTok online heartbeats).

### Facebook / Messenger Advanced Options (Facebook Tab)
- **Hide active window focus** *(Default: ON · Recommended)* — Reports `document.hasFocus() === false` on active chats while keeping `document.visibilityState === "visible"` and composer element focus intact for smooth typing, IME, scrolling, and video playback.
- **Keep unread blue dot** *(Default: OFF · Optional)* — Separately guards local UI automatic-read callbacks (`useMWPSafelyMarkThreadAsRead`, `useMAWMarkThreadAsRead`, and Facebook `useMWV2SendOpenMessage*`). **Local unread dots and sender-visible `Seen` receipts are independent.**

- **Intentionally Excluded:**
  - **No per-chat *"Let Seen through for this chat"*:** Omitted to avoid a documented E2EE proxy-frame race where `www.fbsbx.com/maw_proxy_page` lacks the thread ID in its URL and rapid chat switching (`<100ms`) can leak `Seen` to the next chat.

### Reload Requirements & Disabling Protection While an Unread Chat Is Open
1. **Initial Tab Reload:** Tabs opened *before* BlockSeen was installed or reloaded in `chrome://extensions` show **`Reload tab required` (`RLD`)** and must be refreshed once so `document_start` hooks wrap `window.__d`, `MessagePort`, and `WebSocket` prior to app boot. Subsequent toggle changes apply **immediately without reloading**.
2. **What Happens When You Turn `Hide Seen` OFF:**
   - **Closed / Previously Viewed Chats:** Because BlockSeen suppresses `LSIssueNewTask` (Task `21`) *before* it enters Meta's persistent `pending_tasks` queue, **no backlog of old suppressed receipts is sitting in IndexedDB/ReStore** waiting to flush on reconnect or toggle-off.
   - **Currently Open Unread Chat:** If an unread chat is **currently open on screen** when you switch `Hide Seen` OFF, `document.hasFocus()` immediately returns native focus state and Messenger's live hooks can immediately mark **that currently open conversation** as `Seen` on the next focus, scroll, or incoming event. **Always navigate away from or close an unread chat before disabling `Hide Seen`** if you want it to remain unseen.
3. **Replying:** Sending a message or reaction in a conversation may still allow Meta's server or the recipient's client to show `Seen` for prior messages in that chat.

---

## 4. Privacy & Permissions

- **Permissions:** Only `"storage"`, plus narrow `"host_permissions"` for `https://*.messenger.com/*`, `https://www.facebook.com/*`, `https://web.facebook.com/*`, `https://www.fbsbx.com/*`, `https://*.instagram.com/*`, and `https://*.tiktok.com/*`. The content script is injected on `www.fbsbx.com/*` (Chrome requires a `/*` path with `match_origin_as_fallback`) but exits immediately on every path except `/maw_proxy_page`.
- **Zero External Traffic:** No analytics, telemetry, remote config, external status fetches, `eval`, or cookie access.
- **Redacted Local Diagnostics:** Counters and static Meta module names stay in local memory / session storage and strip any strings containing account/thread IDs (`>= 6` digits) or message content.
- **Privacy Policy:** See [PRIVACY.md](PRIVACY.md) for the full Chrome Web Store privacy policy.
- **Website & Privacy Policy (GitHub Pages):** A zero-dependency static site lives in `docs/` (`docs/index.html` and `docs/privacy.html`). After pushing to GitHub, enable **Settings → Pages → Deploy from a branch → `main` → `/docs`** to publish:
  - **Product / Homepage URL:** `https://huythedev.github.io/blockseen/`
  - **Privacy Policy URL (Chrome Web Store):** `https://huythedev.github.io/blockseen/privacy.html`

---

## 5. Reproducible Two-Account Live Acceptance Procedure

> **Important DevTools Focus Note:** Opening an undocked DevTools window or clicking inside the DevTools panel **steals OS/window focus from the Messenger page** (`document.hasFocus()` natively becomes `false`), which can create a false sense that the extension blocked a focus-triggered `Seen` receipt! Always **click directly inside the Messenger conversation viewport** (not DevTools) and keep DevTools closed—or docked without focus—during protected read checks. Inspect BlockSeen's popup diagnostics *after* checking the sender account.

### Prerequisites
- **Account A (Reader):** Signed into Chrome with BlockSeen unpacked (`dist/`) loaded.
- **Account B (Sender):** Authorized second test account signed into a separate device or separate browser (e.g., Safari/Firefox/mobile) to observe real sender-side `Delivered` vs `Seen` indicators.
- Do **not** use *"Mark as unread"* on Account A to judge success—marking a thread unread is purely local and never reverses a `Seen` receipt already delivered to Account B.

### Step-by-Step Acceptance Matrix
1. **Positive Control (`LIVE-01`):**
   - On Account A, open BlockSeen popup and turn **Hide Seen OFF** (badge shows `OFF`).
   - From Account B, send a fresh test message (`"Control 1"`).
   - On Account A, open the chat with Account B and click inside the message list to focus the window.
   - **Confirm on Account B:** Message status advances from `Sent`/`Delivered` to **`Seen`** (avatar/Seen label moves under `"Control 1"`).
2. **Protected Read — Non-Encrypted / Standard Thread (`LIVE-02`):**
   - Navigate Account A away to a neutral chat (e.g. self-chat), turn **Hide Seen ON** (badge shows `UNV`), and reload the `messenger.com` tab once.
   - From Account B, send `"Protected Open 1"`.
   - On Account A, click into the conversation, click the message pane (ensuring browser window has OS focus, not DevTools), scroll up and down, wait 10 seconds, then switch back to self-chat.
   - **Confirm on Account B:** Status stays **`Sent`/`Delivered`** and does **not** advance `Seen` to `"Protected Open 1"`.
3. **Protected Read — End-to-End Encrypted Thread (`LIVE-03`):**
   - Repeat Step 2 in an authorized E2EE conversation (`/e2ee/t/...`).
   - **Confirm:** Encrypted message history and composer load normally (no *"Couldn't load chat"*), and Account B does **not** show `Seen` under the fresh E2EE test message.
4. **Focus Guard Isolation Check (`LIVE-04`):**
   - Keep **Hide Seen ON**, turn **Window Focus Interception OFF**, and send `"Focus Guard Off 1"` from Account B. Open and focus the chat on Account A.
   - **Confirm on Account B:** Verify whether module + worker-bridge + transport hooks alone still hold `Seen`, then restore **Window Focus Interception ON**.
5. **New Arrival While Open, Reload, Reconnect, and Multi-Tab (`LIVE-05`..`LIVE-07`):**
   - Keep the protected chat open and focused on Account A while Account B sends `"Live Arrival 1"`. Confirm `"Live Arrival 1"` renders on Account A while Account B stays un-`Seen`.
   - Reload the tab (`Cmd+R`), toggle Wi-Fi/DevTools Offline -> Online, and open `messenger.com` in a second tab. Confirm Account B still does **not** advance `Seen`.
6. **Outgoing Send Queue & Reply Check (`LIVE-08`):**
   - From Account A (with `Hide Seen ON`), send a message in self-chat and then in the test thread.
   - **Confirm:** Outgoing messages transition cleanly from `Sending` -> `Sent`/`Delivered` (never stuck at `Sending`), and record whether replying advances `Seen` on Account B.
7. **Disable-After-Close Queue Flush Check (`LIVE-09`):**
   - Have Account B send `"Queue Check 1"`. Open and read it on Account A with `Hide Seen ON` (confirm un-`Seen` on Account B).
   - Navigate Account A back to self-chat (or close the tab), then turn **Hide Seen OFF**.
   - **Confirm on Account B:** `"Queue Check 1"` still does **not** flip to `Seen` (proving no suppressed receipt was queued in `pending_tasks`).
8. **Same-Session Account Switch (`LIVE-11`):**
   - Within the same Chrome profile, log out or use Messenger's account switcher to switch accounts, reload `messenger.com`, and repeat Steps 2–3.

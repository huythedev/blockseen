# Privacy Policy — BlockSeen — Hide Seen for Messenger

**Effective Date:** 2026-12-07

**Disclaimer:** BlockSeen is an independent extension and is not affiliated with, endorsed by, or sponsored by Meta Platforms, Inc. "Messenger" and "Facebook" are trademarks of Meta Platforms, Inc.

## Summary

BlockSeen does **not** collect, store remotely, transmit, sell, or share any personal data, message contents, contacts, account or thread identifiers, cookies, or browsing history. All processing happens strictly locally inside your browser.

## Data Collection & External Transmission

- **Zero data collection:** BlockSeen never collects or exports user data.
- **Zero external network traffic:** The extension makes no outbound requests to developer servers or third parties.
- **No analytics, telemetry, or remote code:** BlockSeen contains no tracking scripts, third-party SDKs, advertising libraries, or remotely hosted code. All extension code is bundled locally inside the package.

## Local-Only Processing

BlockSeen operates entirely on-device within supported messaging tabs and frames:

- `https://*.messenger.com/*`
- `https://www.facebook.com/*`
- `https://web.facebook.com/*`
- `https://www.fbsbx.com/*` (active only on `/maw_proxy_page`)
- `https://*.instagram.com/*`
- `https://*.tiktok.com/*`

Within these pages, BlockSeen inspects outgoing read-receipt, story/reel/profile view, typing indicator, online presence, and focus signals locally in memory solely according to your toggle settings. Message contents and recipient/thread identifiers are never logged, persisted, or transmitted off-device.

## Local Storage Used

BlockSeen uses Chrome's built-in storage APIs strictly on your device:

- **`chrome.storage.local`:** Stores only local per-platform boolean user preferences (`facebook`, `instagram`, `tiktok`: `hideSeen`, `blockStoryView`, `blockTyping`, `blockOnlineStatus`, plus Messenger `focusGuard` and `preserveLocalUnread`).
- **`chrome.storage.session`:** Stores ephemeral, redacted per-tab diagnostic counters (e.g., counts of suppressed read-receipt operations) and static hook/module status names for display in the popup. Any strings containing numeric identifiers (6+ digits) or message content are stripped before storage, and session data is automatically cleared when the browser closes.

## Permissions Justification

- **`storage`:** Saves your three local toggle preferences in `chrome.storage.local` and keeps ephemeral redacted per-tab diagnostic counters in `chrome.storage.session`.
- **`https://*.messenger.com/*`:** Primary messaging surface where BlockSeen suppresses outgoing read receipts and displays accurate tab status in the toolbar badge and popup.
- **`https://www.facebook.com/*` and `https://web.facebook.com/*`:** Secondary desktop messaging surfaces covering `/messages/*` and feed Messenger mini-chats (non-messaging routes keep native focus behavior).
- **`https://www.fbsbx.com/*` (hooks active only on `/maw_proxy_page`):** Hosts Meta's cross-origin encrypted Messenger (MAW) proxy iframe used for end-to-end encrypted chats. The content script is injected on this host but exits immediately, installing no hooks and reading nothing, on every path other than `/maw_proxy_page`.
- **`https://*.instagram.com/*`:** Enables optional anonymous DM reading, Story/Highlight/Reel viewing, typing indicator hiding, and online status hiding on Instagram Web.
- **`https://*.tiktok.com/*`:** Enables optional anonymous DM reading, Story/Profile viewing, typing indicator hiding, and online status hiding on TikTok Web.

## Changes & Contact

If this privacy policy is updated in a future release, the revised version and effective date will be published in the project repository and linked from the Chrome Web Store listing. For questions or support, please use the support link on the Chrome Web Store listing or open an issue in the source repository.

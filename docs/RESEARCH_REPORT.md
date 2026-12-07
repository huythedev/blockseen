# BlockSeen Research Report

**Research Date:** `2026-12-01` (Live verification recorded `2026-12-02`)  
**Extension Build:** `BlockSeen v0.1.0` (`VERIFIED (BOUNDED)` for tested `messenger.com` & `facebook.com` configuration)  
**Build Package:** `releases/blockseen-v0.1.0-verified.zip` (`SHA-256: 5ae8d15925592f07641e7f233d2d5f9a02c296e7da8abfdb93748bad5881cd9c`; pre-promotion tested build `releases/blockseen-v0.1.0-unverified.zip` `SHA-256: b77aac9ee34879772b4f7a1fe70c5b8a322b9760151fd07c8933a92130abeaff`)

---

## 1. Exact Reference Source Revisions Inspected

| Source | Exact Commit / Tag | Date | Role in Research |
| --- | --- | --- | --- |
| `Hendrizzzz/ghostify` (`v2.1.1` tag) | `86d7471` (`ab54baf` code, `0a9835c` #261, `6029f16` #246) | `2026-10-26` | Baseline verified extension build fixing Issue #145 (pre-enqueue receipt suppression) and Issue #259 (E2EE sender-ID normalization). |
| `Hendrizzzz/ghostify` (`status` check) | `02256c0` (PR #274) | `2026-11-15` | Latest merged maintainer live verification of Store `v2.1.1`. (PR #276 for `2026-11-30` remains open/unmerged.) |
| `Hendrizzzz/ghostify` (comparison commit) | `57668643de39cadefb907f5357f8e86e145a01f5` (PR #280) | `2026-11-30` | `v2.3.0` core changes adding Pause, policy hooks, and per-chat *"Let Seen through"* (live checks still pending). |
| `Hendrizzzz/ghostify` (`main` HEAD) | `e1ced81` (PR #282; `4a3661f` PR #281) | `2026-11-30` | Latest `main` tip (popup UI/i18n/docs only; no interception changes after `5766864`). |
| `mautrix/meta` (`main` HEAD) | `13c9976cfaca13dfbd583ce4aba36568aaf174e4` | `2026-12-01` | `pkg/messagix/socket/task.go`, `threads.go`, and `pkg/connector/handlematrix.go` protocol reference. |
| `beebeo` Gist | `41a9224d7d2eb701bf424809c885d8e9` | `2025-11-23` | Historical `MqttProtocolClient.publish` / `WebSocket` script analyzed for failure modes. |

---

## 2. Baseline Comparison: Ghostify `v2.1.1` vs `57668643de39cadefb907f5357f8e86e145a01f5` (`v2.3.0`)

1. **Interception Engine Parity:**
   - Between `v2.1.1` (`86d7471`) and `5766864` (`v2.3.0`), Ghostify made **no changes** to its underlying Meta module matchers or payload classifiers (`src/messenger_patch.js` changed by only 11 lines to consult `!isSuspended(...)`, and `src/utils/network.js` added `getPolicy().shouldHold(...)`).
   - Subsequent commits up to `HEAD` (`4a3661f`, `e1ced81`) modified only popup UI, `_locales`, toolbar menus, and privacy docs.
   - Open PR `#276` (`Verify Store v2.1.1 on 2026-11-30`) has **not** been merged, and `v2.3.0` has not yet recorded a merged live verification check.

2. **Why *"Let Seen through for this chat"* (`5766864`) Has an E2EE Proxy-Frame Race:**
   - In `5766864`, `src/core/thread-key.js` extracts `<platform>:<id>` strictly from `window.location.href` (`/t/<id>` or `/e2ee/t/<id>`).
   - However, Meta's encrypted proxy iframe runs at `https://www.fbsbx.com/maw_proxy_page/?__cci=...`, whose URL contains **no thread ID**.
   - Consequently, `src/core/runtime-state.js` (`if (env.isProxyFrame()) return true;`) suspends `msgSeen` across the **entire MAW proxy frame** whenever `letThrough` is active on the parent tab, while `src/content.js` polls `window.location.href` every `100ms` (`setInterval(checkRoute, 100)`).
   - As Ghostify's own `CHANGELOG.md` (`v2.3.0`) notes, switching out of an opted-in chat into another unread E2EE chat faster than `100ms` (or before the cross-process `GHOSTIFY_LETSEEN_END` -> background -> `GHOSTIFY_LETSEEN_STATE` message reaches the `fbsbx.com` frame) can leak a `Seen` receipt for the newly opened E2EE chat!
   - **BlockSeen Decision:** Omitted *"Let Seen through for this chat"* in v1. Safe support requires verifying the target thread key inside the intercepted payload/call arguments at decision time rather than relying on tab-level URL polling.

---

## 3. Separate Surface & Protocol Analysis

### 3.1 Why Historical Approaches (`beebeo` Gist & Broad Substring Blocking) Fail

- **Fake `thread_id` Rewriting (`beebeo` gist):** Rewrote `thread_id` to `uid` or `'1000000000000000'` using `String.fromCharCode` + regex over raw `Uint8Array` WebSocket frames.
  1. Changing string byte length (e.g. a 15-digit vs 16-digit ID) invalidates the MQTT v3.1.1 `remainingLength` varint header, causing `edge-chat` broker disconnects.
  2. `String.fromCharCode` + `.charCodeAt(0)` corrupts multi-byte UTF-8 characters.
  3. Sending mutated tasks to real/own thread IDs pollutes server task state and skips mixed batches (`!data.includes('\\"label\\":\\"46\\"')`).
  4. Misses E2EE (`MAW`) receipts completely.
- **Wire-Only Dropping Without Pre-Enqueue Suppression (Ghostify Issue #145):**
  - As confirmed in `mautrix/meta` (`pkg/messagix/socket/threads.go`), both `SendMessageTask` (`label: "46"`) and `ThreadMarkReadTask` (`label: "21"`) use **`queueName = strconv.FormatInt(t.ThreadId, 10)`** (the per-thread FIFO queue in Lightspeed/ReStore `pending_tasks`).
  - If `LSOptimisticMarkThreadReadV2` enqueues Task `21` into `pending_tasks` and the extension only drops the resulting WebSocket frame on the wire, Task `21` never receives a server acknowledgement. Subsequent `SendMessageTask`s (`label: "46"`) in that thread's queue stall permanently at **"Sending"**, and disabling the extension or reconnecting flushes the persisted Task `21`!
- **Broad Module Substring Matching (Ghostify Issue #259):**
  - Matching module names containing `"typing"` and `"send"` matched `MAWBridgeTypingIndicatorSenderId` (`"Sender"` contains `"send"`), causing `normalizeTypingIndicatorSenderId` to return `undefined` instead of an I64 pair `[high, low]`. Because `MAWBridgeNewMsgHandler` calls that normalizer when inserting decrypted messages into IndexedDB, E2EE chat history failed with *"Couldn't load chat"*.

### 3.2 Surface 1: `messenger.com` (`https://*.messenger.com/*`)
- **Focus / Visibility Trigger:** Messenger's React read hooks (`useMWPSafelyMarkThreadAsRead`, `useMAWMarkThreadAsRead`) gate automatic read marking on window focus (`document.hasFocus()` and window/document focus events). Consistent with the user's observation that an unfocused window can display incoming messages while keeping the conversation unread.
- **Lightspeed Read Path (Open & Hybrid Mailbox Sync):**
  - `LSOptimisticMarkThreadReadV2` updates local state via `LSMarkThreadRead` and enqueues Task `21` (`ThreadMarkRead`, `last_read_watermark_ts`, `sync_group: 1` for open threads or `sync_group: 95` for E2EE/hybrid mailbox watermark sync, or `104` for community groups) via `LSIssueNewTask`.
  - Notice that Ghostify `v2.1.1` gated its `LSOptimisticMarkThreadReadV2` pre-enqueue guard strictly to `isFacebookDotCom && !isMessengerDotCom`. In BlockSeen, we enable capability-checked pre-enqueue suppression (`queueName` non-empty string, exact I64 label `[0, 21]`, `typeof runtime.resolve === "function"` -> `runtime.resolve([])`) on **both** `messenger.com` and `facebook.com` top frames while tracking per-surface diagnostics separately and **never** claiming Task 21 alone covers E2EE sender receipts.
- **Direct Outgoing Receipt Exports:** `LSSendReadReceipt`, `LSSendReadReceiptStoredProcedure`, `SendReadReceipt`, `ReadReceiptMutation`, `SendReadReceiptMutation`.
- **Transport Layer:** Binary MQTT v3.1.1 `PUBLISH` packets over `wss://edge-chat.messenger.com/chat` (topic `"/ls_req"`), StreamController frames, `/ls_req`, and `/api/graphql/`.

### 3.3 Surface 2: Encrypted Conversations (`MAW` — Messenger over WhatsApp / Armadillo)
- **Protocol Separation (`mautrix/meta/pkg/connector/handlematrix.go` lines 591–640):**
  - For `ENCRYPTED_OVER_WA_ONE_TO_ONE` and `ENCRYPTED_OVER_WA_GROUP` threads, Meta performs **two distinct operations**:
    1. Lightspeed `ThreadMarkReadTask` (`label: "21"`, `sync_group: 95`) using `FBThreadKey` to sync the reader's own cross-device mailbox unread state.
    2. `E2EEClient.MarkRead(ctx, ids, timestamp, portalJID, messageSender)` over the WhatsApp multi-device E2EE protocol (`MAW`), which transmits the actual **sender-visible E2EE read receipt**!
  - This explains why a previous agent observed the local unread dot disappear and the inbox badge decrement from `4` to `3` upon opening an E2EE thread without establishing whether a sender-visible receipt was transmitted: local DB state (`LSMarkThreadRead` / `MAWMarkThreadAsReadTxns`), own-account `sync_group: 95` watermark sync, and sender-visible E2EE receipts are separate mechanisms.
- **Execution Contexts & Identified Hooks:**
  - Meta isolates MAW storage/workers either inside `https://www.fbsbx.com/maw_proxy_page/...` (`all_frames: true`) and/or inside a `DedicatedWorker` / `SharedWorker` reached via `Worker.prototype.postMessage` and `MessagePort.prototype.postMessage` (`SharedWorker.port` / `MessageChannel`).
  - **Preserved Native MAW Infrastructure:** `MAWMarkThreadAsReadScheduler`, `MAWMarkThreadAsReadTxns`, and `MAWMarkThreadAsReadUpToApi` remain 100% unwrapped so inbound receipts, cross-device read state, and IndexedDB transactions never deadlock.
  - **Preserved Native E2EE Helpers:** `MAWBridgeTypingIndicatorSenderId`, `MAWBridgeNewMsgHandler`, `MAWBridgeReceivedChatStateHandler`, `MAWSecureTypingState` remain 100% unwrapped (and BlockSeen implements zero typing/presence/story hooks).
  - **Targeted MAW Hooks:**
    1. Direct outgoing modules: `MAWBridgeSendReadReceipt`, `MAWSendReadReceipt`, `WAWebSendReadReceiptAction`.
    2. Headless `maw_proxy_page` leaf: `MAWMarkThreadAsRead` (`Promise.resolve(undefined)`) and `useMAWMarkThreadAsRead` (memoized callback wrapper resolving `Promise.resolve(undefined)`). On top-frame `messenger.com`/`facebook.com`, `MAWMarkThreadAsRead` neutralizes truthy `shouldSendReadReceipt`/`sendReadReceipt` flags while leaving local state untouched unless optional `preserveLocalUnread` is enabled.
    3. Worker/MessagePort bridge (`src/main/bridge-guard.js`): Drops outgoing `{ action: "sendReceipt", type: "read" | "read-self" }` and `markThreadAsRead` (`readReceipt: true`) commands while preserving `type: "delivery"` acks, history hydration (`openThreadHistory`, `hydrateOlderMessages`), and `Transferable` buffers/ports.

### 3.4 Surface 3: Desktop Facebook Messaging (`www.facebook.com`, `web.facebook.com`)
- Covers full-page `/messages/t/*`, `/messages/e2ee/t/*`, and feed Messenger popover / floating mini-chats, plus child `www.fbsbx.com/maw_proxy_page` frames.
- Non-messaging routes (e.g. `/watch`, Reels, Stories) keep native `document.hasFocus()` so media/ad players never stall; feed root `/` keeps a bounded `15s` startup grace and `5s` popover-button grace until `[role="grid"][aria-label="Chats"]` hydrates, then uses passive-unfocused mode (`document.hasFocus() === false` without suppressing focus events needed by mini-chat history loaders).
- Mobile Facebook (`m.facebook.com`, `mbasic.facebook.com`), Instagram, WhatsApp Web, and native apps are explicitly classified as **Unsupported**.

---

## 4. Assumptions & Unresolved Live Questions

Because no live authenticated browser/CDP session was attached in this CLI environment and sending test messages requires explicit user authorization, the following remain **hypotheses / open live questions** to confirm during live acceptance testing:

1. **Opaque/Binary Worker RPC inside Same-Origin MAW Workers:**
   - Chrome MV3 content scripts inject into Documents/Iframes (`messenger.com`, `facebook.com`, `www.fbsbx.com/maw_proxy_page`), not inside `DedicatedWorkerGlobalScope` or `SharedWorkerGlobalScope`.
   - If a current `messenger.com` rollout spawns a same-origin `SharedWorker` that opens `wss://web-chat-e2ee.facebook.com/ws/chat` **inside** the worker AND receives compact/numeric opcode RPCs over `MessagePort` that do not match JSON/named keys (and if focus interception + `window.__d` module hooks in the main/proxy frame missed a new caller), an E2EE receipt could escape `MessagePort` inspection. Live two-account sender-side testing (`GH-LIVE-E2EE`) is required to prove end-to-end E2EE suppression on the current Meta bundle.
2. **Focus Interception vs Pre-Enqueue Interception on Live `messenger.com` (Confirmed `2026-12-01` – `2026-12-02`):**
   - Live diagnostics confirmed **both** mechanisms independently:
     - With `Window Focus Interception` (`focusGuard`) **ON**: `document.hasFocus()` spoofed `false` (`144` checks), preventing Messenger from even initiating automatic read tasks (`0 receipt ops suppressed`).
     - With `Window Focus Interception` **OFF** and `Hide Seen` **ON**: Messenger updated in-memory local read state (`LSMarkThreadRead`), while BlockSeen suppressed the outgoing receipt before persistent enqueue—refreshing restored the unread dot on the reader side, and the independent sender side still showed **no Seen**.
   - Live module telemetry on `messenger.com` (`2026-12-01`) confirmed `LSOptimisticMarkThreadReadV2` hooked cleanly while `MAWBridgeTypingIndicatorSenderId`, `MAWBridgeNewMsgHandler`, `MAWBridgeReceivedChatStateHandler`, `MAWSecureTypingState`, `LSUpdateReadReceipt`, and `LSReceiveMarkThreadReadNative` remained native, and outgoing messages continued transitioning `Sending -> Sent` with all options ON.
3. **Replying While Protected:**
   - Sending a reply in a thread may cause Meta's server or recipient UI to infer/advance read state for that conversation even when standalone `Seen` tasks and bundled `should_send_read_receipt` flags are stripped. Live acceptance step 6 explicitly tests and records actual recipient-side behavior on reply.
4. **Same-Session Account Switching (Ghostify Issue #197):**
   - Switching Facebook/Messenger accounts inside the same browser profile without closing tabs can re-initialize worker/module state; this must be tested separately from two accounts in separate browser profiles.

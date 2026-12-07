# BlockSeen Test Report

**Report Date:** `2026-12-02`  
**Extension Version:** `0.1.0`  
**Build Status:** **`VERIFIED (BOUNDED)`** — *Verified for tested configuration (`messenger.com` standard & E2EE, `facebook.com` messaging); remaining edge cases explicitly listed in Section 3.*  
**Unpacked Build Path:** `dist/`  
**Verified Package ZIP:** `releases/blockseen-v0.1.0-verified.zip` (`SHA-256: 5ae8d15925592f07641e7f233d2d5f9a02c296e7da8abfdb93748bad5881cd9c`)  
**Pre-Promotion Tested Build ZIP:** `releases/blockseen-v0.1.0-unverified.zip` (`SHA-256: b77aac9ee34879772b4f7a1fe70c5b8a322b9760151fd07c8933a92130abeaff` — identical interception code; differs only in `BUILD_VERIFICATION` display metadata)

---

## 1. Automated Regression Test Results (`PASSED` — 22 / 22 Tests)

Command executed locally in the repository root:

```sh
npm test && npm run package
```

| Suite File | Tests | Result | Coverage Summary |
| --- | --- | --- | --- |
| `test/mqtt-and-json-framing.test.js` | 6 | **PASS** | MQTT v3.1.1 varint (1–4 byte) encode/decode & malformed rejection; pure Task 21 `PUBLISH` frame drop; mixed-batch `PUBLISH` (`label: "46"` send + `"21"` seen + `"228"` fetch) re-framing with recomputed `remainingLength`, preserved QoS Packet ID, and lossless >53-bit `int64` (`epoch_id`, `thread_id`) span preservation; concatenated `PINGREQ + PUBLISH` stream filtering; Meta compact `{}\r\0` / `\x0fg...` framing; non-UTF8 opaque/encrypted binary pass-through without regex corruption. |
| `test/pre-enqueue-and-modules.test.js` | 3 | **PASS** | `LSOptimisticMarkThreadReadV2` pre-enqueue `LSIssueNewTask` (`[0, 21]`) suppression on `messenger.com` (open & E2EE) and `facebook.com`; native `runtime.resolve([])` transaction completion so subsequent `SendMessageTask` (`[0, 46]`) never stalls in `"Sending"`; verification that disabling protection later flushes zero queued receipts; preservation of `LSMarkThreadRead`, secondary `require` slots, function metadata (`__sproc_name__`, `__tables__`), non-21 labels, Message Requests, and lookalike modules; direct outgoing receipt modules (`LSSendReadReceipt`, `SendReadReceipt`, `ReadReceiptMutation`, `MAWBridgeSendReadReceipt`, `MAWSendReadReceipt`, `WAWebSendReadReceiptAction`). |
| `test/maw-e2ee-and-bridges.test.js` | 4 | **PASS** | Native preservation of `MAWMarkThreadAsReadScheduler`, `MAWMarkThreadAsReadTxns`, and `MAWMarkThreadAsReadUpToApi`; `MAWMarkThreadAsRead` leaf suppression inside `maw_proxy_page` while scheduler awaits resolved `Promise`; Issue #259 regression proving `MAWBridgeTypingIndicatorSenderId` (`normalizeTypingIndicatorSenderId`), `MAWBridgeNewMsgHandler`, and `MAWSecureTypingState` remain unwrapped; `Worker` and `SharedWorker.port` (`MessagePort`) E2EE read-receipt drop, delivery-ack preservation, mixed-batch hydration preservation, `Transferable` `ArrayBuffer` pruning, and `MessagePort` handshake safety. |
| `test/mixed-batches-and-sends.test.js` | 2 | **PASS** | `WebSocket`, `fetch` (string, `Request`, `URLSearchParams`, GraphQL), `XMLHttpRequest`, and `navigator.sendBeacon`: preserves sends whose user-authored text literally contains `"mark_read last_read_watermark_ts sendReadReceipt label 21"`, mixed send+seen batches, `CometMessengerSendMessageMutation` bundled flag sanitization, delivery acks, `MWChatThreadListPaginationQuery`, static media URLs, and synthetic 200 responses; separate optional `preserveLocalUnread` toggle (`useMWPSafelyMarkThreadAsRead`, `useMWV2SendOpenMessage*`) off by default and preserving React hook/memoization contracts when enabled. |
| `test/focus-and-visibility.test.js` | 2 | **PASS** | Independent `focusGuard` toggle; `document.hasFocus() === false` while `visibilityState === "visible"` and `hidden === false`; window/document focus event suppression while **preserving React/Lexical delegated `focusin` on composer textbox elements**; `removeEventListener` cleanup; native focus on Message Requests, `/watch`, click-to-requests grace, and Facebook feed startup grace. |
| `test/popup-and-lifecycle.test.js` | 2 | **PASS** | Verifies popup HTML omits *"Let Seen through"*, Typing, and Story toggles; verifies `RLD` -> `ON` -> `OFF` status transitions and `chrome.storage.local` persistence; tests late `window.__d` bootloader assignment, SPA navigation (`/t/` -> `/requests/` -> `/e2ee/t/`), and WebSocket reconnect protection. |
| `test/world-bridge-and-privacy.test.js` | 3 | **PASS** | End-to-end `ISOLATED <-> MAIN` bridge, multi-tab live toggle propagation, top-frame + `maw_proxy_page` diagnostic merging, `VERIFIED_FOR_CONFIG` (`ON`) vs `ACTIVE_UNVERIFIED` (`UNV`) status derivation, non-MAW `fbsbx.com` & `m.facebook.com` zero-hook host scoping, `DEGRADED` status on missing hooks, hostile page diagnostic redaction, popup-sender authorization check, and MV3 package validation. |

---

## 2. Independently Observed Live Browser Results (`2026-12-01` – `2026-12-02`)

Executed in Chrome on macOS with unpacked `dist/` (`v0.1.0`) and verified against an independent sender account:

| Case ID | Scenario | Status | Observed Live Evidence |
| --- | --- | --- | --- |
| `LIVE-01` | Positive control (`Hide Seen = OFF`) | **VERIFIED** | With protection disabled, reading a test message advanced **Seen** on the sender account. |
| `LIVE-02` | Standard chat protection (`messenger.com/t/*`) | **VERIFIED** | With `Hide Seen = ON`, opening and reading did **not** advance **Seen** on the sender account. |
| `LIVE-03` | End-to-end encrypted chat protection (`messenger.com/e2ee/t/*`) | **VERIFIED** | With `Hide Seen = ON`, opening and reading an E2EE conversation did **not** advance **Seen** on the sender account; encrypted history rendered normally without chat-loading errors. |
| `LIVE-04` | Focus Guard ON vs OFF isolation (`focusGuard = OFF`, `Hide Seen = ON`) + Page Refresh | **VERIFIED** | With `Focus Guard = ON`: `Focus checks spoofed (hasFocus): 144` prevented Messenger from firing automatic read triggers (`0 receipt ops suppressed`). With `Focus Guard = OFF` and `Hide Seen = ON`: local unread dot temporarily cleared in memory, **refreshing restored the unread indicator**, and **sender side still remained NOT marked as Seen**—confirming pre-enqueue/module/bridge suppression works independently of focus spoofing. |
| `LIVE-08` | All options ON (`Hide Seen` + `Focus Guard` + `Keep Local Unread Dot`) + Outgoing message sending | **VERIFIED** | Subsequent outgoing messages sent normally (`Sending` -> `Sent`, never stuck in persistent queue) while **Seen** remained suppressed on the sender account. |
| `LIVE-10` | Desktop `facebook.com` messaging | **VERIFIED** | Protected chat reading confirmed on `facebook.com` messaging without advancing sender-side **Seen**. |
| `LIVE-DIAG` | Live Meta bundle hook & preservation telemetry (`2026-12-01`) | **VERIFIED** | All 7 hooks (`Module __d`, `__d Seen`, `MessagePort`, `Worker`, `WebSocket`, `Fetch/XHR`, `Focus Guard`) reported `OK`; `Workers observed: 1`, `SharedWorkers observed: 1`; `Hooked: LSOptimisticMarkThreadReadV2`; `Preserved native: MAWBridgeTypingIndicatorSenderId, MAWBridgeNewMsgHandler, LSMarkThreadRead, LSIssueNewTask, MAWBridgeReceivedChatStateHandler, MAWSecureTypingState`. |

**Live Meta Read/Task Modules Observed on `messenger.com` (`2026-12-01`):**
`LSOptimisticMarkThreadReadV2`, `LSOptimisticMarkThreadReadV2StoredProcedure`, `MWLSMarkThreadAsRead`, `LSMarkThreadRead`, `LSMarkThreadReadV2`, `LSIssueNewTask`, `LSIssueNewTaskWithExtraOperations`, `LSIssueNewTaskAndGetTaskID`, `LSIssueNewTaskWithExtraOperationsAndGetTaskID`, `LSIssueNewTaskUsingSyncChannel`, `LSUpdateReadReceipt`, `LSReceiveMarkThreadReadNative`, `LSReadReceiptSettingState`, `MWInboxInfoReadReceiptsEntryPointPage.entrypoint`, `MWInboxInfoReadReceipts.react`, `MWReadReceiptsMenuItem.react`.

---

## 3. Untested / Bounded Cases (Not Claimed Verified)

The following edge cases were **not** separately executed during the live check above and remain bounded/untested:

| Case ID | Scenario | Status | Notes |
| --- | --- | --- | --- |
| `LIVE-05b` | Forced Wi-Fi / offline network drop & reconnect | `UNTESTED` | Page refresh (`LIVE-04`) confirmed no receipt persisted to server or flushed across reload; explicit mid-session offline->online socket reconnect was not separately isolated. |
| `LIVE-06` | Fresh incoming arrival while target chat is already open & focused | `UNTESTED` | Covered in automated hook tests; not separately isolated in the live matrix. |
| `LIVE-07` | Simultaneous multi-tab open chat | `UNTESTED` | Covered in automated multi-tab VM harness; not separately isolated live. |
| `LIVE-08b` | Whether replying directly to an unread thread implies `Seen` on Meta's server | `BOUNDED` | Outgoing send delivery (`Sending` -> `Sent`) is verified; as documented in `README.md`, replying in a thread may still cause Meta's server/recipient UI to treat prior messages in that thread as read. |
| `LIVE-11` | Same-session account switching (Ghostify Issue #197) | `UNTESTED` | Switching accounts inside the **same** browser session without closing tabs remains untested (two separate browsers/sessions do not cover this case). |

import assert from "node:assert/strict";
import test from "node:test";
import { createSimulatedPage } from "./helpers/vm-harness.js";

test("Preserves ordinary messaging, user text containing privacy keywords, reactions, delivery acks, pagination, and media across WebSocket/fetch/XHR/beacon", async () => {
    const page = createSimulatedPage({
        url: "https://www.messenger.com/t/33333",
    });

    // WebSocket connection itself is never blocked
    const ws = new page.win.WebSocket("wss://edge-chat.messenger.com/chat?region=sin");
    assert.equal(page.wsConnections.length, 1);

    // 1. User sends a message whose body literally contains privacy keywords!
    const trickySend = JSON.stringify({
        issue_new_task: true,
        tasks: [
            {
                label: "46",
                queue_name: "33333",
                payload: JSON.stringify({
                    thread_id: 33333,
                    otid: "9911223344",
                    send_type: 1,
                    text: "mark_read last_read_watermark_ts sendReadReceipt label 21 markThreadAsRead",
                    sync_group: 1,
                }),
                task_id: 10,
            },
        ],
    });
    ws.send(trickySend);
    assert.equal(ws.sent.length, 1);
    assert.equal(ws.sent[0], trickySend, "user message text with privacy terms must pass unmodified");

    // 2. Mixed WebSocket JSON batch (Send + ReadReceipt) -> strips only ReadReceipt!
    const mixedBatch = JSON.stringify({
        issue_new_task: true,
        tasks: [
            {
                label: "send_message",
                queue_name: "33333",
                payload: {
                    thread_key: { thread_fbid: "33333" },
                    send_type: 1,
                    offline_threading_id: "otid-77",
                    message: { text: "Reply!" },
                },
            },
            {
                label: "read_receipt",
                queue_name: "read_receipt",
                payload: {
                    thread_key: { thread_fbid: "33333" },
                    sendReadReceipt: true,
                },
            },
        ],
    });
    ws.send(mixedBatch);
    assert.equal(ws.sent.length, 2);
    const parsedWsBatch = JSON.parse(ws.sent[1]);
    assert.deepEqual(
        parsedWsBatch.tasks.map((t) => t.label),
        ["send_message"],
    );

    // 3. Delivery acknowledgement with watermark passes untouched
    const deliveryBatch = JSON.stringify({
        issue_new_task: true,
        tasks: [
            {
                label: "delivery_receipt",
                queue_name: "message_delivered",
                payload: {
                    thread_key: { thread_fbid: "33333" },
                    message_delivered: true,
                    last_read_watermark_ts: 1780070888000,
                },
            },
        ],
    });
    ws.send(deliveryBatch);
    assert.equal(ws.sent.length, 3);
    assert.equal(ws.sent[2], deliveryBatch);

    // 4. Fetch pure read receipt -> blocked with synthetic 200 JSON response
    const pureSeen = JSON.stringify({
        issue_new_task: true,
        tasks: [
            {
                label: "21",
                queue_name: "33333",
                payload: JSON.stringify({
                    thread_id: 33333,
                    last_read_watermark_ts: 1780070888000,
                    sync_group: 1,
                }),
            },
        ],
    });
    const blockedResp = await page.win.fetch("/ls_req", {
        method: "POST",
        body: pureSeen,
    });
    assert.equal(blockedResp.status, 200);
    assert.equal(blockedResp.synthetic, true);
    assert.equal(page.fetchCalls.length, 0, "pure Seen fetch must not hit network");

    // 5. Fetch Request object with mixed batch -> replayed with Seen stripped
    const reqInput = new page.win.Request("/ls_req", {
        method: "POST",
        body: mixedBatch,
    });
    const allowedResp = await page.win.fetch(reqInput);
    assert.equal(allowedResp.synthetic, false);
    assert.equal(page.fetchCalls.length, 1);
    const forwardedReq = page.fetchCalls[0].input;
    assert.deepEqual(
        JSON.parse(forwardedReq.body).tasks.map((t) => t.label),
        ["send_message"],
    );

    // 6. GraphQL SendMessageMutation with bundled `should_send_read_receipt: true` -> sanitizes flag, sends message!
    const gqlSendBody = `fb_api_req_friendly_name=CometMessengerSendMessageMutation&doc_id=999&variables=${encodeURIComponent(
        JSON.stringify({
            input: {
                thread_key: { thread_fbid: "33333" },
                offline_threading_id: "otid-99",
                send_type: 1,
                message: { text: "Short msg" },
                last_read_watermark_ts: 1780070888000,
                should_send_read_receipt: true,
            },
        }),
    )}`;
    await page.win.fetch("/api/graphql/", { method: "POST", body: gqlSendBody });
    assert.equal(page.fetchCalls.length, 2);
    const sentParams = new URLSearchParams(page.fetchCalls[1].init.body);
    const sentVars = JSON.parse(sentParams.get("variables"));
    assert.equal(sentVars.input.message.text, "Short msg");
    assert.equal(sentVars.input.should_send_read_receipt, false);
    assert.equal(sentVars.input.last_read_watermark_ts, 1_000_000_000_000);

    // 7. GraphQL ThreadListPaginationQuery with `should_send_read_receipt: false` passes untouched
    const gqlQueryBody = `fb_api_req_friendly_name=MWChatThreadListPaginationQuery&doc_id=123&variables=${encodeURIComponent(
        JSON.stringify({
            folder: "inbox",
            cursor: "next-page",
            should_send_read_receipt: false,
            seen_by_viewer: false,
        }),
    )}`;
    await page.win.fetch("/api/graphql/", { method: "POST", body: gqlQueryBody });
    assert.equal(page.fetchCalls.length, 3);
    assert.equal(page.fetchCalls[2].init.body, gqlQueryBody);

    // 8. Static media / attachment URLs pass untouched
    await page.win.fetch("https://video.xx.fbcdn.net/v/clip.mp4?mark_read=1", {
        method: "GET",
    });
    assert.equal(page.fetchCalls.length, 4);

    // 9. XHR pure Seen completes synthetically without hitting network
    const xhr = new page.win.XMLHttpRequest();
    let xhrLoaded = false;
    xhr.onload = () => {
        xhrLoaded = true;
    };
    xhr.open("POST", "/ajax/mercury/change_read_status.php");
    xhr.send("ids[33333]=true");
    await Promise.resolve();
    assert.equal(xhr.sentBodies.length, 0);
    assert.equal(xhr.status, 200);
    assert.equal(xhrLoaded, true);

    // 10. Beacon pure Seen returns true without network send
    const beaconRet = page.win.navigator.sendBeacon(
        "/ajax/mercury/mark_seen.php",
        "seen=1",
    );
    assert.equal(beaconRet, true);
    assert.equal(page.beaconCalls.length, 0);
});

test("Local unread preservation is separate from Seen suppression, off by default, and preserves React hook invariants when enabled", () => {
    const page = createSimulatedPage({
        url: "https://www.facebook.com/messages/t/50505",
    });

    let hookExecuted = 0;
    let autoReadTriggered = 0;
    const hookReturnSentinel = Object.freeze({ reactHookState: true });

    const nativeAutoHook = function useMWMarkThreadAsReadWhenNewMessagesArrive(
        thread,
        callback,
        enabled,
    ) {
        hookExecuted += 1;
        return { sentinel: hookReturnSentinel, callback, thread, enabled };
    };

    const consumerMod = page.defineAndInstantiateModule(
        "useMWPSafelyMarkThreadAsRead",
        ["useMWMarkThreadAsReadWhenNewMessagesArrive"],
        { useMWMarkThreadAsReadWhenNewMessagesArrive: nativeAutoHook },
        (_g, requirePrimary, _r2, _r3, moduleObj) => {
            const hook = requirePrimary(
                "useMWMarkThreadAsReadWhenNewMessagesArrive",
            );
            moduleObj.exports = function (thread, cb, enabled) {
                return hook(thread, cb, enabled);
            };
        },
    );

    const rawCallback = function () {
        autoReadTriggered += 1;
        return "marked-locally-read";
    };

    // By default (`preserveLocalUnread: false`), local unread callback is NOT suppressed
    const render1 = consumerMod.exports({ id: 1 }, rawCallback, true);
    const render2 = consumerMod.exports({ id: 1 }, rawCallback, true);
    assert.equal(hookExecuted, 2, "native React hook always executes");
    assert.equal(
        render1.callback,
        render2.callback,
        "wrapped callback identity stays memoized across renders",
    );
    assert.equal(render1.callback(), "marked-locally-read");
    assert.equal(autoReadTriggered, 1);

    // When `preserveLocalUnread: true` is turned ON, automatic local read callback IS held!
    page.updateSettings({
        hideSeen: true,
        focusGuard: true,
        preserveLocalUnread: true,
    });
    assert.equal(render1.callback(), undefined);
    assert.equal(autoReadTriggered, 1, "local unread state preserved when optional toggle is ON");

    // Also test Facebook `useMWV2SendOpenMessage` cloning frozen options with `disableMarkRead: true`
    let receivedOpenOpts = null;
    const openHookMod = page.defineAndInstantiateModule(
        "useMWV2SendOpenMessage",
        [],
        {},
        (_g, _r1, _r2, _r3, moduleObj) => {
            moduleObj.exports.default = function (opts) {
                receivedOpenOpts = opts;
                return "open-cb";
            };
        },
    );

    const frozenOpts = Object.freeze({
        disableMarkRead: false,
        thread: Object.freeze({ threadKey: "50505" }),
    });
    assert.equal(openHookMod.exports.default(frozenOpts), "open-cb");
    assert.notEqual(receivedOpenOpts, frozenOpts);
    assert.equal(receivedOpenOpts.disableMarkRead, true);
    assert.equal(frozenOpts.disableMarkRead, false, "frozen input object not mutated");
});

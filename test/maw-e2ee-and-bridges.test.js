import assert from "node:assert/strict";
import test from "node:test";
import { createSimulatedPage } from "./helpers/vm-harness.js";

test("Preserves MAWMarkThreadAsReadScheduler, MAWMarkThreadAsReadTxns, and MAWMarkThreadAsReadUpToApi natively across all surfaces", async () => {
    for (const url of [
        "https://www.messenger.com/e2ee/t/55555",
        "https://www.facebook.com/messages/e2ee/t/55555",
        "https://www.fbsbx.com/maw_proxy_page/?__cci=test",
    ]) {
        for (const modName of [
            "MAWMarkThreadAsReadScheduler",
            "MAWMarkThreadAsReadTxns",
            "MAWMarkThreadAsReadUpToApi",
        ]) {
            const page = createSimulatedPage({ url });
            const calls = [];
            const sentinel = Object.freeze({ ok: true, modName });

            const mod = page.defineAndInstantiateModule(
                modName,
                [],
                {},
                (_g, _r1, _r2, _r3, moduleObj) => {
                    moduleObj.exports.default = function (payload) {
                        calls.push({ thisArg: this, payload });
                        return sentinel;
                    };
                },
            );

            const arg = Object.freeze({ inboundSync: true, threadKey: [0, 55555] });
            assert.equal(mod.exports.default(arg), sentinel);
            assert.equal(calls.length, 1, `${modName} on ${url} must remain native`);
            assert.equal(calls[0].payload, arg);
        }
    }
});

test("MAW proxy suppresses MAWMarkThreadAsRead leaf while keeping MAWMarkThreadAsReadScheduler orchestration native", async () => {
    const page = createSimulatedPage({
        url: "https://www.fbsbx.com/maw_proxy_page/?__cci=test",
    });

    let schedulerRuns = 0;
    let leafRuns = 0;

    const leafExports = {
        async markThreadAsReadImpl() {
            leafRuns += 1;
            return "leaf-sent-receipt";
        },
    };

    const schedulerMod = page.defineAndInstantiateModule(
        "MAWMarkThreadAsReadScheduler",
        ["MAWMarkThreadAsRead"],
        { MAWMarkThreadAsRead: leafExports },
        (_g, requirePrimary, _r2, _r3, moduleObj) => {
            const leaf = requirePrimary("MAWMarkThreadAsRead");
            moduleObj.exports.schedule = async function (threadJid, ts) {
                schedulerRuns += 1;
                await leaf.markThreadAsReadImpl(threadJid, ts);
                return "scheduler-finished";
            };
        },
    );

    const res = await schedulerMod.exports.schedule("10001@msgr", 1780070888);
    assert.equal(res, "scheduler-finished", "scheduler promise completes cleanly");
    assert.equal(schedulerRuns, 1, "scheduler runs natively");
    assert.equal(leafRuns, 0, "MAW proxy leaf read receipt call is suppressed");
});

test("Preserves MAWBridgeTypingIndicatorSenderId and encrypted history hydration (Issue #259 regression)", async () => {
    for (const url of [
        "https://www.messenger.com/e2ee/t/88888",
        "https://www.facebook.com/messages/e2ee/t/88888",
        "https://www.fbsbx.com/maw_proxy_page/?__cci=test",
    ]) {
        const page = createSimulatedPage({ url });
        const i64SenderId = Object.freeze([0, 88888]);
        const normalizerFn = function normalizeTypingIndicatorSenderId(raw) {
            return raw === "88888" ? i64SenderId : null;
        };

        const senderHelperMod = page.defineAndInstantiateModule(
            "MAWBridgeTypingIndicatorSenderId",
            [],
            {},
            (_g, _r1, _r2, _r3, _m, exportsObj) => {
                exportsObj.normalizeTypingIndicatorSenderId = normalizerFn;
            },
        );

        assert.equal(
            senderHelperMod.exports.normalizeTypingIndicatorSenderId,
            normalizerFn,
            "normalizeTypingIndicatorSenderId must never be wrapped or matched by 'send'",
        );

        const newMsgHandlerMod = page.defineAndInstantiateModule(
            "MAWBridgeNewMsgHandler",
            ["MAWBridgeTypingIndicatorSenderId"],
            { MAWBridgeTypingIndicatorSenderId: senderHelperMod.exports },
            (_g, requirePrimary, _r2, _r3, _m, exportsObj) => {
                exportsObj.hydrateEncryptedHistory = function () {
                    const helper = requirePrimary("MAWBridgeTypingIndicatorSenderId");
                    const id = helper.normalizeTypingIndicatorSenderId("88888");
                    return { hydratedSenderLow: id[1] };
                };
            },
        );

        assert.deepEqual(newMsgHandlerMod.exports.hydrateEncryptedHistory(), {
            hydratedSenderLow: 88888,
        });

        // Also check MAWSecureTypingState return contract stays untouched
        const secureStateMod = page.defineAndInstantiateModule(
            "MAWSecureTypingState",
            [],
            {},
            (_g, _r1, _r2, _r3, moduleObj) => {
                moduleObj.exports.default = (payload) => Promise.resolve({ ok: true, payload });
            },
        );
        const ack = await secureStateMod.exports.default({ ciphertext: "enc" });
        assert.equal(ack.ok, true);
    }
});

test("Worker and SharedWorker/MessagePort bridges drop E2EE read receipts, preserve delivery acks, sanitize mixed batches, and handle Transferables safely", () => {
    const page = createSimulatedPage({
        url: "https://www.messenger.com/e2ee/t/44444",
    });

    const worker = new page.win.Worker("https://www.messenger.com/worker.js");
    const shared = new page.win.SharedWorker(
        "https://www.messenger.com/shared-worker.js",
        { type: "module" },
    );

    // 1. Dedicated E2EE read receipt stanza over SharedWorker MessagePort -> dropped
    shared.port.postMessage({
        action: "sendReceipt",
        type: "read",
        chatJid: "44444@msgr",
        messageIds: ["msg-1", "msg-2"],
    });
    assert.equal(page.portPosts.length, 0, "E2EE read receipt over SharedWorker port must be dropped");

    // 2. E2EE delivery receipt stanza over SharedWorker MessagePort -> preserved!
    const deliveryMsg = {
        action: "sendReceipt",
        type: "delivery",
        chatJid: "44444@msgr",
        messageIds: ["msg-3"],
    };
    shared.port.postMessage(deliveryMsg);
    assert.equal(page.portPosts.length, 1, "E2EE delivery receipt must pass through");
    assert.deepEqual(page.portPosts[0].message, deliveryMsg);

    // 3. Mixed batch over Dedicated Worker with Transferable ArrayBuffer on retained item -> sanitized safely!
    const historyBuf = new ArrayBuffer(16);
    const seenBuf = new ArrayBuffer(8);
    worker.postMessage(
        [
            {
                label: "openThreadHistory",
                thread_key: "44444",
                binaryChunk: historyBuf,
            },
            {
                label: "markThreadAsRead",
                thread_key: "44444",
                readReceipt: true,
                unusedBuf: seenBuf,
            },
            {
                label: "hydrateOlderMessages",
                parent_thread_key: "44444",
                cursor: "cur-1",
            },
        ],
        [historyBuf, seenBuf],
    );

    assert.equal(page.workerPosts.length, 1);
    assert.deepEqual(
        Array.from(page.workerPosts[0].message, (item) => item.label),
        ["openThreadHistory", "hydrateOlderMessages"],
        "mixed worker batch removes markThreadAsRead while keeping history hydration",
    );
    assert.deepEqual(
        Array.from(page.workerPosts[0].transfer),
        [historyBuf],
        "prunes removed seenBuf from transfer list while preserving retained historyBuf",
    );

    // 4. Port-handshake message carrying a transferred MessagePort is NEVER dropped even if named ambiguously
    const handshakePort = new page.PageMessagePort("maw-bridge-channel");
    worker.postMessage(
        { command: "markRead", initBridge: true, port: handshakePort },
        [handshakePort],
    );
    assert.equal(
        page.workerPosts.length,
        2,
        "MessagePort channel initialization must never be dropped",
    );
});

import assert from "node:assert/strict";
import test from "node:test";
import { createSimulatedPage } from "./helpers/vm-harness.js";

function installOptimisticReadConsumerFixture(page, options = {}) {
    const consumerName = options.consumerName || "LSOptimisticMarkThreadReadV2";
    const depName = options.depName || "LSIssueNewTask";
    const nativeThis = Object.freeze({ role: "ls-runtime-this" });
    const nativeResult = Object.freeze({ role: "ls-runtime-result" });
    const tables = Object.freeze(["pending_tasks"]);

    const localMarkReadCalls = [];
    const issueNewTaskCalls = [];
    const persistentQueue = [];
    const deliveredSends = [];

    const nativeIssueNewTask = function issueNewTask(...args) {
        issueNewTaskCalls.push({ thisArg: this, args });
        if (options.throwError) throw options.throwError;
        persistentQueue.push({
            queueName: args[0],
            label: args[1],
            payload: args[2],
        });
        const rt = args[args.length - 1];
        return typeof rt?.resolve === "function" ? rt.resolve([]) : nativeResult;
    };

    Object.defineProperties(nativeIssueNewTask, {
        __sproc_name__: {
            configurable: true,
            value: "LSIssueNewTaskStoredProcedure",
        },
        __tables__: {
            configurable: true,
            value: tables,
        },
    });

    const nativeLocalRead = function lsMarkThreadRead(watermark, threadKey, rt) {
        localMarkReadCalls.push({ thisArg: this, watermark, threadKey });
        return rt.resolve([]);
    };

    let secondaryRequireRef = null;
    let capturedLeafRef = null;

    const mod = page.defineAndInstantiateModule(
        consumerName,
        ["LSMarkThreadRead", depName],
        {
            LSMarkThreadRead: nativeLocalRead,
            [depName]: nativeIssueNewTask,
        },
        function (_g, requirePrimary, requireSecondary, _reqTertiary, moduleObj) {
            secondaryRequireRef = requireSecondary;
            moduleObj.exports = function optimisticMarkRead(
                threadKey,
                watermark,
                runtime,
                overrideLeafRuntime = runtime,
            ) {
                const leaf = requirePrimary(depName);
                capturedLeafRef = leaf;
                const localSibling = requirePrimary("LSMarkThreadRead");
                const queueName =
                    options.queueName !== undefined
                        ? options.queueName
                        : threadKey.join(":");
                const label = options.taskLabel ?? Object.freeze([0, 21]);
                const payload = JSON.stringify({
                    thread_id: threadKey,
                    last_read_watermark_ts: watermark,
                    sync_group: options.syncGroup ?? 1,
                });

                return runtime.seq([
                    () =>
                        runtime.storedProcedure(
                            localSibling,
                            watermark,
                            threadKey,
                            runtime,
                        ),
                    () =>
                        runtime.storedProcedure(
                            leaf,
                            queueName,
                            label,
                            payload,
                            undefined,
                            overrideLeafRuntime,
                        ),
                    () => runtime.resolve([]),
                ]);
            };
        },
    );

    function createRuntime() {
        const resolvedValues = [];
        const runtime = {
            resolve(val) {
                resolvedValues.push(val);
                return nativeResult;
            },
            seq(steps) {
                let last;
                for (const fn of steps) last = fn();
                return last;
            },
            storedProcedure(proc, ...args) {
                return Reflect.apply(proc, nativeThis, args);
            },
        };
        return { runtime, resolvedValues, nativeResult };
    }

    function enqueueOutgoingMessage(threadKey, text = "Hello") {
        persistentQueue.push({
            queueName: threadKey.join(":"),
            label: [0, 46],
            payload: JSON.stringify({ text }),
        });
    }

    /**
     * Simulates Lightspeed per-thread FIFO queue drain: if an unacknowledged
     * Task 21 sits at the head of `queueName` (because it was only dropped on
     * the WebSocket wire after persistent enqueue), subsequent Task 46 sends
     * stall in "Sending"!
     */
    function drainQueueWithWireGuard(threadKey, wireDropsTask21 = true) {
        const q = threadKey.join(":");
        while (true) {
            const idx = persistentQueue.findIndex((t) => t.queueName === q);
            if (idx < 0) break;
            const head = persistentQueue[idx];
            if (wireDropsTask21 && head.label[1] === 21) {
                // Stalled waiting for server ACK of Task 21!
                break;
            }
            persistentQueue.splice(idx, 1);
            if (head.label[1] === 46) {
                deliveredSends.push(head);
            }
        }
    }

    return {
        mod,
        nativeIssueNewTask,
        nativeThis,
        nativeResult,
        tables,
        localMarkReadCalls,
        issueNewTaskCalls,
        persistentQueue,
        deliveredSends,
        get secondaryRequireRef() {
            return secondaryRequireRef;
        },
        get capturedLeafRef() {
            return capturedLeafRef;
        },
        createRuntime,
        enqueueOutgoingMessage,
        drainQueueWithWireGuard,
    };
}

test("Pre-enqueue suppression stops Task 21 before persistent queue on BOTH messenger.com and facebook.com without stalling subsequent sends", () => {
    for (const url of [
        "https://www.messenger.com/t/998877",
        "https://www.messenger.com/e2ee/t/998877",
        "https://www.facebook.com/messages/t/998877",
    ]) {
        const page = createSimulatedPage({ url });
        const fx = installOptimisticReadConsumerFixture(page, {
            syncGroup: url.includes("e2ee") ? 95 : 1,
        });
        const threadKey = Object.freeze([0, 998877]);
        const watermark = Object.freeze([0, 1780070888]);
        const { runtime, resolvedValues, nativeResult } = fx.createRuntime();

        const ret = fx.mod.exports(threadKey, watermark, runtime);
        assert.equal(ret, nativeResult, `${url}: transaction must return native result`);
        assert.equal(fx.localMarkReadCalls.length, 1, `${url}: local LSMarkThreadRead stays native`);
        assert.equal(fx.issueNewTaskCalls.length, 0, `${url}: Task 21 never reaches LSIssueNewTask`);
        assert.equal(fx.persistentQueue.length, 0, `${url}: persistent queue stays empty`);
        assert.equal(resolvedValues.length, 3, `${url}: all 3 sequence steps resolve cleanly`);
        assert.equal(Array.isArray(resolvedValues[1]), true);
        assert.equal(resolvedValues[1].length, 0);

        // Metadata on wrapped storedProcedure leaf is preserved
        assert.equal(fx.capturedLeafRef.name, fx.nativeIssueNewTask.name);
        assert.equal(fx.capturedLeafRef.length, fx.nativeIssueNewTask.length);
        assert.equal(fx.capturedLeafRef.__sproc_name__, "LSIssueNewTaskStoredProcedure");
        assert.equal(fx.capturedLeafRef.__tables__, fx.tables);
        assert.equal(
            fx.secondaryRequireRef("LSIssueNewTask"),
            fx.nativeIssueNewTask,
            "unrelated require slots retain native LSIssueNewTask",
        );

        // Subsequent message send on the SAME thread queue progresses immediately (never stuck at Sending!)
        fx.enqueueOutgoingMessage(threadKey, "Follow-up reply");
        fx.drainQueueWithWireGuard(threadKey, true);
        assert.equal(fx.deliveredSends.length, 1);

        // Disabling protection or reconnecting later flushes ZERO old suppressed receipts!
        page.updateSettings({ hideSeen: false });
        fx.drainQueueWithWireGuard(threadKey, false);
        assert.equal(
            fx.persistentQueue.length,
            0,
            "disabling Hide Seen later must not flush any queued receipt from while protection was enabled",
        );
    }
});

test("Pre-enqueue guard preserves native execution when Hide Seen is off, on Message Requests, or for non-21 labels", () => {
    const threadKey = Object.freeze([0, 123456]);
    const watermark = Object.freeze([0, 1780070999]);

    // 1. Settings OFF
    const offPage = createSimulatedPage({
        url: "https://www.messenger.com/t/123456",
        settings: { hideSeen: false, focusGuard: true, preserveLocalUnread: false },
    });
    const offFx = installOptimisticReadConsumerFixture(offPage);
    offFx.mod.exports(threadKey, watermark, offFx.createRuntime().runtime);
    assert.equal(offFx.issueNewTaskCalls.length, 1);
    assert.equal(offFx.issueNewTaskCalls[0].thisArg, offFx.nativeThis);

    // 2. Message Requests route
    const reqPage = createSimulatedPage({
        url: "https://www.messenger.com/requests/t/123456",
    });
    const reqFx = installOptimisticReadConsumerFixture(reqPage);
    reqFx.mod.exports(threadKey, watermark, reqFx.createRuntime().runtime);
    assert.equal(reqFx.issueNewTaskCalls.length, 1);

    // 3. Non-21 task labels (e.g. Task 46 send `[0, 46]`)
    for (const label of [[0, 46], [1, 21], "21", 21]) {
        const p = createSimulatedPage({ url: "https://www.messenger.com/t/123456" });
        const fx = installOptimisticReadConsumerFixture(p, { taskLabel: label });
        fx.mod.exports(threadKey, watermark, fx.createRuntime().runtime);
        assert.equal(
            fx.issueNewTaskCalls.length,
            1,
            `non-21 label ${JSON.stringify(label)} must pass natively`,
        );
    }

    // 4. Lookalike module name (`LSOptimisticMarkThreadReadV2Analytics`) is untouched
    const lookalikePage = createSimulatedPage({
        url: "https://www.messenger.com/t/123456",
    });
    const lookalikeFx = installOptimisticReadConsumerFixture(lookalikePage, {
        consumerName: "LSOptimisticMarkThreadReadV2Analytics",
    });
    lookalikeFx.mod.exports(threadKey, watermark, lookalikeFx.createRuntime().runtime);
    assert.equal(lookalikeFx.issueNewTaskCalls.length, 1);
});

test("Direct outgoing read-receipt modules suppress outgoing exports while preserving helper exports and async contracts", async () => {
    for (const modName of [
        "LSSendReadReceipt",
        "LSSendReadReceiptStoredProcedure",
        "SendReadReceipt",
        "ReadReceiptMutation",
        "MAWBridgeSendReadReceipt",
        "MAWSendReadReceipt",
        "WAWebSendReadReceiptAction",
    ]) {
        const page = createSimulatedPage({
            url: "https://www.messenger.com/e2ee/t/77777",
        });
        let sendCount = 0;
        let helperCount = 0;

        const mod = page.defineAndInstantiateModule(
            modName,
            [],
            {},
            (_g, _r1, _r2, _r3, _m, exportsObj) => {
                exportsObj.default = async function sendReadReceiptAsync(arg) {
                    sendCount += 1;
                    return { sent: arg };
                };
                exportsObj.sendReadReceipt = function sendReadReceiptSync(arg) {
                    sendCount += 1;
                    return { sent: arg };
                };
                exportsObj.parseIncomingReceipt = function parseIncomingReceipt(x) {
                    helperCount += 1;
                    return { parsed: x };
                };
            },
        );

        // Blocked while Hide Seen is ON
        const asyncRet = mod.exports.default("thread-1");
        assert.ok(asyncRet && typeof asyncRet.then === "function", `${modName}: async default export retains thenable return`);
        assert.equal(await asyncRet, undefined);
        assert.equal(mod.exports.sendReadReceipt("thread-1"), undefined);
        assert.equal(sendCount, 0, `${modName}: outgoing receipt calls suppressed`);

        // Non-outgoing helper export stays 100% native
        assert.deepEqual(mod.exports.parseIncomingReceipt("ack-9"), { parsed: "ack-9" });
        assert.equal(helperCount, 1);

        // Restores native behavior live when Hide Seen is toggled OFF
        page.updateSettings({ hideSeen: false });
        assert.deepEqual(await mod.exports.default("thread-1"), { sent: "thread-1" });
        assert.deepEqual(mod.exports.sendReadReceipt("thread-1"), { sent: "thread-1" });
        assert.equal(sendCount, 2);
    }
});

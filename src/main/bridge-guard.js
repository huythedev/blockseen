/**
 * Worker & MessagePort (`SharedWorker.port`, `MessageChannel` MAW bridges)
 * interception layer.
 *
 * Why this layer is essential for E2EE / MAW:
 * Chrome Manifest V3 content scripts execute in document/frame contexts, not
 * inside `DedicatedWorkerGlobalScope` or `SharedWorkerGlobalScope`. When Meta's
 * MAW (Messenger over WhatsApp / Armadillo) client dispatches an outgoing read
 * receipt to its backend worker, the command crosses `Worker.prototype.postMessage`
 * or `MessagePort.prototype.postMessage` (from `messenger.com`, `facebook.com`,
 * or `www.fbsbx.com/maw_proxy_page`).
 *
 * Safety invariants:
 * - Never hijack `Worker` or `SharedWorker` script URLs with synthetic `blob:`
 *   wrappers (which break module-worker relative imports and Meta CSP).
 * - Preserve `Transferable` lists, pruning only transferables removed with a
 *   sanitized sub-item so `DataCloneError` never occurs.
 * - Preserve message sends, encrypted history hydration, and delivery acks.
 */

import { sanitizeStructuredValue } from "../shared/classifier.js";
import {
    extractBinaryDescriptor,
    sanitizeBinaryFrame,
} from "../shared/mqtt-framing.js";

export function installBridgeGuard(win, state) {
    if (!win || win.__BLOCKSEEN_BRIDGE_GUARD_INSTALLED__) {
        return false;
    }
    win.__BLOCKSEEN_BRIDGE_GUARD_INSTALLED__ = true;

    // Passively observe Worker / SharedWorker construction for live diagnostics
    // without modifying script URLs or constructor behavior.
    observeWorkerConstructor(win, "Worker", () =>
        state.increment("workersObserved"),
    );
    observeWorkerConstructor(win, "SharedWorker", () =>
        state.increment("sharedWorkersObserved"),
    );

    const workerOk = wrapPostMessagePrototype(
        win.Worker?.prototype,
        state,
    );
    const portOk = wrapPostMessagePrototype(
        win.MessagePort?.prototype,
        state,
    );

    state.setHookHealth("workerBridgeHooked", workerOk);
    state.setHookHealth("messagePortBridgeHooked", portOk);
    return workerOk || portOk;
}

function observeWorkerConstructor(win, ctorName, onConstruct) {
    const NativeCtor = win[ctorName];
    if (typeof NativeCtor !== "function" || NativeCtor.__blockseenObserved) {
        return;
    }
    try {
        win[ctorName] = new Proxy(NativeCtor, {
            get(target, prop, receiver) {
                if (prop === "__blockseenObserved") return true;
                return Reflect.get(target, prop, receiver);
            },
            construct(target, args, newTarget) {
                onConstruct();
                return Reflect.construct(target, args, newTarget);
            },
        });
    } catch (_err) {
        // Non-fatal if environment freezes Worker constructor
    }
}

function wrapPostMessagePrototype(proto, state) {
    if (
        !proto ||
        typeof proto.postMessage !== "function" ||
        proto.postMessage.__blockseenPostMessageWrapped
    ) {
        return Boolean(proto?.postMessage?.__blockseenPostMessageWrapped);
    }

    const nativePostMessage = proto.postMessage;

    const wrapped = new Proxy(nativePostMessage, {
        get(target, prop, receiver) {
            if (prop === "__blockseenPostMessageWrapped") return true;
            return Reflect.get(target, prop, receiver);
        },
        apply(target, thisArg, args) {
            if (!state.shouldInterceptAny()) {
                return Reflect.apply(target, thisArg, args);
            }

            const policy = state.getInterceptionPolicy();
            const sanitizeWithPolicy = (val, depth = 0) =>
                sanitizeStructuredValue(val, depth, policy);
            const message = args[0];
            const transferOrOptions = args[1];

            // 1. Binary frame (`ArrayBuffer` / `Uint8Array`) over Worker/MessagePort
            if (extractBinaryDescriptor(message)) {
                const binRes = sanitizeBinaryFrame(message, sanitizeWithPolicy);
                if (binRes.blockedAll) {
                    state.increment("bridgeMessagesBlocked");
                    state.recordBlockedCategory?.(binRes.category);
                    return undefined;
                }
                if (binRes.changed) {
                    state.increment("bridgeMessagesSanitized");
                    state.recordBlockedCategory?.(binRes.category);
                    return forwardWithSafeTransfer(
                        target,
                        thisArg,
                        binRes.value,
                        transferOrOptions,
                    );
                }
                return Reflect.apply(target, thisArg, args);
            }

            // 2. Structured JS object / array / JSON string over Worker/MessagePort
            const structRes = sanitizeWithPolicy(message, 0);
            if (structRes.blockedAll) {
                // If original call carried MessagePort transferables (e.g. channel handshake),
                // never drop a port-handshake message!
                if (containsTransferredMessagePort(transferOrOptions, thisArg)) {
                    state.increment("unsafeBlocksSkipped");
                    return Reflect.apply(target, thisArg, args);
                }
                state.increment("bridgeMessagesBlocked");
                state.recordBlockedCategory?.(structRes.category);
                return undefined;
            }
            if (structRes.changed) {
                state.increment("bridgeMessagesSanitized");
                state.recordBlockedCategory?.(structRes.category);
                return forwardWithSafeTransfer(
                    target,
                    thisArg,
                    structRes.value,
                    transferOrOptions,
                );
            }

            return Reflect.apply(target, thisArg, args);
        },
    });

    try {
        proto.postMessage = wrapped;
        return true;
    } catch (_err) {
        return false;
    }
}

function getTransferList(transferOrOptions) {
    if (!transferOrOptions) return null;
    if (Array.isArray(transferOrOptions)) {
        return transferOrOptions.length > 0 ? transferOrOptions : null;
    }
    if (
        typeof transferOrOptions === "object" &&
        Array.isArray(transferOrOptions.transfer) &&
        transferOrOptions.transfer.length > 0
    ) {
        return transferOrOptions.transfer;
    }
    return null;
}

function containsTransferredMessagePort(transferOrOptions) {
    const list = getTransferList(transferOrOptions);
    if (!list) return false;
    return list.some((item) => {
        const tag = Object.prototype.toString.call(item);
        return (
            tag === "[object MessagePort]" ||
            typeof item?.postMessage === "function"
        );
    });
}

function valueReferencesTransferable(value, target, depth = 0, seen = new Set()) {
    if (value === target) return true;
    if (!value || typeof value !== "object" || depth > 8) return false;
    if (ArrayBuffer.isView(value) && value.buffer === target) return true;
    if (seen.has(value)) return false;
    seen.add(value);

    if (Array.isArray(value)) {
        return value.some((v) =>
            valueReferencesTransferable(v, target, depth + 1, seen),
        );
    }
    for (const k of Object.keys(value)) {
        if (valueReferencesTransferable(value[k], target, depth + 1, seen)) {
            return true;
        }
    }
    return false;
}

function forwardWithSafeTransfer(
    nativePostMessage,
    thisArg,
    sanitizedValue,
    transferOrOptions,
) {
    const origList = getTransferList(transferOrOptions);
    if (!origList) {
        return Reflect.apply(nativePostMessage, thisArg, [sanitizedValue]);
    }

    const retained = origList.filter((item) =>
        valueReferencesTransferable(sanitizedValue, item),
    );
    if (retained.length === 0) {
        return Reflect.apply(nativePostMessage, thisArg, [sanitizedValue]);
    }

    const nextTransferArg = Array.isArray(transferOrOptions)
        ? retained
        : { ...transferOrOptions, transfer: retained };

    return Reflect.apply(nativePostMessage, thisArg, [
        sanitizedValue,
        nextTransferArg,
    ]);
}

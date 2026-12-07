/**
 * Meta module-loader (`window.__d`) interception layer.
 *
 * Narrow, exact-identity rules:
 * 1. NEVER use broad substring matchers ("read", "send", "typing").
 * 2. NEVER touch typing, story, presence, or sender-ID / incoming message helpers
 *    (`MAWBridgeTypingIndicatorSenderId`, `MAWBridgeNewMsgHandler`, etc.).
 * 3. ALWAYS preserve MAW read infrastructure (`MAWMarkThreadAsReadScheduler`,
 *    `MAWMarkThreadAsReadTxns`, `MAWMarkThreadAsReadUpToApi`).
 * 4. Pre-enqueue suppression: inside `LSOptimisticMarkThreadReadV2` (and
 *    `LSOptimisticMarkThreadRead`), guard `require("LSIssueNewTask")` so Task
 *    Label `[0, 21]` (`ThreadMarkRead`) is suppressed BEFORE entering the
 *    persistent ReStore/IndexedDB task queue, resolving `runtime.resolve([])`
 *    so native transactions complete and subsequent sends never stall.
 * 5. Direct outgoing receipt modules (`LSSendReadReceipt`, `SendReadReceipt`,
 *    `ReadReceiptMutation`, `MAWBridgeSendReadReceipt`, `MAWSendReadReceipt`,
 *    `WAWebSendReadReceiptAction`) wrap only explicit outgoing exports.
 * 6. MAW proxy leaf (`MAWMarkThreadAsRead` & `useMAWMarkThreadAsRead` on
 *    `maw_proxy_page`) suppresses encrypted proxy read dispatch while resolving
 *    native Promise contracts; on top-frame Messenger/Facebook, `MAWMarkThreadAsRead`
 *    neutralizes truthy `shouldSendReadReceipt`/`sendReadReceipt` flags.
 * 7. Optional local unread preservation (`settings.preserveLocalUnread === true`)
 *    is strictly separated: guards `useMWPSafelyMarkThreadAsRead` automatic read
 *    callbacks, `useMAWMarkThreadAsRead` callbacks, and Facebook
 *    `useMWV2SendOpenMessage*` `disableMarkRead: true` options.
 */

import { neutralizeOutgoingReceiptFlagsInArgs } from "../shared/classifier.js";
import {
    DIRECT_OUTGOING_READ_RECEIPT_EXPORTS,
    DIRECT_OUTGOING_READ_RECEIPT_MODULES,
    OPTIMISTIC_MARK_READ_CONSUMERS,
    PRESERVED_MAW_READ_MODULES,
    PRESERVED_NATIVE_HELPER_MODULES,
} from "../shared/constants.js";
import { normalizeIdentity } from "../shared/surface.js";

const DIAGNOSTIC_READ_MODULE_RE =
    /^(?:LS|MW|MAW|WAWeb|Comet|Messenger)[A-Za-z0-9_.$:-]*(?:ReadReceipt|MarkThread.*Read|IssueNewTask)[A-Za-z0-9_.$:-]*$/i;

const SEND_OPEN_MESSAGE_HOOKS = new Set([
    "usemwv2sendopenmessage",
    "usemwv2sendopenmessageimpl",
    "usemwv2sendopenmessageimplshared",
]);

export function installModuleGuard(win, state) {
    if (!win || win.__BLOCKSEEN_MODULE_GUARD_INSTALLED__) {
        return false;
    }
    win.__BLOCKSEEN_MODULE_GUARD_INSTALLED__ = true;

    const issueNewTaskShadowCache = new WeakMap();
    const directExportWrapperCache = new WeakMap();
    const mawPromiseWrapperCache = new WeakMap();
    const mawFlagSanitizerCache = new WeakMap();
    const mawHookCallbackCache = new WeakMap();
    const autoReadHookCache = new WeakMap();
    const autoReadCallbackCache = new WeakMap();
    const sendOpenMessageWrapperCache = new WeakMap();

    function isBypassActive() {
        return !state.shouldBlockSeen() || state.isMessageRequestContext();
    }

    function isLocalUnreadPreservationActive() {
        return (
            state.shouldPreserveLocalUnread() && !state.isMessageRequestContext()
        );
    }

    function isI64Pair(val) {
        return (
            Array.isArray(val) &&
            val.length === 2 &&
            Number.isInteger(val[0]) &&
            Number.isInteger(val[1]) &&
            val[0] >= -2147483648 &&
            val[0] <= 4294967295 &&
            val[1] >= -2147483648 &&
            val[1] <= 4294967295
        );
    }

    function wrapIssueNewTaskForReadConsumer(nativeIssueNewTask) {
        if (typeof nativeIssueNewTask !== "function") return nativeIssueNewTask;
        const cached = issueNewTaskShadowCache.get(nativeIssueNewTask);
        if (cached) return cached;

        const proxy = new Proxy(nativeIssueNewTask, {
            apply(target, thisArg, args) {
                if (isBypassActive()) {
                    return Reflect.apply(target, thisArg, args);
                }

                const queueName = args[0];
                const taskLabel = args[1];
                const runtime = args[args.length - 1];

                // Capability check: Task 21 (`ThreadMarkRead`) on a named queue
                // with a valid Lightspeed runtime resolver.
                const isTask21Enqueue =
                    typeof queueName === "string" &&
                    queueName.length > 0 &&
                    isI64Pair(taskLabel) &&
                    taskLabel[0] === 0 &&
                    taskLabel[1] === 21 &&
                    Boolean(runtime) &&
                    typeof runtime.resolve === "function";

                if (!isTask21Enqueue) {
                    return Reflect.apply(target, thisArg, args);
                }

                state.increment("preEnqueueTask21Suppressed");
                return Reflect.apply(runtime.resolve, runtime, [[]]);
            },
        });

        issueNewTaskShadowCache.set(nativeIssueNewTask, proxy);
        return proxy;
    }

    function wrapDirectOutgoingReceiptFn(fn) {
        if (typeof fn !== "function") return fn;
        const cached = directExportWrapperCache.get(fn);
        if (cached) return cached;

        const isAsyncFn =
            fn.constructor?.name === "AsyncFunction" ||
            normalizeIdentity(fn.name).includes("async");

        const proxy = new Proxy(fn, {
            apply(target, thisArg, args) {
                if (isBypassActive()) {
                    return Reflect.apply(target, thisArg, args);
                }
                state.increment("directReadReceiptExportsBlocked");
                return isAsyncFn ? Promise.resolve(undefined) : undefined;
            },
        });

        directExportWrapperCache.set(fn, proxy);
        directExportWrapperCache.set(proxy, proxy);
        return proxy;
    }

    function wrapDirectOutgoingReceiptContainer(container, allowDefault) {
        if (typeof container === "function") {
            return wrapDirectOutgoingReceiptFn(container);
        }
        if (!container || typeof container !== "object") return container;

        for (const key of Object.getOwnPropertyNames(container)) {
            let val;
            try {
                val = container[key];
            } catch (_err) {
                continue;
            }
            if (typeof val !== "function") continue;
            const keyId = normalizeIdentity(key);
            const fnId = normalizeIdentity(val.name);
            const matches =
                (allowDefault && keyId === "default") ||
                DIRECT_OUTGOING_READ_RECEIPT_EXPORTS.has(keyId) ||
                (fnId && DIRECT_OUTGOING_READ_RECEIPT_EXPORTS.has(fnId) && fnId !== "default");
            if (!matches) continue;
            try {
                container[key] = wrapDirectOutgoingReceiptFn(val);
            } catch (_err) {
                // Frozen export property: skip safely
            }
        }
        return container;
    }

    function wrapMawMarkThreadAsReadFn(fn) {
        if (typeof fn !== "function") return fn;
        const isProxySurface = state.surfaceId === "maw_proxy";
        const cache = isProxySurface ? mawPromiseWrapperCache : mawFlagSanitizerCache;
        const cached = cache.get(fn);
        if (cached) return cached;

        const proxy = new Proxy(fn, {
            apply(target, thisArg, args) {
                if (isBypassActive()) {
                    return Reflect.apply(target, thisArg, args);
                }

                // On `www.fbsbx.com/maw_proxy_page` (headless E2EE proxy frame) or
                // when `preserveLocalUnread` is explicitly enabled, suppress the
                // async MAW read leaf and resolve a neutral Promise so
                // `MAWMarkThreadAsReadScheduler` completes cleanly.
                if (isProxySurface || isLocalUnreadPreservationActive()) {
                    state.increment("mawProxyReadSuppressed");
                    return Promise.resolve(undefined);
                }

                // On top-frame Messenger/Facebook with `preserveLocalUnread` OFF,
                // keep local read state native if called, but neutralize any
                // outgoing read-receipt flags in arguments.
                const sanitized = neutralizeOutgoingReceiptFlagsInArgs(args);
                if (sanitized.changed) {
                    state.increment("mawReadFlagsSanitized");
                    return Reflect.apply(target, thisArg, sanitized.args);
                }
                return Reflect.apply(target, thisArg, args);
            },
        });

        cache.set(fn, proxy);
        cache.set(proxy, proxy);
        return proxy;
    }

    function wrapMawMarkThreadAsReadContainer(container) {
        if (typeof container === "function") {
            return wrapMawMarkThreadAsReadFn(container);
        }
        if (!container || typeof container !== "object") return container;
        for (const key of Object.getOwnPropertyNames(container)) {
            let val;
            try {
                val = container[key];
            } catch (_err) {
                continue;
            }
            if (typeof val !== "function") continue;
            const keyId = normalizeIdentity(key);
            if (
                keyId === "default" ||
                keyId.startsWith("markthreadasread") ||
                keyId.startsWith("mawmarkthreadasread")
            ) {
                try {
                    container[key] = wrapMawMarkThreadAsReadFn(val);
                } catch (_err) {
                    // Ignore non-writable export
                }
            }
        }
        return container;
    }

    function wrapUseMawMarkThreadAsReadCallback(cb) {
        if (typeof cb !== "function") return cb;
        const cached = mawHookCallbackCache.get(cb);
        if (cached) return cached;

        const wrapped = new Proxy(cb, {
            apply(target, thisArg, args) {
                const shouldSuppress =
                    !isBypassActive() &&
                    (state.surfaceId === "maw_proxy" ||
                        isLocalUnreadPreservationActive());
                if (!shouldSuppress) {
                    return Reflect.apply(target, thisArg, args);
                }
                if (state.surfaceId === "maw_proxy") {
                    state.increment("mawProxyReadSuppressed");
                } else {
                    state.increment("localUnreadCallbacksSuppressed");
                }
                return Promise.resolve(undefined);
            },
        });

        mawHookCallbackCache.set(cb, wrapped);
        mawHookCallbackCache.set(wrapped, wrapped);
        return wrapped;
    }

    function wrapUseMawMarkThreadAsReadHookFn(hookFn) {
        if (typeof hookFn !== "function") return hookFn;
        const cached = mawHookCallbackCache.get(hookFn);
        if (cached) return cached;

        const wrappedHook = new Proxy(hookFn, {
            apply(target, thisArg, args) {
                // Always execute the native React hook to preserve hook call order.
                const result = Reflect.apply(target, thisArg, args);
                return wrapUseMawMarkThreadAsReadCallback(result);
            },
        });

        mawHookCallbackCache.set(hookFn, wrappedHook);
        return wrappedHook;
    }

    function wrapUseMawMarkThreadAsReadContainer(container) {
        if (typeof container === "function") {
            return wrapUseMawMarkThreadAsReadHookFn(container);
        }
        if (!container || typeof container !== "object") return container;
        for (const key of Object.getOwnPropertyNames(container)) {
            let val;
            try {
                val = container[key];
            } catch (_err) {
                continue;
            }
            if (typeof val !== "function") continue;
            const keyId = normalizeIdentity(key);
            if (keyId === "default" || keyId === "usemawmarkthreadasread") {
                try {
                    container[key] = wrapUseMawMarkThreadAsReadHookFn(val);
                } catch (_err) {
                    // Ignore non-writable export
                }
            }
        }
        return container;
    }

    function wrapAutomaticReadDeferredCallback(cb) {
        if (typeof cb !== "function") return cb;
        const cached = autoReadCallbackCache.get(cb);
        if (cached) return cached;

        const wrapped = new Proxy(cb, {
            apply(target, thisArg, args) {
                if (!isLocalUnreadPreservationActive()) {
                    return Reflect.apply(target, thisArg, args);
                }
                state.increment("localUnreadCallbacksSuppressed");
                return undefined;
            },
        });

        autoReadCallbackCache.set(cb, wrapped);
        autoReadCallbackCache.set(wrapped, wrapped);
        return wrapped;
    }

    function wrapAutomaticReadWhenNewMessagesHook(hookFn) {
        if (typeof hookFn !== "function") return hookFn;
        const cached = autoReadHookCache.get(hookFn);
        if (cached) return cached;

        const wrapped = new Proxy(hookFn, {
            apply(target, thisArg, args) {
                if (typeof args[1] !== "function") {
                    return Reflect.apply(target, thisArg, args);
                }
                const nextArgs = args.slice();
                nextArgs[1] = wrapAutomaticReadDeferredCallback(args[1]);
                return Reflect.apply(target, thisArg, nextArgs);
            },
        });

        autoReadHookCache.set(hookFn, wrapped);
        return wrapped;
    }

    function wrapSendOpenMessageFn(fn) {
        if (typeof fn !== "function") return fn;
        const cached = sendOpenMessageWrapperCache.get(fn);
        if (cached) return cached;

        const wrapped = new Proxy(fn, {
            apply(target, thisArg, args) {
                if (!isLocalUnreadPreservationActive()) {
                    return Reflect.apply(target, thisArg, args);
                }
                const idx = findOpenMessageOptionsIndex(args);
                if (idx < 0 || args[idx].disableMarkRead === true) {
                    return Reflect.apply(target, thisArg, args);
                }
                const nextArgs = args.slice();
                nextArgs[idx] = cloneOptionsWithDisableMarkRead(args[idx]);
                return Reflect.apply(target, thisArg, nextArgs);
            },
        });

        sendOpenMessageWrapperCache.set(fn, wrapped);
        return wrapped;
    }

    function wrapSendOpenMessageContainer(container, moduleName) {
        if (typeof container === "function") {
            return wrapSendOpenMessageFn(container);
        }
        if (!container || typeof container !== "object") return container;
        const modId = normalizeIdentity(moduleName);
        for (const key of Object.getOwnPropertyNames(container)) {
            let val;
            try {
                val = container[key];
            } catch (_err) {
                continue;
            }
            if (typeof val !== "function") continue;
            const keyId = normalizeIdentity(key);
            const fnId = normalizeIdentity(val.name);
            if (keyId === "default" || keyId === modId || fnId === modId) {
                try {
                    container[key] = wrapSendOpenMessageFn(val);
                } catch (_err) {
                    // Ignore frozen export
                }
            }
        }
        return container;
    }

    function patchExportContainersInFactoryArgs(factoryArgs, wrapperFn) {
        for (const candidate of factoryArgs) {
            if (!isModuleOrExportsArg(candidate, win)) continue;
            if ("exports" in candidate) {
                try {
                    candidate.exports = wrapperFn(candidate.exports);
                } catch (_err) {
                    // Ignore read-only exports reference
                }
            }
            wrapperFn(candidate);
        }
    }

    function classifyTargetModule(moduleName, dependencies) {
        const modId = normalizeIdentity(moduleName);

        // 1. Explicitly preserved MAW read infrastructure & sender-ID / incoming helpers
        if (
            PRESERVED_MAW_READ_MODULES.has(modId) ||
            PRESERVED_NATIVE_HELPER_MODULES.has(modId)
        ) {
            state.recordPreservedModule(moduleName);
            // Still check if a preserved module (e.g. MAWMarkThreadAsReadScheduler)
            // imports `MAWMarkThreadAsRead` or a direct outgoing receipt module via `require`.
            const deps = Array.isArray(dependencies) ? dependencies : [];
            const importsTargetLeaf = deps.some((dep) => {
                const depId = normalizeIdentity(dep);
                return (
                    depId === "mawmarkthreadasread" ||
                    DIRECT_OUTGOING_READ_RECEIPT_MODULES.has(depId)
                );
            });
            if (!importsTargetLeaf) {
                return null;
            }
            return "require-leaf-only";
        }

        const isTopFrame = state.isTopFrame;

        // 2. Pre-enqueue `LSOptimisticMarkThreadReadV2` / `LSOptimisticMarkThreadRead`
        if (
            isTopFrame &&
            (state.surfaceId === "messenger" || state.surfaceId === "facebook") &&
            OPTIMISTIC_MARK_READ_CONSUMERS.has(modId)
        ) {
            return "optimistic-mark-read-consumer";
        }

        // 3. Direct outgoing read-receipt modules (`LSSendReadReceipt`, `SendReadReceipt`, `MAWSendReadReceipt`, etc.)
        if (DIRECT_OUTGOING_READ_RECEIPT_MODULES.has(modId)) {
            return "direct-outgoing-receipt";
        }

        // 4. `MAWMarkThreadAsRead` leaf
        if (modId === "mawmarkthreadasread") {
            return "maw-mark-thread-read-leaf";
        }

        // 5. `useMAWMarkThreadAsRead` React hook
        if (modId === "usemawmarkthreadasread") {
            return "use-maw-mark-thread-read-hook";
        }

        // 6. Top-frame automatic read consumer (`useMWPSafelyMarkThreadAsRead`) for optional local unread preservation
        if (
            isTopFrame &&
            (state.surfaceId === "messenger" || state.surfaceId === "facebook") &&
            modId === "usemwpsafelymarkthreadasread"
        ) {
            return "safely-mark-thread-read-consumer";
        }

        // 7. Top-frame Facebook `useMWV2SendOpenMessage*` for optional local unread preservation
        if (
            isTopFrame &&
            state.surfaceId === "facebook" &&
            SEND_OPEN_MESSAGE_HOOKS.has(modId)
        ) {
            return "facebook-send-open-message-hook";
        }

        // 8. On Messenger / MAW proxy, check if a consumer imports a direct outgoing receipt module
        if (
            (state.surfaceId === "messenger" || state.surfaceId === "maw_proxy") &&
            Array.isArray(dependencies) &&
            dependencies.some((dep) => {
                const depId = normalizeIdentity(dep);
                return (
                    DIRECT_OUTGOING_READ_RECEIPT_MODULES.has(depId) ||
                    depId === "mawmarkthreadasread" ||
                    depId === "usemawmarkthreadasread"
                );
            })
        ) {
            return "require-leaf-only";
        }

        return null;
    }

    function wrapRequireSlotsForLeaves(factoryArgs) {
        for (const slot of [1, 2, 3]) {
            const origRequire = factoryArgs[slot];
            if (
                typeof origRequire !== "function" ||
                origRequire.__blockseenRequireWrapped
            ) {
                continue;
            }
            const wrappedRequire = new Proxy(origRequire, {
                get(target, prop, receiver) {
                    if (prop === "__blockseenRequireWrapped") return true;
                    return Reflect.get(target, prop, receiver);
                },
                apply(target, thisArg, reqArgs) {
                    const exported = Reflect.apply(target, thisArg, reqArgs);
                    const reqName = reqArgs[0];
                    if (typeof reqName !== "string") return exported;
                    const reqId = normalizeIdentity(reqName);

                    if (DIRECT_OUTGOING_READ_RECEIPT_MODULES.has(reqId)) {
                        return wrapDirectOutgoingReceiptContainer(exported, true);
                    }
                    if (reqId === "mawmarkthreadasread") {
                        return wrapMawMarkThreadAsReadContainer(exported);
                    }
                    if (reqId === "usemawmarkthreadasread") {
                        return wrapUseMawMarkThreadAsReadContainer(exported);
                    }
                    return exported;
                },
            });
            factoryArgs[slot] = wrappedRequire;
        }
    }

    function createDefineProxy(nativeDefine) {
        if (typeof nativeDefine !== "function") return nativeDefine;
        if (nativeDefine.__blockseenDefineProxy) return nativeDefine;

        return new Proxy(nativeDefine, {
            get(target, prop, receiver) {
                if (prop === "__blockseenDefineProxy") return true;
                return Reflect.get(target, prop, receiver);
            },
            apply(target, thisArg, args) {
                const moduleName = args[0];
                const dependencies = Array.isArray(args[1]) ? args[1] : [];
                const originalFactory = args[2];

                if (typeof moduleName === "string") {
                    state.setHookHealth("moduleDefinitionsObserved", true);
                    if (DIAGNOSTIC_READ_MODULE_RE.test(moduleName)) {
                        state.recordObservedReadModule(moduleName);
                    }

                    const strategy = classifyTargetModule(moduleName, dependencies);
                    if (
                        strategy &&
                        typeof originalFactory === "function" &&
                        !originalFactory.__blockseenFactoryWrapped
                    ) {
                        if (strategy !== "require-leaf-only") {
                            state.recordHookedModule(moduleName);
                        }

                        const wrappedFactory = function blockseenWrappedFactory(
                            ...factoryArgs
                        ) {
                            if (strategy === "optimistic-mark-read-consumer") {
                                // Wrap ONLY slot 1 (`require`) for exact `"LSIssueNewTask"`,
                                // keeping secondary/tertiary require slots untouched.
                                const origRequire = factoryArgs[1];
                                if (
                                    typeof origRequire === "function" &&
                                    !origRequire.__blockseenOptimisticWrapped
                                ) {
                                    factoryArgs[1] = new Proxy(origRequire, {
                                        get(t, p, r) {
                                            if (p === "__blockseenOptimisticWrapped") {
                                                return true;
                                            }
                                            return Reflect.get(t, p, r);
                                        },
                                        apply(t, reqThis, reqArgs) {
                                            const res = Reflect.apply(
                                                t,
                                                reqThis,
                                                reqArgs,
                                            );
                                            if (
                                                typeof reqArgs[0] === "string" &&
                                                normalizeIdentity(reqArgs[0]) ===
                                                    "lsissuenewtask" &&
                                                typeof res === "function"
                                            ) {
                                                return wrapIssueNewTaskForReadConsumer(
                                                    res,
                                                );
                                            }
                                            return res;
                                        },
                                    });
                                }
                            } else if (strategy === "safely-mark-thread-read-consumer") {
                                for (const slot of [1, 2, 3]) {
                                    const origReq = factoryArgs[slot];
                                    if (typeof origReq !== "function") continue;
                                    factoryArgs[slot] = new Proxy(origReq, {
                                        apply(t, reqThis, reqArgs) {
                                            const res = Reflect.apply(
                                                t,
                                                reqThis,
                                                reqArgs,
                                            );
                                            if (
                                                typeof reqArgs[0] === "string" &&
                                                normalizeIdentity(reqArgs[0]) ===
                                                    "usemwmarkthreadasreadwhennewmessagesarrive" &&
                                                typeof res === "function"
                                            ) {
                                                return wrapAutomaticReadWhenNewMessagesHook(
                                                    res,
                                                );
                                            }
                                            return res;
                                        },
                                    });
                                }
                            } else if (strategy === "require-leaf-only") {
                                wrapRequireSlotsForLeaves(factoryArgs);
                            } else {
                                wrapRequireSlotsForLeaves(factoryArgs);
                            }

                            const factoryResult = Reflect.apply(
                                originalFactory,
                                this,
                                factoryArgs,
                            );

                            if (strategy === "direct-outgoing-receipt") {
                                patchExportContainersInFactoryArgs(
                                    factoryArgs,
                                    (c) => wrapDirectOutgoingReceiptContainer(c, true),
                                );
                            } else if (strategy === "maw-mark-thread-read-leaf") {
                                patchExportContainersInFactoryArgs(
                                    factoryArgs,
                                    wrapMawMarkThreadAsReadContainer,
                                );
                            } else if (strategy === "use-maw-mark-thread-read-hook") {
                                patchExportContainersInFactoryArgs(
                                    factoryArgs,
                                    wrapUseMawMarkThreadAsReadContainer,
                                );
                            } else if (strategy === "facebook-send-open-message-hook") {
                                patchExportContainersInFactoryArgs(
                                    factoryArgs,
                                    (c) => wrapSendOpenMessageContainer(c, moduleName),
                                );
                            }

                            return factoryResult;
                        };

                        try {
                            Object.defineProperty(
                                wrappedFactory,
                                "__blockseenFactoryWrapped",
                                {
                                    configurable: true,
                                    value: true,
                                },
                            );
                        } catch (_err) {
                            // Ignore
                        }

                        const nextArgs = args.slice();
                        nextArgs[2] = wrappedFactory;
                        return Reflect.apply(target, thisArg, nextArgs);
                    }
                }

                return Reflect.apply(target, thisArg, args);
            },
        });
    }

    let currentDefine =
        typeof win.__d === "function" ? createDefineProxy(win.__d) : win.__d;

    try {
        Object.defineProperty(win, "__d", {
            configurable: true,
            get() {
                return currentDefine;
            },
            set(nextValue) {
                currentDefine = createDefineProxy(nextValue);
            },
        });
        state.setHookHealth("moduleLoaderHooked", true);
        return true;
    } catch (_err) {
        return false;
    }
}

function isModuleOrExportsArg(candidate, win) {
    if (!candidate || typeof candidate !== "object") return false;
    if (
        candidate === win ||
        candidate === win.document ||
        candidate === globalThis
    ) {
        return false;
    }
    try {
        return (
            "exports" in candidate ||
            Object.getOwnPropertyNames(candidate).length <= 100
        );
    } catch (_err) {
        return false;
    }
}

function isPlainOptionsObject(val) {
    if (Object.prototype.toString.call(val) !== "[object Object]") {
        return false;
    }
    const proto = Object.getPrototypeOf(val);
    return proto === null || Object.getPrototypeOf(proto) === null;
}

function findOpenMessageOptionsIndex(args) {
    const explicitIdx = args.findIndex(
        (a) =>
            isPlainOptionsObject(a) &&
            Object.prototype.hasOwnProperty.call(a, "disableMarkRead"),
    );
    if (explicitIdx >= 0) return explicitIdx;

    return args.findIndex((a) => {
        if (!isPlainOptionsObject(a)) return false;
        if (
            Object.prototype.hasOwnProperty.call(a, "threadKey") ||
            Object.prototype.hasOwnProperty.call(a, "threadID") ||
            Object.prototype.hasOwnProperty.call(a, "threadId") ||
            Object.prototype.hasOwnProperty.call(a, "threadFbid")
        ) {
            return true;
        }
        const thread = a.thread;
        return (
            Object.prototype.hasOwnProperty.call(a, "thread") &&
            thread != null &&
            (typeof thread === "object" || typeof thread === "string")
        );
    });
}

function cloneOptionsWithDisableMarkRead(options) {
    try {
        const descs = Object.getOwnPropertyDescriptors(options);
        const orig = descs.disableMarkRead || {};
        descs.disableMarkRead = {
            configurable: orig.configurable !== false,
            enumerable: orig.enumerable !== false,
            writable: "writable" in orig ? orig.writable !== false : true,
            value: true,
        };
        return Object.defineProperties(
            Object.create(Object.getPrototypeOf(options)),
            descs,
        );
    } catch (_err) {
        return Object.assign(
            Object.create(Object.getPrototypeOf(options)),
            options,
            { disableMarkRead: true },
        );
    }
}

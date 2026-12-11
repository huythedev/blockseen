/**
 * Network transport fallback & mixed-batch sanitizer (`WebSocket`, `fetch`,
 * `XMLHttpRequest`, `navigator.sendBeacon`).
 *
 * Role in defense-in-depth:
 * - Pre-enqueue module interception (`LSOptimisticMarkThreadReadV2` -> `LSIssueNewTask`)
 *   and MAW bridge interception prevent receipts from entering persistent queues.
 * - If any outgoing read-receipt task or legacy/GraphQL mutation bypasses module
 *   hooks (e.g. a newly introduced caller or direct stateless publish), this
 *   transport layer drops pure read-receipt writes and strips read-receipt tasks
 *   out of mixed batches while re-encoding valid MQTT/JSON framing.
 * - Never blocks WebSocket connection establishment (`new WebSocket(...)`).
 */

import {
    inspectAndSanitizeHttpPayload,
    isStaticOrMediaUrl,
    sanitizeStructuredValue,
} from "../shared/classifier.js";
import {
    extractBinaryDescriptor,
    sanitizeBinaryFrame,
} from "../shared/mqtt-framing.js";

export function installTransportGuard(win, state) {
    if (!win || win.__BLOCKSEEN_TRANSPORT_GUARD_INSTALLED__) {
        return false;
    }
    win.__BLOCKSEEN_TRANSPORT_GUARD_INSTALLED__ = true;

    const wsOk = hookWebSocketSend(win, state);
    const fetchOk = hookFetchAndBeacon(win, state);
    const xhrOk = hookXmlHttpRequest(win, state);

    state.setHookHealth("webSocketHooked", wsOk);
    state.setHookHealth("fetchHooked", fetchOk);
    state.setHookHealth("xhrHooked", xhrOk);

    return wsOk && fetchOk;
}

function hookWebSocketSend(win, state) {
    const WS = win.WebSocket;
    const origSend = WS?.prototype?.send;
    if (typeof WS !== "function" || typeof origSend !== "function") {
        return false;
    }
    if (origSend.__blockseenWsSendWrapped) {
        return true;
    }

    WS.prototype.send = new Proxy(origSend, {
        get(target, prop, receiver) {
            if (prop === "__blockseenWsSendWrapped") return true;
            return Reflect.get(target, prop, receiver);
        },
        apply(target, thisArg, args) {
            if (!state.shouldInterceptAny()) {
                return Reflect.apply(target, thisArg, args);
            }

            const policy = state.getInterceptionPolicy();
            const sanitizeWithPolicy = (val, depth = 0) =>
                sanitizeStructuredValue(val, depth, policy);
            const data = args[0];

            // 1. Binary WebSocket frame (MQTT v3.1.1 PUBLISH, compact framed batch, or UTF-8 JSON)
            if (extractBinaryDescriptor(data)) {
                const binRes = sanitizeBinaryFrame(data, sanitizeWithPolicy);
                if (binRes.blockedAll) {
                    state.increment("wsFramesBlocked");
                    state.recordBlockedCategory?.(binRes.category);
                    return undefined;
                }
                if (binRes.changed) {
                    state.increment("wsFramesSanitized");
                    state.recordBlockedCategory?.(binRes.category);
                    return Reflect.apply(target, thisArg, [binRes.value]);
                }
                return Reflect.apply(target, thisArg, args);
            }

            // 2. Text WebSocket frame
            if (typeof data === "string") {
                const strRes = sanitizeWithPolicy(data, 0);
                if (strRes.blockedAll) {
                    state.increment("wsFramesBlocked");
                    state.recordBlockedCategory?.(strRes.category);
                    return undefined;
                }
                if (strRes.changed && typeof strRes.value === "string") {
                    state.increment("wsFramesSanitized");
                    state.recordBlockedCategory?.(strRes.category);
                    return Reflect.apply(target, thisArg, [strRes.value]);
                }
            }

            return Reflect.apply(target, thisArg, args);
        },
    });

    return true;
}

function hookFetchAndBeacon(win, state) {
    const origFetch = win.fetch;
    if (typeof origFetch !== "function") {
        return false;
    }

    win.fetch = new Proxy(origFetch, {
        async apply(target, thisArg, args) {
            if (!state.shouldInterceptAny()) {
                return Reflect.apply(target, thisArg, args);
            }

            const policy = state.getInterceptionPolicy();
            const sanitizeWithPolicy = (val, depth = 0) =>
                sanitizeStructuredValue(val, depth, policy);

            const input = args[0];
            const init = args[1];
            const url = extractFetchUrl(win, input);
            const method = extractFetchMethod(win, input, init);

            if (isStaticOrMediaUrl(url, method)) {
                return Reflect.apply(target, thisArg, args);
            }

            const rawBody = await extractFetchBody(win, input, init);

            // Binary fetch body
            if (extractBinaryDescriptor(rawBody)) {
                const binRes = sanitizeBinaryFrame(rawBody, sanitizeWithPolicy);
                if (binRes.blockedAll) {
                    state.increment("httpRequestsBlocked");
                    state.recordBlockedCategory?.(binRes.category);
                    return createSyntheticOkJsonResponse(win);
                }
                if (binRes.changed) {
                    state.increment("httpPayloadsSanitized");
                    state.recordBlockedCategory?.(binRes.category);
                    return replayFetchWithBody(
                        win,
                        target,
                        thisArg,
                        input,
                        init,
                        binRes.value,
                    );
                }
                return Reflect.apply(target, thisArg, args);
            }

            const inspected = inspectAndSanitizeHttpPayload(
                rawBody,
                url,
                method,
                policy,
            );
            if (inspected.action === "block") {
                state.increment("httpRequestsBlocked");
                state.recordBlockedCategory?.(inspected.category);
                return createSyntheticOkJsonResponse(win);
            }
            if (inspected.action === "sanitize") {
                state.increment("httpPayloadsSanitized");
                state.recordBlockedCategory?.(inspected.category);
                return replayFetchWithBody(
                    win,
                    target,
                    thisArg,
                    input,
                    init,
                    inspected.body,
                );
            }

            return Reflect.apply(target, thisArg, args);
        },
    });

    const origBeacon = win.navigator?.sendBeacon;
    if (typeof origBeacon === "function") {
        try {
            win.navigator.sendBeacon = new Proxy(origBeacon, {
                apply(target, thisArg, args) {
                    if (!state.shouldInterceptAny()) {
                        return Reflect.apply(target, thisArg, args);
                    }
                    const policy = state.getInterceptionPolicy();
                    const sanitizeWithPolicy = (val, depth = 0) =>
                        sanitizeStructuredValue(val, depth, policy);
                    const url = extractFetchUrl(win, args[0]);
                    const data = args[1];
                    if (extractBinaryDescriptor(data)) {
                        const binRes = sanitizeBinaryFrame(
                            data,
                            sanitizeWithPolicy,
                        );
                        if (binRes.blockedAll) {
                            state.increment("httpRequestsBlocked");
                            state.recordBlockedCategory?.(binRes.category);
                            return true;
                        }
                        if (binRes.changed) {
                            state.increment("httpPayloadsSanitized");
                            state.recordBlockedCategory?.(binRes.category);
                            return Reflect.apply(target, thisArg, [
                                args[0],
                                binRes.value,
                            ]);
                        }
                        return Reflect.apply(target, thisArg, args);
                    }
                    const inspected = inspectAndSanitizeHttpPayload(
                        data,
                        url,
                        "POST",
                        policy,
                    );
                    if (inspected.action === "block") {
                        state.increment("httpRequestsBlocked");
                        state.recordBlockedCategory?.(inspected.category);
                        return true;
                    }
                    if (inspected.action === "sanitize") {
                        state.increment("httpPayloadsSanitized");
                        state.recordBlockedCategory?.(inspected.category);
                        return Reflect.apply(target, thisArg, [
                            args[0],
                            inspected.body,
                        ]);
                    }
                    return Reflect.apply(target, thisArg, args);
                },
            });
        } catch (_err) {
            // Non-fatal
        }
    }

    return true;
}

function hookXmlHttpRequest(win, state) {
    const XHR = win.XMLHttpRequest;
    const proto = XHR?.prototype;
    if (
        typeof XHR !== "function" ||
        typeof proto?.open !== "function" ||
        typeof proto?.send !== "function"
    ) {
        return false;
    }

    const xhrMeta = new WeakMap();
    const origOpen = proto.open;
    const origSend = proto.send;

    proto.open = new Proxy(origOpen, {
        apply(target, thisArg, args) {
            try {
                xhrMeta.set(thisArg, {
                    method: String(args[0] || "GET").toUpperCase(),
                    url: String(args[1] || ""),
                });
            } catch (_err) {
                // Ignore
            }
            return Reflect.apply(target, thisArg, args);
        },
    });

    proto.send = new Proxy(origSend, {
        apply(target, thisArg, args) {
            if (!state.shouldInterceptAny()) {
                return Reflect.apply(target, thisArg, args);
            }

            const policy = state.getInterceptionPolicy();
            const sanitizeWithPolicy = (val, depth = 0) =>
                sanitizeStructuredValue(val, depth, policy);
            const meta = xhrMeta.get(thisArg) || { method: "POST", url: "" };
            const body = args[0];

            if (extractBinaryDescriptor(body)) {
                const binRes = sanitizeBinaryFrame(body, sanitizeWithPolicy);
                if (binRes.blockedAll) {
                    state.increment("httpRequestsBlocked");
                    state.recordBlockedCategory?.(binRes.category);
                    completeBlockedXhrSynthetically(win, thisArg);
                    return undefined;
                }
                if (binRes.changed) {
                    state.increment("httpPayloadsSanitized");
                    state.recordBlockedCategory?.(binRes.category);
                    return Reflect.apply(target, thisArg, [binRes.value]);
                }
                return Reflect.apply(target, thisArg, args);
            }

            const inspected = inspectAndSanitizeHttpPayload(
                body,
                meta.url,
                meta.method,
                policy,
            );
            if (inspected.action === "block") {
                state.increment("httpRequestsBlocked");
                state.recordBlockedCategory?.(inspected.category);
                completeBlockedXhrSynthetically(win, thisArg);
                return undefined;
            }
            if (inspected.action === "sanitize") {
                state.increment("httpPayloadsSanitized");
                state.recordBlockedCategory?.(inspected.category);
                return Reflect.apply(target, thisArg, [inspected.body]);
            }

            return Reflect.apply(target, thisArg, args);
        },
    });

    return true;
}

function extractFetchUrl(win, input) {
    if (typeof input === "string") return input;
    if (typeof win.URL === "function" && input instanceof win.URL) {
        return input.href;
    }
    if (typeof win.Request === "function" && input instanceof win.Request) {
        return input.url;
    }
    if (input && typeof input.url === "string") return input.url;
    return String(input || "");
}

function extractFetchMethod(win, input, init) {
    if (init && typeof init.method === "string") return init.method;
    if (
        typeof win.Request === "function" &&
        input instanceof win.Request &&
        input.method
    ) {
        return input.method;
    }
    if (input && typeof input.method === "string") return input.method;
    return "GET";
}

async function extractFetchBody(win, input, init) {
    if (init && init.body !== undefined && init.body !== null) {
        if (typeof win.Blob === "function" && init.body instanceof win.Blob) {
            try {
                return await init.body.text();
            } catch (_err) {
                return "";
            }
        }
        return init.body;
    }
    if (typeof win.Request === "function" && input instanceof win.Request) {
        try {
            return await input.clone().text();
        } catch (_err) {
            return "";
        }
    }
    return "";
}

function replayFetchWithBody(win, origFetch, thisArg, input, init, nextBody) {
    if (init && init.body !== undefined) {
        return Reflect.apply(origFetch, thisArg, [
            input,
            { ...init, body: nextBody },
        ]);
    }
    if (typeof win.Request === "function" && input instanceof win.Request) {
        try {
            const clonedReq = new win.Request(input, { body: nextBody });
            return Reflect.apply(origFetch, thisArg, [clonedReq]);
        } catch (_err) {
            const fallbackReq = new win.Request(input.url, {
                method: input.method,
                headers: input.headers,
                body: nextBody,
                mode: input.mode,
                credentials: input.credentials,
                cache: input.cache,
                redirect: input.redirect,
                referrer: input.referrer,
                integrity: input.integrity,
                keepalive: input.keepalive,
            });
            return Reflect.apply(origFetch, thisArg, [fallbackReq]);
        }
    }
    return Reflect.apply(origFetch, thisArg, [
        input,
        { ...(init || {}), body: nextBody },
    ]);
}

function createSyntheticOkJsonResponse(win) {
    const payload = JSON.stringify({ data: {}, status: "ok" });
    if (typeof win.Response === "function") {
        return new win.Response(payload, {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    }
    return {
        ok: true,
        status: 200,
        async text() {
            return payload;
        },
        async json() {
            return { data: {}, status: "ok" };
        },
    };
}

function completeBlockedXhrSynthetically(win, xhr) {
    const body = '{"data":{},"status":"ok"}';
    try {
        Object.defineProperty(xhr, "readyState", { configurable: true, value: 4 });
        Object.defineProperty(xhr, "status", { configurable: true, value: 200 });
        Object.defineProperty(xhr, "responseText", {
            configurable: true,
            value: body,
        });
        Object.defineProperty(xhr, "response", { configurable: true, value: body });
    } catch (_err) {
        // Ignore read-only properties on synthetic test doubles
    }

    const fire = () => {
        try {
            if (typeof xhr.onreadystatechange === "function") {
                xhr.onreadystatechange(
                    typeof win.Event === "function"
                        ? new win.Event("readystatechange")
                        : { type: "readystatechange" },
                );
            }
            if (typeof xhr.onload === "function") {
                xhr.onload(
                    typeof win.Event === "function"
                        ? new win.Event("load")
                        : { type: "load" },
                );
            }
            if (typeof xhr.dispatchEvent === "function" && typeof win.Event === "function") {
                xhr.dispatchEvent(new win.Event("readystatechange"));
                xhr.dispatchEvent(new win.Event("load"));
                xhr.dispatchEvent(new win.Event("loadend"));
            }
        } catch (_err) {
            // Ignore listener errors
        }
    };

    if (typeof win.queueMicrotask === "function") {
        win.queueMicrotask(fire);
    } else {
        Promise.resolve().then(fire);
    }
}

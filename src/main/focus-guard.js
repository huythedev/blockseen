/**
 * Focus and visibility interception layer (`focusGuard`).
 *
 * Separately toggleable via `settings.focusGuard` (requires `settings.hideSeen` too)
 * so its contribution can be tested independently of module, bridge, and transport
 * interception.
 *
 * Key design choices:
 * - `document.visibilityState` ALWAYS stays `"visible"` and `document.hidden` stays
 *   `false` so React rendering, IntersectionObservers, history pagination, scrolling,
 *   and video/audio playback work normally.
 * - `document.hasFocus()` returns `false` on active conversation surfaces while
 *   preserving native focus on Message Requests, non-messaging Facebook routes
 *   (e.g. `/watch`), and bounded Facebook feed/popover hydration grace windows.
 * - Window/Document-level `focus`/`blur`/`focusin`/`focusout` events are suppressed
 *   on full-page conversation surfaces (`"unfocused"`), while DOM element-target
 *   `focusin`/`focusout` events (e.g. composer textbox, buttons, inputs) pass
 *   through untouched so typing, selection, IME, and shortcuts work natively.
 */

import {
    classifySurface,
    hasFacebookMiniChatDom,
    isFacebookFeedRootLocation,
    isMessageRequestRouteText,
} from "../shared/surface.js";

const REQUEST_NATIVE_GRACE_MS = 15_000;
const FB_ROOT_NATIVE_GRACE_MS = 15_000;
const FB_POPOVER_LOAD_GRACE_MS = 5_000;

const FOCUS_EVENT_TYPES = new Set([
    "visibilitychange",
    "webkitvisibilitychange",
    "blur",
    "focus",
    "focusin",
    "focusout",
]);

export function installFocusGuard(win, state) {
    if (!win || !win.document || win.__BLOCKSEEN_FOCUS_HOOKED__) {
        return false;
    }
    win.__BLOCKSEEN_FOCUS_HOOKED__ = true;

    const doc = win.document;
    let requestGraceUntil = 0;
    let fbRootGraceUntil = isFacebookFeedRootLocation(win.location)
        ? state.now() + FB_ROOT_NATIVE_GRACE_MS
        : 0;
    let fbPopoverLoadUntil = 0;

    state.hasMessageRequestGrace = () => state.now() < requestGraceUntil;
    state.setMessageRequestGraceUntil = (until) => {
        requestGraceUntil = Number(until) || 0;
    };

    function emitSyntheticNativeFocus(targetWin, targetDoc) {
        for (const [target, type, bubbles] of [
            [targetWin, "focus", false],
            [targetDoc, "visibilitychange", false],
            [targetDoc, "focusin", true],
        ]) {
            try {
                if (!target || typeof target.dispatchEvent !== "function") continue;
                const evt =
                    typeof win.Event === "function"
                        ? new win.Event(type, { bubbles, cancelable: false })
                        : { type, target };
                target.dispatchEvent(evt);
            } catch (_err) {
                // Ignore synthetic event errors in constrained environments
            }
        }
    }

    function handleInteraction(event) {
        const target = event?.target;
        if (!target || typeof target !== "object") return;

        if (isMessageRequestClickTarget(target)) {
            requestGraceUntil = state.now() + REQUEST_NATIVE_GRACE_MS;
            emitSyntheticNativeFocus(win, doc);
            return;
        }

        if (state.surfaceId === "facebook") {
            if (isFacebookPopoverButtonTarget(target)) {
                fbPopoverLoadUntil = state.now() + FB_POPOVER_LOAD_GRACE_MS;
            } else {
                fbPopoverLoadUntil = 0;
            }
        }
    }

    try {
        doc.addEventListener("pointerdown", handleInteraction, true);
        doc.addEventListener("click", handleInteraction, true);
        doc.addEventListener(
            "keydown",
            (event) => {
                if (event?.key === "Enter" || event?.key === " ") {
                    handleInteraction(event);
                }
            },
            true,
        );
    } catch (_err) {
        // Safe fallback if document does not support capture listeners yet
    }

    /**
     * Returns `null` (native focus), `"unfocused"` (hasFocus=false + suppress
     * window/document focus events), or `"unfocused-passive"` (hasFocus=false,
     * deliver focus events for mini-chat/proxy hydration).
     */
    function computeSpoofMode() {
        if (!state.shouldSpoofFocus()) return null;
        if (state.now() < requestGraceUntil) return null;

        const surface = classifySurface(win.location, doc);
        if (!surface.supported || surface.isMessageRequests) {
            return null;
        }

        if (surface.id === "maw_proxy") {
            return "unfocused-passive";
        }

        if (surface.id === "messenger") {
            return "unfocused";
        }

        if (surface.id === "facebook") {
            const popoverHydrated =
                hasQueryMatch(doc, '[role="dialog"][aria-label="Messenger"]') &&
                hasQueryMatch(doc, '[role="grid"][aria-label="Chats"]');

            if (state.now() < fbPopoverLoadUntil && !popoverHydrated) {
                return null;
            }
            if (surface.subsurface === "feed_minichat" || hasFacebookMiniChatDom(doc)) {
                return "unfocused-passive";
            }
            if (surface.subsurface === "feed_standby") {
                return state.now() < fbRootGraceUntil
                    ? null
                    : "unfocused-passive";
            }
            if (surface.subsurface === "messages_page") {
                return "unfocused";
            }
        }

        return null;
    }

    const nativeHasFocus =
        typeof doc.hasFocus === "function"
            ? doc.hasFocus.bind(doc)
            : () => true;

    try {
        Object.defineProperty(doc, "hasFocus", {
            configurable: true,
            value: function hasFocus() {
                const mode = computeSpoofMode();
                if (mode === "unfocused" || mode === "unfocused-passive") {
                    state.increment("focusChecksSpoofed");
                    return false;
                }
                return nativeHasFocus();
            },
        });
    } catch (_err) {
        return false;
    }

    const EventTargetProto = win.EventTarget?.prototype;
    const origAdd = EventTargetProto?.addEventListener;
    const origRemove = EventTargetProto?.removeEventListener;
    const listenerMap = new WeakMap();

    if (typeof origAdd === "function" && typeof origRemove === "function") {
        EventTargetProto.addEventListener = function addEventListener(
            type,
            listener,
            options,
        ) {
            if (!FOCUS_EVENT_TYPES.has(type) || !listener) {
                return origAdd.call(this, type, listener, options);
            }
            let byType = listenerMap.get(listener);
            if (!byType) {
                byType = new Map();
                listenerMap.set(listener, byType);
            }
            let wrapped = byType.get(type);
            if (!wrapped) {
                wrapped = function wrappedFocusListener(event) {
                    const mode = computeSpoofMode();
                    if (
                        mode === "unfocused" &&
                        (type === "focus" ||
                            type === "blur" ||
                            type === "focusin" ||
                            type === "focusout")
                    ) {
                        const hasExplicitEventTarget = Boolean(
                            event && event.target != null,
                        );
                        const isWinOrDocTarget = hasExplicitEventTarget
                            ? event.target === win || event.target === doc
                            : this === win || this === doc;
                        if (isWinOrDocTarget) {
                            state.increment("focusEventsSuppressed");
                            return undefined;
                        }
                    }
                    if (typeof listener === "function") {
                        return listener.call(this, event);
                    }
                    if (listener && typeof listener.handleEvent === "function") {
                        return listener.handleEvent.call(listener, event);
                    }
                    return undefined;
                };
                byType.set(type, wrapped);
            }
            return origAdd.call(this, type, wrapped, options);
        };

        EventTargetProto.removeEventListener = function removeEventListener(
            type,
            listener,
            options,
        ) {
            const wrapped =
                FOCUS_EVENT_TYPES.has(type) && listener
                    ? listenerMap.get(listener)?.get(type)
                    : null;
            return origRemove.call(this, type, wrapped || listener, options);
        };
    }

    state.setHookHealth("focusHooked", true);
    return true;
}

function hasQueryMatch(doc, selector) {
    try {
        return typeof doc?.querySelector === "function" && Boolean(doc.querySelector(selector));
    } catch (_err) {
        return false;
    }
}

function closestInteractiveElement(target) {
    if (!target || typeof target !== "object") return null;
    if (typeof target.closest === "function") {
        try {
            return (
                target.closest('a,button,[role="link"],[role="button"],[aria-label]') ||
                target
            );
        } catch (_err) {
            return target;
        }
    }
    return target;
}

function readAttr(el, attr) {
    try {
        return String(el?.getAttribute?.(attr) || "");
    } catch (_err) {
        return "";
    }
}

function isMessageRequestClickTarget(target) {
    let cur = closestInteractiveElement(target);
    for (let depth = 0; cur && depth < 5; depth += 1) {
        const href = readAttr(cur, "href").toLowerCase();
        const text = [
            readAttr(cur, "aria-label"),
            readAttr(cur, "title"),
            cur.innerText,
            cur.textContent,
            href,
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        if (
            isMessageRequestRouteText(text) ||
            text.includes("message requests") ||
            /^requests(?:\s|[^\w\s]|$)/.test(text.trim())
        ) {
            return true;
        }
        if (href.includes("/messages/t/") || href.includes("/messages/e2ee/t/") || href.includes("/t/")) {
            return false;
        }
        cur = cur.parentElement;
    }
    return false;
}

function isFacebookPopoverButtonTarget(target) {
    const el = closestInteractiveElement(target);
    if (!el) return false;
    const href = readAttr(el, "href").toLowerCase();
    if (href.includes("/messages/")) return false;
    const label = [
        readAttr(el, "aria-label"),
        readAttr(el, "title"),
        el.innerText,
        el.textContent,
    ]
        .filter(Boolean)
        .join(" ")
        .trim()
        .toLowerCase();
    return /^messenger(?:\s|,|$)/.test(label);
}

/**
 * MAIN-world entry point (`document_start`).
 *
 * Installs narrow, capability-checked hooks ONLY on supported Messenger surfaces:
 * - `messenger.com` (`*.messenger.com`)
 * - Desktop `facebook.com` (`www.facebook.com`, `web.facebook.com`, `facebook.com`)
 * - Encrypted MAW proxy frames (`www.fbsbx.com/maw_proxy_page*`)
 *
 * Non-MAW `www.fbsbx.com` pages exit immediately before installing any hooks.
 *
 * All state lives in closure scope (no sensitive globals or tokens on `window`).
 * Validated, redacted diagnostic snapshots are posted to the isolated content
 * script for popup display.
 */

import {
    BRIDGE_CHANNELS,
    BRIDGE_MESSAGE_TYPES,
    DEFAULT_SETTINGS,
    DIAGNOSTIC_SCHEMA_VERSION,
    EXTENSION_VERSION,
} from "../shared/constants.js";
import {
    createEmptyCounters,
    createEmptyHookHealth,
    getPlatformSettings,
    normalizeSettings,
    sanitizeDiagnosticsSnapshot,
} from "../shared/settings.js";
import {
    classifySurface,
    isInstagramHost,
    isMawProxyLocation,
    isMessageRequestLocation,
    isMessengerHost,
    isSupportedFacebookHost,
    isTikTokHost,
} from "../shared/surface.js";
import { installBridgeGuard } from "./bridge-guard.js";
import { installFocusGuard } from "./focus-guard.js";
import { installModuleGuard } from "./module-guard.js";
import { installTransportGuard } from "./transport-guard.js";

export function startPageAgent(win = window) {
    if (!win || !win.location) return null;

    const host = String(win.location.hostname || "").toLowerCase();
    const isMessenger = isMessengerHost(host);
    const isFacebook = isSupportedFacebookHost(host);
    const isMawProxy = isMawProxyLocation(win.location);
    const isInstagram = isInstagramHost(host);
    const isTikTok = isTikTokHost(host);

    // Strictly exit on non-MAW `fbsbx.com` paths or unsupported domains.
    if (!isMessenger && !isFacebook && !isMawProxy && !isInstagram && !isTikTok) {
        return null;
    }

    if (win.__BLOCKSEEN_PAGE_AGENT_ACTIVE__) {
        return null;
    }
    win.__BLOCKSEEN_PAGE_AGENT_ACTIVE__ = true;

    let settings = { ...DEFAULT_SETTINGS };
    let settingsApplied = false;
    const counters = createEmptyCounters();
    const hooks = createEmptyHookHealth();
    const hookedModules = new Set();
    const preservedModules = new Set();
    const observedReadModules = new Set();

    const isTopFrame = (() => {
        try {
            return win.top == null || win.top === win;
        } catch (_err) {
            return false;
        }
    })();

    const initialSurfaceId = isMawProxy
        ? "maw_proxy"
        : isMessenger
          ? "messenger"
          : isInstagram
            ? "instagram"
            : isTikTok
              ? "tiktok"
              : "facebook";

    let emitTimer = null;

    function getTargetOrigin() {
        try {
            const origin = win.location?.origin;
            return origin && origin !== "null" ? origin : "*";
        } catch (_err) {
            return "*";
        }
    }

    function postToIsolatedWorld(type, payload = {}) {
        try {
            win.postMessage(
                {
                    channel: BRIDGE_CHANNELS.MAIN_TO_EXT,
                    type,
                    ...payload,
                },
                getTargetOrigin(),
            );
        } catch (_err) {
            // Ignore postMessage failures on torn-down frames
        }
    }

    function scheduleDiagnosticsEmit() {
        if (emitTimer !== null) return;
        const setTimer =
            typeof win.setTimeout === "function" ? win.setTimeout : setTimeout;
        emitTimer = setTimer(() => {
            emitTimer = null;
            emitDiagnosticsNow();
        }, 120);
    }

    function buildSnapshot() {
        const liveSurface = classifySurface(win.location, win.document);
        return sanitizeDiagnosticsSnapshot({
            schemaVersion: DIAGNOSTIC_SCHEMA_VERSION,
            version: EXTENSION_VERSION,
            surfaceId: liveSurface.id === "facebook_non_messaging"
                ? "facebook_non_messaging"
                : initialSurfaceId,
            supported: liveSurface.supported || isMawProxy,
            isTopFrame,
            isE2eeRoute: Boolean(liveSurface.isE2eeRoute),
            isMessageRequests: Boolean(liveSurface.isMessageRequests),
            readyState: String(win.document?.readyState || "unknown"),
            settingsApplied,
            hooks,
            counters,
            hookedModules: [...hookedModules],
            preservedModules: [...preservedModules],
            observedReadModules: [...observedReadModules],
            updatedAt: state.now(),
        });
    }

    function emitDiagnosticsNow() {
        const snapshot = buildSnapshot();
        if (snapshot) {
            postToIsolatedWorld(BRIDGE_MESSAGE_TYPES.DIAGNOSTICS_SNAPSHOT, {
                snapshot,
            });
        }
    }

    const state = {
        surfaceId: initialSurfaceId,
        isTopFrame,
        hasMessageRequestGrace: () => false,
        setMessageRequestGraceUntil: () => {},
        now() {
            return Date.now();
        },
        getSettings() {
            return settings;
        },
        isMessageRequestContext() {
            return (
                isMessageRequestLocation(win.location) ||
                state.hasMessageRequestGrace()
            );
        },
        getPlatformSettings() {
            return getPlatformSettings(settings, initialSurfaceId);
        },
        shouldBlockSeen() {
            if (!state.getPlatformSettings().hideSeen) return false;
            if (state.isMessageRequestContext()) return false;
            return true;
        },
        shouldBlockStoryView() {
            return Boolean(state.getPlatformSettings().blockStoryView);
        },
        shouldBlockTyping() {
            return Boolean(state.getPlatformSettings().blockTyping);
        },
        shouldBlockOnlineStatus() {
            return Boolean(state.getPlatformSettings().blockOnlineStatus);
        },
        shouldInterceptAny() {
            const ps = state.getPlatformSettings();
            return Boolean(
                state.shouldBlockSeen() ||
                    ps.blockStoryView ||
                    ps.blockTyping ||
                    ps.blockOnlineStatus,
            );
        },
        getInterceptionPolicy() {
            const ps = state.getPlatformSettings();
            return {
                blockSeen: state.shouldBlockSeen(),
                blockStoryView: Boolean(ps.blockStoryView),
                blockTyping: Boolean(ps.blockTyping),
                blockOnlineStatus: Boolean(ps.blockOnlineStatus),
            };
        },
        recordBlockedCategory(category) {
            if (category === "story") state.increment("storyViewsBlocked");
            else if (category === "typing") state.increment("typingIndicatorsBlocked");
            else if (category === "online") state.increment("onlineStatusBlocked");
        },
        shouldSpoofFocus() {
            const ps = state.getPlatformSettings();
            return Boolean(ps.hideSeen && ps.focusGuard);
        },
        shouldPreserveLocalUnread() {
            const ps = state.getPlatformSettings();
            return Boolean(ps.hideSeen && ps.preserveLocalUnread);
        },
        increment(counterKey) {
            if (Object.prototype.hasOwnProperty.call(counters, counterKey)) {
                counters[counterKey] += 1;
                scheduleDiagnosticsEmit();
            }
        },
        setHookHealth(hookKey, ok) {
            if (Object.prototype.hasOwnProperty.call(hooks, hookKey)) {
                hooks[hookKey] = Boolean(ok);
            }
        },
        recordHookedModule(name) {
            if (hookedModules.size < 48) {
                hookedModules.add(String(name));
                scheduleDiagnosticsEmit();
            }
        },
        recordPreservedModule(name) {
            if (preservedModules.size < 48) {
                preservedModules.add(String(name));
            }
        },
        recordObservedReadModule(name) {
            if (observedReadModules.size < 48) {
                observedReadModules.add(String(name));
            }
        },
        resetCounters() {
            const fresh = createEmptyCounters();
            for (const key of Object.keys(fresh)) {
                counters[key] = 0;
            }
            emitDiagnosticsNow();
        },
        getSnapshot: buildSnapshot,
    };

    // Install interception layers synchronously at `document_start`.
    // Meta surfaces get all four layers; Instagram & TikTok get Worker/Port bridge + Transport guards.
    if (isMessenger || isFacebook || isMawProxy) {
        installModuleGuard(win, state);
        installBridgeGuard(win, state);
        installTransportGuard(win, state);
        installFocusGuard(win, state);
    } else {
        installBridgeGuard(win, state);
        installTransportGuard(win, state);
    }

    // Listen for validated settings updates from the isolated content script.
    win.addEventListener("message", (event) => {
        if (event.source !== win) return;
        const data = event.data;
        if (!data || typeof data !== "object") return;
        if (data.channel !== BRIDGE_CHANNELS.EXT_TO_MAIN) return;

        if (data.type === BRIDGE_MESSAGE_TYPES.SETTINGS_SYNC) {
            settings = normalizeSettings(data.settings);
            settingsApplied = true;
            emitDiagnosticsNow();
            return;
        }

        if (data.type === BRIDGE_MESSAGE_TYPES.RESET_COUNTERS) {
            state.resetCounters();
            return;
        }
    });

    if (win.document && typeof win.document.addEventListener === "function") {
        win.document.addEventListener("readystatechange", () => {
            scheduleDiagnosticsEmit();
        });
    }

    // Request initial settings from isolated content script and emit initial health
    postToIsolatedWorld(BRIDGE_MESSAGE_TYPES.REQUEST_SYNC);
    emitDiagnosticsNow();

    return state;
}

if (typeof window !== "undefined") {
    startPageAgent(window);
}

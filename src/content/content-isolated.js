/**
 * ISOLATED-world content script (`document_start`).
 *
 * Security & trust boundaries:
 * - Only this isolated script and extension pages access `chrome.storage.local`
 *   and `chrome.runtime`.
 * - Page scripts in `MAIN` world CANNOT modify stored user preferences.
 * - Incoming diagnostic snapshots from `MAIN` world pass through strict schema
 *   sanitization (`sanitizeDiagnosticsSnapshot`) before reaching the extension
 *   service worker or popup.
 */

import {
    BRIDGE_CHANNELS,
    BRIDGE_MESSAGE_TYPES,
    DEFAULT_SETTINGS,
    RUNTIME_MESSAGE_TYPES,
    STORAGE_KEYS,
} from "../shared/constants.js";
import {
    normalizeSettings,
    sanitizeDiagnosticsSnapshot,
} from "../shared/settings.js";
import {
    isInstagramHost,
    isMawProxyLocation,
    isMessengerHost,
    isSupportedFacebookHost,
    isTikTokHost,
} from "../shared/surface.js";

export function startIsolatedBridge(win = window, chromeApi = globalThis.chrome) {
    if (!win || !win.location || !chromeApi?.storage?.local) return null;

    const host = String(win.location.hostname || "").toLowerCase();
    const isSupportedFrame =
        isMessengerHost(host) ||
        isSupportedFacebookHost(host) ||
        isMawProxyLocation(win.location) ||
        isInstagramHost(host) ||
        isTikTokHost(host);

    if (!isSupportedFrame) return null;
    if (win.__BLOCKSEEN_ISOLATED_ACTIVE__) return null;
    win.__BLOCKSEEN_ISOLATED_ACTIVE__ = true;

    let currentSettings = { ...DEFAULT_SETTINGS };
    let latestSnapshot = null;

    function getTargetOrigin() {
        try {
            const origin = win.location?.origin;
            return origin && origin !== "null" ? origin : "*";
        } catch (_err) {
            return "*";
        }
    }

    function pushSettingsToMain(settings) {
        try {
            win.postMessage(
                {
                    channel: BRIDGE_CHANNELS.EXT_TO_MAIN,
                    type: BRIDGE_MESSAGE_TYPES.SETTINGS_SYNC,
                    settings: normalizeSettings(settings),
                },
                getTargetOrigin(),
            );
        } catch (_err) {
            // Ignore torn-down frame errors
        }
    }

    function sendResetCountersToMain() {
        try {
            win.postMessage(
                {
                    channel: BRIDGE_CHANNELS.EXT_TO_MAIN,
                    type: BRIDGE_MESSAGE_TYPES.RESET_COUNTERS,
                },
                getTargetOrigin(),
            );
        } catch (_err) {
            // Ignore
        }
    }

    function forwardDiagnosticsToBackground(snapshot) {
        try {
            chromeApi.runtime?.sendMessage?.(
                {
                    type: RUNTIME_MESSAGE_TYPES.FRAME_DIAGNOSTICS,
                    snapshot,
                },
                () => {
                    void chromeApi.runtime?.lastError;
                },
            );
        } catch (_err) {
            // Extension context invalidated after extension reload: ignore quietly
        }
    }

    function loadAndPushSettings() {
        try {
            chromeApi.storage.local.get([STORAGE_KEYS.SETTINGS], (res) => {
                void chromeApi.runtime?.lastError;
                currentSettings = normalizeSettings(res?.[STORAGE_KEYS.SETTINGS]);
                pushSettingsToMain(currentSettings);
            });
        } catch (_err) {
            pushSettingsToMain(currentSettings);
        }
    }

    win.addEventListener("message", (event) => {
        if (event.source !== win) return;
        const data = event.data;
        if (!data || typeof data !== "object") return;
        if (data.channel !== BRIDGE_CHANNELS.MAIN_TO_EXT) return;

        if (data.type === BRIDGE_MESSAGE_TYPES.REQUEST_SYNC) {
            loadAndPushSettings();
            return;
        }

        if (data.type === BRIDGE_MESSAGE_TYPES.DIAGNOSTICS_SNAPSHOT) {
            const clean = sanitizeDiagnosticsSnapshot(data.snapshot);
            if (!clean) return;
            latestSnapshot = clean;
            forwardDiagnosticsToBackground(clean);
        }
    });

    try {
        chromeApi.storage.onChanged.addListener((changes, areaName) => {
            if (areaName !== "local") return;
            if (changes[STORAGE_KEYS.SETTINGS]) {
                currentSettings = normalizeSettings(
                    changes[STORAGE_KEYS.SETTINGS].newValue,
                );
                pushSettingsToMain(currentSettings);
            }
        });
    } catch (_err) {
        // Ignore
    }

    try {
        chromeApi.runtime?.onMessage?.addListener(
            (message, _sender, sendResponse) => {
                if (!message || typeof message !== "object") return false;
                if (message.type === RUNTIME_MESSAGE_TYPES.RESET_TAB_COUNTERS) {
                    sendResetCountersToMain();
                    sendResponse({ ok: true });
                    return false;
                }
                return false;
            },
        );
    } catch (_err) {
        // Ignore
    }

    loadAndPushSettings();
    // Re-push once shortly after startup in case of early document race
    setTimeout(() => pushSettingsToMain(currentSettings), 250);

    return {
        getLatestSnapshot: () => latestSnapshot,
        getCurrentSettings: () => currentSettings,
    };
}

if (typeof window !== "undefined" && typeof chrome !== "undefined") {
    startIsolatedBridge(window, chrome);
}

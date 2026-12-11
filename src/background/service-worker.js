/**
 * Manifest V3 Background Service Worker.
 *
 * Responsibilities:
 * - Initialize persistent default settings in `chrome.storage.local` without
 *   overwriting existing user choices.
 * - Maintain ephemeral per-tab, per-frame redacted diagnostics in RAM +
 *   `chrome.storage.session` (cleared automatically when the browser closes).
 * - Compute and display honest toolbar badge text (`OFF`, `UNV`, `ON`, `RLD`, `ERR`).
 * - Serve consolidated tab status & redacted diagnostics to the popup UI.
 */

import {
    BUILD_VERIFICATION,
    DEFAULT_SETTINGS,
    RUNTIME_MESSAGE_TYPES,
    STORAGE_KEYS,
} from "../shared/constants.js";
import {
    deriveHonestStatus,
    hasAnyProtectionEnabled,
    mergeFrameDiagnostics,
    normalizeSettings,
    sanitizeDiagnosticsSnapshot,
} from "../shared/settings.js";
import { classifyUrlSurface } from "../shared/surface.js";

const SESSION_DIAG_KEY = "blockseenTabDiagnostics";

const BADGE_COLORS = {
    neutral: "#64748b",
    muted: "#475569",
    warning: "#d97706",
    danger: "#dc2626",
    verified: "#16a34a",
};

export function startServiceWorker(chromeApi = globalThis.chrome) {
    if (!chromeApi?.runtime) return null;

    // Map<tabId: number, Map<frameId: number, DiagnosticsSnapshot>>
    const tabFrames = new Map();
    let sessionHydrated = false;

    async function hydrateFromSession() {
        if (sessionHydrated) return;
        sessionHydrated = true;
        if (!chromeApi.storage?.session) return;
        try {
            const stored = await chromeApi.storage.session.get([SESSION_DIAG_KEY]);
            const rawTabs = stored?.[SESSION_DIAG_KEY];
            if (!rawTabs || typeof rawTabs !== "object") return;
            for (const [tabKey, frameObj] of Object.entries(rawTabs)) {
                const tabId = Number(tabKey);
                if (!Number.isInteger(tabId) || !frameObj || typeof frameObj !== "object") {
                    continue;
                }
                const fMap = new Map();
                for (const [frameKey, snap] of Object.entries(frameObj)) {
                    const frameId = Number(frameKey);
                    const clean = sanitizeDiagnosticsSnapshot(snap);
                    if (Number.isInteger(frameId) && clean) {
                        fMap.set(frameId, clean);
                    }
                }
                if (fMap.size > 0) tabFrames.set(tabId, fMap);
            }
        } catch (_err) {
            // Session storage optional fallback
        }
    }

    async function persistToSession() {
        if (!chromeApi.storage?.session) return;
        try {
            const serialized = {};
            for (const [tabId, fMap] of tabFrames.entries()) {
                serialized[tabId] = Object.fromEntries(fMap.entries());
            }
            await chromeApi.storage.session.set({
                [SESSION_DIAG_KEY]: serialized,
            });
        } catch (_err) {
            // Ignore session quota errors
        }
    }

    async function getSettings() {
        try {
            const res = await chromeApi.storage.local.get([STORAGE_KEYS.SETTINGS]);
            return normalizeSettings(res?.[STORAGE_KEYS.SETTINGS]);
        } catch (_err) {
            return { ...DEFAULT_SETTINGS };
        }
    }

    async function ensureInitializedSettings() {
        try {
            const res = await chromeApi.storage.local.get([STORAGE_KEYS.SETTINGS]);
            const merged = normalizeSettings(res?.[STORAGE_KEYS.SETTINGS]);
            await chromeApi.storage.local.set({
                [STORAGE_KEYS.SETTINGS]: merged,
            });
            return merged;
        } catch (_err) {
            return { ...DEFAULT_SETTINGS };
        }
    }

    function getMergedDiagnosticsForTab(tabId) {
        const fMap = tabFrames.get(tabId);
        if (!fMap) return mergeFrameDiagnostics([]);
        return mergeFrameDiagnostics([...fMap.values()]);
    }

    async function updateBadgeForTab(tabId, tabUrlHint = null) {
        if (!chromeApi.action?.setBadgeText) return;
        await hydrateFromSession();
        const settings = await getSettings();

        let url = tabUrlHint;
        if (!url && Number.isInteger(tabId) && chromeApi.tabs?.get) {
            try {
                const tab = await chromeApi.tabs.get(tabId);
                url = tab?.url || "";
            } catch (_err) {
                url = "";
            }
        }

        const mergedDiag = Number.isInteger(tabId)
            ? getMergedDiagnosticsForTab(tabId)
            : mergeFrameDiagnostics([]);

        let surface = classifyUrlSurface(url);
        // Upgrade Facebook feed standby surface if live frame reports supported mini-chat
        if (
            mergedDiag.topSurface?.surfaceId === "facebook" &&
            mergedDiag.topSurface.supported
        ) {
            surface = {
                id: "facebook",
                supported: true,
                label: "Facebook Messaging",
            };
        }

        if (!hasAnyProtectionEnabled(settings, surface.supported ? surface.id : null)) {
            await safeSetBadge(chromeApi, tabId, "OFF", BADGE_COLORS.neutral);
            return;
        }

        const status = deriveHonestStatus({
            settings,
            tabSurface: surface,
            mergedDiagnostics: mergedDiag,
            buildVerification: BUILD_VERIFICATION,
        });

        await safeSetBadge(
            chromeApi,
            tabId,
            status.badgeText,
            BADGE_COLORS[status.tone] || BADGE_COLORS.neutral,
        );
    }

    async function refreshAllKnownBadges() {
        if (!chromeApi.tabs?.query) return;
        try {
            const tabs = await chromeApi.tabs.query({});
            for (const tab of tabs) {
                if (Number.isInteger(tab.id)) {
                    await updateBadgeForTab(tab.id, tab.url || "");
                }
            }
        } catch (_err) {
            // Ignore
        }
    }

    chromeApi.runtime.onInstalled?.addListener(() => {
        ensureInitializedSettings().then(() => refreshAllKnownBadges());
    });

    chromeApi.runtime.onStartup?.addListener(() => {
        hydrateFromSession().then(() => refreshAllKnownBadges());
    });

    chromeApi.storage?.onChanged?.addListener((changes, areaName) => {
        if (areaName === "local" && changes[STORAGE_KEYS.SETTINGS]) {
            refreshAllKnownBadges();
        }
    });

    chromeApi.tabs?.onRemoved?.addListener((tabId) => {
        if (tabFrames.delete(tabId)) {
            persistToSession();
        }
    });

    chromeApi.tabs?.onActivated?.addListener(({ tabId }) => {
        updateBadgeForTab(tabId);
    });

    chromeApi.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
        if (changeInfo.status === "loading") {
            // Clear stale frame snapshots on top-level navigation reload
            tabFrames.delete(tabId);
            persistToSession();
        }
        if (changeInfo.status === "complete" || changeInfo.url) {
            updateBadgeForTab(tabId, tab?.url || changeInfo.url || "");
        }
    });

    chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!message || typeof message !== "object") return false;

        if (message.type === RUNTIME_MESSAGE_TYPES.FRAME_DIAGNOSTICS) {
            const tabId = sender?.tab?.id;
            const frameId = Number.isInteger(sender?.frameId)
                ? sender.frameId
                : 0;
            if (!Number.isInteger(tabId)) {
                sendResponse({ ok: false });
                return false;
            }
            const clean = sanitizeDiagnosticsSnapshot(message.snapshot);
            if (!clean) {
                sendResponse({ ok: false });
                return false;
            }

            hydrateFromSession().then(async () => {
                if (!tabFrames.has(tabId)) {
                    tabFrames.set(tabId, new Map());
                }
                tabFrames.get(tabId).set(frameId, clean);
                await persistToSession();
                await updateBadgeForTab(tabId, sender?.tab?.url || "");
                sendResponse({ ok: true });
            });
            return true;
        }

        if (message.type === RUNTIME_MESSAGE_TYPES.GET_TAB_STATE) {
            // Restrict to extension pages (popup has no sender.tab)
            if (sender?.tab !== undefined) {
                sendResponse({ ok: false, error: "unauthorized_sender" });
                return false;
            }

            hydrateFromSession().then(async () => {
                const settings = await getSettings();
                const tabId = message.tabId;
                const tabUrl = typeof message.tabUrl === "string" ? message.tabUrl : "";
                const mergedDiagnostics = Number.isInteger(tabId)
                    ? getMergedDiagnosticsForTab(tabId)
                    : mergeFrameDiagnostics([]);

                let tabSurface = classifyUrlSurface(tabUrl);
                if (
                    mergedDiagnostics.topSurface?.surfaceId === "facebook" &&
                    mergedDiagnostics.topSurface.supported &&
                    !tabSurface.supported
                ) {
                    tabSurface = {
                        id: "facebook",
                        supported: true,
                        label: "Facebook Messaging",
                    };
                }

                const status = deriveHonestStatus({
                    settings,
                    tabSurface,
                    mergedDiagnostics,
                    buildVerification: BUILD_VERIFICATION,
                });

                sendResponse({
                    ok: true,
                    settings,
                    tabSurface,
                    status,
                    diagnostics: mergedDiagnostics,
                    buildVerification: BUILD_VERIFICATION,
                });
            });
            return true;
        }

        if (message.type === RUNTIME_MESSAGE_TYPES.RESET_TAB_COUNTERS) {
            if (sender?.tab !== undefined) {
                sendResponse({ ok: false });
                return false;
            }
            const tabId = message.tabId;
            hydrateFromSession().then(async () => {
                if (Number.isInteger(tabId) && chromeApi.tabs?.sendMessage) {
                    try {
                        await chromeApi.tabs.sendMessage(tabId, {
                            type: RUNTIME_MESSAGE_TYPES.RESET_TAB_COUNTERS,
                        });
                    } catch (_err) {
                        // Tab may not have content script loaded
                    }
                }
                sendResponse({ ok: true });
            });
            return true;
        }

        return false;
    });

    return {
        getMergedDiagnosticsForTab,
        updateBadgeForTab,
    };
}

async function safeSetBadge(chromeApi, tabId, text, color) {
    try {
        const target = Number.isInteger(tabId) ? { tabId, text } : { text };
        await chromeApi.action.setBadgeText(target);
        if (text && chromeApi.action.setBadgeBackgroundColor) {
            await chromeApi.action.setBadgeBackgroundColor(
                Number.isInteger(tabId) ? { tabId, color } : { color },
            );
        }
    } catch (_err) {
        // Tab may have closed while setting badge
    }
}

if (typeof chrome !== "undefined" && chrome.runtime) {
    startServiceWorker(chrome);
}

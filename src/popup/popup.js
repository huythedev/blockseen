/**
 * Extension Popup UI Controller.
 *
 * Displays honest verification state (`Disabled`, `Active — Unverified`,
 * `Verified for tested configuration`, `Reload required`, or `Unsupported`)
 * and local redacted diagnostics without ever touching private message contents.
 */

import {
    BUILD_VERIFICATION,
    DEFAULT_SETTINGS,
    EXTENSION_VERSION,
    RUNTIME_MESSAGE_TYPES,
    STORAGE_KEYS,
} from "../shared/constants.js";
import { normalizeSettings } from "../shared/settings.js";

const TONE_DOT_COLORS = {
    verified: "#4fd18b",
    warning: "#e3ab3b",
    danger: "#ff6a6a",
    neutral: "#a9b8ae",
    muted: "#a9b8ae",
};

const COUNTER_LABELS = [
    ["preEnqueueTask21Suppressed", "Pre-enqueue Task 21 suppressed"],
    ["directReadReceiptExportsBlocked", "Direct receipt exports blocked"],
    ["mawProxyReadSuppressed", "MAW E2EE proxy reads suppressed"],
    ["mawReadFlagsSanitized", "MAW receipt flags sanitized"],
    ["bridgeMessagesBlocked", "Worker/Port receipt calls dropped"],
    ["bridgeMessagesSanitized", "Worker/Port mixed batches sanitized"],
    ["wsFramesBlocked", "WebSocket receipt frames dropped"],
    ["wsFramesSanitized", "WebSocket mixed batches re-framed"],
    ["httpRequestsBlocked", "HTTP/GraphQL receipt writes blocked"],
    ["httpPayloadsSanitized", "HTTP/GraphQL batches sanitized"],
    ["localUnreadCallbacksSuppressed", "Local unread callbacks held"],
    ["focusChecksSpoofed", "Focus checks spoofed (hasFocus)"],
    ["focusEventsSuppressed", "Window/doc focus events held"],
    ["workersObserved", "Workers observed"],
    ["sharedWorkersObserved", "SharedWorkers observed"],
];

const HOOK_LABELS = [
    ["moduleLoaderHooked", "Module __d"],
    ["moduleDefinitionsObserved", "__d Seen"],
    ["messagePortBridgeHooked", "MessagePort"],
    ["workerBridgeHooked", "Worker"],
    ["webSocketHooked", "WebSocket"],
    ["fetchHooked", "Fetch/XHR"],
    ["focusHooked", "Focus Guard"],
];

export function initPopup(doc = document, chromeApi = globalThis.chrome) {
    const elVersion = doc.getElementById("versionLabel");
    const elDot = doc.getElementById("statusDot");
    const elBadge = doc.getElementById("statusBadge");
    const elCard = doc.getElementById("statusCard");
    const elTitle = doc.getElementById("statusTitle");
    const elDetail = doc.getElementById("statusDetail");
    const inputHideSeen = doc.getElementById("toggleHideSeen");
    const inputFocusGuard = doc.getElementById("toggleFocusGuard");
    const inputPreserveUnread = doc.getElementById("togglePreserveUnread");
    const elDiagTotal = doc.getElementById("diagTotalBadge");
    const elHookGrid = doc.getElementById("hookHealthGrid");
    const elCounters = doc.getElementById("counterList");
    const elModules = doc.getElementById("moduleList");
    const btnRefresh = doc.getElementById("btnRefreshDiag");
    const btnReset = doc.getElementById("btnResetCounters");

    let activeTabId = null;
    let activeTabUrl = "";
    let currentSettings = { ...DEFAULT_SETTINGS };

    if (elVersion) {
        elVersion.textContent = BUILD_VERIFICATION.verified
            ? `v${EXTENSION_VERSION}`
            : `v${EXTENSION_VERSION} • ${BUILD_VERIFICATION.status}`;
    }

    function applySettingsToControls(settings) {
        currentSettings = normalizeSettings(settings);
        inputHideSeen.checked = currentSettings.hideSeen;
        inputFocusGuard.checked = currentSettings.focusGuard;
        inputPreserveUnread.checked = currentSettings.preserveLocalUnread;

        inputFocusGuard.disabled = !currentSettings.hideSeen;
        inputPreserveUnread.disabled = !currentSettings.hideSeen;
        inputFocusGuard
            .closest(".control-row")
            ?.classList.toggle("disabled-subrow", !currentSettings.hideSeen);
        inputPreserveUnread
            .closest(".control-row")
            ?.classList.toggle("disabled-subrow", !currentSettings.hideSeen);
    }

    async function saveSettings(patch) {
        const next = normalizeSettings({ ...currentSettings, ...patch });
        applySettingsToControls(next);
        try {
            await chromeApi.storage.local.set({
                [STORAGE_KEYS.SETTINGS]: next,
            });
        } catch (_err) {
            // Ignore
        }
        await refreshTabState();
    }

    async function resolveActiveTab() {
        if (!chromeApi.tabs?.query) return;
        try {
            const tabs = await chromeApi.tabs.query({
                active: true,
                currentWindow: true,
            });
            const tab = tabs?.[0];
            activeTabId = Number.isInteger(tab?.id) ? tab.id : null;
            activeTabUrl = typeof tab?.url === "string" ? tab.url : "";
        } catch (_err) {
            activeTabId = null;
            activeTabUrl = "";
        }
    }

    function renderState(response) {
        if (!response || !response.ok) {
            elTitle.textContent = "Unable to read extension state";
            elDetail.textContent = "Try closing and reopening the popup.";
            return;
        }

        applySettingsToControls(response.settings);

        const status = response.status;
        elCard.dataset.tone = status.tone || "neutral";
        elDot.style.background =
            TONE_DOT_COLORS[status.tone] || TONE_DOT_COLORS.neutral;
        elBadge.textContent = status.badgeText || "—";
        elTitle.textContent = status.title;
        elDetail.textContent = status.detail;

        const diag = response.diagnostics || {};
        const counters = diag.counters || {};
        const hooks = diag.hooks || {};

        const suppressedReceiptsTotal =
            (counters.preEnqueueTask21Suppressed || 0) +
            (counters.directReadReceiptExportsBlocked || 0) +
            (counters.mawProxyReadSuppressed || 0) +
            (counters.mawReadFlagsSanitized || 0) +
            (counters.bridgeMessagesBlocked || 0) +
            (counters.bridgeMessagesSanitized || 0) +
            (counters.wsFramesBlocked || 0) +
            (counters.wsFramesSanitized || 0) +
            (counters.httpRequestsBlocked || 0) +
            (counters.httpPayloadsSanitized || 0);

        elDiagTotal.textContent = `${suppressedReceiptsTotal} receipt op${suppressedReceiptsTotal === 1 ? "" : "s"} suppressed`;

        elHookGrid.replaceChildren();
        for (const [key, label] of HOOK_LABELS) {
            const item = doc.createElement("div");
            item.className = "diag-item";
            const nameSpan = doc.createElement("span");
            nameSpan.textContent = label;
            const valSpan = doc.createElement("strong");
            valSpan.textContent = hooks[key] ? "OK" : "—";
            item.append(nameSpan, valSpan);
            elHookGrid.appendChild(item);
        }

        elCounters.replaceChildren();
        for (const [key, label] of COUNTER_LABELS) {
            const row = doc.createElement("div");
            row.className = "counter-row";
            const nameSpan = doc.createElement("span");
            nameSpan.textContent = label;
            const valStrong = doc.createElement("strong");
            valStrong.textContent = String(counters[key] || 0);
            row.append(nameSpan, valStrong);
            elCounters.appendChild(row);
        }

        const modParts = [];
        if (diag.hookedModules?.length) {
            modParts.push(`Hooked: ${diag.hookedModules.join(", ")}`);
        }
        if (diag.preservedModules?.length) {
            modParts.push(`Preserved native: ${diag.preservedModules.join(", ")}`);
        }
        if (diag.observedReadModules?.length) {
            modParts.push(`Observed: ${diag.observedReadModules.join(", ")}`);
        }
        elModules.textContent =
            modParts.length > 0
                ? modParts.join(" | ")
                : "None observed on this tab yet";
    }

    async function refreshTabState() {
        await resolveActiveTab();
        try {
            const response = await chromeApi.runtime.sendMessage({
                type: RUNTIME_MESSAGE_TYPES.GET_TAB_STATE,
                tabId: activeTabId,
                tabUrl: activeTabUrl,
            });
            renderState(response);
        } catch (_err) {
            renderState(null);
        }
    }

    inputHideSeen.addEventListener("change", () => {
        saveSettings({ hideSeen: inputHideSeen.checked });
    });

    inputFocusGuard.addEventListener("change", () => {
        saveSettings({ focusGuard: inputFocusGuard.checked });
    });

    inputPreserveUnread.addEventListener("change", () => {
        saveSettings({ preserveLocalUnread: inputPreserveUnread.checked });
    });

    btnRefresh?.addEventListener("click", () => {
        refreshTabState();
    });

    btnReset?.addEventListener("click", async () => {
        await resolveActiveTab();
        try {
            await chromeApi.runtime.sendMessage({
                type: RUNTIME_MESSAGE_TYPES.RESET_TAB_COUNTERS,
                tabId: activeTabId,
            });
        } catch (_err) {
            // Ignore
        }
        setTimeout(refreshTabState, 160);
    });

    refreshTabState();
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
    initPopup(document, chrome);
}

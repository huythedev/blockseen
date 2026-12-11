/**
 * Strict schema normalization and cross-world validation for settings and
 * redacted diagnostics.
 *
 * Security boundary:
 * - User settings originate ONLY from extension storage (popup/service-worker/isolated script).
 * - Diagnostics flowing from MAIN world to ISOLATED world are sanitized to
 *   known boolean flags, bounded safe integers, and validated static module
 *   identifiers (never user text, thread IDs, user IDs, cookies, or URLs).
 */

import {
    COUNTER_KEYS,
    DEFAULT_PLATFORM_SETTINGS,
    DEFAULT_SETTINGS,
    DIAGNOSTIC_SCHEMA_VERSION,
    EXTENSION_VERSION,
    HOOK_HEALTH_KEYS,
} from "./constants.js";

const MAX_COUNTER_VALUE = 10_000_000;
const MAX_MODULE_LIST_ITEMS = 48;
const STATIC_MODULE_NAME_RE = /^(?:LS|MW|MAW|WAWeb|Comet|Messenger)[A-Za-z0-9_.$:-]{1,90}$/;
const NUMERIC_ID_RUN_RE = /\d{6,}/;
const ALLOWED_SURFACES = new Set([
    "messenger",
    "facebook",
    "maw_proxy",
    "instagram",
    "tiktok",
    "facebook_non_messaging",
    "unsupported",
]);

export function platformKeyForSurface(surfaceId) {
    if (surfaceId === "instagram") return "instagram";
    if (surfaceId === "tiktok") return "tiktok";
    return "facebook";
}

function normalizePlatformSlice(rawSlice, defaults, fallbackFlat = null, includeMessengerExtras = false) {
    const src = rawSlice && typeof rawSlice === "object" ? rawSlice : {};
    const fb = fallbackFlat && typeof fallbackFlat === "object" ? fallbackFlat : {};
    const pick = (key) => {
        if (typeof src[key] === "boolean") return src[key];
        if (typeof fb[key] === "boolean") return fb[key];
        return defaults[key];
    };
    const out = {
        hideSeen: pick("hideSeen"),
        blockStoryView: pick("blockStoryView"),
        blockTyping: pick("blockTyping"),
        blockOnlineStatus: pick("blockOnlineStatus"),
    };
    if (includeMessengerExtras) {
        out.focusGuard = pick("focusGuard");
        out.preserveLocalUnread = pick("preserveLocalUnread");
    }
    return out;
}

export function normalizeSettings(input) {
    const src = input && typeof input === "object" ? input : {};
    const hasPlatforms = Boolean(src.platforms && typeof src.platforms === "object");
    const rawPlatforms = hasPlatforms ? src.platforms : {};

    // When legacy flat keys are provided without `platforms`, seed all 3 platforms from them.
    const flatFallback = hasPlatforms ? null : src;

    const facebook = normalizePlatformSlice(
        rawPlatforms.facebook,
        DEFAULT_PLATFORM_SETTINGS.facebook,
        flatFallback,
        true,
    );
    const instagram = normalizePlatformSlice(
        rawPlatforms.instagram,
        DEFAULT_PLATFORM_SETTINGS.instagram,
        flatFallback,
        false,
    );
    const tiktok = normalizePlatformSlice(
        rawPlatforms.tiktok,
        DEFAULT_PLATFORM_SETTINGS.tiktok,
        flatFallback,
        false,
    );

    return {
        hideSeen: facebook.hideSeen,
        blockStoryView: facebook.blockStoryView,
        blockTyping: facebook.blockTyping,
        blockOnlineStatus: facebook.blockOnlineStatus,
        focusGuard: facebook.focusGuard,
        preserveLocalUnread: facebook.preserveLocalUnread,
        platforms: {
            facebook,
            instagram,
            tiktok,
        },
    };
}

export function getPlatformSettings(settings, surfaceId = "messenger") {
    const normalized = normalizeSettings(settings);
    return normalized.platforms[platformKeyForSurface(surfaceId)];
}

export function hasAnyProtectionEnabled(settings, surfaceId = null) {
    const s = normalizeSettings(settings);
    if (surfaceId) {
        const ps = s.platforms[platformKeyForSurface(surfaceId)];
        return Boolean(
            ps.hideSeen || ps.blockStoryView || ps.blockTyping || ps.blockOnlineStatus,
        );
    }
    return Object.values(s.platforms).some(
        (ps) =>
            ps.hideSeen || ps.blockStoryView || ps.blockTyping || ps.blockOnlineStatus,
    );
}

export function createEmptyCounters() {
    const counters = {};
    for (const key of COUNTER_KEYS) {
        counters[key] = 0;
    }
    return counters;
}

export function createEmptyHookHealth() {
    const hooks = {};
    for (const key of HOOK_HEALTH_KEYS) {
        hooks[key] = false;
    }
    return hooks;
}

export function sanitizeCounterValue(value) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return 0;
    }
    return Math.min(Math.floor(value), MAX_COUNTER_VALUE);
}

export function sanitizeCounters(input) {
    const src = input && typeof input === "object" ? input : {};
    const out = {};
    for (const key of COUNTER_KEYS) {
        out[key] = sanitizeCounterValue(src[key]);
    }
    return out;
}

export function sanitizeHookHealth(input) {
    const src = input && typeof input === "object" ? input : {};
    const out = {};
    for (const key of HOOK_HEALTH_KEYS) {
        out[key] = src[key] === true;
    }
    return out;
}

/**
 * Accepts only static Meta bundle module names matching known prefixes and
 * rejects anything containing >=6 consecutive digits (so account/thread IDs
 * can never slip into diagnostics even if passed to `__d`).
 */
export function sanitizeModuleNameList(list) {
    if (!Array.isArray(list)) return [];
    const unique = new Set();
    for (const item of list) {
        if (typeof item !== "string") continue;
        const trimmed = item.trim();
        if (!STATIC_MODULE_NAME_RE.test(trimmed)) continue;
        if (NUMERIC_ID_RUN_RE.test(trimmed)) continue;
        unique.add(trimmed);
        if (unique.size >= MAX_MODULE_LIST_ITEMS) break;
    }
    return [...unique];
}

export function sanitizeDiagnosticsSnapshot(raw) {
    if (!raw || typeof raw !== "object") return null;
    const surfaceId = ALLOWED_SURFACES.has(raw.surfaceId)
        ? raw.surfaceId
        : "unsupported";

    return {
        schemaVersion: DIAGNOSTIC_SCHEMA_VERSION,
        version: EXTENSION_VERSION,
        surfaceId,
        supported: raw.supported === true && surfaceId !== "unsupported",
        isTopFrame: raw.isTopFrame === true,
        isE2eeRoute: raw.isE2eeRoute === true,
        isMessageRequests: raw.isMessageRequests === true,
        readyState:
            raw.readyState === "loading" ||
            raw.readyState === "interactive" ||
            raw.readyState === "complete"
                ? raw.readyState
                : "unknown",
        settingsApplied: raw.settingsApplied === true,
        hooks: sanitizeHookHealth(raw.hooks),
        counters: sanitizeCounters(raw.counters),
        hookedModules: sanitizeModuleNameList(raw.hookedModules),
        preservedModules: sanitizeModuleNameList(raw.preservedModules),
        observedReadModules: sanitizeModuleNameList(raw.observedReadModules),
        updatedAt:
            typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
                ? Math.floor(raw.updatedAt)
                : Date.now(),
    };
}

export function mergeFrameDiagnostics(frames) {
    const mergedCounters = createEmptyCounters();
    const mergedHooks = createEmptyHookHealth();
    const hookedModules = new Set();
    const preservedModules = new Set();
    const observedReadModules = new Set();
    const surfacesSeen = new Set();
    let hasTopMessengerOrFb = false;
    let hasMawProxyFrame = false;
    let topSurface = null;

    for (const frame of frames || []) {
        const clean = sanitizeDiagnosticsSnapshot(frame);
        if (!clean) continue;
        surfacesSeen.add(clean.surfaceId);
        if (clean.surfaceId === "maw_proxy") {
            hasMawProxyFrame = true;
        }
        if (clean.isTopFrame) {
            topSurface = clean;
            if (clean.surfaceId === "messenger" || clean.surfaceId === "facebook") {
                hasTopMessengerOrFb = true;
            }
        }
        for (const key of COUNTER_KEYS) {
            mergedCounters[key] = sanitizeCounterValue(
                mergedCounters[key] + clean.counters[key],
            );
        }
        for (const key of HOOK_HEALTH_KEYS) {
            if (clean.hooks[key]) mergedHooks[key] = true;
        }
        for (const m of clean.hookedModules) hookedModules.add(m);
        for (const m of clean.preservedModules) preservedModules.add(m);
        for (const m of clean.observedReadModules) observedReadModules.add(m);
    }

    return {
        frameCount: Array.isArray(frames) ? frames.length : 0,
        surfacesSeen: [...surfacesSeen],
        hasTopMessengerOrFb,
        hasMawProxyFrame,
        topSurface,
        hooks: mergedHooks,
        counters: mergedCounters,
        hookedModules: [...hookedModules].slice(0, MAX_MODULE_LIST_ITEMS),
        preservedModules: [...preservedModules].slice(0, MAX_MODULE_LIST_ITEMS),
        observedReadModules: [...observedReadModules].slice(
            0,
            MAX_MODULE_LIST_ITEMS,
        ),
    };
}

/**
 * Computes the honest user-facing status without ever claiming "Verified" or
 * "Protected" when live verification is absent or capability checks fail.
 */
export function deriveHonestStatus({
    settings,
    tabSurface,
    mergedDiagnostics,
    buildVerification,
}) {
    const normalized = normalizeSettings(settings);
    const activeSurfaceId = tabSurface?.supported ? tabSurface.id : null;
    if (!hasAnyProtectionEnabled(normalized, activeSurfaceId)) {
        return {
            code: "DISABLED",
            badgeText: "OFF",
            title: "Disabled",
            detail: "All BlockSeen privacy shields are turned off for this platform.",
            tone: "neutral",
        };
    }

    if (!tabSurface || !tabSurface.supported) {
        const label = tabSurface?.label || "Unsupported tab";
        return {
            code: "UNSUPPORTED",
            badgeText: "",
            title: "Unsupported on this tab",
            detail: `${label}. BlockSeen operates on messenger.com, desktop facebook.com, instagram.com, and tiktok.com.`,
            tone: "muted",
        };
    }

    const diag = mergedDiagnostics || null;
    if (!diag || diag.frameCount === 0) {
        return {
            code: "NEEDS_RELOAD",
            badgeText: "RLD",
            title: "Reload tab required",
            detail: "This tab was open before BlockSeen initialized. Reload the tab once so document_start hooks can attach before the site boots.",
            tone: "warning",
        };
    }

    const isMetaMessagingSurface =
        tabSurface.id === "messenger" ||
        tabSurface.id === "facebook" ||
        tabSurface.id === "maw_proxy";

    const coreHooksHealthy = isMetaMessagingSurface
        ? diag.hooks.moduleLoaderHooked &&
          diag.hooks.messagePortBridgeHooked &&
          diag.hooks.webSocketHooked &&
          diag.hooks.fetchHooked
        : diag.hooks.webSocketHooked && diag.hooks.fetchHooked;

    if (!coreHooksHealthy) {
        return {
            code: "DEGRADED",
            badgeText: "ERR",
            title: "Unsupported / Hook mismatch",
            detail: "One or more required MAIN-world interception hooks did not attach. Do not assume privacy signals are suppressed.",
            tone: "danger",
        };
    }

    if (
        isMetaMessagingSurface &&
        diag.topSurface?.readyState === "complete" &&
        !diag.hooks.moduleDefinitionsObserved
    ) {
        return {
            code: "UNVERIFIED_LOADER_NOT_SEEN",
            badgeText: "UNV",
            title: "Active — Unverified (Module loader not observed)",
            detail: "Transport and bridge guards are active, but window.__d module definitions were not observed on this page load. Reload the tab and verify with a test account.",
            tone: "warning",
        };
    }

    const isVerifiedForSurface =
        buildVerification?.verified === true &&
        Array.isArray(buildVerification.verifiedSurfaces) &&
        buildVerification.verifiedSurfaces.includes(tabSurface.id);

    if (isVerifiedForSurface) {
        return {
            code: "VERIFIED_FOR_CONFIG",
            badgeText: "ON",
            title: "Verified for tested configuration",
            detail: `Sender-side Seen suppression verified on ${tabSurface.label} (build ${buildVerification.version}).`,
            tone: "verified",
        };
    }

    return {
        code: "ACTIVE_UNVERIFIED",
        badgeText: "UNV",
        title: "Active — Unverified build",
        detail: `Hooks attached on ${tabSurface.label}${diag.hasMawProxyFrame ? " + MAW proxy" : ""}. Independent two-account sender-side verification has not been completed on build ${EXTENSION_VERSION}.`,
        tone: "warning",
    };
}

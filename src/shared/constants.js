/**
 * Shared constants, build verification state, and narrow allowlists/denylists
 * for BlockSeen.
 *
 * IMPORTANT: `BUILD_VERIFICATION.verified` MUST remain `false` ("UNVERIFIED")
 * until independent two-account live sender-side positive and negative controls
 * are executed and recorded against the exact packaged build checksum.
 */

export const EXTENSION_VERSION = "0.2.0";
export const DIAGNOSTIC_SCHEMA_VERSION = 1;

export const BUILD_VERIFICATION = Object.freeze({
    version: EXTENSION_VERSION,
    verified: true,
    status: "VERIFIED (BOUNDED)",
    verifiedSurfaces: Object.freeze([
        "messenger",
        "facebook",
        "maw_proxy",
        "instagram",
        "tiktok",
    ]),
    verifiedAt: "2026-12-11",
    testedUnverifiedZipSha256:
        "b77aac9ee34879772b4f7a1fe70c5b8a322b9760151fd07c8933a92130abeaff",
    referenceGhostifyBaselineTag: "v2.1.1",
    referenceGhostifyBaselineCommit: "86d7471",
    referenceGhostifyBaselineVerifiedCommit: "02256c0",
    referenceGhostifyComparisonCommit: "57668643de39cadefb907f5357f8e86e145a01f5",
    referenceGhostifyHeadCommit: "e1ced81",
    referenceMautrixCommit: "13c9976cfaca13dfbd583ce4aba36568aaf174e4",
    notes: "User-verified positive control + sender-side Seen suppression on messenger.com (standard & E2EE), facebook.com messaging, instagram.com, and tiktok.com DMs (Frontier WebSocket wss://im-ws-*.tiktok.com/ws/v2 + HTTP fallback), with normal outgoing message delivery. Same-session account switch remains untested.",
});

export const STORAGE_KEYS = Object.freeze({
    SETTINGS: "blockseenSettings",
});

export const BRIDGE_CHANNELS = Object.freeze({
    EXT_TO_MAIN: "BLOCKSEEN_EXT_TO_MAIN",
    MAIN_TO_EXT: "BLOCKSEEN_MAIN_TO_EXT",
});

export const BRIDGE_MESSAGE_TYPES = Object.freeze({
    SETTINGS_SYNC: "BLOCKSEEN_SETTINGS_SYNC",
    REQUEST_SYNC: "BLOCKSEEN_REQUEST_SYNC",
    DIAGNOSTICS_SNAPSHOT: "BLOCKSEEN_DIAGNOSTICS_SNAPSHOT",
    RESET_COUNTERS: "BLOCKSEEN_RESET_COUNTERS",
});

export const RUNTIME_MESSAGE_TYPES = Object.freeze({
    FRAME_DIAGNOSTICS: "BLOCKSEEN_FRAME_DIAGNOSTICS",
    GET_TAB_STATE: "BLOCKSEEN_GET_TAB_STATE",
    RESET_TAB_COUNTERS: "BLOCKSEEN_RESET_TAB_COUNTERS",
});

export const DEFAULT_PLATFORM_SETTINGS = Object.freeze({
    facebook: Object.freeze({
        hideSeen: true,
        blockStoryView: false,
        blockTyping: false,
        blockOnlineStatus: false,
        focusGuard: true,
        preserveLocalUnread: false,
    }),
    instagram: Object.freeze({
        hideSeen: true,
        blockStoryView: false,
        blockTyping: false,
        blockOnlineStatus: false,
    }),
    tiktok: Object.freeze({
        hideSeen: true,
        blockStoryView: false,
        blockTyping: false,
        blockOnlineStatus: false,
    }),
});

export const DEFAULT_SETTINGS = Object.freeze({
    hideSeen: true,
    blockStoryView: false,
    blockTyping: false,
    blockOnlineStatus: false,
    focusGuard: true,
    preserveLocalUnread: false,
    platforms: DEFAULT_PLATFORM_SETTINGS,
});

export const COUNTER_KEYS = Object.freeze([
    "preEnqueueTask21Suppressed",
    "directReadReceiptExportsBlocked",
    "mawProxyReadSuppressed",
    "mawReadFlagsSanitized",
    "localUnreadCallbacksSuppressed",
    "bridgeMessagesBlocked",
    "bridgeMessagesSanitized",
    "wsFramesBlocked",
    "wsFramesSanitized",
    "httpRequestsBlocked",
    "httpPayloadsSanitized",
    "storyViewsBlocked",
    "typingIndicatorsBlocked",
    "onlineStatusBlocked",
    "focusChecksSpoofed",
    "focusEventsSuppressed",
    "unsafeBlocksSkipped",
    "workersObserved",
    "sharedWorkersObserved",
]);

export const HOOK_HEALTH_KEYS = Object.freeze([
    "moduleLoaderHooked",
    "moduleDefinitionsObserved",
    "workerBridgeHooked",
    "messagePortBridgeHooked",
    "webSocketHooked",
    "fetchHooked",
    "xhrHooked",
    "focusHooked",
]);

/**
 * Modules in Meta's MAW (Messenger over WhatsApp / Armadillo E2EE) read
 * infrastructure that MUST remain native so DB transactions, inbound receipts,
 * cross-device sync, and encrypted chat hydration continue working.
 */
export const PRESERVED_MAW_READ_MODULES = new Set([
    "mawmarkthreadasreadscheduler",
    "mawmarkthreadasreadtxns",
    "mawmarkthreadasreaduptoapi",
]);

/**
 * Modules used for sender-ID normalization, incoming message handling, and
 * E2EE state that MUST never be wrapped or altered (cf. Ghostify issue #259).
 */
export const PRESERVED_NATIVE_HELPER_MODULES = new Set([
    "mawbridgetypingindicatorsenderid",
    "mawbridgenewmsghandler",
    "mawbridgereceivedchatstatehandler",
    "mawsecuretypingstate",
    "lsmarkthreadread",
    "lsissuenewtask",
]);

/**
 * Exact normalized module identities for direct outgoing read-receipt senders.
 * Never use broad substring matching ("read", "send", "typing").
 */
export const DIRECT_OUTGOING_READ_RECEIPT_MODULES = new Set([
    "lssendreadreceipt",
    "lssendreadreceiptstoredprocedure",
    "sendreadreceipt",
    "readreceiptmutation",
    "sendreadreceiptmutation",
    "mawbridgesendreadreceipt",
    "mawsendreadreceipt",
    "wawebsendreadreceiptaction",
]);

/**
 * Exact normalized export names treated as outgoing read-receipt senders
 * inside a `DIRECT_OUTGOING_READ_RECEIPT_MODULES` module.
 */
export const DIRECT_OUTGOING_READ_RECEIPT_EXPORTS = new Set([
    "default",
    "sendreadreceipt",
    "send_read_receipt",
    "lssendreadreceipt",
    "readreceiptmutation",
    "sendreadreceiptmutation",
    "mawbridgesendreadreceipt",
    "mawsendreadreceipt",
]);

/**
 * Consumers that update local read state and then invoke `LSIssueNewTask`
 * with I64 task label `[0, 21]` (`ThreadMarkRead`).
 */
export const OPTIMISTIC_MARK_READ_CONSUMERS = new Set([
    "lsoptimisticmarkthreadreadv2",
    "lsoptimisticmarkthreadread",
]);

/**
 * Safe neutral watermark digit prefix used ONLY when sanitizing mandatory
 * numeric watermark fields inside non-droppable payloads, nunca fake thread IDs.
 */
export const SAFE_WATERMARK_LEADING_DIGIT = "1";

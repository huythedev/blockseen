/**
 * Narrow, evidence-based classifier and sanitizer for Messenger & Facebook
 * outgoing read-receipt operations vs normal messaging, delivery acks,
 * encrypted hydration, and message requests.
 *
 * Principles:
 * - Never block message sends (task label "46", reactions "29"/"604", edits "742",
 *   deletes "33"/"155", polls "163"/"164"), even when user-authored text contains
 *   words like "mark_read", "last_read_watermark_ts", or "sendReadReceipt".
 * - Never block delivery acknowledgements (`delivery_receipt`, `message_delivered`).
 * - Never block thread list pagination, message history hydration, or Message Requests.
 * - Never rewrite receipts to fake thread IDs.
 * - Preserve unrelated tasks in mixed batches.
 */

import { SAFE_WATERMARK_LEADING_DIGIT } from "./constants.js";
import { rewriteJsonSourcePreservingSpans } from "./json-spans.js";
import {
    isMessageRequestRouteText,
    isTikTokHost,
    normalizeIdentity,
} from "./surface.js";

const MESSAGE_CONTENT_KEYS = new Set([
    "text",
    "body",
    "message",
    "attachment",
    "attachmentfbids",
    "sticker",
    "stickerid",
    "media",
    "encryptedmessage",
    "encryptedpayload",
    "encryptedblob",
    "encryptedcontent",
    "ciphertext",
    "reaction",
    "messagereaction",
    "emoji",
    "quicklike",
    "questiontext",
    "options",
]);

const READ_RECEIPT_FLAG_KEYS = new Set([
    "shouldsendreadreceipt",
    "sendreadreceipt",
    "sendreadreceipts",
    "sendreadreceiptflag",
    "readreceipt",
    "readreceiptenabled",
]);

const READ_RECEIPT_MUTATION_KEYS = new Set([
    "lssendreadreceipt",
    "readreceiptmutation",
    "sendreadreceiptmutation",
]);

const READ_WATERMARK_KEYS = new Set([
    "lastreadwatermark",
    "lastreadwatermarkts",
    "lastseentimems",
    "readwatermark",
    "watermarktimestamp",
]);

const THREAD_TARGET_KEYS = new Set([
    "threadid",
    "threadkey",
    "threadfbid",
    "recipientid",
    "messagethread",
    "actthreadid",
    "parentthreadkey",
    "openmessagethreadkey",
    "armadillothreadkey",
    "otheruserfbid",
    "otheruserid",
    "targetid",
    "chatjid",
    "jid",
]);

const EXPLICIT_SEEN_LABELS = new Set([
    "21",
    "markthreadasread",
    "markthreadread",
    "markthreadreadmutation",
    "lsmarkthreadread",
    "lsmarkthreadasread",
    "mwmarkthreadread",
    "mwmarkthreadasread",
    "mawmarkthreadasread",
    "mawbridgesendreadreceipt",
    "mawsendreadreceipt",
    "wawebsendreadreceiptaction",
    "lssendreadreceipt",
    "sendreadreceipt",
    "readreceipt",
    "readreceiptmutation",
    "sendreadreceiptmutation",
    "lsupdatethreadreadwatermark",
    "lsupdatelastreadwatermark",
    "updatelastreadwatermark",
    "updatelastseenat",
    "changereadstatus",
    "markread",
    "markseen",
    "markasread",
    "threadseen",
    "markthreadseen",
    "itemseen",
    "directv2markseen",
    "polarisdirectmarkthreadseenmutation",
    "markconversationread",
]);

const EXPLICIT_STORY_VIEW_LABELS = new Set([
    "storiesupdateseenstatemutation",
    "storiesreaderupdateseenstatemutation",
    "storiesupdateseenstate",
    "fbstoriesupdateseenstatemutation",
    "directstoryseenmutation",
    "storycardseenmutation",
    "cometstoriesseenmutation",
    "storiesseenmutation",
    "fbreelsseenmutation",
    "polarisapireelseenmutation",
    "polarisstoriesv3seenmutation",
    "polarisstoriesv3seenmutationdirect",
    "usepolarisstoriesv3seenmutation",
    "igstoriesseenmutation",
    "storyseen",
    "reelseen",
    "markstoryseen",
    "reportprofileview",
]);

const EXPLICIT_TYPING_LABELS = new Set([
    "updatetypingindicator",
    "updatetypingindicatormutation",
    "sendtypingindicator",
    "sendtypingindicatormutation",
    "lsupdatetypingindicator",
    "lssendtypingindicator",
    "mawbridgesendtypingindicator",
    "mawsendtypingindicator",
    "cometmessengertypingmutation",
    "mwtypingindicatormutation",
    "indicateactivity",
    "typingactivity",
    "sendtyping",
    "typingindicator",
    "typingstatus",
]);

const EXPLICIT_ONLINE_STATUS_LABELS = new Set([
    "reportappstate",
    "reportappstatetask",
    "reportappstatemutation",
    "updatepresence",
    "updatepresencemutation",
    "sendpresence",
    "setpresence",
    "setactivestatusmutation",
    "presenceupdatemutation",
    "presenceping",
    "copresence",
    "foregroundstate",
    "setclientsettings",
    "reportonlinestatus",
    "updateonlinestatus",
]);

const SAFE_NON_SEEN_TASK_LABELS = new Set([
    "23",  // AddParticipantsTask
    "25",  // UpdateAdminTask
    "29",  // SendReactionTask
    "30",  // SearchUserTask
    "31",  // SearchUserSecondaryTask
    "32",  // RenameThreadTask
    "33",  // DeleteMessageTask
    "37",  // SetThreadImageTask
    "46",  // SendMessageTask
    "66",  // AcceptMessageRequestTask
    "130", // CreateGroupTask
    "140", // RemoveParticipantTask
    "144", // MuteThreadTask
    "145", // FetchThreadsTask
    "146", // DeleteThreadTask
    "155", // DeleteMessageMeOnlyTask
    "163", // CreatePollTask
    "164", // UpdatePollTask
    "170", // PollPointQueryTask
    "207", // GetContactsFullTask
    "209", // CreateThreadTask / open thread fetch
    "228", // FetchMessagesTask
    "355", // FetchCommunityMemberList
    "388", // CreateWhatsAppThreadTask
    "436", // Open/Armadillo thread sync
    "452", // GetContactsTask
    "501", // CommunityThreadHoleDetection
    "577", // FetchReactionsV2UserList
    "604", // SendReactionV2
    "639", // DeleteCommunitySubThread
    "665", // CreateCommunitySubThread
    "733", // FetchAdditionalThreadData
    "742", // EditMessageTask
]);

const LEGACY_SEEN_URL_PATTERNS = [
    "/ajax/mercury/change_read_status.php",
    "/ajax/mercury/mark_read.php",
    "/ajax/mercury/mark_seen.php",
    "/ajax/mercury/mark_thread_read.php",
    "/ajax/mercury/read_receipts.php",
    "/ajax/messaging/read_receipts.php",
    "/ajax/chat/read_receipts.php",
];

const TIKTOK_MARK_READ_PATHS = new Set([
    "/v3/conversation/mark_read",
    "/v2/conversation/mark_read",
    "/v1/conversation/mark_read",
    "/v1/message/mark_read",
    "/v2/message/mark_read",
    "/im/conversation/mark_read",
    "/im/mark_conversation_read",
    "/api/im/mark_read",
    "/tiktok/im/mark_read",
]);

function normalizePathname(pathname) {
    const lower = String(pathname || "").toLowerCase();
    return lower.length > 1 ? lower.replace(/\/+$/, "") : lower;
}

export function isTikTokMarkReadEndpoint(urlString, method = "POST", baseUrl = "") {
    if (String(method || "GET").toUpperCase() !== "POST") return false;
    try {
        const parsed = baseUrl
            ? new URL(String(urlString || ""), baseUrl)
            : new URL(String(urlString || ""));
        if (parsed.protocol !== "https:") return false;
        if (!isTikTokHost(parsed.hostname)) return false;
        return TIKTOK_MARK_READ_PATHS.has(normalizePathname(parsed.pathname));
    } catch (_err) {
        return false;
    }
}

const INSTAGRAM_SEEN_URL_RE =
    /\/(?:api\/v1\/)?direct_v2\/(?:web\/)?threads\/[^/?#]+(?:\/items\/[^/?#]+)?\/seen\/?(?:$|\?)/i;

const STORY_VIEW_URL_PATTERNS = [
    "/api/v1/stories/reel/seen",
    "/stories/reel/seen",
    "/api/v1/media/seen",
    "/stories/seen",
    "/tiktok/story/view",
    "/api/story/view",
    "/aweme/v1/story/view",
    "/im/story/seen",
    "/api/user/profile/view",
    "/aweme/v1/user/profile/view",
    "/tiktok/user/profile/view",
    "/api/item/view/report",
];

const TYPING_URL_PATTERNS = [
    "/ajax/messaging/typ.php",
    "/ajax/mercury/typ.php",
    "/im/send_typing",
    "/v1/im/typing",
    "/api/im/typing",
];

const INSTAGRAM_TYPING_URL_RE =
    /\/(?:api\/v1\/)?direct_v2\/(?:web\/)?threads\/[^/?#]+\/indicate_activity\/?(?:$|\?)/i;

const ONLINE_STATUS_URL_PATTERNS = [
    "/ajax/presence/reconnect.php",
    "/ajax/presence/update.php",
    "/ajax/presence/heartbeat.php",
    "/api/v1/presence/set_presence",
    "/api/v1/presence/heartbeat",
    "/api/v1/direct_v2/presence/update",
    "/im/online_status/report",
    "/v1/im/presence",
    "/api/im/online/heartbeat",
];

const DEFAULT_POLICY = Object.freeze({
    blockSeen: true,
    blockStoryView: false,
    blockTyping: false,
    blockOnlineStatus: false,
});

function resolvePolicy(policy) {
    if (!policy || typeof policy !== "object") return DEFAULT_POLICY;
    return {
        blockSeen: policy.blockSeen !== undefined ? Boolean(policy.blockSeen) : true,
        blockStoryView: Boolean(policy.blockStoryView),
        blockTyping: Boolean(policy.blockTyping),
        blockOnlineStatus: Boolean(policy.blockOnlineStatus),
    };
}

const STATIC_OR_MEDIA_URL_RE =
    /\.(?:mp4|m4v|mov|webm|m3u8|mpd|m4s|ts|jpg|jpeg|png|webp|gif|mp3|wav|m4a|aac|css|js|mjs|woff2?)(?:$|\?)/i;

export function isStaticOrMediaUrl(urlString, method = "GET") {
    const url = String(urlString || "").toLowerCase();
    const upper = String(method || "GET").toUpperCase();
    if (
        (upper === "GET" || upper === "HEAD") &&
        (STATIC_OR_MEDIA_URL_RE.test(url) ||
            url.includes("static.xx.fbcdn.net/") ||
            url.includes("video.xx.fbcdn.net/") ||
            url.includes("scontent") ||
            url.includes("/rsrc.php") ||
            url.includes("/ajax/bootloader-endpoint/"))
    ) {
        return true;
    }
    return false;
}

export function isLegacySeenEndpointUrl(urlString) {
    const url = String(urlString || "").toLowerCase();
    return (
        LEGACY_SEEN_URL_PATTERNS.some((p) => url.includes(p)) ||
        INSTAGRAM_SEEN_URL_RE.test(url)
    );
}

export function isStoryViewEndpointUrl(urlString) {
    const url = String(urlString || "").toLowerCase();
    return STORY_VIEW_URL_PATTERNS.some((p) => url.includes(p));
}

export function isTypingEndpointUrl(urlString) {
    const url = String(urlString || "").toLowerCase();
    return (
        TYPING_URL_PATTERNS.some((p) => url.includes(p)) ||
        INSTAGRAM_TYPING_URL_RE.test(url)
    );
}

export function isOnlineStatusEndpointUrl(urlString) {
    const url = String(urlString || "").toLowerCase();
    return ONLINE_STATUS_URL_PATTERNS.some((p) => url.includes(p));
}

function tryParseJsonObject(value) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
        return value;
    }
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed.startsWith("{")) return null;
    try {
        const parsed = JSON.parse(trimmed);
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? parsed
            : null;
    } catch (_err) {
        return null;
    }
}

function getNormalizedFieldMap(obj) {
    const map = {};
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return map;
    for (const key of Object.keys(obj)) {
        map[normalizeIdentity(key)] = obj[key];
    }
    return map;
}

function isTruthyFlag(val) {
    if (val === true || val === 1) return true;
    if (typeof val === "string") {
        const low = val.trim().toLowerCase();
        return low === "true" || low === "1";
    }
    return Boolean(val && typeof val === "object");
}

function isPositiveIntLike(val) {
    if (typeof val === "number") return Number.isFinite(val) && val > 0;
    if (typeof val === "string") {
        const trimmed = val.trim();
        return /^\d+$/.test(trimmed) && Number(trimmed) > 0;
    }
    return false;
}

function isLikelyEpochTimestamp(val) {
    if (typeof val === "number") {
        return Number.isFinite(val) && val >= 1_000_000_000;
    }
    if (typeof val === "string") {
        return /^\d{10,}$/.test(val.trim());
    }
    return false;
}

function neutralWatermarkValue(val) {
    const digits = String(val).trim();
    const neutral = `${SAFE_WATERMARK_LEADING_DIGIT}${"0".repeat(Math.max(0, digits.length - 1))}`;
    return typeof val === "number" ? Number(neutral) : neutral;
}

function hasThreadTargetInObject(fields, nestedPayloadFields = null) {
    for (const key of THREAD_TARGET_KEYS) {
        if (fields[key] !== undefined && fields[key] !== null && fields[key] !== "") {
            return true;
        }
        if (
            nestedPayloadFields &&
            nestedPayloadFields[key] !== undefined &&
            nestedPayloadFields[key] !== null &&
            nestedPayloadFields[key] !== ""
        ) {
            return true;
        }
    }
    return false;
}

/**
 * Detects whether a structured object represents a user message/reaction/edit/poll
 * send task so user-authored text is never mistaken for a read receipt.
 */
export function isStructuredMessageSendObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const labelRaw = fields.label !== undefined ? String(fields.label).trim() : "";
    const labelNorm = normalizeIdentity(labelRaw);

    if (
        labelRaw === "46" ||
        labelRaw === "29" ||
        labelRaw === "604" ||
        labelRaw === "742" ||
        labelRaw === "33" ||
        labelRaw === "155" ||
        labelRaw === "163" ||
        labelRaw === "164" ||
        labelNorm === "sendmessage" ||
        labelNorm === "sendmessagetask" ||
        labelNorm === "messengersendmessage" ||
        labelNorm === "sendmessagemutation" ||
        labelNorm === "cometmessengersendmessagemutation"
    ) {
        return true;
    }

    const payloadObj = tryParseJsonObject(fields.payload) || obj;
    const pFields = getNormalizedFieldMap(payloadObj);

    const hasClientMsgId =
        pFields.otid != null ||
        pFields.offlinethreadingid != null ||
        pFields.clientmessageid != null ||
        pFields.clientmutationid != null;

    const hasSendType = isPositiveIntLike(pFields.sendtype);
    const hasContent = [...MESSAGE_CONTENT_KEYS].some(
        (k) => pFields[k] !== undefined && pFields[k] !== null,
    );

    return Boolean(hasSendType && (hasClientMsgId || hasContent));
}

export function isStructuredDeliveryAckObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const payloadObj = tryParseJsonObject(fields.payload);
    const pFields = payloadObj ? getNormalizedFieldMap(payloadObj) : fields;

    const labelNorm = normalizeIdentity(fields.label || fields.operation || fields.command || "");
    const hasDeliveryMarker =
        labelNorm === "delivery" ||
        labelNorm === "deliveryreceipt" ||
        labelNorm === "messagedelivered" ||
        labelNorm === "markdelivered" ||
        isTruthyFlag(pFields.deliveryreceipt) ||
        isTruthyFlag(pFields.messagedelivered);

    if (!hasDeliveryMarker) return false;

    // If it ALSO explicitly asks to send a read receipt, it is NOT delivery-only.
    const hasExplicitReadFlag = [...READ_RECEIPT_FLAG_KEYS].some((k) =>
        isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
    );
    if (hasExplicitReadFlag) return false;
    if (EXPLICIT_SEEN_LABELS.has(labelNorm)) return false;

    return true;
}

export function isStructuredReadOnlyOrRequestHydrationObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const labelRaw = fields.label !== undefined ? String(fields.label).trim() : "";
    if (SAFE_NON_SEEN_TASK_LABELS.has(labelRaw)) return true;

    const labelNorm = normalizeIdentity(
        fields.label ||
            fields.operation ||
            fields.procedure ||
            fields.command ||
            fields.taskname ||
            fields.fbapireqfriendlyname ||
            fields.operationname ||
            "",
    );

    const payloadObj = tryParseJsonObject(fields.payload);
    const pFields = payloadObj ? getNormalizedFieldMap(payloadObj) : {};

    // Message requests folder hydration
    const folder = String(pFields.folder || fields.folder || "").toLowerCase();
    const routeName = String(pFields.routename || fields.routename || "").toLowerCase();
    if (isMessageRequestRouteText(`${folder} ${routeName} ${labelNorm}`)) {
        const hasExplicitReadFlag = [...READ_RECEIPT_FLAG_KEYS].some(
            (k) => isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
        );
        if (!hasExplicitReadFlag && !EXPLICIT_SEEN_LABELS.has(labelNorm)) {
            return true;
        }
    }

    // GraphQL / LS Queries & Pagination (not mutations/writes)
    if (
        (labelNorm.includes("query") && !labelNorm.includes("mutation")) ||
        labelNorm === "openthreadhistory" ||
        labelNorm === "hydrateoldermessages" ||
        labelNorm === "messagemetadataload" ||
        labelNorm === "bridgebatchflush"
    ) {
        const hasExplicitReadFlag = [...READ_RECEIPT_FLAG_KEYS].some(
            (k) => isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
        );
        if (!hasExplicitReadFlag) return true;
    }

    return false;
}

export function isDedicatedStoryViewObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isStructuredMessageSendObject(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const opIdentity = normalizeIdentity(
        fields.fbapireqfriendlyname ||
            fields.operationname ||
            fields.label ||
            fields.operation ||
            fields.command ||
            fields.action ||
            "",
    );
    if (EXPLICIT_STORY_VIEW_LABELS.has(opIdentity)) return true;
    if (
        opIdentity.includes("mutation") &&
        (opIdentity.includes("storyseen") ||
            opIdentity.includes("storiesupdateseen") ||
            opIdentity.includes("storiesreaderupdateseen") ||
            opIdentity.includes("reelseen"))
    ) {
        return true;
    }
    if (
        fields.viewseenat !== undefined &&
        (fields.reelid !== undefined ||
            fields.storyid !== undefined ||
            fields.reels !== undefined)
    ) {
        return true;
    }
    return false;
}

export function isDedicatedTypingObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isStructuredMessageSendObject(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const payloadObj = tryParseJsonObject(fields.payload);
    const pFields = payloadObj ? getNormalizedFieldMap(payloadObj) : fields;

    const labelRaw = fields.label !== undefined ? String(fields.label).trim() : "";
    if (labelRaw === "3") {
        const hasTypingField =
            pFields.istyping !== undefined ||
            pFields.typing !== undefined ||
            pFields.typingstate !== undefined ||
            pFields.state !== undefined;
        return hasTypingField && hasThreadTargetInObject(fields, pFields);
    }

    const opIdentity = normalizeIdentity(
        fields.label ||
            fields.operation ||
            fields.procedure ||
            fields.command ||
            fields.action ||
            fields.taskname ||
            fields.type ||
            fields.fbapireqfriendlyname ||
            fields.operationname ||
            "",
    );
    if (EXPLICIT_TYPING_LABELS.has(opIdentity)) return true;

    const typeNorm = normalizeIdentity(fields.type || pFields.type || "");
    if (
        (typeNorm === "typing" || typeNorm === "composing") &&
        (hasThreadTargetInObject(fields, pFields) ||
            fields.to !== undefined ||
            pFields.to !== undefined ||
            fields.conversationid !== undefined ||
            pFields.conversationid !== undefined)
    ) {
        return true;
    }

    return false;
}

export function isDedicatedOnlineStatusObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isStructuredMessageSendObject(obj)) return false;
    const fields = getNormalizedFieldMap(obj);
    const payloadObj = tryParseJsonObject(fields.payload);
    const pFields = payloadObj ? getNormalizedFieldMap(payloadObj) : fields;

    const labelRaw = fields.label !== undefined ? String(fields.label).trim() : "";
    if (labelRaw === "123") {
        return true;
    }

    const opIdentity = normalizeIdentity(
        fields.label ||
            fields.operation ||
            fields.procedure ||
            fields.command ||
            fields.action ||
            fields.taskname ||
            fields.type ||
            fields.fbapireqfriendlyname ||
            fields.operationname ||
            "",
    );
    if (EXPLICIT_ONLINE_STATUS_LABELS.has(opIdentity)) return true;

    if (
        fields.inforegroundapp !== undefined ||
        fields.inforegrounddevice !== undefined ||
        pFields.inforegroundapp !== undefined ||
        pFields.inforegrounddevice !== undefined ||
        fields.makeuseravailablewheninforeground !== undefined ||
        pFields.makeuseravailablewheninforeground !== undefined ||
        fields.copresence !== undefined ||
        pFields.copresence !== undefined
    ) {
        return true;
    }

    return false;
}

function classifyDedicatedBlockedObject(obj, policy) {
    const p = resolvePolicy(policy);
    if (p.blockSeen && isDedicatedOutgoingSeenObject(obj)) return "seen";
    if (p.blockStoryView && isDedicatedStoryViewObject(obj)) return "story";
    if (p.blockTyping && isDedicatedTypingObject(obj)) return "typing";
    if (p.blockOnlineStatus && isDedicatedOnlineStatusObject(obj)) return "online";
    return null;
}

/**
 * Determines if a single structured task/command object is a dedicated outgoing
 * read-receipt write that should be dropped from a task list or bridge call.
 */
export function isDedicatedOutgoingSeenObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isStructuredMessageSendObject(obj)) return false;
    if (isStructuredDeliveryAckObject(obj)) return false;
    if (isStructuredReadOnlyOrRequestHydrationObject(obj)) return false;

    const fields = getNormalizedFieldMap(obj);
    const payloadObj = tryParseJsonObject(fields.payload);
    const pFields = payloadObj ? getNormalizedFieldMap(payloadObj) : fields;

    const labelRaw = fields.label !== undefined ? String(fields.label).trim() : "";
    const opIdentity = normalizeIdentity(
        fields.label ||
            fields.operation ||
            fields.procedure ||
            fields.command ||
            fields.action ||
            fields.taskname ||
            fields.type ||
            "",
    );

    // 1. Lightspeed Task Label 21: ThreadMarkRead (`last_read_watermark_ts` + thread_id)
    if (labelRaw === "21") {
        const hasWatermark = [...READ_WATERMARK_KEYS].some(
            (k) => pFields[k] !== undefined,
        );
        return hasWatermark && hasThreadTargetInObject(fields, pFields);
    }

    // 2. Lightspeed Task Label 6: LastSeen (`last_seen_time_ms` + `parent_thread_key`)
    if (labelRaw === "6") {
        return (
            pFields.lastseentimems !== undefined &&
            pFields.parentthreadkey !== undefined
        );
    }

    // 3. Explicit WA / MAW receipt stanza/command `{ type: "read" | "read-self", ... }`
    if (
        (opIdentity === "sendreceipt" ||
            opIdentity === "receipt" ||
            opIdentity === "mawsendreceipt") &&
        (String(pFields.receipttype || pFields.type || "").toLowerCase() === "read" ||
            String(pFields.receipttype || pFields.type || "").toLowerCase() === "read-self")
    ) {
        return true;
    }

    // 4. Explicit Seen write operation names (`markThreadAsRead`, `sendReadReceipt`, etc.)
    if (EXPLICIT_SEEN_LABELS.has(opIdentity)) {
        // Verify it isn't explicitly disabled (`should_send_read_receipt: false` on a read-only query)
        const explicitlyFalseOnly =
            [...READ_RECEIPT_FLAG_KEYS].some(
                (k) =>
                    (pFields[k] === false || pFields[k] === 0 || pFields[k] === "false") ||
                    (fields[k] === false || fields[k] === 0 || fields[k] === "false"),
            ) &&
            ![...READ_RECEIPT_FLAG_KEYS].some(
                (k) => isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
            ) &&
            (pFields.cursor !== undefined || fields.cursor !== undefined);
        if (explicitlyFalseOnly) return false;

        return true;
    }

    // 5. Object carrying truthy `sendReadReceipt` / `shouldSendReadReceipt` / `readReceiptMutation`
    const hasTruthyReceiptFlag =
        [...READ_RECEIPT_FLAG_KEYS].some(
            (k) => isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
        ) ||
        [...READ_RECEIPT_MUTATION_KEYS].some(
            (k) => isTruthyFlag(pFields[k]) || isTruthyFlag(fields[k]),
        );

    if (hasTruthyReceiptFlag && hasThreadTargetInObject(fields, pFields)) {
        return true;
    }

    return false;
}

/**
 * Strips bundled truthy read-receipt flags/mutations from a message-send object
 * WITHOUT modifying user-authored message content or passive watermarks that have
 * `shouldSendReadReceipt: false` or no receipt write signal.
 */
export function sanitizeSendTaskBundledSeenMetadata(sendObj) {
    if (!sendObj || typeof sendObj !== "object" || Array.isArray(sendObj)) {
        return { value: sendObj, changed: false, blockedAll: false };
    }

    let changed = false;
    const clone = {};

    for (const key of Object.keys(sendObj)) {
        const normKey = normalizeIdentity(key);
        const val = sendObj[key];

        if (MESSAGE_CONTENT_KEYS.has(normKey)) {
            clone[key] = val;
            continue;
        }

        if (normKey === "payload" && typeof val === "string") {
            const innerRes = rewriteJsonSourcePreservingSpans(
                val,
                (parsedInner) => {
                    const sub = sanitizeSendPayloadInnerFields(parsedInner, true);
                    return {
                        value: sub.value,
                        changed: sub.changed,
                        blockedAll: false,
                    };
                },
            );
            if (innerRes.changed && typeof innerRes.value === "string") {
                clone[key] = innerRes.value;
                changed = true;
            } else {
                clone[key] = val;
            }
            continue;
        }

        const sub = sanitizeSendPayloadFieldEntry(normKey, val, false);
        clone[key] = sub.value;
        changed = changed || sub.changed;
    }

    return {
        value: changed ? clone : sendObj,
        changed,
        blockedAll: false,
    };
}

function sanitizeSendPayloadInnerFields(obj, isQueuePayload = false, depth = 0) {
    if (!obj || depth > 6 || typeof obj !== "object") {
        return { value: obj, changed: false };
    }
    if (Array.isArray(obj)) {
        let changed = false;
        const next = obj.map((item) => {
            const r = sanitizeSendPayloadInnerFields(item, isQueuePayload, depth + 1);
            changed = changed || r.changed;
            return r.value;
        });
        return { value: changed ? next : obj, changed };
    }

    const fields = getNormalizedFieldMap(obj);
    const hasTruthyReceiptSignal =
        [...READ_RECEIPT_FLAG_KEYS].some((k) => isTruthyFlag(fields[k])) ||
        [...READ_RECEIPT_MUTATION_KEYS].some((k) => isTruthyFlag(fields[k]));

    let changed = false;
    const clone = {};
    for (const key of Object.keys(obj)) {
        const normKey = normalizeIdentity(key);
        const val = obj[key];
        if (MESSAGE_CONTENT_KEYS.has(normKey)) {
            clone[key] = val;
            continue;
        }
        const sub = sanitizeSendPayloadFieldEntry(
            normKey,
            val,
            hasTruthyReceiptSignal,
            depth,
        );
        clone[key] = sub.value;
        changed = changed || sub.changed;
    }
    return { value: changed ? clone : obj, changed };
}

function sanitizeSendPayloadFieldEntry(
    normKey,
    val,
    neutralizeWatermarkToo,
    depth = 0,
) {
    if (READ_RECEIPT_FLAG_KEYS.has(normKey) && isTruthyFlag(val)) {
        return { value: false, changed: true };
    }
    if (READ_RECEIPT_MUTATION_KEYS.has(normKey) && isTruthyFlag(val)) {
        return { value: null, changed: true };
    }
    if (
        neutralizeWatermarkToo &&
        READ_WATERMARK_KEYS.has(normKey) &&
        isLikelyEpochTimestamp(val)
    ) {
        const nextVal = neutralWatermarkValue(val);
        return { value: nextVal, changed: nextVal !== val };
    }
    if (val && typeof val === "object") {
        return sanitizeSendPayloadInnerFields(
            val,
            neutralizeWatermarkToo,
            depth + 1,
        );
    }
    return { value: val, changed: false };
}

function isEnvelopeShellOnly(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    const keys = Object.keys(obj);
    if (keys.length === 0) return true;
    for (const key of keys) {
        const norm = normalizeIdentity(key);
        if (["tasks", "tasklist", "batch"].includes(norm)) {
            if (Array.isArray(obj[key]) && obj[key].length === 0) {
                return true;
            }
            return false;
        }
        if (
            ![
                "issuenewtask",
                "requestid",
                "epochid",
                "versionid",
                "version",
                "appid",
                "source",
                "type",
            ].includes(norm)
        ) {
            return false;
        }
    }
    return true;
}

/**
 * Recursive structured value sanitizer used across:
 * - JSON / binary / MQTT task batches
 * - `Worker.prototype.postMessage` & `MessagePort.prototype.postMessage` objects/arrays/strings
 * - `fetch` / `XMLHttpRequest` / `URLSearchParams` bodies
 */
export function sanitizeStructuredValue(value, depth = 0, policy = DEFAULT_POLICY) {
    if (!value || depth > 8) {
        return { value, changed: false, blockedAll: false };
    }
    const p = resolvePolicy(policy);

    if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            return rewriteJsonSourcePreservingSpans(value, (parsed, d) =>
                sanitizeStructuredValue(parsed, depth + 1 + d, p),
            );
        }
        return { value, changed: false, blockedAll: false };
    }

    if (Array.isArray(value)) {
        let changed = false;
        let lastCategory = null;
        const retained = [];

        for (const item of value) {
            const blockedCat = classifyDedicatedBlockedObject(item, p);
            if (blockedCat) {
                changed = true;
                lastCategory = blockedCat;
                continue;
            }
            const sub = sanitizeStructuredValue(item, depth + 1, p);
            if (sub.blockedAll) {
                changed = true;
                if (sub.category) lastCategory = sub.category;
                continue;
            }
            changed = changed || sub.changed;
            if (sub.category) lastCategory = sub.category;
            retained.push(sub.value);
        }

        if (!changed) {
            return { value, changed: false, blockedAll: false };
        }
        return {
            value: retained,
            changed: true,
            blockedAll: retained.length === 0,
            category: lastCategory || "seen",
        };
    }

    if (typeof value === "object") {
        const objTag = Object.prototype.toString.call(value);
        if (
            objTag === "[object ArrayBuffer]" ||
            objTag === "[object Blob]" ||
            value instanceof ArrayBuffer ||
            ArrayBuffer.isView(value) ||
            (typeof Blob !== "undefined" && value instanceof Blob)
        ) {
            return { value, changed: false, blockedAll: false };
        }

        // 1. Preserve message sends (sanitizing only bundled truthy seen flags)
        if (isStructuredMessageSendObject(value)) {
            if (!p.blockSeen) {
                return { value, changed: false, blockedAll: false };
            }
            return sanitizeSendTaskBundledSeenMetadata(value);
        }

        // 2. Preserve delivery acks and read-only/message-request queries
        if (
            isStructuredDeliveryAckObject(value) ||
            isStructuredReadOnlyOrRequestHydrationObject(value)
        ) {
            return { value, changed: false, blockedAll: false };
        }

        // 3. Drop dedicated outgoing read-receipt / story / typing / online objects
        const fields = getNormalizedFieldMap(value);
        const hasTaskContainer =
            Array.isArray(fields.tasks) ||
            Array.isArray(fields.tasklist) ||
            Array.isArray(fields.batch) ||
            (typeof fields.payload === "string" &&
                fields.payload.includes('"tasks"'));

        if (!hasTaskContainer) {
            const blockedCat = classifyDedicatedBlockedObject(value, p);
            if (blockedCat) {
                return {
                    value: undefined,
                    changed: true,
                    blockedAll: true,
                    category: blockedCat,
                };
            }
        }

        // 4. Recurse into container properties
        let changed = false;
        let lastCategory = null;
        const clone = {};

        for (const key of Object.keys(value)) {
            const normKey = normalizeIdentity(key);
            const child = value[key];

            if (MESSAGE_CONTENT_KEYS.has(normKey)) {
                clone[key] = child;
                continue;
            }

            const sub = sanitizeStructuredValue(child, depth + 1, p);
            if (sub.blockedAll) {
                changed = true;
                if (sub.category) lastCategory = sub.category;
                if (["tasks", "tasklist", "batch"].includes(normKey)) {
                    clone[key] = [];
                }
                continue;
            }
            changed = changed || sub.changed;
            if (sub.category) lastCategory = sub.category;
            clone[key] = sub.value;
        }

        if (!changed) {
            return { value, changed: false, blockedAll: false };
        }

        return {
            value: clone,
            changed: true,
            blockedAll: isEnvelopeShellOnly(clone),
            category: lastCategory || "seen",
        };
    }

    return { value, changed: false, blockedAll: false };
}

/**
 * Sanitizes options/payload arguments passed to local/MAW read modules when
 * only outgoing receipt flags should be neutralized (`shouldSendReadReceipt: false`).
 */
export function neutralizeOutgoingReceiptFlagsInArgs(args) {
    if (!Array.isArray(args) || args.length === 0) {
        return { args, changed: false };
    }
    let changed = false;
    const nextArgs = args.map((arg) => {
        if (!arg || typeof arg !== "object" || ArrayBuffer.isView(arg)) {
            return arg;
        }
        const sub = sanitizeSendPayloadInnerFields(arg, false, 0);
        if (sub.changed) {
            changed = true;
            return sub.value;
        }
        return arg;
    });
    return { args: changed ? nextArgs : args, changed };
}

/**
 * Inspects URL-encoded / GraphQL form bodies (e.g. `/ls_req` or `/api/graphql/`).
 * Returns `{ action: "allow" | "block" | "sanitize", body }`.
 */
export function matchDedicatedHttpEndpointUrl(
    urlString,
    method = "POST",
    policy = DEFAULT_POLICY,
    baseUrl = "",
) {
    if (isStaticOrMediaUrl(urlString, method)) {
        return { matched: false };
    }
    const p = resolvePolicy(policy);

    if (p.blockSeen) {
        if (isTikTokMarkReadEndpoint(urlString, method, baseUrl)) {
            return { matched: true, category: "seen", preferProtobufResponse: true };
        }
        if (isLegacySeenEndpointUrl(urlString)) {
            return { matched: true, category: "seen", preferProtobufResponse: false };
        }
    }
    if (p.blockStoryView && isStoryViewEndpointUrl(urlString)) {
        return { matched: true, category: "story", preferProtobufResponse: false };
    }
    if (p.blockTyping && isTypingEndpointUrl(urlString)) {
        return { matched: true, category: "typing", preferProtobufResponse: false };
    }
    if (p.blockOnlineStatus && isOnlineStatusEndpointUrl(urlString)) {
        return { matched: true, category: "online", preferProtobufResponse: false };
    }
    return { matched: false };
}

export function inspectAndSanitizeHttpPayload(
    body,
    urlString,
    method = "POST",
    policy = DEFAULT_POLICY,
    baseUrl = "",
) {
    if (isStaticOrMediaUrl(urlString, method)) {
        return { action: "allow", body };
    }
    const p = resolvePolicy(policy);

    const dedicated = matchDedicatedHttpEndpointUrl(urlString, method, p, baseUrl);
    if (dedicated.matched) {
        return {
            action: "block",
            body: undefined,
            category: dedicated.category,
            preferProtobufResponse: dedicated.preferProtobufResponse,
        };
    }
    if (!body) {
        return { action: "allow", body };
    }

    if (typeof URLSearchParams !== "undefined" && body instanceof URLSearchParams) {
        return sanitizeSearchParamsObject(body, p);
    }

    if (typeof body === "string") {
        const trimmed = body.trim();
        if (!trimmed) return { action: "allow", body };

        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
            const res = sanitizeStructuredValue(body, 0, p);
            if (res.blockedAll) {
                return { action: "block", body: undefined, category: res.category };
            }
            if (res.changed) {
                return { action: "sanitize", body: res.value, category: res.category };
            }
            return { action: "allow", body };
        }

        if (trimmed.includes("=")) {
            try {
                const params = new URLSearchParams(body);
                const friendlyName = normalizeIdentity(
                    params.get("fb_api_req_friendly_name") ||
                        params.get("operationName") ||
                        "",
                );

                if (
                    friendlyName.includes("query") &&
                    !friendlyName.includes("mutation")
                ) {
                    return { action: "allow", body };
                }

                const rawVariables = params.get("variables") || "";
                if (
                    isMessageRequestRouteText(`${friendlyName} ${rawVariables}`) &&
                    !EXPLICIT_SEEN_LABELS.has(friendlyName)
                ) {
                    return { action: "allow", body };
                }

                if (
                    p.blockSeen &&
                    friendlyName.includes("mutation") &&
                    (EXPLICIT_SEEN_LABELS.has(friendlyName) ||
                        friendlyName.includes("markthreadasread") ||
                        friendlyName.includes("markthreadread") ||
                        friendlyName.includes("readreceipt"))
                ) {
                    return { action: "block", body: undefined, category: "seen" };
                }

                if (
                    p.blockStoryView &&
                    (EXPLICIT_STORY_VIEW_LABELS.has(friendlyName) ||
                        (friendlyName.includes("mutation") &&
                            (friendlyName.includes("storyseen") ||
                                friendlyName.includes("storiesupdateseen") ||
                                friendlyName.includes("storiesreaderupdateseen") ||
                                friendlyName.includes("reelseen"))))
                ) {
                    return { action: "block", body: undefined, category: "story" };
                }

                if (
                    p.blockTyping &&
                    (EXPLICIT_TYPING_LABELS.has(friendlyName) ||
                        (friendlyName.includes("mutation") &&
                            friendlyName.includes("typingindicator")))
                ) {
                    return { action: "block", body: undefined, category: "typing" };
                }

                if (
                    p.blockOnlineStatus &&
                    (EXPLICIT_ONLINE_STATUS_LABELS.has(friendlyName) ||
                        (friendlyName.includes("mutation") &&
                            (friendlyName.includes("reportappstate") ||
                                friendlyName.includes("updatepresence") ||
                                friendlyName.includes("activestatus"))))
                ) {
                    return { action: "block", body: undefined, category: "online" };
                }

                if (
                    p.blockSeen &&
                    friendlyName.includes("sendmessagemutation") &&
                    rawVariables.trim().startsWith("{")
                ) {
                    const varRes = rewriteJsonSourcePreservingSpans(
                        rawVariables,
                        (parsedVars) => {
                            const sub = sanitizeSendPayloadInnerFields(
                                parsedVars,
                                false,
                                0,
                            );
                            return {
                                value: sub.value,
                                changed: sub.changed,
                                blockedAll: false,
                            };
                        },
                    );
                    if (varRes.changed && typeof varRes.value === "string") {
                        params.set("variables", varRes.value);
                        return {
                            action: "sanitize",
                            body: params.toString(),
                            category: "seen",
                        };
                    }
                    return { action: "allow", body };
                }

                const paramRes = sanitizeSearchParamsObject(params, p);
                if (paramRes.action === "block") return paramRes;
                if (paramRes.action === "sanitize") {
                    return {
                        action: "sanitize",
                        body: paramRes.body.toString(),
                        category: paramRes.category,
                    };
                }
            } catch (_err) {
                return { action: "allow", body };
            }
        }
    }

    return { action: "allow", body };
}

function sanitizeSearchParamsObject(params, policy = DEFAULT_POLICY) {
    const entries = [...params.entries()];
    let changed = false;
    let removedEntry = false;
    let retainedSubstantiveEntry = false;
    let lastCategory = null;
    const nextEntries = [];

    for (const [k, v] of entries) {
        const trimmed = String(v || "").trim();
        if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) {
            nextEntries.push([k, v]);
            continue;
        }
        const res = sanitizeStructuredValue(v, 0, policy);
        if (res.blockedAll) {
            changed = true;
            removedEntry = true;
            if (res.category) lastCategory = res.category;
            continue;
        }
        if (res.changed) {
            changed = true;
            retainedSubstantiveEntry = true;
            if (res.category) lastCategory = res.category;
            nextEntries.push([k, res.value]);
            continue;
        }
        retainedSubstantiveEntry = true;
        nextEntries.push([k, v]);
    }

    if (!changed) {
        return { action: "allow", body: params };
    }
    if (removedEntry && !retainedSubstantiveEntry) {
        return { action: "block", body: undefined, category: lastCategory || "seen" };
    }

    const out = new URLSearchParams();
    for (const [k, v] of nextEntries) {
        out.append(k, v);
    }
    return { action: "sanitize", body: out, category: lastCategory || "seen" };
}

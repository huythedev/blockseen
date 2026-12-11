/**
 * Extension Popup UI Controller.
 *
 * Features dedicated platform tabs (Facebook/Messenger, Instagram, TikTok)
 * with independent per-platform privacy shields, plain-language ON/OFF hints,
 * EN/VI localization, light/dark theme switching, and redacted local diagnostics.
 */

import {
    BUILD_VERIFICATION,
    DEFAULT_SETTINGS,
    EXTENSION_VERSION,
    RUNTIME_MESSAGE_TYPES,
    STORAGE_KEYS,
} from "../shared/constants.js";
import {
    normalizeSettings,
    platformKeyForSurface,
} from "../shared/settings.js";

const PREF_LANG_KEY = "bs-popup-lang";
const PREF_THEME_KEY = "bs-popup-theme";

const TONE_DOT_COLORS = {
    verified: "#16a34a",
    warning: "#d97706",
    danger: "#dc2626",
    neutral: "#94a3b8",
    muted: "#94a3b8",
};

const SVG_FLAG_VN =
    '<svg class="flag-svg" viewBox="0 0 24 16" aria-hidden="true">' +
    '<rect width="24" height="16" rx="2" fill="#da251d"/>' +
    '<polygon points="12,3.4 13.18,7.02 17,7.02 13.91,9.26 15.09,12.88 12,10.64 8.91,12.88 10.09,9.26 7,7.02 10.82,7.02" fill="#ffcd00"/>' +
    "</svg>";

const SVG_FLAG_EN =
    '<svg class="flag-svg" viewBox="0 0 24 16" aria-hidden="true">' +
    '<clipPath id="bs-uk"><rect width="24" height="16" rx="2"/></clipPath>' +
    '<g clip-path="url(#bs-uk)">' +
    '<rect width="24" height="16" fill="#012169"/>' +
    '<path d="M0,0 L24,16 M24,0 L0,16" stroke="#ffffff" stroke-width="3.2"/>' +
    '<path d="M0,0 L24,16 M24,0 L0,16" stroke="#c8102e" stroke-width="1.6"/>' +
    '<path d="M12,0 V16 M0,8 H24" stroke="#ffffff" stroke-width="5.2"/>' +
    '<path d="M12,0 V16 M0,8 H24" stroke="#c8102e" stroke-width="3"/>' +
    "</g></svg>";

const SVG_SUN =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4"/>' +
    '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>' +
    "</svg>";

const SVG_MOON =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>' +
    "</svg>";

const COPY = {
    en: {
        langSwitchLabel: "Chuyển sang tiếng Việt",
        themeToLight: "Switch to light mode",
        themeToDark: "Switch to dark mode",
        errTitle: "Unable to read extension state",
        errDetail: "Try closing and reopening the popup.",
        stateOn: "ON:",
        stateOff: "OFF:",
        activeCount: (n) => `${n}/4 active`,
        platforms: {
            facebook: {
                title: "Facebook & Messenger",
                seenLabel: 'Hide "Seen" in chats',
                seenOn: "Others won't see when you read Messenger & FB chats (standard & E2EE).",
                seenOff: "Messenger sends read receipts normally when you open chats.",
                storyLabel: "Anonymous Stories & Reels",
                storyOn: "Watch Facebook Stories & Reels without appearing in viewer lists.",
                storyOff: "Your Facebook Story & Reel views are recorded normally.",
                typingLabel: "Hide typing indicator",
                typingOn: 'Others won\'t see "is typing…" while you write in Messenger.',
                typingOff: 'Others can see "is typing…" normally while you type.',
                onlineLabel: "Hide online status",
                onlineOn: "Suppresses outgoing active/online presence pings on FB & Messenger.",
                onlineOff: "Your active green dot & online status work normally.",
            },
            instagram: {
                title: "Instagram",
                seenLabel: 'Hide "Seen" in DMs',
                seenOn: "Read Instagram Direct messages without sending Seen receipts.",
                seenOff: "Instagram DMs mark messages Seen normally when opened.",
                storyLabel: "Anonymous Stories, Highlights & Reels",
                storyOn: "Watch Instagram Stories, Highlights & Reels without leaving a view.",
                storyOff: "Your Instagram Story & Reel views are recorded normally.",
                typingLabel: "Hide typing indicator",
                typingOn: 'Others won\'t see "typing…" in Instagram Direct chats.',
                typingOff: 'Others can see when you are typing in Instagram DMs.',
                onlineLabel: "Hide active status",
                onlineOn: "Blocks outgoing co-presence & active status pings on Instagram.",
                onlineOff: "Your Instagram active status is reported normally.",
            },
            tiktok: {
                title: "TikTok",
                seenLabel: 'Hide "Seen" in DMs',
                seenOn: "Read TikTok Direct messages without sending read receipts.",
                seenOff: "TikTok DMs mark messages as read normally.",
                storyLabel: "Anonymous Stories & Profile views",
                storyOn: "View TikTok Stories & profiles without triggering view history.",
                storyOff: "Your TikTok Story & profile views are recorded normally.",
                typingLabel: "Hide typing indicator",
                typingOn: 'Others won\'t see "typing…" while you compose TikTok DMs.',
                typingOff: 'Others can see when you are typing in TikTok DMs.',
                onlineLabel: "Hide online status",
                onlineOn: "Suppresses outgoing online status heartbeats on TikTok Web.",
                onlineOff: "Your TikTok online status is reported normally.",
            },
        },
        subControlsTitle: "Messenger advanced options",
        subControlsPaused: "Paused",
        labelFocusGuard: "Hide active window focus",
        tagRecommended: "Recommended",
        hintFocusGuardOn: "Stops Messenger from detecting that you're viewing the chat window. Typing & videos still work.",
        hintFocusGuardOff: "Messenger can see when the chat window is focused. Turn off only if a chat feature acts up.",
        hintPaused: 'Paused while Hide "Seen" is turned off.',
        labelPreserveUnread: "Keep unread blue dot",
        tagOptional: "Optional",
        hintPreserveUnreadOn: "Keeps the blue unread dot & bold text on your own screen after reading.",
        hintPreserveUnreadOff: 'Clears the unread dot on your screen as usual. Others still don\'t see "Seen".',
        noticePrefix: "Tip:",
        noticeText: ' Reload tabs opened before install. Close unread chats before turning Hide "Seen" off; replying may still imply Seen.',
        diagSummary: "Local Diagnostics (Redacted)",
        diagModulesTitle: "Observed / Hooked Modules",
        diagEmptyModules: "None observed on this tab yet",
        diagRefresh: "Refresh",
        diagReset: "Reset Counters",
        diagSuppressed: (n) => `${n} signal${n === 1 ? "" : "s"} blocked`,
        modHooked: "Hooked",
        modPreserved: "Preserved native",
        modObserved: "Observed",
        counters: [
            ["preEnqueueTask21Suppressed", "Pre-enqueue Task 21 suppressed"],
            ["directReadReceiptExportsBlocked", "Direct receipt exports blocked"],
            ["mawProxyReadSuppressed", "MAW E2EE proxy reads suppressed"],
            ["mawReadFlagsSanitized", "MAW receipt flags sanitized"],
            ["storyViewsBlocked", "Story / Reel / Profile views blocked"],
            ["typingIndicatorsBlocked", "Typing indicators blocked"],
            ["onlineStatusBlocked", "Online status pings blocked"],
            ["bridgeMessagesBlocked", "Worker/Port calls dropped"],
            ["bridgeMessagesSanitized", "Worker/Port mixed batches sanitized"],
            ["wsFramesBlocked", "WebSocket frames dropped"],
            ["wsFramesSanitized", "WebSocket mixed batches re-framed"],
            ["httpRequestsBlocked", "HTTP/GraphQL writes blocked"],
            ["httpPayloadsSanitized", "HTTP/GraphQL batches sanitized"],
            ["localUnreadCallbacksSuppressed", "Local unread callbacks held"],
            ["focusChecksSpoofed", "Focus checks spoofed (hasFocus)"],
            ["focusEventsSuppressed", "Window/doc focus events held"],
            ["workersObserved", "Workers observed"],
            ["sharedWorkersObserved", "SharedWorkers observed"],
        ],
    },
    vi: {
        langSwitchLabel: "Switch to English",
        themeToLight: "Chuyển sang giao diện sáng",
        themeToDark: "Chuyển sang giao diện tối",
        errTitle: "Không thể đọc trạng thái tiện ích",
        errDetail: "Hãy thử đóng và mở lại popup.",
        stateOn: "Đang bật:",
        stateOff: "Đang tắt:",
        activeCount: (n) => `Bật ${n}/4`,
        platforms: {
            facebook: {
                title: "Facebook & Messenger",
                seenLabel: 'Ẩn "Đã xem" tin nhắn',
                seenOn: "Người khác không biết bạn đã đọc chat Messenger & FB (thường & E2EE).",
                seenOff: "Messenger gửi trạng thái Đã xem như bình thường.",
                storyLabel: "Xem Story & Reels ẩn danh",
                storyOn: "Xem Story & Reels Facebook mà không hiện tên trong danh sách đã xem.",
                storyOff: "Lượt xem Story & Reels Facebook được ghi nhận bình thường.",
                typingLabel: "Ẩn trạng thái đang gõ",
                typingOn: 'Người khác không thấy "đang nhập…" khi bạn soạn tin Messenger.',
                typingOff: 'Người khác vẫn thấy "đang nhập…" như bình thường.',
                onlineLabel: "Ẩn trạng thái Online",
                onlineOn: "Chặn gửi tín hiệu đang hoạt động / chấm xanh trên FB & Messenger.",
                onlineOff: "Trạng thái Online của bạn hiển thị như bình thường.",
            },
            instagram: {
                title: "Instagram",
                seenLabel: 'Ẩn "Đã xem" tin nhắn DM',
                seenOn: "Đọc tin nhắn Instagram Direct mà không gửi trạng thái Đã xem.",
                seenOff: "Tin nhắn Instagram DM báo Đã xem như bình thường.",
                storyLabel: "Xem Story, Tin nổi bật & Reels ẩn danh",
                storyOn: "Xem Story, Tin nổi bật & Reels Instagram không để lại lượt xem.",
                storyOff: "Lượt xem Story & Reels Instagram được ghi nhận bình thường.",
                typingLabel: "Ẩn trạng thái đang gõ",
                typingOn: 'Người khác không thấy "đang nhập…" trong Instagram DM.',
                typingOff: "Người khác vẫn thấy khi bạn đang nhập trong Instagram DM.",
                onlineLabel: "Ẩn trạng thái hoạt động",
                onlineOn: "Chặn tín hiệu đang hoạt động (co-presence) trên Instagram.",
                onlineOff: "Trạng thái hoạt động Instagram hiển thị bình thường.",
            },
            tiktok: {
                title: "TikTok",
                seenLabel: 'Ẩn "Đã xem" tin nhắn DM',
                seenOn: "Đọc tin nhắn TikTok Direct mà không gửi xác nhận đã đọc.",
                seenOff: "Tin nhắn TikTok DM đánh dấu đã đọc như bình thường.",
                storyLabel: "Xem Story & Trang cá nhân ẩn danh",
                storyOn: "Xem Story & lướt trang cá nhân TikTok không lưu lịch sử lượt xem.",
                storyOff: "Lượt xem Story & trang cá nhân TikTok được ghi nhận bình thường.",
                typingLabel: "Ẩn trạng thái đang gõ",
                typingOn: 'Người khác không thấy "đang nhập…" khi bạn nhắn TikTok DM.',
                typingOff: "Người khác vẫn thấy khi bạn đang nhập trong TikTok DM.",
                onlineLabel: "Ẩn trạng thái Online",
                onlineOn: "Chặn tín hiệu báo Online trên TikTok Web.",
                onlineOff: "Trạng thái Online trên TikTok hiển thị bình thường.",
            },
        },
        subControlsTitle: "Tùy chọn nâng cao Messenger",
        subControlsPaused: "Tạm dừng",
        labelFocusGuard: "Ẩn trạng thái đang xem cửa sổ",
        tagRecommended: "Khuyên dùng",
        hintFocusGuardOn: "Ngăn Messenger biết bạn đang mở cửa sổ chat. Gõ tin và xem video vẫn bình thường.",
        hintFocusGuardOff: "Messenger biết khi bạn đang mở tab chat. Chỉ tắt nếu gặp lỗi gõ hoặc hiển thị.",
        hintPaused: 'Tạm dừng khi tắt Ẩn "Đã xem".',
        labelPreserveUnread: "Giữ chấm xanh chưa đọc",
        tagOptional: "Tùy chọn",
        hintPreserveUnreadOn: "Giữ nguyên chấm xanh & chữ đậm trên máy bạn sau khi mở đọc.",
        hintPreserveUnreadOff: 'Xóa chấm chưa đọc trên máy bạn như bình thường. Người gửi vẫn không thấy "Đã xem".',
        noticePrefix: "Lưu ý:",
        noticeText: ' Tải lại tab đã mở trước khi cài. Đóng chat chưa đọc trước khi tắt Ẩn "Đã xem"; trả lời vẫn có thể báo Đã xem.',
        diagSummary: "Chẩn đoán cục bộ (đã ẩn danh)",
        diagModulesTitle: "Module đã phát hiện / gắn hook",
        diagEmptyModules: "Chưa ghi nhận trên tab này",
        diagRefresh: "Làm mới",
        diagReset: "Đặt lại",
        diagSuppressed: (n) => `Đã chặn ${n} tín hiệu`,
        modHooked: "Đã gắn hook",
        modPreserved: "Giữ nguyên gốc",
        modObserved: "Đã phát hiện",
        counters: [
            ["preEnqueueTask21Suppressed", "Chặn Task 21 trước hàng đợi"],
            ["directReadReceiptExportsBlocked", "Chặn hàm gửi Đã xem trực tiếp"],
            ["mawProxyReadSuppressed", "Chặn Đã xem trên MAW E2EE proxy"],
            ["mawReadFlagsSanitized", "Lọc cờ Đã xem trong MAW"],
            ["storyViewsBlocked", "Chặn lượt xem Story / Reels / Profile"],
            ["typingIndicatorsBlocked", "Chặn trạng thái đang gõ"],
            ["onlineStatusBlocked", "Chặn tín hiệu Online / hoạt động"],
            ["bridgeMessagesBlocked", "Chặn lệnh qua Worker/Port"],
            ["bridgeMessagesSanitized", "Lọc gói hỗn hợp Worker/Port"],
            ["wsFramesBlocked", "Chặn khung WebSocket"],
            ["wsFramesSanitized", "Lọc & đóng khung lại WebSocket"],
            ["httpRequestsBlocked", "Chặn yêu cầu HTTP/GraphQL"],
            ["httpPayloadsSanitized", "Lọc gói hỗn hợp HTTP/GraphQL"],
            ["localUnreadCallbacksSuppressed", "Giữ lại callback chấm chưa đọc"],
            ["focusChecksSpoofed", "Giả lập kiểm tra focus (hasFocus)"],
            ["focusEventsSuppressed", "Chặn sự kiện focus cửa sổ"],
            ["workersObserved", "Worker đã phát hiện"],
            ["sharedWorkersObserved", "SharedWorker đã phát hiện"],
        ],
    },
};

const VI_STATUS_MAP = {
    DISABLED: {
        title: "Đang tắt",
        detail: "Tất cả lớp bảo vệ cho nền tảng này đang tắt.",
    },
    UNSUPPORTED: {
        title: "Không hỗ trợ trên tab này",
        detail: "BlockSeen hoạt động trên messenger.com, facebook.com, instagram.com và tiktok.com.",
    },
    NEEDS_RELOAD: {
        title: "Cần tải lại tab",
        detail: "Tab này mở trước khi BlockSeen khởi chạy. Hãy tải lại tab một lần để bật bảo vệ.",
    },
    DEGRADED: {
        title: "Lỗi gắn lớp bảo vệ",
        detail: "Một hoặc nhiều lớp chặn không gắn được trên trang này. Hãy tải lại tab.",
    },
    UNVERIFIED_LOADER_NOT_SEEN: {
        title: "Đang chạy — Chưa xác minh",
        detail: "Lớp chặn mạng đã bật nhưng chưa thấy bộ nạp module. Hãy tải lại tab.",
    },
    VERIFIED_FOR_CONFIG: {
        title: "Đang bảo vệ (đã xác minh)",
        detail: "Các lớp bảo vệ quyền riêng tư đã được kích hoạt trên trang này.",
    },
    ACTIVE_UNVERIFIED: {
        title: "Đang hoạt động",
        detail: "Các lớp chặn mạng & Worker đã được gắn trên trang này.",
    },
};

const HOOK_LABELS = [
    ["moduleLoaderHooked", "Module __d"],
    ["moduleDefinitionsObserved", "__d Seen"],
    ["messagePortBridgeHooked", "MessagePort"],
    ["workerBridgeHooked", "Worker"],
    ["webSocketHooked", "WebSocket"],
    ["fetchHooked", "Fetch/XHR"],
    ["focusHooked", "Focus Guard"],
];

function readPref(key) {
    try {
        return globalThis.localStorage?.getItem(key) || null;
    } catch (_err) {
        return null;
    }
}

function writePref(key, value) {
    try {
        globalThis.localStorage?.setItem(key, value);
    } catch (_err) {
        // Ignore
    }
}

function detectInitialLang() {
    const saved = readPref(PREF_LANG_KEY);
    if (saved === "vi" || saved === "en") return saved;
    const navLang =
        typeof globalThis.navigator?.language === "string"
            ? globalThis.navigator.language.toLowerCase()
            : "";
    return navLang.startsWith("vi") ? "vi" : "en";
}

function detectSystemDark() {
    try {
        return Boolean(
            globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches,
        );
    } catch (_err) {
        return false;
    }
}

function countActiveShields(slice) {
    if (!slice) return 0;
    return (
        (slice.hideSeen ? 1 : 0) +
        (slice.blockStoryView ? 1 : 0) +
        (slice.blockTyping ? 1 : 0) +
        (slice.blockOnlineStatus ? 1 : 0)
    );
}

export function initPopup(doc = document, chromeApi = globalThis.chrome) {
    const elVersion = doc.getElementById("versionLabel");
    const elDot = doc.getElementById("statusDot");
    const elPill = doc.getElementById("statusPill");
    const elBadge = doc.getElementById("statusBadge");
    const elCard = doc.getElementById("statusCard");
    const elTitle = doc.getElementById("statusTitle");
    const elDetail = doc.getElementById("statusDetail");
    const btnLang = doc.getElementById("btnLang");
    const btnTheme = doc.getElementById("btnTheme");

    const tabButtons = {
        facebook: doc.getElementById("tabFacebook"),
        instagram: doc.getElementById("tabInstagram"),
        tiktok: doc.getElementById("tabTikTok"),
    };
    const tabDots = {
        facebook: doc.getElementById("dotFacebook"),
        instagram: doc.getElementById("dotInstagram"),
        tiktok: doc.getElementById("dotTikTok"),
    };

    const elPlatformCard = doc.getElementById("platformCard");
    const elPlatformCardTitle = doc.getElementById("platformCardTitle");
    const elPlatformActiveCount = doc.getElementById("platformActiveCount");

    const inputHideSeen = doc.getElementById("toggleHideSeen");
    const inputBlockStoryView = doc.getElementById("toggleBlockStoryView");
    const inputBlockTyping = doc.getElementById("toggleBlockTyping");
    const inputBlockOnlineStatus = doc.getElementById("toggleBlockOnlineStatus");
    const inputFocusGuard = doc.getElementById("toggleFocusGuard");
    const inputPreserveUnread = doc.getElementById("togglePreserveUnread");
    const elSubGroup = doc.getElementById("subControlsGroup");
    const elSubPaused = doc.getElementById("subControlsPaused");

    const elLabelHideSeen = doc.getElementById("labelHideSeen");
    const elHintHideSeen = doc.getElementById("hintHideSeen");
    const elLabelBlockStoryView = doc.getElementById("labelBlockStoryView");
    const elHintBlockStoryView = doc.getElementById("hintBlockStoryView");
    const elLabelBlockTyping = doc.getElementById("labelBlockTyping");
    const elHintBlockTyping = doc.getElementById("hintBlockTyping");
    const elLabelBlockOnlineStatus = doc.getElementById("labelBlockOnlineStatus");
    const elHintBlockOnlineStatus = doc.getElementById("hintBlockOnlineStatus");

    const elSubTitle = doc.getElementById("subControlsTitle");
    const elLabelFocusGuard = doc.getElementById("labelFocusGuard");
    const elTagRecommended = doc.getElementById("tagRecommended");
    const elHintFocusGuard = doc.getElementById("hintFocusGuard");
    const elLabelPreserveUnread = doc.getElementById("labelPreserveUnread");
    const elTagOptional = doc.getElementById("tagOptional");
    const elHintPreserveUnread = doc.getElementById("hintPreserveUnread");

    const elNoticeInline = doc.getElementById("noticeInline");
    const elDiagSummary = doc.getElementById("diagSummaryLabel");
    const elDiagModulesTitle = doc.getElementById("diagModulesTitle");
    const elDiagTotal = doc.getElementById("diagTotalBadge");
    const elHookGrid = doc.getElementById("hookHealthGrid");
    const elCounters = doc.getElementById("counterList");
    const elModules = doc.getElementById("moduleList");
    const btnRefresh = doc.getElementById("btnRefreshDiag");
    const btnReset = doc.getElementById("btnResetCounters");

    let activeTabId = null;
    let activeTabUrl = "";
    let currentSettings = normalizeSettings(DEFAULT_SETTINGS);
    let lastResponse = null;
    let selectedPlatform = "facebook";
    let userPickedPlatform = false;
    let lang = detectInitialLang();
    let themePref = readPref(PREF_THEME_KEY);

    if (elVersion) {
        elVersion.textContent = BUILD_VERIFICATION.verified
            ? `v${EXTENSION_VERSION}`
            : `v${EXTENSION_VERSION} • ${BUILD_VERIFICATION.status}`;
    }

    function effectiveTheme() {
        if (themePref === "dark" || themePref === "light") return themePref;
        return detectSystemDark() ? "dark" : "light";
    }

    function applyTheme() {
        const root = doc.documentElement;
        if (root?.dataset) {
            if (themePref === "dark" || themePref === "light") {
                root.dataset.theme = themePref;
            } else {
                delete root.dataset.theme;
            }
        }
        const dark = effectiveTheme() === "dark";
        const t = COPY[lang];
        if (btnTheme) {
            btnTheme.innerHTML = dark ? SVG_SUN : SVG_MOON;
            const label = dark ? t.themeToLight : t.themeToDark;
            btnTheme.setAttribute?.("aria-label", label);
            btnTheme.setAttribute?.("title", label);
        }
    }

    function renderHint(el, isOn, text, paused = false) {
        if (!el) return;
        const t = COPY[lang];
        if (paused) {
            el.textContent = text;
            return;
        }
        el.replaceChildren();
        const stateSpan = doc.createElement("span");
        stateSpan.className = isOn
            ? "hint-state hint-state--on"
            : "hint-state hint-state--off";
        stateSpan.textContent = isOn ? t.stateOn : t.stateOff;
        el.append(stateSpan, ` ${text}`);
    }

    function updatePlatformView() {
        const t = COPY[lang];
        const pCopy = t.platforms[selectedPlatform] || t.platforms.facebook;
        const slice = currentSettings.platforms[selectedPlatform];
        const fbSlice = currentSettings.platforms.facebook;

        // Tab active states & indicator dots
        for (const key of ["facebook", "instagram", "tiktok"]) {
            const btn = tabButtons[key];
            const isSelected = key === selectedPlatform;
            btn?.classList.toggle("is-active", isSelected);
            btn?.setAttribute?.("aria-selected", isSelected ? "true" : "false");

            const dot = tabDots[key];
            const activeNum = countActiveShields(currentSettings.platforms[key]);
            dot?.classList.toggle("is-on", activeNum > 0);
        }

        if (elPlatformCard?.dataset) {
            elPlatformCard.dataset.platform = selectedPlatform;
        }
        if (elPlatformCardTitle) elPlatformCardTitle.textContent = pCopy.title;

        const count = countActiveShields(slice);
        if (elPlatformActiveCount) {
            elPlatformActiveCount.textContent = t.activeCount(count);
            elPlatformActiveCount.classList.toggle("is-zero", count === 0);
        }

        // Update labels & toggles for the active platform
        if (elLabelHideSeen) elLabelHideSeen.textContent = pCopy.seenLabel;
        if (elLabelBlockStoryView) elLabelBlockStoryView.textContent = pCopy.storyLabel;
        if (elLabelBlockTyping) elLabelBlockTyping.textContent = pCopy.typingLabel;
        if (elLabelBlockOnlineStatus) elLabelBlockOnlineStatus.textContent = pCopy.onlineLabel;

        inputHideSeen.checked = slice.hideSeen;
        if (inputBlockStoryView) inputBlockStoryView.checked = slice.blockStoryView;
        if (inputBlockTyping) inputBlockTyping.checked = slice.blockTyping;
        if (inputBlockOnlineStatus) inputBlockOnlineStatus.checked = slice.blockOnlineStatus;

        renderHint(elHintHideSeen, slice.hideSeen, slice.hideSeen ? pCopy.seenOn : pCopy.seenOff);
        renderHint(
            elHintBlockStoryView,
            slice.blockStoryView,
            slice.blockStoryView ? pCopy.storyOn : pCopy.storyOff,
        );
        renderHint(
            elHintBlockTyping,
            slice.blockTyping,
            slice.blockTyping ? pCopy.typingOn : pCopy.typingOff,
        );
        renderHint(
            elHintBlockOnlineStatus,
            slice.blockOnlineStatus,
            slice.blockOnlineStatus ? pCopy.onlineOn : pCopy.onlineOff,
        );

        // Facebook-only Messenger advanced options
        const isFacebook = selectedPlatform === "facebook";
        if (elSubGroup) {
            elSubGroup.hidden = !isFacebook;
        }
        inputFocusGuard.checked = fbSlice.focusGuard;
        inputPreserveUnread.checked = fbSlice.preserveLocalUnread;

        const paused = !fbSlice.hideSeen;
        inputFocusGuard.disabled = paused;
        inputPreserveUnread.disabled = paused;
        elSubGroup?.classList.toggle("is-paused", paused);
        if (elSubPaused) {
            elSubPaused.hidden = !paused;
        }
        inputFocusGuard
            .closest(".control-row")
            ?.classList.toggle("disabled-subrow", paused);
        inputPreserveUnread
            .closest(".control-row")
            ?.classList.toggle("disabled-subrow", paused);

        if (paused) {
            renderHint(elHintFocusGuard, false, t.hintPaused, true);
            renderHint(elHintPreserveUnread, false, t.hintPaused, true);
        } else {
            renderHint(
                elHintFocusGuard,
                fbSlice.focusGuard,
                fbSlice.focusGuard ? t.hintFocusGuardOn : t.hintFocusGuardOff,
            );
            renderHint(
                elHintPreserveUnread,
                fbSlice.preserveLocalUnread,
                fbSlice.preserveLocalUnread
                    ? t.hintPreserveUnreadOn
                    : t.hintPreserveUnreadOff,
            );
        }
    }

    function applyLanguage() {
        const t = COPY[lang];
        if (doc.documentElement) {
            doc.documentElement.lang = lang;
        }
        if (btnLang) {
            btnLang.innerHTML = lang === "vi" ? SVG_FLAG_EN : SVG_FLAG_VN;
            btnLang.setAttribute?.("aria-label", t.langSwitchLabel);
            btnLang.setAttribute?.("title", t.langSwitchLabel);
        }
        if (elSubTitle) elSubTitle.textContent = t.subControlsTitle;
        if (elSubPaused) elSubPaused.textContent = t.subControlsPaused;
        if (elLabelFocusGuard) elLabelFocusGuard.textContent = t.labelFocusGuard;
        if (elTagRecommended) elTagRecommended.textContent = t.tagRecommended;
        if (elLabelPreserveUnread) elLabelPreserveUnread.textContent = t.labelPreserveUnread;
        if (elTagOptional) elTagOptional.textContent = t.tagOptional;
        if (elNoticeInline) {
            elNoticeInline.replaceChildren();
            const strong = doc.createElement("strong");
            strong.textContent = t.noticePrefix;
            elNoticeInline.append(strong, t.noticeText);
        }
        if (elDiagSummary) elDiagSummary.textContent = t.diagSummary;
        if (elDiagModulesTitle) elDiagModulesTitle.textContent = t.diagModulesTitle;
        if (btnRefresh) btnRefresh.textContent = t.diagRefresh;
        if (btnReset) btnReset.textContent = t.diagReset;

        applyTheme();
        updatePlatformView();
        if (lastResponse) {
            renderState(lastResponse);
        }
    }

    function applySettingsToControls(settings) {
        currentSettings = normalizeSettings(settings);
        updatePlatformView();
    }

    async function savePlatformPatch(platformKey, patch) {
        const nextPlatforms = {
            ...currentSettings.platforms,
            [platformKey]: {
                ...currentSettings.platforms[platformKey],
                ...patch,
            },
        };
        const next = normalizeSettings({
            ...currentSettings,
            platforms: nextPlatforms,
        });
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
        lastResponse = response;
        const t = COPY[lang];

        if (!response || !response.ok) {
            elTitle.textContent = t.errTitle;
            elDetail.textContent = t.errDetail;
            return;
        }

        if (!userPickedPlatform && response.tabSurface?.supported) {
            selectedPlatform = platformKeyForSurface(response.tabSurface.id);
        }

        applySettingsToControls(response.settings);

        const status = response.status;
        const tone = status.tone || "neutral";
        elCard.dataset.tone = tone;
        if (elPill?.dataset) {
            elPill.dataset.tone = tone;
        }
        elDot.style.background =
            TONE_DOT_COLORS[tone] || TONE_DOT_COLORS.neutral;
        elBadge.textContent = status.badgeText || "—";

        const localizedStatus =
            lang === "vi" && VI_STATUS_MAP[status.code]
                ? VI_STATUS_MAP[status.code]
                : null;
        elTitle.textContent = localizedStatus
            ? localizedStatus.title
            : status.title;
        elDetail.textContent = localizedStatus
            ? localizedStatus.detail
            : status.detail;

        const diag = response.diagnostics || {};
        const counters = diag.counters || {};
        const hooks = diag.hooks || {};

        const suppressedTotal =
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

        elDiagTotal.textContent = t.diagSuppressed(suppressedTotal);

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
        for (const [key, label] of t.counters) {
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
            modParts.push(`${t.modHooked}: ${diag.hookedModules.join(", ")}`);
        }
        if (diag.preservedModules?.length) {
            modParts.push(`${t.modPreserved}: ${diag.preservedModules.join(", ")}`);
        }
        if (diag.observedReadModules?.length) {
            modParts.push(`${t.modObserved}: ${diag.observedReadModules.join(", ")}`);
        }
        elModules.textContent =
            modParts.length > 0 ? modParts.join(" | ") : t.diagEmptyModules;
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

    for (const key of ["facebook", "instagram", "tiktok"]) {
        tabButtons[key]?.addEventListener("click", () => {
            selectedPlatform = key;
            userPickedPlatform = true;
            updatePlatformView();
        });
    }

    btnLang?.addEventListener("click", () => {
        lang = lang === "vi" ? "en" : "vi";
        writePref(PREF_LANG_KEY, lang);
        applyLanguage();
    });

    btnTheme?.addEventListener("click", () => {
        themePref = effectiveTheme() === "dark" ? "light" : "dark";
        writePref(PREF_THEME_KEY, themePref);
        applyTheme();
    });

    inputHideSeen.addEventListener("change", () => {
        savePlatformPatch(selectedPlatform, { hideSeen: inputHideSeen.checked });
    });

    inputBlockStoryView?.addEventListener("change", () => {
        savePlatformPatch(selectedPlatform, {
            blockStoryView: inputBlockStoryView.checked,
        });
    });

    inputBlockTyping?.addEventListener("change", () => {
        savePlatformPatch(selectedPlatform, {
            blockTyping: inputBlockTyping.checked,
        });
    });

    inputBlockOnlineStatus?.addEventListener("change", () => {
        savePlatformPatch(selectedPlatform, {
            blockOnlineStatus: inputBlockOnlineStatus.checked,
        });
    });

    inputFocusGuard.addEventListener("change", () => {
        savePlatformPatch("facebook", { focusGuard: inputFocusGuard.checked });
    });

    inputPreserveUnread.addEventListener("change", () => {
        savePlatformPatch("facebook", {
            preserveLocalUnread: inputPreserveUnread.checked,
        });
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

    applyLanguage();
    refreshTabState();
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
    initPopup(document, chrome);
}

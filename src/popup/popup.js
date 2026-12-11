/**
 * Extension Popup UI Controller.
 *
 * Displays honest verification state, plain-language ON/OFF option
 * explanations for all privacy shields (Seen, Stories/Reels/Profiles,
 * Typing, Online status), EN/VI localization, light/dark theme switching,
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
        shieldsGroupTitle: "Privacy shields",
        stateOn: "ON:",
        stateOff: "OFF:",
        labelHideSeen: 'Hide "Seen" in chats',
        hintHideSeenOn: "Others won't see when you read their messages (regular & encrypted chats).",
        hintHideSeenOff: "Read receipts are sent normally when you open messages.",
        labelBlockStoryView: "Anonymous Stories, Reels & Profiles",
        hintStoryOn: "Watch Stories, Reels & profiles without appearing in viewer lists.",
        hintStoryOff: "Your views on Stories, Reels & profiles are recorded normally.",
        labelBlockTyping: "Hide typing indicator",
        hintTypingOn: 'Others won\'t see "is typing…" while you write a message.',
        hintTypingOff: 'Others can see "is typing…" normally while you type.',
        labelBlockOnlineStatus: "Hide online status",
        hintOnlineOn: "Suppresses outgoing active/online presence pings.",
        hintOnlineOff: "Your active/online status is reported normally.",
        subControlsTitle: "Messenger options",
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
        noticeTitle: "Good to know",
        noticeItem1: "Reload tabs that were open before installing BlockSeen.",
        noticeItem2: 'Leave or close an open unread chat before turning Hide "Seen" off.',
        noticeItem3: "Replying or reacting in a chat may still mark it Seen.",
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
        shieldsGroupTitle: "Lớp bảo vệ quyền riêng tư",
        stateOn: "Đang bật:",
        stateOff: "Đang tắt:",
        labelHideSeen: 'Ẩn "Đã xem" trong tin nhắn',
        hintHideSeenOn: "Người khác sẽ không biết bạn đã đọc tin nhắn (cả chat thường & mã hóa).",
        hintHideSeenOff: "Trạng thái Đã xem sẽ được gửi đi như bình thường.",
        labelBlockStoryView: "Xem Story, Reels & Trang cá nhân ẩn danh",
        hintStoryOn: "Xem Story, Reels & trang cá nhân mà không hiện tên trong danh sách đã xem.",
        hintStoryOff: "Lượt xem Story, Reels & trang cá nhân được ghi nhận như bình thường.",
        labelBlockTyping: "Ẩn trạng thái đang gõ",
        hintTypingOn: 'Người khác sẽ không thấy "đang nhập…" khi bạn soạn tin nhắn.',
        hintTypingOff: 'Người khác vẫn thấy "đang nhập…" như bình thường.',
        labelBlockOnlineStatus: "Ẩn trạng thái Online",
        hintOnlineOn: "Chặn gửi tín hiệu đang hoạt động / Online ra ngoài.",
        hintOnlineOff: "Trạng thái Online của bạn hiển thị như bình thường.",
        subControlsTitle: "Tùy chọn riêng Messenger",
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
        noticeTitle: "Lưu ý nhanh",
        noticeItem1: "Tải lại các tab đã mở sẵn trước khi cài BlockSeen.",
        noticeItem2: 'Đóng hoặc thoát đoạn chat chưa đọc trước khi tắt Ẩn "Đã xem".',
        noticeItem3: "Trả lời hoặc thả cảm xúc trong chat vẫn có thể báo Đã xem.",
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
        detail: "Tất cả các lớp bảo vệ đều đang tắt. Trang web hoạt động như bình thường.",
    },
    UNSUPPORTED: {
        title: "Không hỗ trợ trên tab này",
        detail: "BlockSeen hoạt động trên messenger.com, facebook.com, instagram.com và tiktok.com.",
    },
    NEEDS_RELOAD: {
        title: "Cần tải lại tab",
        detail: "Tab này được mở trước khi BlockSeen khởi chạy. Hãy tải lại tab một lần để bật bảo vệ.",
    },
    DEGRADED: {
        title: "Lỗi gắn lớp bảo vệ",
        detail: "Một hoặc nhiều lớp chặn không gắn được trên trang này. Hãy tải lại tab.",
    },
    UNVERIFIED_LOADER_NOT_SEEN: {
        title: "Đang chạy — Chưa xác minh",
        detail: "Lớp chặn mạng đã bật nhưng chưa thấy bộ nạp module. Hãy tải lại tab để đảm bảo ổn định.",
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
        // Ignore storage errors in restricted contexts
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

    const inputHideSeen = doc.getElementById("toggleHideSeen");
    const inputBlockStoryView = doc.getElementById("toggleBlockStoryView");
    const inputBlockTyping = doc.getElementById("toggleBlockTyping");
    const inputBlockOnlineStatus = doc.getElementById("toggleBlockOnlineStatus");
    const inputFocusGuard = doc.getElementById("toggleFocusGuard");
    const inputPreserveUnread = doc.getElementById("togglePreserveUnread");
    const elSubGroup = doc.getElementById("subControlsGroup");
    const elSubPaused = doc.getElementById("subControlsPaused");

    const elShieldsGroupTitle = doc.getElementById("shieldsGroupTitle");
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

    const elNoticeTitle = doc.getElementById("noticeTitle");
    const elNotice1 = doc.getElementById("noticeItem1");
    const elNotice2 = doc.getElementById("noticeItem2");
    const elNotice3 = doc.getElementById("noticeItem3");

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
    let currentSettings = { ...DEFAULT_SETTINGS };
    let lastResponse = null;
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

    function updateControlHints() {
        const t = COPY[lang];
        renderHint(
            elHintHideSeen,
            currentSettings.hideSeen,
            currentSettings.hideSeen ? t.hintHideSeenOn : t.hintHideSeenOff,
        );
        renderHint(
            elHintBlockStoryView,
            currentSettings.blockStoryView,
            currentSettings.blockStoryView ? t.hintStoryOn : t.hintStoryOff,
        );
        renderHint(
            elHintBlockTyping,
            currentSettings.blockTyping,
            currentSettings.blockTyping ? t.hintTypingOn : t.hintTypingOff,
        );
        renderHint(
            elHintBlockOnlineStatus,
            currentSettings.blockOnlineStatus,
            currentSettings.blockOnlineStatus ? t.hintOnlineOn : t.hintOnlineOff,
        );

        if (!currentSettings.hideSeen) {
            renderHint(elHintFocusGuard, false, t.hintPaused, true);
            renderHint(elHintPreserveUnread, false, t.hintPaused, true);
        } else {
            renderHint(
                elHintFocusGuard,
                currentSettings.focusGuard,
                currentSettings.focusGuard
                    ? t.hintFocusGuardOn
                    : t.hintFocusGuardOff,
            );
            renderHint(
                elHintPreserveUnread,
                currentSettings.preserveLocalUnread,
                currentSettings.preserveLocalUnread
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
        if (elShieldsGroupTitle) elShieldsGroupTitle.textContent = t.shieldsGroupTitle;
        if (elLabelHideSeen) elLabelHideSeen.textContent = t.labelHideSeen;
        if (elLabelBlockStoryView) elLabelBlockStoryView.textContent = t.labelBlockStoryView;
        if (elLabelBlockTyping) elLabelBlockTyping.textContent = t.labelBlockTyping;
        if (elLabelBlockOnlineStatus) elLabelBlockOnlineStatus.textContent = t.labelBlockOnlineStatus;
        if (elSubTitle) elSubTitle.textContent = t.subControlsTitle;
        if (elSubPaused) elSubPaused.textContent = t.subControlsPaused;
        if (elLabelFocusGuard) elLabelFocusGuard.textContent = t.labelFocusGuard;
        if (elTagRecommended) elTagRecommended.textContent = t.tagRecommended;
        if (elLabelPreserveUnread) elLabelPreserveUnread.textContent = t.labelPreserveUnread;
        if (elTagOptional) elTagOptional.textContent = t.tagOptional;
        if (elNoticeTitle) elNoticeTitle.textContent = t.noticeTitle;
        if (elNotice1) elNotice1.textContent = t.noticeItem1;
        if (elNotice2) elNotice2.textContent = t.noticeItem2;
        if (elNotice3) elNotice3.textContent = t.noticeItem3;
        if (elDiagSummary) elDiagSummary.textContent = t.diagSummary;
        if (elDiagModulesTitle) elDiagModulesTitle.textContent = t.diagModulesTitle;
        if (btnRefresh) btnRefresh.textContent = t.diagRefresh;
        if (btnReset) btnReset.textContent = t.diagReset;

        applyTheme();
        updateControlHints();
        if (lastResponse) {
            renderState(lastResponse);
        }
    }

    function applySettingsToControls(settings) {
        currentSettings = normalizeSettings(settings);
        inputHideSeen.checked = currentSettings.hideSeen;
        if (inputBlockStoryView) inputBlockStoryView.checked = currentSettings.blockStoryView;
        if (inputBlockTyping) inputBlockTyping.checked = currentSettings.blockTyping;
        if (inputBlockOnlineStatus) inputBlockOnlineStatus.checked = currentSettings.blockOnlineStatus;
        inputFocusGuard.checked = currentSettings.focusGuard;
        inputPreserveUnread.checked = currentSettings.preserveLocalUnread;

        const paused = !currentSettings.hideSeen;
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

        updateControlHints();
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
        lastResponse = response;
        const t = COPY[lang];

        if (!response || !response.ok) {
            elTitle.textContent = t.errTitle;
            elDetail.textContent = t.errDetail;
            return;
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
        saveSettings({ hideSeen: inputHideSeen.checked });
    });

    inputBlockStoryView?.addEventListener("change", () => {
        saveSettings({ blockStoryView: inputBlockStoryView.checked });
    });

    inputBlockTyping?.addEventListener("change", () => {
        saveSettings({ blockTyping: inputBlockTyping.checked });
    });

    inputBlockOnlineStatus?.addEventListener("change", () => {
        saveSettings({ blockOnlineStatus: inputBlockOnlineStatus.checked });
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

    applyLanguage();
    refreshTabState();
}

if (typeof document !== "undefined" && typeof chrome !== "undefined") {
    initPopup(document, chrome);
}

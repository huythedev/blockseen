/**
 * Surface and route classification for Messenger Web, Facebook Messaging, and
 * the MAW (Messenger Armadillo/WhatsApp) encrypted proxy frame.
 */

const SUPPORTED_FACEBOOK_HOSTS = new Set([
    "facebook.com",
    "www.facebook.com",
    "web.facebook.com",
]);

export function normalizeIdentity(value) {
    return String(value || "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

export function isMessengerHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return host === "messenger.com" || host.endsWith(".messenger.com");
}

export function isSupportedFacebookHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return SUPPORTED_FACEBOOK_HOSTS.has(host);
}

export function isInstagramHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return host === "instagram.com" || host.endsWith(".instagram.com");
}

export function isTikTokHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return host === "tiktok.com" || host.endsWith(".tiktok.com");
}

export function isUnsupportedMobileFacebookHost(hostname) {
    const host = String(hostname || "").toLowerCase();
    return (
        host === "m.facebook.com" ||
        host === "mbasic.facebook.com" ||
        host === "touch.facebook.com" ||
        host === "free.facebook.com"
    );
}

export function isMawProxyLocation(locationLike) {
    if (!locationLike) return false;
    const host = String(locationLike.hostname || "").toLowerCase();
    const pathname = String(locationLike.pathname || "").toLowerCase();
    return host === "www.fbsbx.com" && pathname.startsWith("/maw_proxy_page");
}

export function isMessageRequestRouteText(routeText) {
    const text = String(routeText || "").toLowerCase();
    return (
        text.includes("/requests") ||
        text.includes("/message-requests") ||
        text.includes("/message_requests") ||
        text.includes("folder=message_requests") ||
        text.includes("folder=pending_threads") ||
        text.includes("folder=filtered_threads") ||
        text.includes("folder=spam_threads") ||
        text.includes("message_requests") ||
        text.includes("message-requests") ||
        text.includes("pending_threads") ||
        text.includes("filtered_threads") ||
        text.includes("spam_threads")
    );
}

export function isMessageRequestLocation(locationLike) {
    if (!locationLike) return false;
    const pathname = String(locationLike.pathname || "").toLowerCase();
    const search = String(locationLike.search || "").toLowerCase();
    const hash = String(locationLike.hash || "").toLowerCase();

    if (isMessengerHost(locationLike.hostname)) {
        if (
            pathname.startsWith("/requests") ||
            pathname.startsWith("/message-requests") ||
            pathname.startsWith("/message_requests")
        ) {
            return true;
        }
        return isMessageRequestRouteText(`${search} ${hash}`);
    }

    if (isSupportedFacebookHost(locationLike.hostname)) {
        if (
            pathname.startsWith("/messages/requests") ||
            pathname.startsWith("/messages/message-requests") ||
            pathname.startsWith("/messages/message_requests")
        ) {
            return true;
        }
        return isMessageRequestRouteText(`${search} ${hash}`);
    }

    return false;
}

export function isFacebookFullPageMessagingLocation(locationLike) {
    if (!locationLike || !isSupportedFacebookHost(locationLike.hostname)) {
        return false;
    }
    const pathname = String(locationLike.pathname || "").toLowerCase();
    const search = String(locationLike.search || "").toLowerCase();
    const hash = String(locationLike.hash || "").toLowerCase();

    return (
        pathname.startsWith("/messages") ||
        pathname.startsWith("/messenger") ||
        search.includes("sk=messages") ||
        hash.includes("messages")
    );
}

export function isFacebookFeedRootLocation(locationLike) {
    if (!locationLike || !isSupportedFacebookHost(locationLike.hostname)) {
        return false;
    }
    const pathname = String(locationLike.pathname || "").toLowerCase();
    const search = String(locationLike.search || "").toLowerCase();
    const hash = String(locationLike.hash || "").toLowerCase();
    if (pathname !== "/" && pathname !== "/home.php") return false;
    if (search.includes("sk=messages") || hash.includes("messages")) {
        return false;
    }
    return true;
}

export function hasFacebookMiniChatDom(doc) {
    if (!doc || typeof doc.querySelector !== "function") return false;
    try {
        const hasPopover =
            !!doc.querySelector('[role="dialog"][aria-label="Messenger"]') &&
            !!doc.querySelector('[role="grid"][aria-label="Chats"]');
        if (hasPopover) return true;

        if (doc.querySelector('[aria-label^="Messages in conversation"]')) {
            return true;
        }

        const hasMiniChatChrome =
            !!doc.querySelector('[aria-label="Minimize chat"]') ||
            !!doc.querySelector('[aria-label="Close chat"]');
        if (!hasMiniChatChrome) return false;

        return (
            !!doc.querySelector('[role="textbox"][contenteditable="true"]') ||
            !!doc.querySelector('[aria-label^="Write to"]') ||
            !!doc.querySelector('[aria-label^="Conversation titled"]')
        );
    } catch (_err) {
        return false;
    }
}

export function classifySurface(locationLike, doc = null) {
    if (!locationLike) {
        return {
            id: "unsupported",
            supported: false,
            reason: "missing_location",
        };
    }

    const protocol = String(locationLike.protocol || "https:").toLowerCase();
    if (protocol !== "https:") {
        return {
            id: "unsupported",
            supported: false,
            reason: "non_https_protocol",
        };
    }

    const host = String(locationLike.hostname || "").toLowerCase();

    if (isMessengerHost(host)) {
        const pathname = String(locationLike.pathname || "").toLowerCase();
        const isE2eeRoute = pathname.startsWith("/e2ee/");
        return {
            id: "messenger",
            supported: true,
            isE2eeRoute,
            isMessageRequests: isMessageRequestLocation(locationLike),
            label: isE2eeRoute
                ? "Messenger.com (E2EE route)"
                : "Messenger.com",
        };
    }

    if (isMawProxyLocation(locationLike)) {
        return {
            id: "maw_proxy",
            supported: true,
            isE2eeRoute: true,
            isMessageRequests: false,
            label: "Messenger Encrypted Proxy (MAW)",
        };
    }

    if (isUnsupportedMobileFacebookHost(host)) {
        return {
            id: "unsupported",
            supported: false,
            reason: "mobile_facebook_unsupported",
            label: "Mobile Facebook (Unsupported)",
        };
    }

    if (isInstagramHost(host)) {
        const pathname = String(locationLike.pathname || "").toLowerCase();
        return {
            id: "instagram",
            supported: true,
            isE2eeRoute: false,
            isMessageRequests: pathname.startsWith("/direct/requests"),
            label: pathname.startsWith("/direct/")
                ? "Instagram Direct"
                : pathname.startsWith("/stories/")
                  ? "Instagram Stories"
                  : pathname.startsWith("/reels/") || pathname.startsWith("/reel/")
                    ? "Instagram Reels"
                    : "Instagram",
        };
    }

    if (isTikTokHost(host)) {
        const pathname = String(locationLike.pathname || "").toLowerCase();
        return {
            id: "tiktok",
            supported: true,
            isE2eeRoute: false,
            isMessageRequests: false,
            label: pathname.startsWith("/messages")
                ? "TikTok Messages"
                : "TikTok",
        };
    }

    if (isSupportedFacebookHost(host)) {
        const fullMessaging = isFacebookFullPageMessagingLocation(locationLike);
        const miniChat = !fullMessaging && hasFacebookMiniChatDom(doc);
        const feedRoot = !fullMessaging && isFacebookFeedRootLocation(locationLike);
        const pathname = String(locationLike.pathname || "").toLowerCase();
        const isStoriesOrReels =
            pathname.startsWith("/stories") || pathname.startsWith("/reel");
        const isE2eeRoute = pathname.startsWith("/messages/e2ee/");

        if (fullMessaging || miniChat || feedRoot || isStoriesOrReels) {
            return {
                id: "facebook",
                supported: true,
                subsurface: fullMessaging
                    ? "messages_page"
                    : isStoriesOrReels
                      ? "stories"
                      : miniChat
                        ? "feed_minichat"
                        : "feed_standby",
                isE2eeRoute,
                isMessageRequests: isMessageRequestLocation(locationLike),
                label: fullMessaging
                    ? "Facebook Messaging"
                    : pathname.startsWith("/stories")
                      ? "Facebook Stories"
                      : pathname.startsWith("/reel")
                        ? "Facebook Reels"
                        : miniChat
                          ? "Facebook Feed Mini-Chat"
                          : "Facebook Feed (Mini-Chat Standby)",
            };
        }

        return {
            id: "facebook_non_messaging",
            supported: false,
            reason: "facebook_non_messaging_route",
            label: "Facebook Non-Messaging Page (Idle)",
        };
    }

    return {
        id: "unsupported",
        supported: false,
        reason: "unrecognized_host",
        label: "Unsupported Site",
    };
}

export function classifyUrlSurface(urlString) {
    try {
        if (typeof urlString !== "string" || !urlString) {
            return {
                id: "unsupported",
                supported: false,
                reason: "hidden_or_non_matching_tab_url",
                label: "Unsupported Surface",
            };
        }
        const url = new URL(urlString);
        return classifySurface(url, null);
    } catch (_err) {
        return {
            id: "unsupported",
            supported: false,
            reason: "invalid_url",
            label: "Unsupported Surface",
        };
    }
}

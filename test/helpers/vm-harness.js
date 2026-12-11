/**
 * VM Browser & Chrome Extension Simulation Harness.
 *
 * Executes the compiled `dist/js/page-agent.js`, `dist/js/content-isolated.js`,
 * `dist/background.js`, and `dist/popup/popup.js` bundles inside isolated V8
 * contexts with realistic DOM, EventTarget, WebSocket, Fetch, XHR, Worker,
 * SharedWorker, MessagePort, `__d` module loader, and Chrome MV3 storage/runtime
 * primitives.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const DIST_DIR = path.join(ROOT, "dist");

const PAGE_AGENT_BUNDLE = fs.readFileSync(
    path.join(DIST_DIR, "js", "page-agent.js"),
    "utf8",
);
const CONTENT_ISOLATED_BUNDLE = fs.readFileSync(
    path.join(DIST_DIR, "js", "content-isolated.js"),
    "utf8",
);
const BACKGROUND_BUNDLE = fs.readFileSync(
    path.join(DIST_DIR, "background.js"),
    "utf8",
);

export class FakeEvent {
    constructor(type, init = {}) {
        this.type = String(type);
        this.bubbles = Boolean(init.bubbles);
        this.cancelable = Boolean(init.cancelable);
        this.target = init.target || null;
        this.source = init.source || null;
        this.data = init.data;
    }
}

export class FakeEventTarget {
    constructor() {
        this.__listeners = new Map();
    }

    addEventListener(type, listener) {
        if (!listener) return;
        if (!this.__listeners.has(type)) {
            this.__listeners.set(type, []);
        }
        const list = this.__listeners.get(type);
        if (!list.includes(listener)) {
            list.push(listener);
        }
    }

    removeEventListener(type, listener) {
        const list = this.__listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(listener);
        if (idx >= 0) list.splice(idx, 1);
    }

    dispatchEvent(event) {
        const evt = event || new FakeEvent("unknown");
        if (!evt.target) evt.target = this;
        const snapshot = [...(this.__listeners.get(evt.type) || [])];
        for (const listener of snapshot) {
            if (typeof listener === "function") {
                listener.call(this, evt);
            } else if (listener && typeof listener.handleEvent === "function") {
                listener.handleEvent.call(listener, evt);
            }
        }
        return true;
    }
}

export function createFakeChromeEnv(initialLocal = {}) {
    const localStore = structuredClone(initialLocal);
    const sessionStore = {};
    const storageListeners = [];
    const runtimeListeners = [];
    const installedListeners = [];
    const startupListeners = [];
    const tabActivatedListeners = [];
    const tabUpdatedListeners = [];
    const tabRemovedListeners = [];
    const badgeState = new Map();
    const tabsMap = new Map();
    const tabContentListeners = new Map();

    function makeStorageArea(store, areaName) {
        return {
            get(keys, cb) {
                const res = {};
                const keyList = Array.isArray(keys)
                    ? keys
                    : typeof keys === "string"
                      ? [keys]
                      : keys && typeof keys === "object"
                        ? Object.keys(keys)
                        : Object.keys(store);
                for (const k of keyList) {
                    if (Object.prototype.hasOwnProperty.call(store, k)) {
                        res[k] = structuredClone(store[k]);
                    } else if (keys && typeof keys === "object" && !Array.isArray(keys)) {
                        res[k] = structuredClone(keys[k]);
                    }
                }
                if (typeof cb === "function") cb(res);
                return Promise.resolve(res);
            },
            set(patch, cb) {
                const changes = {};
                for (const [k, v] of Object.entries(patch || {})) {
                    const oldVal = store[k];
                    store[k] = structuredClone(v);
                    changes[k] = {
                        oldValue: oldVal,
                        newValue: structuredClone(v),
                    };
                }
                if (typeof cb === "function") cb();
                for (const fn of storageListeners) {
                    fn(changes, areaName);
                }
                return Promise.resolve();
            },
        };
    }

    function createChromeForSender(sender = undefined) {
        return {
            storage: {
                local: makeStorageArea(localStore, "local"),
                session: makeStorageArea(sessionStore, "session"),
                onChanged: {
                    addListener(fn) {
                        storageListeners.push(fn);
                    },
                },
            },
            action: {
                async setBadgeText({ tabId, text }) {
                    const key = tabId ?? "global";
                    const cur = badgeState.get(key) || {};
                    badgeState.set(key, { ...cur, text });
                },
                async setBadgeBackgroundColor({ tabId, color }) {
                    const key = tabId ?? "global";
                    const cur = badgeState.get(key) || {};
                    badgeState.set(key, { ...cur, color });
                },
            },
            tabs: {
                async get(tabId) {
                    return tabsMap.get(tabId) || null;
                },
                async query(filter = {}) {
                    const all = [...tabsMap.values()];
                    if (filter.active) {
                        return all.filter((t) => t.active);
                    }
                    return all;
                },
                async sendMessage(tabId, message) {
                    const listeners = tabContentListeners.get(tabId) || [];
                    let finalResp;
                    for (const fn of listeners) {
                        fn(message, {}, (r) => {
                            finalResp = r;
                        });
                    }
                    return finalResp;
                },
                onActivated: {
                    addListener(fn) {
                        tabActivatedListeners.push(fn);
                    },
                },
                onUpdated: {
                    addListener(fn) {
                        tabUpdatedListeners.push(fn);
                    },
                },
                onRemoved: {
                    addListener(fn) {
                        tabRemovedListeners.push(fn);
                    },
                },
            },
            runtime: {
                lastError: null,
                onInstalled: {
                    addListener(fn) {
                        installedListeners.push(fn);
                    },
                },
                onStartup: {
                    addListener(fn) {
                        startupListeners.push(fn);
                    },
                },
                onMessage: {
                    addListener(fn) {
                        if (sender?.tab?.id != null) {
                            const tid = sender.tab.id;
                            if (!tabContentListeners.has(tid)) {
                                tabContentListeners.set(tid, []);
                            }
                            tabContentListeners.get(tid).push(fn);
                        } else {
                            runtimeListeners.push(fn);
                        }
                    },
                },
                sendMessage(message, cb) {
                    return new Promise((resolve) => {
                        let handledAsync = false;
                        const done = (resp) => {
                            if (typeof cb === "function") cb(resp);
                            resolve(resp);
                        };
                        for (const fn of runtimeListeners) {
                            const ret = fn(message, sender, done);
                            if (ret === true) {
                                handledAsync = true;
                            }
                        }
                        if (!handledAsync) {
                            done(undefined);
                        }
                    });
                },
            },
        };
    }

    return {
        localStore,
        sessionStore,
        badgeState,
        tabsMap,
        createChromeForSender,
        triggerInstalled() {
            for (const fn of installedListeners) fn({ reason: "install" });
        },
        setTab(tab) {
            tabsMap.set(tab.id, tab);
        },
    };
}

export function bootBackgroundInVm(chromeEnv) {
    const chrome = chromeEnv.createChromeForSender(undefined);
    const ctx = vm.createContext({
        chrome,
        console,
        setTimeout,
        clearTimeout,
        Date,
        URL,
         structuredClone,
    });
    ctx.globalThis = ctx;
    vm.runInContext(BACKGROUND_BUNDLE, ctx, { filename: "dist/background.js" });
    return { ctx, chrome };
}

export function createSimulatedPage(options = {}) {
    const urlObj = new URL(options.url || "https://www.messenger.com/t/100001");
    let fakeNow = options.now ?? 1_796_000_000_000;

    const fetchCalls = [];
    const wsConnections = [];
    const xhrInstances = [];
    const beaconCalls = [];
    const workerPosts = [];
    const portPosts = [];
    const registeredModules = new Map();

    class PageDocument extends FakeEventTarget {
        constructor() {
            super();
            this.readyState = options.readyState || "complete";
            this._nativeFocus =
                options.nativeHasFocus !== undefined
                    ? Boolean(options.nativeHasFocus)
                    : true;
        }
        hasFocus() {
            return this._nativeFocus;
        }
        get visibilityState() {
            return "visible";
        }
        get hidden() {
            return false;
        }
        querySelector(selector) {
            if (typeof options.querySelector === "function") {
                return options.querySelector(selector);
            }
            return null;
        }
    }

    class PageWebSocket extends FakeEventTarget {
        constructor(wsUrl, protocols) {
            super();
            this.url = String(wsUrl);
            this.protocols = protocols;
            this.readyState = 1;
            this.sent = [];
            wsConnections.push(this);
        }
        send(data) {
            this.sent.push(data);
            return "ws-sent";
        }
    }

    class PageRequest {
        constructor(input, init = {}) {
            if (input instanceof PageRequest) {
                this.url = input.url;
                this.method = init.method || input.method;
                this.headers = init.headers || input.headers;
                this.body = init.body !== undefined ? init.body : input.body;
            } else {
                this.url = String(input || "");
                this.method = init.method || "GET";
                this.headers = init.headers || {};
                this.body = init.body;
            }
            this.mode = init.mode || "cors";
            this.credentials = init.credentials || "include";
        }
        clone() {
            return new PageRequest(this);
        }
        async text() {
            return typeof this.body === "string" ? this.body : "";
        }
    }

    class PageResponse {
        constructor(body, init = {}) {
            this._body = body;
            this.status = init.status || 200;
            this.ok = this.status >= 200 && this.status < 300;
            this.headers = init.headers || {};
            this.synthetic = true;
        }
        async text() {
            return String(this._body ?? "");
        }
        async arrayBuffer() {
            if (this._body instanceof ArrayBuffer) return this._body;
            if (ArrayBuffer.isView(this._body)) {
                return this._body.buffer.slice(
                    this._body.byteOffset,
                    this._body.byteOffset + this._body.byteLength,
                );
            }
            return new TextEncoder().encode(String(this._body ?? "")).buffer;
        }
        async json() {
            return JSON.parse(String(this._body ?? "{}"));
        }
    }

    class PageXHR extends FakeEventTarget {
        constructor() {
            super();
            this.readyState = 0;
            this.status = 0;
            this.responseText = "";
            this.response = "";
            this.sentBodies = [];
            xhrInstances.push(this);
        }
        open(method, url) {
            this.method = method;
            this.url = url;
            this.readyState = 1;
        }
        send(body) {
            this.sentBodies.push(body);
            this.readyState = 4;
            this.status = 200;
            return "xhr-sent";
        }
    }

    class PageMessagePort extends FakeEventTarget {
        constructor(name = "port") {
            super();
            this.name = name;
        }
        get [Symbol.toStringTag]() {
            return "MessagePort";
        }
        postMessage(message, transfer) {
            portPosts.push({ port: this, message, transfer });
            return "port-sent";
        }
    }

    class PageWorker extends FakeEventTarget {
        constructor(scriptUrl, workerOpts) {
            super();
            this.scriptUrl = scriptUrl;
            this.workerOpts = workerOpts;
        }
        postMessage(message, transfer) {
            workerPosts.push({ worker: this, message, transfer });
            return "worker-sent";
        }
    }

    class PageSharedWorker extends FakeEventTarget {
        constructor(scriptUrl, workerOpts) {
            super();
            this.scriptUrl = scriptUrl;
            this.workerOpts = workerOpts;
            this.port = new PageMessagePort("shared-worker-port");
        }
    }

    const doc = new PageDocument();
    const locationState = {
        protocol: urlObj.protocol,
        hostname: urlObj.hostname,
        origin: urlObj.origin,
        pathname: urlObj.pathname,
        search: urlObj.search,
        hash: urlObj.hash,
        href: urlObj.href,
    };

    const win = new FakeEventTarget();
    Object.assign(win, {
        window: win,
        document: doc,
        location: locationState,
        Event: FakeEvent,
        EventTarget: FakeEventTarget,
        WebSocket: PageWebSocket,
        Request: PageRequest,
        Response: PageResponse,
        XMLHttpRequest: PageXHR,
        MessagePort: PageMessagePort,
        Worker: PageWorker,
        SharedWorker: PageSharedWorker,
        URL,
        URLSearchParams,
        Blob,
        ArrayBuffer,
        Uint8Array,
        DataView,
        TextEncoder,
        TextDecoder,
        queueMicrotask,
        setTimeout,
        clearTimeout,
        navigator: {
            sendBeacon(url, data) {
                beaconCalls.push({ url, data });
                return true;
            },
        },
        async fetch(input, init) {
            fetchCalls.push({ input, init });
            return {
                ok: true,
                status: 200,
                synthetic: false,
                async json() {
                    return { liveNetwork: true };
                },
                async text() {
                    return '{"liveNetwork":true}';
                },
            };
        },
        postMessage(data, targetOrigin) {
            win.dispatchEvent(
                new FakeEvent("message", {
                    source: win,
                    target: win,
                    data,
                    targetOrigin,
                }),
            );
        },
        __d(moduleName, deps, factory) {
            registeredModules.set(moduleName, { deps, factory });
        },
    });

    win.top = options.isChildFrame ? {} : win;

    const FakeDate = function (...args) {
        return new Date(...args);
    };
    FakeDate.now = () => fakeNow;

    const vmContext = vm.createContext({
        window: win,
        document: doc,
        location: locationState,
        navigator: win.navigator,
        Event: FakeEvent,
        EventTarget: FakeEventTarget,
        WebSocket: PageWebSocket,
        Request: PageRequest,
        Response: PageResponse,
        XMLHttpRequest: PageXHR,
        MessagePort: PageMessagePort,
        Worker: PageWorker,
        SharedWorker: PageSharedWorker,
        URL,
        URLSearchParams,
        Blob,
        ArrayBuffer,
        Uint8Array,
        DataView,
        TextEncoder,
        TextDecoder,
        Date: FakeDate,
        Promise,
        Proxy,
        Reflect,
        WeakMap,
        Map,
        Set,
        Object,
        Array,
        String,
        Number,
        Boolean,
        Math,
        JSON,
        RegExp,
        Error,
        TypeError,
        Symbol,
        console,
        queueMicrotask,
        setTimeout,
        clearTimeout,
        structuredClone,
    });
    vmContext.globalThis = vmContext;

    if (options.installPageAgent !== false) {
        vm.runInContext(PAGE_AGENT_BUNDLE, vmContext, {
            filename: "dist/js/page-agent.js",
        });
    }

    if (options.chromeEnv) {
        const sender = {
            tab: {
                id: options.tabId ?? 1,
                url: locationState.href,
            },
            frameId: options.frameId ?? 0,
        };
        const isolatedCtx = vm.createContext({
            ...vmContext,
            window: win,
            chrome: options.chromeEnv.createChromeForSender(sender),
        });
        isolatedCtx.globalThis = isolatedCtx;
        vm.runInContext(CONTENT_ISOLATED_BUNDLE, isolatedCtx, {
            filename: "dist/js/content-isolated.js",
        });
    } else if (options.settings) {
        win.postMessage(
            {
                channel: "BLOCKSEEN_EXT_TO_MAIN",
                type: "BLOCKSEEN_SETTINGS_SYNC",
                settings: options.settings,
            },
            locationState.origin,
        );
    }

    function navigate(nextHref) {
        const next = new URL(nextHref);
        locationState.protocol = next.protocol;
        locationState.hostname = next.hostname;
        locationState.origin = next.origin;
        locationState.pathname = next.pathname;
        locationState.search = next.search;
        locationState.hash = next.hash;
        locationState.href = next.href;
    }

    function updateSettings(patch) {
        win.postMessage(
            {
                channel: "BLOCKSEEN_EXT_TO_MAIN",
                type: "BLOCKSEEN_SETTINGS_SYNC",
                settings: {
                    hideSeen: true,
                    focusGuard: true,
                    preserveLocalUnread: false,
                    ...patch,
                },
            },
            locationState.origin,
        );
    }

    function defineAndInstantiateModule(
        moduleName,
        deps = [],
        depMap = {},
        factoryImpl,
    ) {
        win.__d(moduleName, deps, factoryImpl);
        const entry = registeredModules.get(moduleName);
        if (!entry) {
            throw new Error(`Module ${moduleName} was not registered via __d`);
        }
        const moduleObj = { exports: {} };
        const reqPrimary = function requirePrimary(name) {
            if (Object.prototype.hasOwnProperty.call(depMap, name)) {
                return depMap[name];
            }
            const depMod = registeredModules.get(name);
            return depMod?.instance?.exports;
        };
        const reqSecondary = function requireSecondary(name) {
            return reqPrimary(name);
        };
        const reqTertiary = function requireTertiary(name) {
            return reqPrimary(name);
        };

        entry.factory(
            globalThis,
            reqPrimary,
            reqSecondary,
            reqTertiary,
            moduleObj,
            moduleObj.exports,
        );
        entry.instance = moduleObj;
        return moduleObj;
    }

    return {
        win,
        doc,
        vmContext,
        fetchCalls,
        wsConnections,
        xhrInstances,
        beaconCalls,
        workerPosts,
        portPosts,
        registeredModules,
        PageMessagePort,
        navigate,
        updateSettings,
        defineAndInstantiateModule,
        advanceClock(ms) {
            fakeNow += ms;
        },
        setClock(ts) {
            fakeNow = ts;
        },
    };
}

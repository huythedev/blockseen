/**
 * Lossless JSON container parser & span rewriter.
 *
 * Why this exists:
 * Meta's Lightspeed / MQTT JSON payloads carry unquoted 64-bit integers
 * (`epoch_id`, `thread_id`, `otid`, `sync_group`, etc.) that exceed IEEE-754
 * `Number.MAX_SAFE_INTEGER` (2^53 - 1), e.g. `7466158453245587268`.
 * Naive `JSON.parse` -> `JSON.stringify` rounds those 64-bit numbers and breaks
 * message delivery or task acknowledgements.
 *
 * By scanning exact token spans in the original JSON text and preserving raw
 * untouched array elements and object property value spans verbatim, 64-bit
 * integer precision is preserved byte-for-byte.
 */

const MAX_REWRITE_DEPTH = 10;

export function rewriteJsonSourcePreservingSpans(source, sanitizer) {
    if (typeof source !== "string") {
        return { value: source, changed: false, blockedAll: false };
    }

    const leadLen = source.length - source.trimStart().length;
    const trailLen = source.length - source.trimEnd().length;
    const endIdx = source.length - trailLen;
    const trimmed = source.slice(leadLen, endIdx);

    if (!trimmed || (trimmed[0] !== "{" && trimmed[0] !== "[")) {
        return { value: source, changed: false, blockedAll: false };
    }

    try {
        const result = sanitizeContainerSpan(trimmed, sanitizer, 0);
        if (!result || !result.changed) {
            return {
                value: source,
                changed: false,
                blockedAll: Boolean(result?.blockedAll),
            };
        }
        if (result.blockedAll) {
            return {
                value: undefined,
                changed: true,
                blockedAll: true,
                category: result.category,
            };
        }
        return {
            value: `${source.slice(0, leadLen)}${result.source}${source.slice(endIdx)}`,
            changed: true,
            blockedAll: false,
            category: result.category,
        };
    } catch (_err) {
        return { value: source, changed: false, blockedAll: false };
    }
}

function sanitizeContainerSpan(source, sanitizer, depth) {
    if (depth > MAX_REWRITE_DEPTH) return null;
    const parsed = JSON.parse(source);
    const outcome = sanitizer(parsed, depth);
    if (!outcome || !outcome.changed) {
        return { source, changed: false, blockedAll: false };
    }
    if (outcome.blockedAll) {
        return {
            source: undefined,
            changed: true,
            blockedAll: true,
            category: outcome.category,
        };
    }
    const rewritten = emitValuePreservingRawSpans(
        source,
        parsed,
        outcome.value,
        depth + 1,
    );
    if (typeof rewritten !== "string") return null;
    return {
        source: rewritten,
        changed: true,
        blockedAll: false,
        category: outcome.category,
    };
}

export function emitValuePreservingRawSpans(
    rawSource,
    originalParsed,
    nextParsed,
    depth = 0,
) {
    if (depth > MAX_REWRITE_DEPTH + 2) return null;
    if (jsonDeepEqual(originalParsed, nextParsed)) {
        return rawSource;
    }

    if (Array.isArray(originalParsed) && Array.isArray(nextParsed)) {
        const rawElements = splitJsonArraySpans(rawSource);
        if (!rawElements || rawElements.length !== originalParsed.length) {
            return null;
        }
        const out = [];
        let cursor = 0;

        for (const nextElem of nextParsed) {
            let matchIdx = -1;
            for (let i = cursor; i < originalParsed.length; i += 1) {
                if (jsonDeepEqual(originalParsed[i], nextElem)) {
                    matchIdx = i;
                    break;
                }
            }
            if (matchIdx >= 0) {
                out.push(rawElements[matchIdx]);
                cursor = matchIdx + 1;
                continue;
            }
            if (cursor < originalParsed.length) {
                const sub = emitValuePreservingRawSpans(
                    rawElements[cursor],
                    originalParsed[cursor],
                    nextElem,
                    depth + 1,
                );
                if (typeof sub !== "string") return null;
                out.push(sub);
                cursor += 1;
            } else {
                out.push(JSON.stringify(nextElem));
            }
        }
        return `[${out.join(",")}]`;
    }

    if (isPlainObject(originalParsed) && isPlainObject(nextParsed)) {
        const props = splitJsonObjectPropertySpans(rawSource);
        if (!props) return null;
        const propNames = new Set(props.map((p) => p.key));
        if (propNames.size !== props.length) return null;
        if (Object.keys(nextParsed).some((k) => !propNames.has(k))) {
            return null;
        }

        const out = [];
        for (const prop of props) {
            if (!Object.prototype.hasOwnProperty.call(nextParsed, prop.key)) {
                continue;
            }
            const sub = emitValuePreservingRawSpans(
                prop.valueSource,
                originalParsed[prop.key],
                nextParsed[prop.key],
                depth + 1,
            );
            if (typeof sub !== "string") return null;
            out.push(`${prop.keySource}:${sub}`);
        }
        return `{${out.join(",")}}`;
    }

    // If a string property itself contained stringified JSON that was rewritten,
    // JSON.stringify(nextParsed) encodes the updated string cleanly.
    const serialized = JSON.stringify(nextParsed);
    return typeof serialized === "string" ? serialized : null;
}

export function splitJsonArraySpans(source) {
    let idx = skipWs(source, 0);
    if (source[idx] !== "[") return null;
    idx += 1;
    const items = [];

    while (idx < source.length) {
        idx = skipWs(source, idx);
        if (source[idx] === "]") return items;
        const start = idx;
        const end = scanJsonValueEnd(source, start);
        if (end < 0) return null;
        items.push(source.slice(start, end));
        idx = skipWs(source, end);
        if (source[idx] === ",") {
            idx += 1;
            continue;
        }
        if (source[idx] === "]") return items;
        return null;
    }
    return null;
}

export function splitJsonObjectPropertySpans(source) {
    let idx = skipWs(source, 0);
    if (source[idx] !== "{") return null;
    idx += 1;
    const props = [];

    while (idx < source.length) {
        idx = skipWs(source, idx);
        if (source[idx] === "}") return props;
        if (source[idx] !== '"') return null;

        const keyStart = idx;
        const keyEnd = scanJsonStringEnd(source, keyStart);
        if (keyEnd < 0) return null;
        const keySource = source.slice(keyStart, keyEnd);
        const key = JSON.parse(keySource);

        idx = skipWs(source, keyEnd);
        if (source[idx] !== ":") return null;
        idx = skipWs(source, idx + 1);

        const valStart = idx;
        const valEnd = scanJsonValueEnd(source, valStart);
        if (valEnd < 0) return null;

        props.push({
            key,
            keySource,
            valueSpan: { start: valStart, end: valEnd },
            valueSource: source.slice(valStart, valEnd),
        });

        idx = skipWs(source, valEnd);
        if (source[idx] === ",") {
            idx += 1;
            continue;
        }
        if (source[idx] === "}") return props;
        return null;
    }
    return null;
}

export function findTopLevelPropertySpan(source, targetKey) {
    const props = splitJsonObjectPropertySpans(source);
    if (!props) return null;
    const matches = props.filter((p) => p.key === targetKey);
    if (matches.length !== 1) return null;
    return matches[0].valueSpan;
}

export function scanJsonValueEnd(source, start) {
    const first = source[start];
    if (first === '"') return scanJsonStringEnd(source, start);
    if (first === "{" || first === "[") {
        const stack = [first];
        let inStr = false;
        let esc = false;
        for (let i = start + 1; i < source.length; i += 1) {
            const ch = source[i];
            if (inStr) {
                if (esc) esc = false;
                else if (ch === "\\") esc = true;
                else if (ch === '"') inStr = false;
                continue;
            }
            if (ch === '"') {
                inStr = true;
                continue;
            }
            if (ch === "{" || ch === "[") {
                stack.push(ch);
            } else if (ch === "}" || ch === "]") {
                const open = stack.pop();
                if ((open === "{" && ch !== "}") || (open === "[" && ch !== "]")) {
                    return -1;
                }
                if (stack.length === 0) return i + 1;
            }
        }
        return -1;
    }

    let i = start;
    while (i < source.length && !/[\s,}\]]/.test(source[i])) {
        i += 1;
    }
    return i > start ? i : -1;
}

export function scanJsonStringEnd(source, start) {
    let esc = false;
    for (let i = start + 1; i < source.length; i += 1) {
        const ch = source[i];
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') return i + 1;
    }
    return -1;
}

function skipWs(source, idx) {
    let i = idx;
    while (i < source.length && /\s/.test(source[i])) {
        i += 1;
    }
    return i;
}

function isPlainObject(val) {
    return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function jsonDeepEqual(a, b) {
    if (a === b) return true;
    try {
        return JSON.stringify(a) === JSON.stringify(b);
    } catch (_err) {
        return false;
    }
}

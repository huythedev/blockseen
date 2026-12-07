/**
 * Spec-compliant binary framing parser and re-encoder for Messenger/Facebook
 * WebSocket and Worker/MessagePort payloads.
 *
 * Supported binary envelopes (no arbitrary binary regex):
 * 1. MQTT v3.1.1 packets (including single or concatenated packets in a frame):
 *    - Fixed header byte 0 (`(b0 & 0xf0) === 0x30` for PUBLISH; QoS `(b0 >> 1) & 0x03`)
 *    - Variable-length `remainingLength` (1..4 byte base-128 varint)
 *    - UTF-8 Topic (`uint16` big-endian length + topic bytes, e.g. `/ls_req`, `/t_ms`)
 *    - `uint16` Packet Identifier when QoS is 1 or 2
 *    - UTF-8 JSON payload
 *    When a mixed batch inside a PUBLISH payload shrinks after removing a read-receipt
 *    task, `remainingLength` is recomputed and re-encoded as a valid MQTT varint.
 * 2. Meta Compact Task Envelope Frames (`"{}\r\x00"` and `"\x0fg\x00\x02\x00\x00{}\rg\x00\x00"`).
 * 3. Pure UTF-8 JSON binary buffers (`ArrayBuffer` / `Uint8Array` starting with `{` or `[`).
 * 4. Non-UTF8 / encrypted / Thrift / Protobuf binary frames are returned untouched.
 */

import {
    emitValuePreservingRawSpans,
    findTopLevelPropertySpan,
    rewriteJsonSourcePreservingSpans,
    splitJsonArraySpans,
} from "./json-spans.js";

const MAX_BINARY_FRAME_BYTES = 1024 * 1024;

export const META_COMPACT_FRAME_PREFIXES = Object.freeze([
    "{}\r\u0000",
    "\u000fg\u0000\u0002\u0000\u0000{}\rg\u0000\u0000",
]);

const MQTT_PUBLISH_TYPE = 0x30;
const INSPECTED_MQTT_TOPICS = new Set([
    "/ls_req",
    "ls_req",
    "/t_ms",
    "/orca_typing_notifications",
    "/thread_typing",
]);

export function decodeMqttVarint(bytes, startOffset = 1) {
    let multiplier = 1;
    let value = 0;
    let index = startOffset;
    let byteCount = 0;

    while (index < bytes.byteLength) {
        const encodedByte = bytes[index];
        value += (encodedByte & 0x7f) * multiplier;
        byteCount += 1;
        index += 1;

        if ((encodedByte & 0x80) === 0) {
            return { value, byteCount, nextOffset: index };
        }
        if (byteCount >= 4) {
            return null;
        }
        multiplier *= 128;
    }
    return null;
}

export function encodeMqttVarint(length) {
    if (!Number.isInteger(length) || length < 0 || length > 268_435_455) {
        return null;
    }
    const out = [];
    let x = length;
    do {
        let encodedByte = x % 128;
        x = Math.floor(x / 128);
        if (x > 0) {
            encodedByte |= 0x80;
        }
        out.push(encodedByte);
    } while (x > 0);
    return new Uint8Array(out);
}

export function extractBinaryDescriptor(value) {
    if (!value) return null;
    const tag = Object.prototype.toString.call(value);
    if (tag === "[object ArrayBuffer]") {
        return {
            kind: "arraybuffer",
            bytes: new Uint8Array(value),
        };
    }
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
        return {
            kind: "view",
            ViewCtor: value.constructor,
            bytes: new Uint8Array(
                value.buffer,
                value.byteOffset,
                value.byteLength,
            ),
        };
    }
    return null;
}

function wrapOutputBinary(descriptor, nextBytes) {
    if (descriptor.kind === "arraybuffer") {
        return nextBytes.buffer.slice(
            nextBytes.byteOffset,
            nextBytes.byteOffset + nextBytes.byteLength,
        );
    }
    if (descriptor.ViewCtor === Uint8Array) {
        return nextBytes;
    }
    return new Uint8Array(nextBytes);
}

function decodeFatalUtf8(bytes) {
    try {
        const decoder = new TextDecoder("utf-8", { fatal: true });
        const encoder = new TextEncoder();
        const text = decoder.decode(bytes);
        const reencoded = encoder.encode(text);
        if (reencoded.byteLength !== bytes.byteLength) return null;
        for (let i = 0; i < bytes.byteLength; i += 1) {
            if (bytes[i] !== reencoded[i]) return null;
        }
        return text;
    } catch (_err) {
        return null;
    }
}

/**
 * Parses a sequence of one or more MQTT v3.1.1 packets inside `bytes`.
 * Returns `null` if `bytes` is not a valid complete MQTT packet stream.
 */
export function parseMqttPacketStream(bytes) {
    if (!bytes || bytes.byteLength < 2 || bytes.byteLength > MAX_BINARY_FRAME_BYTES) {
        return null;
    }

    const packets = [];
    let offset = 0;

    while (offset < bytes.byteLength) {
        const headerByte = bytes[offset];
        const packetType = headerByte & 0xf0;
        if (packetType < 0x10 || packetType > 0xe0) {
            return null;
        }

        const rem = decodeMqttVarint(bytes, offset + 1);
        if (!rem) return null;

        const bodyStart = rem.nextOffset;
        const packetEnd = bodyStart + rem.value;
        if (packetEnd > bytes.byteLength) {
            return null;
        }

        if (packetType === MQTT_PUBLISH_TYPE) {
            const qos = (headerByte >> 1) & 0x03;
            if (qos === 3) return null;
            if (bodyStart + 2 > packetEnd) return null;

            const topicLen = (bytes[bodyStart] << 8) | bytes[bodyStart + 1];
            const topicStart = bodyStart + 2;
            const topicEnd = topicStart + topicLen;
            const packetIdBytes = qos > 0 ? 2 : 0;
            const payloadStart = topicEnd + packetIdBytes;

            if (payloadStart > packetEnd) return null;

            const topicText = decodeFatalUtf8(bytes.subarray(topicStart, topicEnd));
            if (topicText === null) return null;

            packets.push({
                kind: "publish",
                headerByte,
                qos,
                topic: topicText,
                variableHeader: bytes.subarray(bodyStart, payloadStart),
                payloadBytes: bytes.subarray(payloadStart, packetEnd),
                rawPacket: bytes.subarray(offset, packetEnd),
            });
        } else {
            packets.push({
                kind: "other",
                headerByte,
                rawPacket: bytes.subarray(offset, packetEnd),
            });
        }

        offset = packetEnd;
    }

    return packets.length > 0 ? packets : null;
}

function encodeMqttPublishPacket(headerByte, variableHeader, payloadBytes) {
    const remainingLen = variableHeader.byteLength + payloadBytes.byteLength;
    const varint = encodeMqttVarint(remainingLen);
    if (!varint) return null;

    const total = 1 + varint.byteLength + remainingLen;
    const out = new Uint8Array(total);
    out[0] = headerByte;
    out.set(varint, 1);
    out.set(variableHeader, 1 + varint.byteLength);
    out.set(payloadBytes, 1 + varint.byteLength + variableHeader.byteLength);
    return out;
}

/**
 * Sanitizes an outer `{ app_id, payload: "<json-string>", request_id, type }`
 * task envelope or a direct JSON task container while preserving >53-bit ints.
 */
export function sanitizeTaskEnvelopeJsonText(jsonText, taskListSanitizer) {
    const leadLen = jsonText.length - jsonText.trimStart().length;
    const trailLen = jsonText.length - jsonText.trimEnd().length;
    const endIdx = jsonText.length - trailLen;
    const outerSource = jsonText.slice(leadLen, endIdx);

    if (!outerSource || (outerSource[0] !== "{" && outerSource[0] !== "[")) {
        return { value: jsonText, changed: false, blockedAll: false };
    }

    // Case A: Outer object with stringified `payload` containing `tasks: [...]`
    if (outerSource[0] === "{") {
        try {
            JSON.parse(outerSource);
            const payloadSpan = findTopLevelPropertySpan(outerSource, "payload");
            if (payloadSpan && outerSource[payloadSpan.start] === '"') {
                const rawPayloadToken = outerSource.slice(
                    payloadSpan.start,
                    payloadSpan.end,
                );
                const innerSource = JSON.parse(rawPayloadToken);
                if (
                    typeof innerSource === "string" &&
                    rawPayloadToken === JSON.stringify(innerSource)
                ) {
                    const innerTrimmed = innerSource.trim();
                    if (innerTrimmed.startsWith("{")) {
                        JSON.parse(innerSource);
                        const tasksSpan = findTopLevelPropertySpan(
                            innerSource,
                            "tasks",
                        );
                        if (tasksSpan && innerSource[tasksSpan.start] === "[") {
                            const rawTasks = splitJsonArraySpans(
                                innerSource.slice(tasksSpan.start, tasksSpan.end),
                            );
                            if (rawTasks && rawTasks.length > 0) {
                                const taskResult = sanitizeRawTaskSpanList(
                                    rawTasks,
                                    taskListSanitizer,
                                );
                                if (!taskResult.changed) {
                                    return {
                                        value: jsonText,
                                        changed: false,
                                        blockedAll: false,
                                    };
                                }
                                if (taskResult.blockedAll) {
                                    return {
                                        value: undefined,
                                        changed: true,
                                        blockedAll: true,
                                    };
                                }
                                const nextTasksText = `[${taskResult.retainedTasks.join(",")}]`;
                                const nextInner = `${innerSource.slice(0, tasksSpan.start)}${nextTasksText}${innerSource.slice(tasksSpan.end)}`;
                                const nextOuter = `${outerSource.slice(0, payloadSpan.start)}${JSON.stringify(nextInner)}${outerSource.slice(payloadSpan.end)}`;
                                return {
                                    value: `${jsonText.slice(0, leadLen)}${nextOuter}${jsonText.slice(endIdx)}`,
                                    changed: true,
                                    blockedAll: false,
                                };
                            }
                        }
                    }

                    // Stateless task (type 4) where inner `payload` is a JSON object without `tasks` array
                    if (innerTrimmed.startsWith("{") || innerTrimmed.startsWith("[")) {
                        const innerRes = rewriteJsonSourcePreservingSpans(
                            innerSource,
                            taskListSanitizer,
                        );
                        if (innerRes.blockedAll) {
                            return {
                                value: undefined,
                                changed: true,
                                blockedAll: true,
                            };
                        }
                        if (innerRes.changed && typeof innerRes.value === "string") {
                            const nextOuter = `${outerSource.slice(0, payloadSpan.start)}${JSON.stringify(innerRes.value)}${outerSource.slice(payloadSpan.end)}`;
                            return {
                                value: `${jsonText.slice(0, leadLen)}${nextOuter}${jsonText.slice(endIdx)}`,
                                changed: true,
                                blockedAll: false,
                            };
                        }
                    }
                }
            }
        } catch (_err) {
            // Fall through to generic span rewriter
        }
    }

    // Case B: Direct JSON object or array
    return rewriteJsonSourcePreservingSpans(jsonText, taskListSanitizer);
}

function sanitizeRawTaskSpanList(rawTasks, taskListSanitizer) {
    const retainedTasks = [];
    let changed = false;

    for (const rawTask of rawTasks) {
        const parsedTask = JSON.parse(rawTask);
        const res = taskListSanitizer([parsedTask], 1);
        if (!res || !res.changed) {
            retainedTasks.push(rawTask);
            continue;
        }
        changed = true;
        if (res.blockedAll || !Array.isArray(res.value) || res.value.length === 0) {
            continue;
        }
        if (res.value.length !== 1) {
            // Unexpected expansion: fail safe by retaining rawTask
            retainedTasks.push(rawTask);
            continue;
        }
        const rewritten = emitValuePreservingRawSpans(
            rawTask,
            parsedTask,
            res.value[0],
            0,
        );
        if (typeof rewritten !== "string") {
            retainedTasks.push(rawTask);
            continue;
        }
        retainedTasks.push(rewritten);
    }

    if (!changed) {
        return { retainedTasks: rawTasks, changed: false, blockedAll: false };
    }
    return {
        retainedTasks,
        changed: true,
        blockedAll: retainedTasks.length === 0,
    };
}

/**
 * Inspects and sanitizes a binary frame (`ArrayBuffer` or TypedArray view).
 * Returns `{ value, changed, blockedAll, format }`.
 */
export function sanitizeBinaryFrame(value, taskListSanitizer) {
    const desc = extractBinaryDescriptor(value);
    if (
        !desc ||
        desc.bytes.byteLength === 0 ||
        desc.bytes.byteLength > MAX_BINARY_FRAME_BYTES
    ) {
        return { value, changed: false, blockedAll: false, format: "none" };
    }

    const bytes = desc.bytes;
    const encoder = new TextEncoder();

    // 1. Check standard MQTT v3.1.1 packet stream first
    const mqttPackets = parseMqttPacketStream(bytes);
    if (mqttPackets && mqttPackets.some((p) => p.kind === "publish")) {
        let anyChanged = false;
        let droppedPublishCount = 0;
        const outPackets = [];

        for (const pkt of mqttPackets) {
            if (pkt.kind !== "publish") {
                outPackets.push(pkt.rawPacket);
                continue;
            }
            const normalizedTopic = pkt.topic.toLowerCase();
            const isTargetTopic =
                INSPECTED_MQTT_TOPICS.has(normalizedTopic) ||
                normalizedTopic.includes("ls_req");

            const payloadText = decodeFatalUtf8(pkt.payloadBytes);
            if (payloadText === null || (!isTargetTopic && !payloadText.trim().startsWith("{"))) {
                outPackets.push(pkt.rawPacket);
                continue;
            }

            // Payload inside MQTT PUBLISH might also carry a compact prefix or plain JSON
            const payloadResult = sanitizePrefixedOrPlainJsonText(
                payloadText,
                taskListSanitizer,
            );
            if (!payloadResult.changed) {
                outPackets.push(pkt.rawPacket);
                continue;
            }

            anyChanged = true;
            if (payloadResult.blockedAll) {
                droppedPublishCount += 1;
                continue;
            }

            const nextPayloadBytes = encoder.encode(payloadResult.value);
            const reencodedPkt = encodeMqttPublishPacket(
                pkt.headerByte,
                pkt.variableHeader,
                nextPayloadBytes,
            );
            if (!reencodedPkt) {
                return { value, changed: false, blockedAll: false, format: "mqtt_error" };
            }
            outPackets.push(reencodedPkt);
        }

        if (!anyChanged) {
            return { value, changed: false, blockedAll: false, format: "mqtt" };
        }
        if (outPackets.length === 0) {
            return {
                value: undefined,
                changed: true,
                blockedAll: droppedPublishCount > 0,
                format: "mqtt",
            };
        }

        const totalBytes = outPackets.reduce((acc, b) => acc + b.byteLength, 0);
        const combined = new Uint8Array(totalBytes);
        let pos = 0;
        for (const b of outPackets) {
            combined.set(b, pos);
            pos += b.byteLength;
        }
        return {
            value: wrapOutputBinary(desc, combined),
            changed: true,
            blockedAll: false,
            format: "mqtt",
        };
    }

    // 2. Check UTF-8 JSON or Meta Compact Framed JSON (`"{}\r\0..."` / `"\x0fg..."`)
    const utf8Text = decodeFatalUtf8(bytes);
    if (utf8Text === null) {
        // Non-UTF8 opaque/encrypted binary: never apply regex to raw bytes.
        return { value, changed: false, blockedAll: false, format: "opaque_binary" };
    }

    const textResult = sanitizePrefixedOrPlainJsonText(utf8Text, taskListSanitizer);
    if (!textResult.changed) {
        return {
            value,
            changed: false,
            blockedAll: false,
            format: "utf8_unchanged",
        };
    }
    if (textResult.blockedAll) {
        return {
            value: undefined,
            changed: true,
            blockedAll: true,
            format: textResult.format || "utf8_json",
        };
    }

    const nextBytes = encoder.encode(textResult.value);
    return {
        value: wrapOutputBinary(desc, nextBytes),
        changed: true,
        blockedAll: false,
        format: textResult.format || "utf8_json",
    };
}

function sanitizePrefixedOrPlainJsonText(text, taskListSanitizer) {
    for (const prefix of META_COMPACT_FRAME_PREFIXES) {
        if (text.startsWith(prefix)) {
            const body = text.slice(prefix.length);
            const res = sanitizeTaskEnvelopeJsonText(body, taskListSanitizer);
            if (!res.changed) {
                return { value: text, changed: false, blockedAll: false, format: "compact_framed" };
            }
            if (res.blockedAll) {
                return { value: undefined, changed: true, blockedAll: true, format: "compact_framed" };
            }
            return {
                value: `${prefix}${res.value}`,
                changed: true,
                blockedAll: false,
                format: "compact_framed",
            };
        }
    }

    const trimmed = text.trimStart();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        const res = sanitizeTaskEnvelopeJsonText(text, taskListSanitizer);
        return { ...res, format: "utf8_json" };
    }

    return { value: text, changed: false, blockedAll: false, format: "utf8_other" };
}

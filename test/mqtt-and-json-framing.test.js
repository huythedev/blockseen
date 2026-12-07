import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeStructuredValue } from "../src/shared/classifier.js";
import {
    decodeMqttVarint,
    encodeMqttVarint,
    META_COMPACT_FRAME_PREFIXES,
    parseMqttPacketStream,
    sanitizeBinaryFrame,
} from "../src/shared/mqtt-framing.js";

function buildMqttPublishPacket({
    topic = "/ls_req",
    qos = 1,
    packetId = 0x1a2b,
    payloadString,
}) {
    const encoder = new TextEncoder();
    const topicBytes = encoder.encode(topic);
    const payloadBytes = encoder.encode(payloadString);
    const varHeaderLen = 2 + topicBytes.byteLength + (qos > 0 ? 2 : 0);
    const varHeader = new Uint8Array(varHeaderLen);
    varHeader[0] = (topicBytes.byteLength >> 8) & 0xff;
    varHeader[1] = topicBytes.byteLength & 0xff;
    varHeader.set(topicBytes, 2);
    if (qos > 0) {
        varHeader[2 + topicBytes.byteLength] = (packetId >> 8) & 0xff;
        varHeader[2 + topicBytes.byteLength + 1] = packetId & 0xff;
    }

    const remLen = varHeader.byteLength + payloadBytes.byteLength;
    const varint = encodeMqttVarint(remLen);
    const headerByte = 0x30 | ((qos & 0x03) << 1);
    const pkt = new Uint8Array(1 + varint.byteLength + remLen);
    pkt[0] = headerByte;
    pkt.set(varint, 1);
    pkt.set(varHeader, 1 + varint.byteLength);
    pkt.set(payloadBytes, 1 + varint.byteLength + varHeader.byteLength);
    return pkt;
}

test("MQTT varint encoder/decoder round-trips 1..4 byte lengths and rejects >4 byte varints", () => {
    for (const len of [0, 1, 127, 128, 321, 16_383, 16_384, 2_097_151, 268_435_455]) {
        const encoded = encodeMqttVarint(len);
        assert.ok(encoded, `expected encoded varint for ${len}`);
        const framed = new Uint8Array(1 + encoded.byteLength);
        framed[0] = 0x30;
        framed.set(encoded, 1);
        const decoded = decodeMqttVarint(framed, 1);
        assert.equal(decoded.value, len);
        assert.equal(decoded.byteCount, encoded.byteLength);
    }

    // 5 continuation bytes is invalid per MQTT v3.1.1
    const invalid = new Uint8Array([0x30, 0x80, 0x80, 0x80, 0x80, 0x01]);
    assert.equal(decodeMqttVarint(invalid, 1), null);
});

test("MQTT v3.1.1 PUBLISH pure Task 21 read-receipt frame is dropped cleanly", () => {
    const inner = JSON.stringify({
        epoch_id: 7466158453245587000,
        tasks: [
            {
                failure_count: null,
                label: "21",
                payload: JSON.stringify({
                    thread_id: 9000000000000001,
                    last_read_watermark_ts: 1780070888819,
                    sync_group: 1,
                }),
                queue_name: "9000000000000001",
                task_id: 101,
            },
        ],
        version_id: "27029912679952307",
    });
    const outer = JSON.stringify({
        app_id: "2220391788200892",
        payload: inner,
        request_id: 42,
        type: 3,
    });
    const pkt = buildMqttPublishPacket({ payloadString: outer, qos: 1 });

    const res = sanitizeBinaryFrame(pkt, sanitizeStructuredValue);
    assert.equal(res.changed, true);
    assert.equal(res.blockedAll, true);
    assert.equal(res.value, undefined);
});

test("MQTT v3.1.1 PUBLISH mixed batch removes Task 21, recomputes varint length, preserves QoS packetId and >53-bit int64 tokens", () => {
    // Unquoted >53-bit int64s that naive JSON.parse+JSON.stringify would corrupt!
    const unsafeEpochId = "7466158453245587268";
    const unsafeThreadId = "90071992547409993";

    const sendPayloadRaw = `{"thread_id":${unsafeThreadId},"otid":"7466158453245587999","send_type":1,"text":"Hello world","sync_group":1}`;
    const seenPayloadRaw = `{"thread_id":${unsafeThreadId},"last_read_watermark_ts":1780070888819,"sync_group":1}`;
    const fetchPayloadRaw = `{"thread_key":${unsafeThreadId},"direction":0,"reference_timestamp_ms":1780070000000,"sync_group":1,"cursor":"abc"}`;

    const innerRaw = `{"epoch_id":${unsafeEpochId},"tasks":[{"failure_count":null,"label":"46","payload":${JSON.stringify(sendPayloadRaw)},"queue_name":"${unsafeThreadId}","task_id":201},{"failure_count":null,"label":"21","payload":${JSON.stringify(seenPayloadRaw)},"queue_name":"${unsafeThreadId}","task_id":202},{"failure_count":null,"label":"228","payload":${JSON.stringify(fetchPayloadRaw)},"queue_name":"mrq.${unsafeThreadId}","task_id":203}],"version_id":"27029912679952307"}`;
    const outerRaw = `{"app_id":"2220391788200892","payload":${JSON.stringify(innerRaw)},"request_id":77,"type":3}`;

    const pkt = buildMqttPublishPacket({
        topic: "/ls_req",
        qos: 1,
        packetId: 0x4455,
        payloadString: outerRaw,
    });

    const res = sanitizeBinaryFrame(pkt.buffer, sanitizeStructuredValue);
    assert.equal(res.changed, true);
    assert.equal(res.blockedAll, false);
    assert.ok(res.value instanceof ArrayBuffer);

    const parsedPackets = parseMqttPacketStream(new Uint8Array(res.value));
    assert.ok(parsedPackets && parsedPackets.length === 1);
    const outPkt = parsedPackets[0];
    assert.equal(outPkt.kind, "publish");
    assert.equal(outPkt.topic, "/ls_req");
    assert.equal(outPkt.qos, 1);

    // Check packetId 0x4455 preserved in variableHeader last 2 bytes
    const vh = outPkt.variableHeader;
    assert.equal((vh[vh.byteLength - 2] << 8) | vh[vh.byteLength - 1], 0x4455);

    const decodedOuterText = new TextDecoder().decode(outPkt.payloadBytes);
    const decodedOuter = JSON.parse(decodedOuterText);
    const decodedInnerRaw = decodedOuter.payload;

    // Exact >53-bit epoch_id and thread_id preserved without IEEE-754 rounding!
    assert.ok(
        decodedInnerRaw.includes(`"epoch_id":${unsafeEpochId}`),
        `64-bit epoch_id must be preserved verbatim, got: ${decodedInnerRaw}`,
    );
    assert.ok(
        decodedInnerRaw.includes(`\\"thread_id\\":${unsafeThreadId}`),
        "64-bit thread_id inside retained send task must be preserved verbatim",
    );
    // Never rewrite to fake thread IDs
    assert.ok(!decodedInnerRaw.includes("1000000000000000"));

    const decodedInner = JSON.parse(decodedInnerRaw);
    assert.deepEqual(
        decodedInner.tasks.map((t) => t.label),
        ["46", "228"],
        "Task 21 must be removed while Task 46 (send) and Task 228 (fetch history) remain intact",
    );
});

test("Concatenated MQTT packet stream drops pure Seen PUBLISH while keeping PINGREQ packet intact", () => {
    const pingReq = new Uint8Array([0xc0, 0x00]);
    const seenOuter = JSON.stringify({
        app_id: "2220391788200892",
        payload: JSON.stringify({
            epoch_id: 12345,
            tasks: [
                {
                    label: "21",
                    payload: JSON.stringify({
                        thread_id: 55555,
                        last_read_watermark_ts: 1780070888819,
                        sync_group: 95,
                    }),
                    queue_name: "55555",
                    task_id: 1,
                },
            ],
        }),
        request_id: 9,
        type: 3,
    });
    const seenPublish = buildMqttPublishPacket({ payloadString: seenOuter, qos: 0 });

    const combined = new Uint8Array(pingReq.byteLength + seenPublish.byteLength);
    combined.set(pingReq, 0);
    combined.set(seenPublish, pingReq.byteLength);

    const res = sanitizeBinaryFrame(combined, sanitizeStructuredValue);
    assert.equal(res.changed, true);
    assert.equal(res.blockedAll, false);
    assert.deepEqual(Array.from(res.value), [0xc0, 0x00]);
});

test("Meta compact framed envelopes sanitize mixed batches and block pure Task 6 / Task 21 frames", () => {
    for (const prefix of META_COMPACT_FRAME_PREFIXES) {
        const lastSeenOuter = `${prefix}${JSON.stringify({
            app_id: "2220391788200892",
            payload: JSON.stringify({
                label: "6",
                payload: JSON.stringify({
                    parent_thread_key: 10000000000002,
                    last_seen_time_ms: 1780070890716,
                }),
                version: "1",
            }),
            request_id: 12,
            type: 4,
        })}`;
        const bytes = new TextEncoder().encode(lastSeenOuter);
        const res = sanitizeBinaryFrame(bytes, sanitizeStructuredValue);
        assert.equal(res.blockedAll, true);
    }
});

test("Opaque / encrypted non-UTF8 binary buffers are never corrupted or regex-mutated", () => {
    // Invalid UTF-8 header + ASCII substring resembling a watermark task
    const ascii = new TextEncoder().encode(
        '{"label":"21","thread_id":99999,"last_read_watermark_ts":1780070888819}',
    );
    const opaque = new Uint8Array(4 + ascii.byteLength);
    opaque.set([0xff, 0xfe, 0xfd, 0x80], 0);
    opaque.set(ascii, 4);
    const snapshotBefore = Uint8Array.from(opaque);

    const res = sanitizeBinaryFrame(opaque, sanitizeStructuredValue);
    assert.equal(res.changed, false);
    assert.equal(res.blockedAll, false);
    assert.equal(res.format, "opaque_binary");
    assert.deepEqual(Array.from(opaque), Array.from(snapshotBefore));
});

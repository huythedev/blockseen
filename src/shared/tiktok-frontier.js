/**
 * TikTok Web IM over Frontier WebSocket (`wss://im-ws-*.tiktok.com/ws/v2`).
 *
 * Captured live (2026-12-11): opening a DM sends one binary Frontier frame
 *   Frame { 1 seqid, 2 logid, 3 service=5, 4 method=1, 5 headers*, 7 payload_type="pb", 8 payload }
 *   payload = IM Request { 1 cmd=2002, 2 sequence_id, 3 sdk_version, ..., 8 body }
 *   body    = RequestBody { 604 MarkConversationReadRequestBody { 1 conversation_id, ... } }
 * No HTTP mark_read is sent while the socket is up. Match the whole envelope so a
 * bare "604" anywhere (e.g. Meta SendReactionV2) never matches.
 */

const MARK_CONVERSATION_READ_BODY_FIELD = 604;

function readVarint(bytes, pos) {
    let result = 0;
    let mul = 1;
    for (let i = 0; i < 10; i++) {
        if (pos >= bytes.length) return null;
        const b = bytes[pos++];
        result += (b & 0x7f) * mul;
        if ((b & 0x80) === 0) return { value: result, pos };
        mul *= 128;
    }
    return null;
}

// Returns Map<field, {start,end}> of length-delimited fields (last wins), or null if not valid protobuf.
function readMessage(bytes, start, end) {
    const fields = new Map();
    let pos = start;
    while (pos < end) {
        const tag = readVarint(bytes, pos);
        if (!tag || tag.value < 8) return null;
        pos = tag.pos;
        const field = Math.floor(tag.value / 8);
        const wire = tag.value % 8;
        if (wire === 0) {
            const v = readVarint(bytes, pos);
            if (!v) return null;
            pos = v.pos;
        } else if (wire === 2) {
            const len = readVarint(bytes, pos);
            if (!len || len.pos + len.value > end) return null;
            fields.set(field, { start: len.pos, end: len.pos + len.value });
            pos = len.pos + len.value;
        } else if (wire === 1) {
            pos += 8;
        } else if (wire === 5) {
            pos += 4;
        } else {
            return null;
        }
    }
    return pos === end ? fields : null;
}

export function isTikTokFrontierMarkReadFrame(bytes) {
    if (!bytes || typeof bytes.length !== "number" || bytes.length < 8) return false;
    const frame = readMessage(bytes, 0, bytes.length);
    const type = frame?.get(7);
    const payload = frame?.get(8);
    if (!type || !payload) return false;
    if (type.end - type.start !== 2 || bytes[type.start] !== 0x70 || bytes[type.start + 1] !== 0x62) {
        return false; // payload_type must be "pb"
    }
    const request = readMessage(bytes, payload.start, payload.end);
    const body = request?.get(8);
    if (!body) return false;
    const bodyFields = readMessage(bytes, body.start, body.end);
    return Boolean(bodyFields?.has(MARK_CONVERSATION_READ_BODY_FIELD));
}

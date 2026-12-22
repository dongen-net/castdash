/** The fields of the CastMessage protobuf this app uses; payloads are always JSON strings. */
export interface CastMessage {
  sourceId: string;
  destinationId: string;
  namespace: string;
  payload: string;
}

const LENGTH_PREFIX_BYTES = 4;
/** The Cast protocol caps a message at 64 KiB; anything larger means the stream is out of sync. */
const MAX_MESSAGE_BYTES = 64 * 1024;
const WIRE_VARINT = 0;
const WIRE_LENGTH_DELIMITED = 2;
const FIELD = { sourceId: 2, destinationId: 3, namespace: 4, payload: 6 } as const;
/** protocol_version (field 1) = CASTV2_1_0 and payload_type (field 5) = STRING are both enum value 0. */
const PROTOCOL_VERSION = Buffer.from([1 << 3, 0]);
const PAYLOAD_TYPE_STRING = Buffer.from([5 << 3, 0]);

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  bytes.push(rest);
  return Buffer.from(bytes);
}

function encodeString(field: number, value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([encodeVarint((field << 3) | WIRE_LENGTH_DELIMITED), encodeVarint(bytes.length), bytes]);
}

export function encodeFrame(message: CastMessage): Buffer {
  const body = Buffer.concat([
    PROTOCOL_VERSION,
    encodeString(FIELD.sourceId, message.sourceId),
    encodeString(FIELD.destinationId, message.destinationId),
    encodeString(FIELD.namespace, message.namespace),
    PAYLOAD_TYPE_STRING,
    encodeString(FIELD.payload, message.payload),
  ]);
  const length = Buffer.alloc(LENGTH_PREFIX_BYTES);
  length.writeUInt32BE(body.length);
  return Buffer.concat([length, body]);
}

function readVarint(body: Buffer, start: number): { value: number; next: number } {
  let value = 0;
  let factor = 1;
  let next = start;
  for (;;) {
    const byte = body[next];
    if (byte === undefined) throw new Error('Cast message ends inside a varint');
    next += 1;
    value += (byte & 0x7f) * factor;
    if ((byte & 0x80) === 0) return { value, next };
    factor *= 128;
  }
}

function decodeBody(body: Buffer): CastMessage {
  const strings = new Map<number, string>();
  let offset = 0;
  while (offset < body.length) {
    const tag = readVarint(body, offset);
    const wireType = tag.value & 7;
    const content = readVarint(body, tag.next);
    if (wireType === WIRE_VARINT) {
      offset = content.next;
    } else if (wireType === WIRE_LENGTH_DELIMITED) {
      offset = content.next + content.value;
      if (offset > body.length) throw new Error('Cast message ends inside a field');
      strings.set(tag.value >>> 3, body.toString('utf8', content.next, offset));
    } else {
      throw new Error(`Unexpected wire type ${wireType} in Cast message`);
    }
  }
  return {
    sourceId: strings.get(FIELD.sourceId) ?? '',
    destinationId: strings.get(FIELD.destinationId) ?? '',
    namespace: strings.get(FIELD.namespace) ?? '',
    payload: strings.get(FIELD.payload) ?? '',
  };
}

/** Reassembles messages from TLS chunks, which do not follow message boundaries. */
export class FrameReader {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer): CastMessage[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages: CastMessage[] = [];
    while (this.buffer.length >= LENGTH_PREFIX_BYTES) {
      const length = this.buffer.readUInt32BE();
      if (length > MAX_MESSAGE_BYTES) throw new Error(`Cast message of ${length} bytes is too large`);
      const end = LENGTH_PREFIX_BYTES + length;
      if (this.buffer.length < end) break;
      messages.push(decodeBody(this.buffer.subarray(LENGTH_PREFIX_BYTES, end)));
      this.buffer = this.buffer.subarray(end);
    }
    return messages;
  }
}

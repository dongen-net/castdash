import { encodeFrame, FrameReader } from '../lib/castFrame';

const message = { sourceId: 's', destinationId: 'd', namespace: 'n', payload: '{}' };
/** Written out by hand from cast_channel.proto, so the encoder is not checked against itself. */
const bytes = Buffer.from([0, 0, 0, 17, 0x08, 0, 0x12, 1, 0x73, 0x1a, 1, 0x64, 0x22, 1, 0x6e, 0x28, 0, 0x32, 2, 0x7b, 0x7d]);

describe('Cast frames', () => {
  it('encodes a message as length-prefixed protobuf', () => {
    expect(encodeFrame(message)).toEqual(bytes);
  });

  it('reassembles messages from chunks that ignore message boundaries', () => {
    const reader = new FrameReader();
    const stream = Buffer.concat([bytes, bytes]);
    expect(reader.push(stream.subarray(0, 3))).toEqual([]);
    expect(reader.push(stream.subarray(3, 25))).toEqual([message]);
    expect(reader.push(stream.subarray(25))).toEqual([message]);
  });

  it('handles payloads longer than one length byte and non-ASCII text', () => {
    const long = { ...message, payload: JSON.stringify({ text: 'é€'.repeat(400) }) };
    expect(new FrameReader().push(encodeFrame(long))).toEqual([long]);
  });

  it('rejects a frame that claims to be larger than the protocol allows', () => {
    expect(() => new FrameReader().push(Buffer.from([0xff, 0xff, 0xff, 0xff]))).toThrow('too large');
  });

  it('rejects a frame that ends inside a field', () => {
    expect(() => new FrameReader().push(Buffer.from([0, 0, 0, 3, 0x12, 9, 0x73]))).toThrow('inside a field');
  });
});

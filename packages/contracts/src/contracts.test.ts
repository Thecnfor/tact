import { describe, expect, it } from 'vitest';
import {
  RPC_EVENT_NAMES,
  RPC_METHOD_NAMES,
  RPC_METHOD_SCHEMAS,
  decodeFrameLine,
  encodeFrameLine,
  uint8ArrayRpcSerializer,
} from './index.js';

describe('invoke surface', () => {
  it('exposes exactly the frozen 31 methods', () => {
    expect(RPC_METHOD_NAMES).toHaveLength(31);
    expect(new Set(RPC_METHOD_NAMES).size).toBe(31);
    expect(RPC_METHOD_NAMES).toContain('setup_state');
    expect(RPC_METHOD_NAMES).toContain('rule_group_move');
    expect(RPC_METHOD_NAMES).toContain('job_current');
    expect(RPC_METHOD_NAMES).toContain('runtime_info');
    expect(Object.keys(RPC_METHOD_SCHEMAS).sort()).toEqual([...RPC_METHOD_NAMES].sort());
  });

  it('exposes exactly the three desktop events', () => {
    expect([...RPC_EVENT_NAMES].sort()).toEqual(['job:ended', 'job:event', 'sidecar:state']);
  });

  it('applies schema defaults for optional account fields', () => {
    const parsed = RPC_METHOD_SCHEMAS.account_create.parse({
      label: 'demo',
      targetOrigin: 'https://www.douyin.com',
    });
    expect(parsed.proxy).toBeNull();
  });

  it('rejects malformed rule_group_move positions', () => {
    const result = RPC_METHOD_SCHEMAS.rule_group_move.safeParse({
      accountId: 'a',
      groupId: 'g',
      parentId: null,
      position: 1.5,
    });
    expect(result.success).toBe(false);
  });
});

describe('rpc binary serializer', () => {
  it('round-trips large Uint8Array payloads without key corruption', () => {
    const bytes = Uint8Array.from({ length: 100_000 }, (_, index) => index % 256);
    const serialized = uint8ArrayRpcSerializer.serialize(bytes);
    expect(typeof serialized).toBe('string');
    expect(uint8ArrayRpcSerializer.deserialize(serialized)).toEqual(bytes);
    expect(
      uint8ArrayRpcSerializer.deserialize(uint8ArrayRpcSerializer.serialize(new Uint8Array())),
    ).toEqual(new Uint8Array());
  });

  it('rejects non-string wire values', () => {
    expect(() => uint8ArrayRpcSerializer.deserialize(123)).toThrow(TypeError);
  });
});

describe('ndjson frame codec', () => {
  it('round-trips request, response and notification frames', () => {
    const request = { v: 1, kind: 'request' as const, id: 'r-1', method: 'hello', params: { protocol: 1 } };
    expect(decodeFrameLine(encodeFrameLine(request))).toEqual(request);
    const response = { v: 1, kind: 'response' as const, id: 'r-1', ok: true, result: { version: '0.2.0' } };
    expect(decodeFrameLine(encodeFrameLine(response))).toEqual(response);
    const notification = { v: 1, kind: 'notification' as const, method: 'ready', params: { protocol: 1 } };
    expect(decodeFrameLine(encodeFrameLine(notification))).toEqual(notification);
  });

  it('rejects malformed JSON with E_PROTOCOL', () => {
    expect(() => decodeFrameLine('{nope')).toThrowError(/malformed frame/);
  });

  it('rejects unknown frame kinds with E_PROTOCOL', () => {
    expect(() => decodeFrameLine(JSON.stringify({ v: 1, kind: 'weird' }))).toThrowError(/malformed frame/);
  });
});

import { describe, expect, it } from 'vitest';
import { checkNumericRef, openUiA2uiLibrary, parseRef, resolveNumericField } from './index.js';

describe('OpenUI-backed A2UI catalog & ref-guard', () => {
  it('parses valid ref("ev_xxx") references', () => {
    expect(parseRef('ref("ev_123")')).toBe('ev_123');
    expect(parseRef("ref('ev_abc')")).toBe('ev_abc');
    expect(parseRef('42.5')).toBeNull();
  });

  it('enforces ref() on numeric fields and detects streaming_pending', () => {
    expect(checkNumericRef('ref("ev_1")')).toEqual({ status: 'ok', evidenceId: 'ev_1' });
    expect(checkNumericRef('ref("ev_1', true)).toEqual({ status: 'streaming_pending' });
    expect(checkNumericRef(42).status).toBe('literal_violation');
    expect(checkNumericRef('42%').status).toBe('literal_violation');
  });

  it('resolves evidence values or downgrades to unverified', () => {
    const resolver = (id: string) => (id === 'ev_1' ? { value: 66.5, unit: '%' } : null);
    expect(resolveNumericField('ref("ev_1")', resolver)).toEqual({
      text: '66.5 %',
      unverified: false,
      pending: false,
      evidenceId: 'ev_1',
    });
    expect(resolveNumericField('ref("ev_missing")', resolver).unverified).toBe(true);
    expect(resolveNumericField(99, resolver).unverified).toBe(true);
  });

  it('registers all 23 components with Answer as root', () => {
    expect(openUiA2uiLibrary.root).toBe('Answer');
    expect(Object.keys(openUiA2uiLibrary.components)).toHaveLength(23);
  });
});

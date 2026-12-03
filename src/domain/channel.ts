import { CHANNEL_RULES, SINGLE_BRANCH_PATTERN, UNKNOWN_CHANNEL_NEEDS_SHOPIFY } from '../config/channels';
import { cleanSpaces, displayCase } from '../lib/text';
import type { ChannelInfo } from './types';

function key(s: string): string {
  return cleanSpaces(s).toUpperCase().replace(/\s*\+\s*/g, ' + ').replace(/\s*&\s*/g, ' & ');
}

export function resolveChannel(rawValue: unknown): ChannelInfo {
  const raw = cleanSpaces(rawValue);
  const k = key(raw);
  for (const rule of CHANNEL_RULES) {
    const hit = rule.match.some((m) => (typeof m === 'string' ? key(m) === k : m.test(k)));
    if (hit) {
      return { raw, code: rule.code, label: rule.label, group: rule.group, needsShopify: rule.needsShopify, known: true };
    }
  }
  const single = k.match(SINGLE_BRANCH_PATTERN);
  if (single) {
    const name = single[1].trim();
    return {
      raw,
      code: `BRANCH_${name.replace(/[^A-Z0-9]+/g, '_')}`,
      label: `${displayCase(name)} only`,
      group: 'in_store',
      needsShopify: false,
      known: true,
    };
  }
  return {
    raw,
    code: k ? `OTHER_${k.replace(/[^A-Z0-9]+/g, '_')}` : 'UNSPECIFIED',
    label: raw || 'Unspecified',
    group: 'all_branches',
    needsShopify: UNKNOWN_CHANNEL_NEEDS_SHOPIFY,
    known: false,
  };
}

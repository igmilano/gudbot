import type { Check, CheckResult } from '../shared/types';
import { DohTimeout, queryDoh } from './doh';
import { stripWww } from './guard';

const TYPE_CODES = { TXT: 16, CAA: 257 } as const;
const NOERROR = 0;
const NXDOMAIN = 3;
const MAX_NAMES = 4;
const SPF_PREFIX = /^v=spf1(\s|$)/i;
const DMARC_PREFIX = /^v=DMARC1(;|\s|$)/;

type RecordType = keyof typeof TYPE_CODES;

async function queryRecords(name: string, type: RecordType, fetchFn: typeof fetch): Promise<string[]> {
  const body = await queryDoh(name, type, fetchFn);
  if (body.Status !== NOERROR && body.Status !== NXDOMAIN) throw new Error(`DoH status ${body.Status}`);
  return (body.Answer ?? []).filter(r => r.type === TYPE_CODES[type]).map(r => r.data);
}

// DoH JSON returns TXT data as one or more quoted character-strings that form a single value.
function unquoteTxt(data: string): string {
  const chunks = [...data.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(m => m[1].replace(/\\(.)/g, '$1'));
  return chunks.length ? chunks.join('') : data;
}

async function hasTxt(name: string, prefix: RegExp, fetchFn: typeof fetch): Promise<boolean> {
  const records = await queryRecords(name, 'TXT', fetchFn);
  return records.some(r => prefix.test(unquoteTxt(r)));
}

function selfAndParents(host: string): string[] {
  const labels = host.split('.');
  const names: string[] = [];
  for (let i = 0; labels.length - i >= 2 && names.length < MAX_NAMES; i++) names.push(labels.slice(i).join('.'));
  return names;
}

async function firstMatching(names: string[], test: (name: string) => Promise<boolean>): Promise<string | undefined> {
  for (const name of names) {
    if (await test(name)) return name;
  }
  return undefined;
}

export async function runDnsCheck(check: Check, host: string, fetchFn: typeof fetch): Promise<CheckResult> {
  const { id, probe } = check;
  if (probe.kind !== 'dns') return { id, status: 'unknown', reason: 'ambiguous' };
  try {
    switch (probe.record) {
      case 'SPF': {
        return { id, status: (await hasTxt(stripWww(host), SPF_PREFIX, fetchFn)) ? 'pass' : 'fail' };
      }
      case 'DMARC': {
        const names = selfAndParents(host).map(n => `_dmarc.${n}`);
        const found = await firstMatching(names, name => hasTxt(name, DMARC_PREFIX, fetchFn));
        return found ? { id, status: 'pass', subject: found } : { id, status: 'fail' };
      }
      case 'CAA': {
        // Certificate authorities climb the tree when a name has no CAA set (RFC 8659), so a parent's record covers the host.
        const found = await firstMatching(selfAndParents(host), async name => (await queryRecords(name, 'CAA', fetchFn)).length > 0);
        return { id, status: found ? 'pass' : 'fail' };
      }
    }
  } catch (error) {
    return { id, status: 'unknown', reason: error instanceof DohTimeout ? 'timeout' : 'ambiguous' };
  }
}

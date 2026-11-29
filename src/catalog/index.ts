import { BATCH_SIZE } from '../shared/config';
import type { Check, StackId } from '../shared/types';
import { aiChecks } from './ai';
import { apisChecks } from './apis';
import { backendChecks } from './backend';
import { configChecks } from './config';
import { dnsChecks } from './dns';
import { exposureChecks } from './exposure';
import { laravelChecks } from './laravel';
import { pythonChecks } from './python';
import { secretsChecks } from './secrets';
import { spaChecks } from './spa';
import { wordpressChecks } from './wordpress';

export const CATALOG: Check[] = [
  ...exposureChecks,
  ...configChecks,
  ...dnsChecks,
  ...laravelChecks,
  ...wordpressChecks,
  ...spaChecks,
  ...pythonChecks,
  ...apisChecks,
  ...aiChecks,
  ...secretsChecks,
  ...backendChecks,
];

const byId = new Map(CATALOG.map(c => [c.id, c]));

export function getCheck(id: string): Check | undefined {
  return byId.get(id);
}

function appliesTo(check: Check, stacks: StackId[], host: string): boolean {
  return check.stacks[0] === '*' || (check.stacks as StackId[]).some(s => stacks.includes(s));
}

export function planBatches(stacks: StackId[], host: string): string[][] {
  const ids = CATALOG
    .filter(c => (c.probe.kind === 'http' || c.probe.kind === 'dns') && appliesTo(c, stacks, host))
    .map(c => c.id);
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += BATCH_SIZE) batches.push(ids.slice(i, i + BATCH_SIZE));
  return batches;
}

export function headerChecks(stacks: StackId[], host: string): Check[] {
  return CATALOG.filter(c => c.probe.kind === 'header' && appliesTo(c, stacks, host));
}

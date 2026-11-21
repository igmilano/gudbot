import { PROBE_TIMEOUT_MS } from '../shared/config';

const DOH_ENDPOINT = 'https://cloudflare-dns.com/dns-query';

export interface DohReply { Status?: number; Answer?: { type: number; data: string }[] }

export class DohTimeout extends Error {}

export async function queryDoh(name: string, type: string, fetchFn: typeof fetch): Promise<DohReply> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new DohTimeout());
    }, PROBE_TIMEOUT_MS);
  });

  const run = async (): Promise<DohReply> => {
    const res = await fetchFn(`${DOH_ENDPOINT}?name=${encodeURIComponent(name)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`DoH ${res.status}`);
    return (await res.json()) as DohReply;
  };

  try {
    return await Promise.race([run(), timeout]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

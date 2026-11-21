type RecordType = 'A' | 'AAAA' | 'TXT' | 'CAA';
type Records = Partial<Record<RecordType, string[]>>;

const TYPE_CODES: Record<RecordType, number> = { A: 1, AAAA: 28, TXT: 16, CAA: 257 };

export function dohFake(records: Records, byName?: Record<string, Records>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== 'cloudflare-dns.com' || url.pathname !== '/dns-query') return new Response('not found', { status: 404 });
    const name = url.searchParams.get('name') ?? '';
    const type = url.searchParams.get('type') as RecordType;
    const data = (byName?.[name] ?? records)[type] ?? [];
    const body = data.length
      ? { Status: 0, Answer: data.map(d => ({ name, type: TYPE_CODES[type], data: d })) }
      : { Status: 0 };
    return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/dns-json' } });
  }) as typeof fetch;
}

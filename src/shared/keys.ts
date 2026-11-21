export const BACKEND_NAME = /^[A-Za-z0-9_]{1,63}$/;

export function jwtRole(jwt: string): unknown {
  try {
    const payload = atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'));
    if (!payload.includes('"role"')) return undefined;
    const claims: unknown = JSON.parse(payload);
    return typeof claims === 'object' && claims !== null ? (claims as Record<string, unknown>).role : undefined;
  } catch {
    return undefined;
  }
}

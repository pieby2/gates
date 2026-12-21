import api, { route } from '@forge/api';
import { createHash } from 'node:crypto';
import type { LinkedArtifact } from '../types';

export function contentRevision(summary: string, description: unknown) {
  return createHash('sha256')
    .update(JSON.stringify([summary, description ?? null]))
    .digest('hex');
}

export function pageId(url: string) {
  try {
    const parsed = new URL(url);
    const id = parsed.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1] ?? parsed.searchParams.get('pageId');
    return id && /^\d+$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export async function pageRevision(id: string): Promise<string | undefined> {
  try {
    const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}`);
    if (!res.ok) return undefined;
    const data = await res.json();
    return data.status === 'current' && Number.isInteger(data.version?.number)
      ? 'v' + data.version.number
      : undefined;
  } catch {
    return undefined;
  }
}

export function revisions(links: LinkedArtifact[]): Record<string, string> {
  return Object.fromEntries(links.filter((l) => l.revision).map((l) => [l.sourceKey ?? l.id, l.revision!]));
}

export function difference(previous: Record<string, string> | undefined, current: Record<string, string>) {
  if (!previous) return 'No saved requirement revision';
  return [...new Set([...Object.keys(previous), ...Object.keys(current)])]
    .filter((k) => previous[k] !== current[k])
    .map(
      (k) => k + ' ' + (previous[k]?.slice(0, 9) ?? 'added') + ' → ' + (current[k]?.slice(0, 9) ?? 'removed'),
    )
    .join(', ');
}

import { storageWording } from './wording';
export function verifiedBody(data: any, id: string, n: number) {
  const body = data?.body?.storage;
  if (
    String(data?.id) !== id ||
    data?.version?.number !== n ||
    !['historical', 'current'].includes(data.status) ||
    body?.representation !== 'storage' ||
    typeof body.value !== 'string' ||
    !body.value.trim()
  )
    return;
  return storageWording(body.value);
}
export async function historicalPage(
  id: string,
  version: string,
  request = (path: ReturnType<typeof route>) => api.asUser().requestConfluence(path),
) {
  if (!/^v[1-9]\d*$/.test(version) || !/^\d+$/.test(id)) return;
  const n = Number(version.slice(1));
  try {
    const res = await request(route`/wiki/api/v2/pages/${id}?version=${n}&body-format=storage`);
    if (res.ok) {
      const body = verifiedBody(await res.json(), id, n);
      if (body) return body;
    } else if (res.status !== 400 && res.status !== 404) {
      // Never bypass permission denials, rate limits, or server errors via the legacy route.
      return;
    }
    const legacy = await request(
      route`/wiki/rest/api/content/${id}?status=historical&version=${n}&expand=body.storage,version`,
    );
    if (legacy.ok) return verifiedBody(await legacy.json(), id, n);
  } catch {
    return;
  }
}

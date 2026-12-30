// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
const BASE = '/api';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || `API ${res.status}: ${res.statusText}`);
  }
  return res.json();
}

export const api = {
  overview: () => fetchJson<import('./types').OverviewResponse>(`${BASE}/overview`),
  matches: () => fetchJson<import('./types').MatchSummary[]>(`${BASE}/matches`),
  matchesWithStats: (steamId?: string) => {
    const query = steamId ? `?steamId=${encodeURIComponent(steamId)}` : '';
    return fetchJson<import('./types').MatchWithStats[]>(`${BASE}/matches-with-stats${query}`);
  },
  matchDetail: (id: number) => fetchJson<import('./types').MatchDetailResponse>(`${BASE}/matches/${id}`),
  playerDetail: (steamId: string) => fetchJson<import('./types').PlayerDetailResponse>(`${BASE}/players/${steamId}`),
  deathmatchOverview: (steamId: string) => fetchJson<import('./types').DeathmatchOverviewResponse>(`${BASE}/players/${steamId}/deathmatch`),
  deleteMatches: (matchIds: number[]) => fetchJson<{ deleted: number }>(`${BASE}/matches`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ matchIds }),
  }),
};

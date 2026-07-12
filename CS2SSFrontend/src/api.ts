const BASE = '/api';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`API ${res.status}: ${res.statusText}`);
  return res.json();
}

export const api = {
  overview: () => fetchJson<import('./types').OverviewResponse>(`${BASE}/overview`),
  matches: () => fetchJson<import('./types').MatchSummary[]>(`${BASE}/matches`),
  matchDetail: (id: number) => fetchJson<import('./types').MatchDetailResponse>(`${BASE}/matches/${id}`),
  playerDetail: (steamId: string) => fetchJson<import('./types').PlayerDetailResponse>(`${BASE}/players/${steamId}`),
};

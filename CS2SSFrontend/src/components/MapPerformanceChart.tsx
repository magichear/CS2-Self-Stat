import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { api } from '../api';
import { calcRating } from '../rating';
import { mapLabel } from '../maps';
import type { MatchSummary } from '../types';

interface Props { matches: MatchSummary[]; steamId: string; }

export default function MapPerformanceChart({ matches, steamId }: Props) {
  const [data, setData] = useState<{ map: string; rating: number }[]>([]);

  useEffect(() => {
    if (matches.length === 0) return;
    const mapGroups = new Map<string, MatchSummary[]>();
    for (const m of matches) {
      const arr = mapGroups.get(m.map) || [];
      arr.push(m);
      mapGroups.set(m.map, arr);
    }
    const recent = [...mapGroups.entries()].slice(0, 5);
    Promise.all(recent.map(([map, ms]) =>
      Promise.all(ms.map(m => api.matchDetail(m.matchId))).then(details => {
        let totalRating = 0, count = 0;
        for (const d of details) {
          const mp = d.matchPlayers.find(p => p.steamId === steamId);
          if (!mp) continue;
          totalRating += calcRating(mp.totalKills, mp.totalDeaths, mp.totalAssists, mp.totalDamage, mp.totalHeadshotKills, d.match.roundsPlayed, mp);
          count++;
        }
        return { map: mapLabel(map), rating: count > 0 ? Math.round(totalRating / count * 100) / 100 : 0 };
      })
    )).then(results => setData(results));
  }, [matches, steamId]);

  if (data.length === 0) return null;

  return (
    <div className="card">
      <div className="stat-label" style={{ marginBottom: 12 }}>地图表现</div>
      <ResponsiveContainer width="100%" height={200}>
        <BarChart data={data} layout="vertical">
          <CartesianGrid strokeDasharray="3 3" stroke="#e1d4ee" />
          <XAxis type="number" domain={[0, 'auto']} tick={{ fill: '#8b7fa8', fontSize: 11 }} label={{ value: 'Rating', position: 'bottom', fill: '#8b7fa8', fontSize: 11 }} />
          <YAxis type="category" dataKey="map" tick={{ fill: '#2c2540', fontSize: 12 }} width={80} />
          <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e1d4ee', borderRadius: 6 }} />
          <Bar dataKey="rating" radius={[0, 4, 4, 0]}>
            {data.map((_, i) => (
              <Cell key={i} fill={['#5d9cec', '#3498db', '#2ecc71', '#f39c12', '#9b59b6'][i % 5]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

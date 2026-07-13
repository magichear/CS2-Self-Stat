import { useEffect, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { api } from '../api';
import { calcRating } from '../rating';
import type { MatchSummary } from '../types';

interface Props {
  matches: MatchSummary[];
  steamId: string;
}

export default function RatingTrendChart({ matches, steamId }: Props) {
  const [data, setData] = useState<{ matchId: number; label: string; rating: number }[]>([]);

  useEffect(() => {
    if (matches.length === 0) return;
    const recent = [...matches].reverse(); // chronological
    Promise.all(recent.slice(-20).map(m => api.matchDetail(m.matchId))).then(details => {
      setData(details.map((d, i) => {
        const mp = d.matchPlayers.find(p => p.steamId === steamId);
        if (!mp) return { matchId: d.match.matchId, label: `#${i + 1}`, rating: 0 };
        const rating = calcRating(mp.totalKills, mp.totalDeaths, mp.totalAssists, mp.totalDamage, mp.totalHeadshotKills, d.match.roundsPlayed, mp);
        return { matchId: d.match.matchId, label: `#${i + 1}`, rating };
      }));
    });
  }, [matches, steamId]);

  if (data.length === 0) return null;

  return (
    <div className="card">
      <div className="stat-label" style={{ marginBottom: 12 }}>Rating 趋势</div>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e1d4ee" />
          <XAxis dataKey="label" tick={{ fill: '#8b7fa8', fontSize: 11 }} />
          <YAxis domain={[0, 'auto']} tick={{ fill: '#8b7fa8', fontSize: 11 }} />
          <Tooltip
            contentStyle={{ background: '#fff', border: '1px solid #e1d4ee', borderRadius: 6, fontSize: 13 }}
            labelStyle={{ color: '#2c2540' }}
          />
          <Line type="monotone" dataKey="rating" stroke="#8e5cb8" strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

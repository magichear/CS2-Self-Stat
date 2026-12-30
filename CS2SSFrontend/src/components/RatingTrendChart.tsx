// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { toPlayerMatchStats } from '../matchStats';
import type { MatchWithStats } from '../types';

interface Props {
  matches: MatchWithStats[];
  steamId: string;
}

export default function RatingTrendChart({ matches }: Props) {
  const data = [...matches]
    .filter(match => Boolean(match.playerTeam || match.playerInitialTeam))
    .reverse()
    .filter(match => match.roundsPlayed > 0)
    .slice(-20)
    .map((match, index) => ({
      matchId: match.matchId,
      label: `#${index + 1}`,
      rating: toPlayerMatchStats(match).rating,
    }));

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

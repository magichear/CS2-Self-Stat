// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { mapLabel } from '../maps';
import { calcRating } from '../rating';
import type { MatchWithStats } from '../types';

interface Props {
  matches: MatchWithStats[];
  steamId: string;
}

export default function MapPerformanceChart({ matches }: Props) {
  const groups = new Map<string, {
    kills: number;
    deaths: number;
    assists: number;
    damage: number;
    headshots: number;
    rounds: number;
    kastRounds: number;
    tradeKills: number;
    multikill2: number;
    multikill3: number;
    multikill4: number;
    multikill5: number;
    clutchAttempts: number;
    clutchesWon: number;
  }>();
  for (const match of matches) {
    if (match.roundsPlayed <= 0 || (!match.playerTeam && !match.playerInitialTeam)) continue;
    const group = groups.get(match.map) ?? {
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      headshots: 0,
      rounds: 0,
      kastRounds: 0,
      tradeKills: 0,
      multikill2: 0,
      multikill3: 0,
      multikill4: 0,
      multikill5: 0,
      clutchAttempts: 0,
      clutchesWon: 0,
    };
    group.kills += match.playerKills;
    group.deaths += match.playerDeaths;
    group.assists += match.playerAssists;
    group.damage += match.playerDamage;
    group.headshots += match.playerHeadshots;
    group.rounds += match.roundsPlayed;
    group.kastRounds += match.playerKastRounds;
    group.tradeKills += match.playerTradeKills;
    group.multikill2 += match.playerMk2;
    group.multikill3 += match.playerMk3;
    group.multikill4 += match.playerMk4;
    group.multikill5 += match.playerMk5;
    group.clutchAttempts += match.playerClutchAttempts;
    group.clutchesWon += match.playerClutchesWon;
    groups.set(match.map, group);
  }
  const data = [...groups.entries()]
    .map(([map, group]) => ({
      map: mapLabel(map),
      rating: calcRating(
        group.kills,
        group.deaths,
        group.assists,
        group.damage,
        group.headshots,
        group.rounds,
        group,
      ),
    }))
    .sort((a, b) => b.rating - a.rating);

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

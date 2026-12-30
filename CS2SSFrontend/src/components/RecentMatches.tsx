// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useNavigate } from 'react-router-dom';
import { mapLabel } from '../maps';
import { matchResult, orientedScore, toPlayerMatchStats } from '../matchStats';
import { resultColor } from '../result';
import type { MatchWithStats } from '../types';

interface Props {
  matches: MatchWithStats[];
  steamId: string;
}

export default function RecentMatches({ matches }: Props) {
  const navigate = useNavigate();
  const recent = matches
    .filter(match => Boolean(match.playerTeam || match.playerInitialTeam))
    .slice(0, 10);

  if (recent.length === 0) return null;

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return (
    <div className="card">
      <div className="stat-label" style={{ marginBottom: 12 }}>最近比赛</div>
      <table>
        <thead>
          <tr>
            <th>结果</th>
            <th>地图</th>
            <th>日期</th>
            <th>比分</th>
            <th>K/D/A</th>
            <th>ADR</th>
            <th>Rating</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {recent.map(match => {
            const s = toPlayerMatchStats(match);
            const wl = matchResult(match);
            const [playerWins, opponentWins] = orientedScore(match);
            const rcls = s.rating >= 1.1 ? 'high' : s.rating >= 0.9 ? 'mid' : 'low';
            return (
              <tr key={match.matchId}>
                <td style={{ fontWeight: 900, color: resultColor(wl) }}>{wl ?? '—'}</td>
                <td>{mapLabel(match.map)}</td>
                <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(match.startedAt)}</td>
                <td>
                  <span style={{ color: 'var(--win)', fontWeight: 600 }}>{playerWins}</span>
                  <span style={{ color: 'var(--text-secondary)' }}> : </span>
                  <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{opponentWins}</span>
                </td>
                <td>{s.kills}/{s.deaths}/{s.assists}</td>
                <td>{s.adr.toFixed(1)}</td>
                <td><span className={`rating ${rcls}`}>{s.rating.toFixed(2)}</span></td>
                <td><button className="btn" onClick={() => navigate(`/matches/${match.matchId}`)}>详情</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

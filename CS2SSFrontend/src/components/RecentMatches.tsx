import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { calcRating, calcAdr, calcKd, calcKda, calcHsPct } from '../rating';
import { mapLabel } from '../maps';
import type { MatchSummary } from '../types';
import type { PlayerMatchStats } from '../types';

interface Props { matches: MatchSummary[]; steamId: string; }

export default function RecentMatches({ matches, steamId }: Props) {
  const navigate = useNavigate();
  const [stats, setStats] = useState<PlayerMatchStats[]>([]);

  useEffect(() => {
    if (matches.length === 0) return;
    Promise.all(matches.slice(0, 10).map(m => api.matchDetail(m.matchId))).then(details => {
      setStats(details.map(d => {
        const mp = d.matchPlayers.find(p => p.steamId === steamId);
        if (!mp) return null!;

        let playerWins = 0;
        let firstTeam: 'CT' | 'T' | undefined;
        for (const r of d.rounds) {
          const rp = d.roundPlayers.find(p => p.roundNumber === r.roundNumber && p.steamId === steamId);
          firstTeam ??= rp?.team;
          if (rp && rp.team === r.winnerTeam) playerWins++;
        }
        const hasFixedTeamScore = d.match.teamAScore + d.match.teamBScore === d.match.roundsPlayed;
        if (hasFixedTeamScore) playerWins = firstTeam === 'CT' ? d.match.teamAScore : d.match.teamBScore;
        const opponentWins = hasFixedTeamScore
          ? (firstTeam === 'CT' ? d.match.teamBScore : d.match.teamAScore)
          : d.match.roundsPlayed - playerWins;
        const won = playerWins > opponentWins;

        return {
          matchId: d.match.matchId,
          map: d.match.map,
          startedAt: d.match.startedAt,
          roundsPlayed: d.match.roundsPlayed,
          ctScore: d.match.ctScore, tScore: d.match.tScore,
          team: '',
          kills: mp.totalKills, deaths: mp.totalDeaths, assists: mp.totalAssists,
          damage: mp.totalDamage, headshotKills: mp.totalHeadshotKills,
          rating: calcRating(mp.totalKills, mp.totalDeaths, mp.totalAssists, mp.totalDamage, mp.totalHeadshotKills, d.match.roundsPlayed, mp),
          adr: calcAdr(mp.totalDamage, d.match.roundsPlayed),
          kd: calcKd(mp.totalKills, mp.totalDeaths),
          kda: calcKda(mp.totalKills, mp.totalDeaths, mp.totalAssists),
          kpr: Math.round(mp.totalKills / Math.max(1, d.match.roundsPlayed) * 100) / 100,
          dpr: Math.round(mp.totalDeaths / Math.max(1, d.match.roundsPlayed) * 100) / 100,
          apr: Math.round(mp.totalAssists / Math.max(1, d.match.roundsPlayed) * 100) / 100,
          hsPct: calcHsPct(mp.totalHeadshotKills, mp.totalKills),
          playerWins, opponentWins, won,
        };
      }).filter(Boolean) as PlayerMatchStats[]);
    });
  }, [matches, steamId]);

  if (stats.length === 0) return null;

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
          {stats.map(s => {
            const rcls = s.rating >= 1.1 ? 'high' : s.rating >= 0.9 ? 'mid' : 'low';
            return (
              <tr key={s.matchId}>
                <td>{mapLabel(s.map)}</td>
                <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(s.startedAt)}</td>
                <td>
                  <span style={{ color: 'var(--win)', fontWeight: 600 }}>{s.playerWins}</span>
                  <span style={{ color: 'var(--text-secondary)' }}> : </span>
                  <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{s.opponentWins}</span>
                  <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 600, color: s.won ? 'var(--win)' : 'var(--lose)' }}>{s.won ? 'W' : 'L'}</span>
                </td>
                <td>{s.kills}/{s.deaths}/{s.assists}</td>
                <td>{s.adr.toFixed(1)}</td>
                <td><span className={`rating ${rcls}`}>{s.rating.toFixed(2)}</span></td>
                <td><button className="btn" onClick={() => navigate(`/matches/${s.matchId}`)}>详情</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

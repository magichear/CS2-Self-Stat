import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { calcRating, calcAdr, calcKd, calcKda, calcHsPct } from '../rating';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import type { MatchSummary, PlayerMatchStats } from '../types';
import styles from './MatchList.module.css';

export default function MatchList() {
  const { steamId } = useConfig();
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [playerStats, setPlayerStats] = useState<PlayerMatchStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    api.matches().then(ms => { setMatches(ms); setLoading(false); });
  }, []);

  useEffect(() => {
    if (matches.length === 0) return;
    Promise.all(matches.map(m => api.matchDetail(m.matchId))).then(details => {
      const stats: PlayerMatchStats[] = [];
      for (const d of details) {
        const mp = d.matchPlayers.find(p => p.steamId === steamId);
        if (!mp) continue;

        if (d.match.modeFamily === 'deathmatch') {
          const minutes = Math.max(1 / 60, d.match.durationSeconds / 60);
          stats.push({
            matchId: d.match.matchId, map: d.match.map, startedAt: d.match.startedAt,
            roundsPlayed: 0, ctScore: 0, tScore: 0, team: mp.team,
            kills: mp.totalKills, deaths: mp.totalDeaths, assists: mp.totalAssists,
            damage: mp.totalDamage, headshotKills: mp.totalHeadshotKills,
            rating: 0, adr: mp.totalDamage / minutes, kd: calcKd(mp.totalKills, mp.totalDeaths),
            kda: calcKda(mp.totalKills, mp.totalDeaths, mp.totalAssists),
            kpr: mp.totalKills / minutes, dpr: mp.totalDeaths / minutes, apr: mp.totalAssists / minutes,
            hsPct: calcHsPct(mp.totalHeadshotKills, mp.totalKills), playerWins: 0, opponentWins: 0,
            won: false, modeFamily: 'deathmatch', score: mp.score, durationSeconds: d.match.durationSeconds,
          });
          continue;
        }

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

        stats.push({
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
          playerWins, opponentWins,
          won: playerWins > opponentWins,
          modeFamily: 'competitive',
        });
      }
      setPlayerStats(stats);
    });
  }, [matches, steamId]);

  if (loading) return <div className={styles.page}>加载中...</div>;

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const filtered = filter ? matches.filter(m => m.map.includes(filter)) : matches;

  return (
    <div className={styles.page}>
      <h1>比赛列表</h1>
      <div className={styles.filters}>
        <input className={styles.input} placeholder="搜索地图..." value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <table>
        <thead>
          <tr>
            <th>地图</th>
            <th>日期</th>
            <th>比分</th>
            <th>回合</th>
            <th>K/D/A</th>
            <th>ADR</th>
            <th>Rating</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(m => {
            const s = playerStats.find(s => s.matchId === m.matchId);
            if (!s) return null;
            const deathmatch = s.modeFamily === 'deathmatch';
            const rcls = s.rating >= 1.1 ? 'high' : s.rating >= 0.9 ? 'mid' : 'low';
            return (
              <tr key={m.matchId}>
                <td>{mapLabel(m.map)} {deathmatch && <small style={{ color: '#df6b35', fontWeight: 800 }}>DM</small>}</td>
                <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(m.startedAt)}</td>
                <td>
                  {deathmatch ? <b>{s.score} pts</b> : <><span style={{ color: 'var(--win)', fontWeight: 600 }}>{s.playerWins}</span>
                  <span style={{ color: 'var(--text-secondary)' }}> : </span>
                  <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{s.opponentWins}</span>
                  <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 600, color: s.won ? 'var(--win)' : 'var(--lose)' }}>{s.won ? 'W' : 'L'}</span></>}
                </td>
                <td>{deathmatch ? `${Math.round((s.durationSeconds ?? 0) / 60)}m` : m.roundsPlayed}</td>
                <td>{s.kills}/{s.deaths}/{s.assists}</td>
                <td>{deathmatch ? `${Math.round(s.adr)} DPM` : s.adr.toFixed(1)}</td>
                <td>{deathmatch ? `${s.kpr.toFixed(2)} KPM` : <span className={`rating ${rcls}`}>{s.rating.toFixed(2)}</span>}</td>
                <td><button className="btn" onClick={() => navigate(`/matches/${m.matchId}`)}>详情</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { RadarChart as ReRadar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import { api } from '../api';
import { calcRating, calcAdr, calcKd, calcHsPct, calcWinRate } from '../rating';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import type { PlayerDetailResponse } from '../types';
import styles from './PlayerDetail.module.css';

export default function PlayerDetail() {
  const { steamId } = useParams();
  const { steamId: configSteamId } = useConfig();
  const navigate = useNavigate();
  const [data, setData] = useState<PlayerDetailResponse | null>(null);
  const [perMatchResults, setPerMatchResults] = useState<Map<number, { playerWins: number; opponentWins: number; won: boolean }>>(new Map());

  useEffect(() => {
    if (!steamId) return;
    api.playerDetail(steamId).then(d => {
      setData(d);
      // Fetch all match details to compute per-round win/loss
      Promise.all(d.matches.map(m => api.matchDetail(m.matchId))).then(details => {
        const map = new Map<number, { playerWins: number; opponentWins: number; won: boolean }>();
        for (const detail of details) {
          let pw = 0;
          let firstTeam: 'CT' | 'T' | undefined;
          for (const r of detail.rounds) {
            const rp = detail.roundPlayers.find(p => p.roundNumber === r.roundNumber && p.steamId === (steamId || configSteamId));
            firstTeam ??= rp?.team;
            if (rp && rp.team === r.winnerTeam) pw++;
          }
          const hasFixedTeamScore = detail.match.teamAScore + detail.match.teamBScore === detail.match.roundsPlayed;
          if (hasFixedTeamScore) pw = firstTeam === 'CT' ? detail.match.teamAScore : detail.match.teamBScore;
          const ow = hasFixedTeamScore
            ? (firstTeam === 'CT' ? detail.match.teamBScore : detail.match.teamAScore)
            : detail.match.roundsPlayed - pw;
          map.set(detail.match.matchId, { playerWins: pw, opponentWins: ow, won: pw > ow });
        }
        setPerMatchResults(map);
      });
    });
  }, [steamId, configSteamId]);

  if (!data) return <div className={styles.page}>加载中...</div>;
  const { total, matches: playerMatches, mapStats } = data;
  const isSelf = steamId === configSteamId;

  let wins = 0;
      for (const result of perMatchResults.values()) {
    if (result.won) wins++;
  }
  if (perMatchResults.size === 0 && playerMatches.length > 0) {
    // fallback: old logic
    wins = playerMatches.filter(m => {
      return (m.team === 'CT' && m.ctScore > m.tScore) || (m.team === 'T' && m.tScore > m.ctScore);
    }).length;
  }

  const avgRating = playerMatches.reduce((sum, m) => sum + calcRating(m.totalKills, m.totalDeaths, m.totalAssists, m.totalDamage, m.totalHeadshotKills, m.roundsPlayed, m), 0) / Math.max(1, playerMatches.length);
  const winRate = calcWinRate(wins, playerMatches.length);
  const kd = calcKd(total.kills, total.deaths);

  const radarData = [
    { stat: 'Rating', value: Math.round(avgRating * 100) / 100, fullMark: 2 },
    { stat: 'K/D', value: kd, fullMark: 3 },
    { stat: 'ADR', value: calcAdr(total.damage, total.rounds) / 100, fullMark: 2 },
    { stat: 'KPR', value: Math.round(total.kills / Math.max(1, total.rounds) * 100) / 100, fullMark: 2 },
    { stat: 'HS%', value: calcHsPct(total.headshots, total.kills) / 100, fullMark: 1 },
    { stat: 'Win%', value: winRate / 100, fullMark: 1 },
  ];

  const history = playerMatches.slice().reverse().map((m, i) => {
    const result = perMatchResults.get(m.matchId);
    return {
      ...m,
      index: i + 1,
      rating: calcRating(m.totalKills, m.totalDeaths, m.totalAssists, m.totalDamage, m.totalHeadshotKills, m.roundsPlayed, m),
      playerWins: result?.playerWins ?? 0,
      opponentWins: result?.opponentWins ?? 0,
      won: result?.won ?? false,
    };
  });

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  };

  return (
    <div className={styles.page}>
      <button className="btn" onClick={() => navigate(-1)} style={{ marginBottom: 16 }}>← 返回</button>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className={styles.playerHeader}>
          <div>
            <div className={styles.name}>{data.name} {isSelf ? <span style={{ color: 'var(--accent)', fontSize: 14 }}>(我)</span> : ''}</div>
            <div className={styles.steamId}>SteamID: {data.steamId}</div>
            <div className={styles.summary}>
              {playerMatches.length} 场 · {wins}W {playerMatches.length - wins}L · 胜率 {winRate}%
            </div>
          </div>
          <div className={styles.bigRating}>
            <div className="stat-label">Avg Rating</div>
            <div className={`stat-value rating ${avgRating >= 1.1 ? 'high' : avgRating >= 0.9 ? 'mid' : 'low'}`}>{avgRating.toFixed(2)}</div>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 16, marginBottom: 24 }}>
        <div className="card">
          <div className="stat-label" style={{ marginBottom: 12 }}>综合雷达</div>
          <ResponsiveContainer width="100%" height={240}>
            <ReRadar data={radarData}>
              <PolarGrid stroke="#e1d4ee" />
              <PolarAngleAxis dataKey="stat" tick={{ fill: '#2c2540', fontSize: 11 }} />
              <PolarRadiusAxis angle={90} domain={[0, 1]} tick={false} />
              <Radar name={data.name} dataKey="value" stroke="#8e5cb8" fill="#8e5cb8" fillOpacity={0.2} />
            </ReRadar>
          </ResponsiveContainer>
        </div>

        <div className="card">
          <div className="stat-label" style={{ marginBottom: 12 }}>Rating 趋势</div>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={history.slice(-20)}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e1d4ee" />
              <XAxis dataKey="index" tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <YAxis domain={[0, 'auto']} tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e1d4ee', borderRadius: 6 }}
                formatter={(_value, _name, props) => [`Rating: ${(props.payload as { rating: number }).rating.toFixed(2)}`, (props.payload as { map: string }).map]} />
              <Bar dataKey="rating" radius={[4, 4, 0, 0]}>
                {history.slice(-20).map((_, i) => (
                  <Cell key={i} fill={history[i].rating >= 1.1 ? '#27ae60' : history[i].rating >= 0.9 ? '#e67e22' : '#c0392b'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="stat-label" style={{ marginBottom: 12 }}>地图表现</div>
        <table>
          <thead>
            <tr><th>地图</th><th>场次</th><th>K/D</th><th>ADR</th><th>Rating</th></tr>
          </thead>
          <tbody>
            {mapStats.map(ms => {
              const r = calcRating(ms.kills, ms.deaths, ms.assists, ms.damage, ms.headshots, ms.rounds, ms);
              const rcls = r >= 1.1 ? 'high' : r >= 0.9 ? 'mid' : 'low';
              return (
                <tr key={ms.map}>
                  <td>{mapLabel(ms.map)}</td>
                  <td>{ms.matches}</td>
                  <td>{calcKd(ms.kills, ms.deaths).toFixed(2)}</td>
                  <td>{calcAdr(ms.damage, ms.rounds).toFixed(1)}</td>
                  <td><span className={`rating ${rcls}`}>{r.toFixed(2)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="stat-label" style={{ marginBottom: 12 }}>比赛历史</div>
        <table>
          <thead>
            <tr><th>地图</th><th>日期</th><th>比分</th><th>K/D/A</th><th>ADR</th><th>HS%</th><th>Rating</th><th></th></tr>
          </thead>
          <tbody>
            {[...playerMatches].reverse().map(m => {
              const r = calcRating(m.totalKills, m.totalDeaths, m.totalAssists, m.totalDamage, m.totalHeadshotKills, m.roundsPlayed, m);
              const rcls = r >= 1.1 ? 'high' : r >= 0.9 ? 'mid' : 'low';
              const result = perMatchResults.get(m.matchId);
              const pw = result?.playerWins ?? 0;
              const ow = result?.opponentWins ?? 0;
              const won = result?.won ?? false;
              return (
                <tr key={m.matchId}>
                  <td>{mapLabel(m.map)}</td>
                  <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(m.startedAt)}</td>
                  <td>
                    <span style={{ color: 'var(--win)', fontWeight: 600 }}>{pw}</span>
                    <span style={{ color: 'var(--text-secondary)' }}> : </span>
                    <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{ow}</span>
                    <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 600, color: won ? 'var(--win)' : 'var(--lose)' }}>{won ? 'W' : 'L'}</span>
                  </td>
                  <td>{m.totalKills}/{m.totalDeaths}/{m.totalAssists}</td>
                  <td>{calcAdr(m.totalDamage, m.roundsPlayed).toFixed(1)}</td>
                  <td>{calcHsPct(m.totalHeadshotKills, m.totalKills)}%</td>
                  <td><span className={`rating ${rcls}`}>{r.toFixed(2)}</span></td>
                  <td><button className="btn" onClick={() => navigate(`/matches/${m.matchId}`)}>详情</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

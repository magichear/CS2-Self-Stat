// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { RadarChart as ReRadar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Cell } from 'recharts';
import { api } from '../api';
import { calcRating, calcAdr, calcKd, calcHsPct, calcKast, calcWinRate } from '../rating';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import { resultColor } from '../result';
import type { PlayerDetailResponse, PlayerMatchSummary } from '../types';
import styles from './PlayerDetail.module.css';

function matchRating(match: PlayerMatchSummary): number {
  return calcRating(
    match.totalKills,
    match.totalDeaths,
    match.totalAssists,
    match.totalDamage,
    match.totalHeadshotKills,
    match.roundsPlayed,
    {
      kastRounds: match.kastRounds,
      tradeKills: match.tradeKills,
      multikill2: match.multikill2,
      multikill3: match.multikill3,
      multikill4: match.multikill4,
      multikill5: match.multikill5,
      clutchAttempts: match.clutchAttempts,
      clutchesWon: match.clutchesWon,
    },
  );
}

export default function PlayerDetail() {
  const { steamId } = useParams();
  const { steamId: configSteamId } = useConfig();
  const navigate = useNavigate();
  const [data, setData] = useState<PlayerDetailResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!steamId) return;
    setData(null);
    setError('');
    api.playerDetail(steamId)
      .then(setData)
      .catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [steamId]);

  if (error) return <div className={styles.page}>数据加载失败：{error}</div>;
  if (!data) return <div className={styles.page}>加载中...</div>;

  const { total, matches: playerMatches, mapStats } = data;
  const isSelf = steamId === configSteamId;
  const wins = playerMatches.filter(match => match.result === 'W').length;
  const avgRating = playerMatches.reduce((sum, match) => sum + matchRating(match), 0) / Math.max(1, playerMatches.length);
  const winRate = calcWinRate(wins, playerMatches.length);
  const kd = calcKd(total.kills, total.deaths);
  const rcol = (r: number) => r >= 1.1 ? '#20b486' : r >= 0.9 ? '#e67e22' : '#e05d75';

  const radarData = [
    { stat: 'Rating', value: Math.max(0, avgRating) / 2 },
    { stat: 'K/D', value: Math.min(kd / 3, 1) },
    { stat: 'ADR', value: Math.min(calcAdr(total.damage, total.rounds) / 150, 1) },
    { stat: 'KPR', value: Math.min(total.kills / Math.max(1, total.rounds), 1) },
    { stat: 'HS%', value: calcHsPct(total.headshots, total.kills) / 100 },
    { stat: 'KAST', value: calcKast(total.kastRounds, total.rounds) / 100 },
  ];

  const trend = [...playerMatches]
    .reverse()
    .slice(-20)
    .map((match, index) => ({ index: index + 1, rating: matchRating(match) }));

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
            <BarChart data={trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e1d4ee" />
              <XAxis dataKey="index" tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <YAxis domain={[0, 'auto']} tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <Tooltip
                contentStyle={{ background: '#fff', border: '1px solid #e1d4ee', borderRadius: 6 }}
                formatter={(_value, _name, props) => [`Rating: ${(props.payload as { rating: number }).rating.toFixed(2)}`, 'Rating']}
              />
              <Bar dataKey="rating" radius={[4, 4, 0, 0]}>
                {trend.map((entry, index) => (
                  <Cell key={index} fill={rcol(entry.rating)} />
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
            <tr><th>结果</th><th>地图</th><th>日期</th><th>比分</th><th>K/D/A</th><th>ADR</th><th>HS%</th><th>Rating</th><th></th></tr>
          </thead>
          <tbody>
            {[...playerMatches].reverse().map(match => {
              const rating = matchRating(match);
              const rcls = rating >= 1.1 ? 'high' : rating >= 0.9 ? 'mid' : 'low';
              const [playerWins, opponentWins] = match.initialTeam === 'CT'
                ? [match.teamAScore, match.teamBScore]
                : [match.teamBScore, match.teamAScore];
              return (
                <tr key={match.matchId}>
                  <td style={{ fontWeight: 900, color: resultColor(match.result) }}>{match.result ?? '—'}</td>
                  <td>{mapLabel(match.map)}</td>
                  <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(match.startedAt)}</td>
                  <td>
                    <span style={{ color: 'var(--win)', fontWeight: 600 }}>{playerWins}</span>
                    <span style={{ color: 'var(--text-secondary)' }}> : </span>
                    <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{opponentWins}</span>
                  </td>
                  <td>{match.totalKills}/{match.totalDeaths}/{match.totalAssists}</td>
                  <td>{calcAdr(match.totalDamage, match.roundsPlayed).toFixed(1)}</td>
                  <td>{calcHsPct(match.totalHeadshotKills, match.totalKills)}%</td>
                  <td><span className={`rating ${rcls}`}>{rating.toFixed(2)}</span></td>
                  <td><button className="btn" onClick={() => navigate(`/matches/${match.matchId}`)}>详情</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

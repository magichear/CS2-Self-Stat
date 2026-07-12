import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { api } from '../api';
import { calcRating, calcAdr, calcKd, calcHsPct } from '../rating';
import { useConfig } from '../config';
import { roundEndReasonLabel } from '../reasons';
import { mapLabel } from '../maps';
import type { MatchDetailResponse, RoundPlayer } from '../types';
import styles from './MatchDetail.module.css';

const formatTime = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function MatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { steamId } = useConfig();
  const [data, setData] = useState<MatchDetailResponse | null>(null);
  const [selectedPlayers, setSelectedPlayers] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!id) return;
    api.matchDetail(Number(id)).then(d => {
      setData(d);
      const humans = d.matchPlayers.filter(p => !p.isBot).map(p => p.steamId);
      setSelectedPlayers(new Set(humans.slice(0, 5)));
    });
  }, [id]);

  if (!data) return <div className={styles.page}>加载中...</div>;
  const { match, matchPlayers, roundPlayers, rounds } = data;

  const duration = match.endedAt
    ? `${Math.round((new Date(match.endedAt).getTime() - new Date(match.startedAt).getTime()) / 60000)}分钟`
    : '—';

  // --- Player-perspective ---
  let playerWins = 0;
  let cumAssists = 0;
  const myTeamCounts: Record<string, number> = {};
  const enrichedRounds = rounds.map(r => {
    const rp = roundPlayers.find(p => p.roundNumber === r.roundNumber && p.steamId === steamId);
    const playerTeam = rp?.team ?? null;
    if (playerTeam) myTeamCounts[playerTeam] = (myTeamCounts[playerTeam] || 0) + 1;
    const playerWon = playerTeam !== null && playerTeam === r.winnerTeam;
    if (playerWon) playerWins++;
    cumAssists += rp?.assists ?? 0;
    return { ...r, playerTeam, playerWon,
      cumK: rp?.totalKills ?? 0, cumD: rp?.totalDeaths ?? 0,
      cumA: cumAssists, cumDmg: rp?.totalDamage ?? 0, cumMoney: rp?.money ?? 0 };
  });
  const opponentWins = match.roundsPlayed - playerWins;
  const matchWon = playerWins > opponentWins;

  // Determine config player's majority team for "我方" grouping
  const myMajorityTeam = (myTeamCounts['CT'] || 0) >= (myTeamCounts['T'] || 0) ? 'CT' : 'T';

  // --- Player rows ---
  const playerRows = matchPlayers.map(mp => {
    const rating = calcRating(mp.totalKills, mp.totalDeaths, mp.totalAssists, mp.totalDamage, mp.totalHeadshotKills, match.roundsPlayed);
    const adr = calcAdr(mp.totalDamage, match.roundsPlayed);
    const kd = calcKd(mp.totalKills, mp.totalDeaths);
    const hs = calcHsPct(mp.totalHeadshotKills, mp.totalKills);
    const mvp = rounds.filter(r => {
      const top = roundPlayers.filter(rp => rp.roundNumber === r.roundNumber)
        .reduce((best, rp) => rp.score > best.score ? rp : best, { score: -1 } as RoundPlayer);
      return top.steamId === mp.steamId;
    }).length;

    // Determine majority team for this player
    const tCounts: Record<string, number> = {};
    roundPlayers.filter(rp => rp.steamId === mp.steamId).forEach(rp => { tCounts[rp.team] = (tCounts[rp.team] || 0) + 1; });
    const majorityTeam = (tCounts['CT'] || 0) >= (tCounts['T'] || 0) ? 'CT' : 'T';

    return { mp, rating, adr, kd, hs, mvp, majorityTeam, side: majorityTeam === myMajorityTeam ? '我方' : '敌方' as const };
  });

  const myTeam = playerRows.filter(r => r.side === '我方');
  const enemyTeam = playerRows.filter(r => r.side === '敌方');

  // Sort: MVP desc, then rating desc, then ADR desc, then KD desc, then HS desc
  const sortFn = (a: typeof playerRows[0], b: typeof playerRows[0]) =>
    b.mvp - a.mvp || b.rating - a.rating || b.adr - a.adr || b.kd - a.kd || b.hs - a.hs;

  const myTeamSorted = [...myTeam].sort(sortFn);
  const enemyTeamSorted = [...enemyTeam].sort(sortFn);
  const allRows = [...myTeamSorted, ...enemyTeamSorted];

  // Column maxes
  const maxKills = Math.max(0, ...allRows.map(r => r.mp.totalKills));
  const maxDeaths = Math.max(0, ...allRows.map(r => r.mp.totalDeaths));
  const maxAssists = Math.max(0, ...allRows.map(r => r.mp.totalAssists));
  const maxKd = Math.max(0, ...allRows.map(r => r.kd));
  const maxAdr = Math.max(0, ...allRows.map(r => r.adr));
  const maxHs = Math.max(0, ...allRows.map(r => r.hs));
  const maxRating = Math.max(0, ...allRows.map(r => r.rating));
  const maxMvp = Math.max(0, ...allRows.map(r => r.mvp));
  const hi = (val: number, max: number) => max > 0 && val === max ? { fontWeight: 700, color: 'var(--accent)' } as const : undefined;

  // Accumulate player-team scores for round detail
  let runningPW = 0, runningOW = 0;
  const roundsWithScore = enrichedRounds.map(r => {
    if (r.playerWon) runningPW++; else runningOW++;
    return { ...r, pScore: runningPW, oScore: runningOW };
  });

  const togglePlayer = (steamId: string) => {
    setSelectedPlayers(prev => {
      const next = new Set(prev);
      if (next.has(steamId)) next.delete(steamId); else next.add(steamId);
      return next;
    });
  };

  const damageData = rounds.map(r => {
    const row: Record<string, number | string> = { round: `R${r.roundNumber}` };
    for (const rp of roundPlayers.filter(p => p.roundNumber === r.roundNumber)) {
      if (selectedPlayers.has(rp.steamId)) row[rp.name] = rp.damage;
    }
    return row;
  });

  const colors = ['#5d9cec', '#2ecc71', '#f39c12', '#e74c3c', '#9b59b6', '#1abc9c', '#e67e22', '#8e5cb8'];

  const renderTeam = (label: string, rows: typeof playerRows) => {
    const teamMvp = rows.length > 0 ? rows.reduce((best, r) => r.mvp > best.mvp ? r : best, rows[0]) : null;
    const winLabel = label === '我方' ? playerWins : opponentWins;
    return (
      <div key={label} style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', marginBottom: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 700, color: label === '我方' ? 'var(--win)' : 'var(--lose)' }}>{label}</span>
          <span style={{ color: 'var(--text-secondary)', fontSize: 13 }}>
            {winLabel} 胜 · MVP: <b>{teamMvp ? teamMvp.mp.name : '—'}</b>
          </span>
        </div>
        <table>
          <thead>
            <tr>
              <th>玩家</th>
              <th>K</th>
              <th>D</th>
              <th>A</th>
              <th>K/D</th>
              <th>ADR</th>
              <th>HS%</th>
              <th>Rating</th>
              <th>MVP</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ mp, rating, adr, kd, hs, mvp }) => {
              const rcls = rating >= 1.1 ? 'high' : rating >= 0.9 ? 'mid' : 'low';
              const isPlayer = mp.steamId === steamId;
              return (
                <tr key={mp.steamId} style={{ opacity: mp.isBot ? 0.7 : 1, background: isPlayer ? 'var(--accent-light)' : undefined }}>
                  <td>
                    <span style={{ cursor: 'pointer', color: selectedPlayers.has(mp.steamId) ? 'var(--accent)' : isPlayer ? 'var(--accent)' : 'var(--text)', fontWeight: isPlayer ? 600 : 400 }}
                      onClick={() => togglePlayer(mp.steamId)}>
                      {isPlayer ? '★ ' : ''}{mp.name}{mp.isBot ? ' BOT' : ''}
                    </span>
                  </td>
                  <td style={hi(mp.totalKills, maxKills)}>{mp.totalKills}</td>
                  <td style={hi(mp.totalDeaths, maxDeaths)}>{mp.totalDeaths}</td>
                  <td style={hi(mp.totalAssists, maxAssists)}>{mp.totalAssists}</td>
                  <td style={hi(kd, maxKd)}>{kd.toFixed(2)}</td>
                  <td style={hi(adr, maxAdr)}>{adr.toFixed(1)}</td>
                  <td style={hi(hs, maxHs)}>{hs}%</td>
                  <td style={hi(rating, maxRating)}><span className={`rating ${rcls}`}>{rating.toFixed(2)}</span></td>
                  <td style={{ color: mvp === maxMvp && mvp > 0 ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: mvp === maxMvp ? 700 : 400 }}>{mvp > 0 ? `×${mvp}` : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className={styles.page}>
      <button className="btn" onClick={() => navigate(-1)} style={{ marginBottom: 16 }}>← 返回</button>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className={styles.header}>
          <div>
            <div className={styles.map}>{mapLabel(match.map)}</div>
            <div className={styles.sub}>
              {match.roundsPlayed} 回合 · {duration} · {formatTime(match.startedAt)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className={styles.score}>
              <span style={{ color: 'var(--win)' }}>{playerWins}</span>
              <span style={{ margin: '0 8px', color: 'var(--text-secondary)' }}>:</span>
              <span style={{ color: 'var(--lose)' }}>{opponentWins}</span>
            </div>
            <div style={{ marginTop: 4, fontWeight: 600, fontSize: 15, color: matchWon ? 'var(--win)' : 'var(--lose)' }}>
              {matchWon ? '胜利' : '失败'}
            </div>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 24 }}>
        <div className="stat-label" style={{ marginBottom: 12 }}>玩家表现</div>
        {myTeamSorted.length > 0 && renderTeam('我方', myTeamSorted)}
        {enemyTeamSorted.length > 0 && renderTeam('敌方', enemyTeamSorted)}
      </div>

      {selectedPlayers.size > 0 && (
        <div className="card" style={{ marginBottom: 24 }}>
          <div className="stat-label" style={{ marginBottom: 12 }}>逐回合伤害</div>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={damageData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e1d4ee" />
              <XAxis dataKey="round" tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <YAxis tick={{ fill: '#8b7fa8', fontSize: 11 }} />
              <Tooltip contentStyle={{ background: '#fff', border: '1px solid #e1d4ee', borderRadius: 6 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {matchPlayers.filter(mp => selectedPlayers.has(mp.steamId)).map((mp, i) => (
                <Line key={mp.steamId} type="monotone" dataKey={mp.name} stroke={colors[i % colors.length]} strokeWidth={2} dot={{ r: 3 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="card">
        <div className="stat-label" style={{ marginBottom: 12 }}>回合详情</div>
        <table>
          <thead>
            <tr>
              <th>回合</th>
              <th>阵营</th>
              <th>原因</th>
              <th>比分</th>
              <th>结果</th>
              <th>K</th>
              <th>D</th>
              <th>A</th>
              <th>伤害</th>
              <th>金钱</th>
            </tr>
          </thead>
          <tbody>
            {roundsWithScore.map(r => (
              <tr key={r.roundId} style={{ background: r.playerWon ? 'rgba(39,174,96,0.06)' : 'rgba(192,57,43,0.04)' }}>
                <td>{r.roundNumber}</td>
                <td className={r.playerTeam === 'CT' ? 'team-ct' : r.playerTeam === 'T' ? 'team-t' : ''}>{r.playerTeam || '?'}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{roundEndReasonLabel(r.endReason)}</td>
                <td>
                  <span style={{ color: 'var(--win)', fontWeight: 600 }}>{r.pScore}</span>
                  <span style={{ color: 'var(--text-secondary)' }}> : </span>
                  <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{r.oScore}</span>
                </td>
                <td>{r.playerWon ? <span style={{ color: 'var(--win)', fontWeight: 600 }}>胜</span> : <span style={{ color: 'var(--lose)', fontWeight: 600 }}>负</span>}</td>
                <td>{r.cumK}</td>
                <td>{r.cumD}</td>
                <td>{r.cumA}</td>
                <td>{r.cumDmg}</td>
                <td>{r.cumMoney}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { Fragment, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import { calcAdr, calcHsPct, calcKast, calcKd, calcRating, calcRatingBreakdown } from '../rating';
import { roundEndReasonLabel } from '../reasons';
import type { MatchDetailResponse, MatchPlayer, RoundPlayer } from '../types';
import styles from './MatchDetail.module.css';
import DeathmatchDetail from './DeathmatchDetail';

const colors = ['#7c5cff', '#20b486', '#ff9f43', '#e05d75', '#3f8efc', '#00a8a8', '#bf6bdb', '#d87b35'];

function formatTime(iso: string) {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function eventBadges(player?: RoundPlayer) {
  if (!player) return [];
  const badges: { label: string; tone: string }[] = [];
  if (player.multikill >= 3) badges.push({ label: player.multikill >= 5 ? 'ACE' : `${player.multikill}K`, tone: 'kill' });
  if (player.tradeKills > 0) badges.push({ label: `补枪 ×${player.tradeKills}`, tone: 'trade' });
  if (player.traded) badges.push({ label: '被补枪', tone: 'support' });
  if (player.clutchAttempt) badges.push({ label: `${player.clutchWon ? '赢下' : '尝试'} 1v${player.clutchSize}`, tone: player.clutchWon ? 'clutchWin' : 'clutch' });
  return badges;
}

function visiblePlayers(players: MatchPlayer[]) {
  return players.filter(player => !player.isBot || player.totalKills > 0 || player.totalDeaths > 0 || player.totalDamage > 0);
}

export default function MatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { steamId } = useConfig();
  const [data, setData] = useState<MatchDetailResponse | null>(null);
  const [selectedPlayers, setSelectedPlayers] = useState<Set<string>>(new Set());
  const [expandedPlayer, setExpandedPlayer] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    setData(null);
    setError('');
    api.matchDetail(Number(id)).then(detail => {
      setData(detail);
      const players = visiblePlayers(detail.matchPlayers);
      const self = players.find(player => player.steamId === steamId)
        ?? players.find(player => !player.isBot)
        ?? players[0];
      if (!self) {
        setSelectedPlayers(new Set());
        return;
      }
      const topEnemy = players
        .filter(player => player.initialTeam !== self.initialTeam)
        .sort((a, b) => (b.totalKills + b.totalAssists) - (a.totalKills + a.totalAssists))[0];
      setSelectedPlayers(new Set([self.steamId, ...(topEnemy ? [topEnemy.steamId] : [])]));
    }).catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [id, steamId]);

  if (error) return <div className={styles.page}>数据加载失败：{error}</div>;
  if (!data) return <div className={styles.page}>加载中...</div>;

  const { match, matchPlayers, roundPlayers, rounds } = data;
  const players = visiblePlayers(matchPlayers);

  if (players.length === 0) {
    const message = match.status === 'in_progress'
      ? '比赛仍在进行中，尚未写入玩家结算数据。'
      : match.status === 'abandoned'
        ? '这场比赛被异常中断，没有完整的玩家结算数据。'
        : '这场比赛没有可展示的玩家数据，可以在比赛列表中删除这条记录。';
    return (
      <div className={styles.page}>
        <button className={styles.back} onClick={() => navigate(-1)}>← 返回比赛列表</button>
        <div className={styles.emptyState}>
          <span>MATCH #{match.matchId}</span>
          <h1>{mapLabel(match.map)}</h1>
          <p>{message}</p>
        </div>
      </div>
    );
  }

  const me = players.find(player => player.steamId === steamId)
    ?? players.find(player => !player.isBot)
    ?? players[0];

  if (match.modeFamily === 'deathmatch') return <DeathmatchDetail data={data} steamId={me.steamId} />;

  const myInitialTeam = me.initialTeam;
  const playerWins = myInitialTeam === 'CT' ? match.teamAScore : match.teamBScore;
  const opponentWins = myInitialTeam === 'CT' ? match.teamBScore : match.teamAScore;
  const matchWon = playerWins > opponentWins;
  const matchDraw = playerWins === opponentWins;
  const statusLabel = match.status === 'in_progress' ? 'IN PROGRESS' : match.status === 'abandoned' ? 'ABANDONED' : matchDraw ? 'DRAW' : matchWon ? 'VICTORY' : 'DEFEAT';
  const heroClass = match.status !== 'completed' ? styles.heroDraw : matchDraw ? styles.heroDraw : matchWon ? styles.heroWin : styles.heroLoss;

  const rows = players.map(player => {
    const rating = calcRating(
      player.totalKills,
      player.totalDeaths,
      player.totalAssists,
      player.totalDamage,
      player.totalHeadshotKills,
      match.roundsPlayed,
      player,
    );
    return {
      player,
      rating,
      adr: calcAdr(player.totalDamage, match.roundsPlayed),
      kd: calcKd(player.totalKills, player.totalDeaths),
      hs: calcHsPct(player.totalHeadshotKills, player.totalKills),
      kast: calcKast(player.kastRounds, match.roundsPlayed),
      side: player.initialTeam === myInitialTeam ? 'mine' : 'enemy',
    };
  }).sort((a, b) => b.rating - a.rating);

  const myTeam = rows.filter(row => row.side === 'mine');
  const enemyTeam = rows.filter(row => row.side === 'enemy');
  const roundDisplayNumber = new Map(rounds.map((round, index) => [round.roundNumber, index + 1]));
  const highlights = roundPlayers
    .filter(player => eventBadges(player).length > 0)
    .sort((a, b) => a.roundNumber - b.roundNumber);

  let runningPlayer = 0;
  let runningOpponent = 0;
  const roundTimeline = rounds.map((round, index) => {
    const player = roundPlayers.find(p => p.roundNumber === round.roundNumber && p.steamId === me.steamId);
    const decided = round.winnerTeam === 'CT' || round.winnerTeam === 'T';
    const won = Boolean(decided && player && player.team === round.winnerTeam);
    if (decided && player) {
      if (won) runningPlayer++;
      else runningOpponent++;
    }
    return {
      round,
      displayNumber: index + 1,
      player,
      won,
      decided,
      playerScore: runningPlayer,
      opponentScore: runningOpponent,
    };
  });

  const selectedIds = [...selectedPlayers].filter(playerId => players.some(player => player.steamId === playerId)).slice(0, 8);
  const damageData = rounds.map((round, index) => {
    const row: Record<string, number | string> = { round: `R${index + 1}` };
    for (const playerId of selectedIds) {
      const player = roundPlayers.find(p => p.roundNumber === round.roundNumber && p.steamId === playerId);
      row[playerId] = player?.damage ?? 0;
    }
    return row;
  });

  const togglePlayer = (playerId: string) => {
    setSelectedPlayers(current => {
      const next = new Set(current);
      if (next.has(playerId)) next.delete(playerId); else next.add(playerId);
      return next;
    });
    setExpandedPlayer(current => current === playerId ? null : playerId);
  };

  const renderTeam = (title: string, teamRows: typeof rows, mine: boolean) => (
    <section className={styles.teamBlock}>
      <div className={styles.teamHeading}>
        <div><span className={mine ? styles.mineMarker : styles.enemyMarker} />{title}</div>
        <strong>{mine ? playerWins : opponentWins}</strong>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.performanceTable}>
          <thead>
            <tr><th>玩家</th><th>K-D</th><th>ADR</th><th>KAST</th><th>HS%</th><th>补枪</th><th>多杀</th><th>残局</th><th>Rating</th></tr>
          </thead>
          <tbody>
            {teamRows.map(({ player, rating, adr, kast, hs }) => {
              const multiKills = player.multikill2 + player.multikill3 + player.multikill4 + player.multikill5;
              const breakdown = calcRatingBreakdown(
                player.totalKills,
                player.totalDeaths,
                player.totalAssists,
                player.totalDamage,
                match.roundsPlayed,
                player,
              );
              const peak = Math.max(0.01, ...breakdown.map(item => Math.abs(item.value)));
              const expanded = expandedPlayer === player.steamId;
              return (
                <Fragment key={player.steamId}>
                  <tr className={player.steamId === steamId ? styles.me : ''} onClick={() => togglePlayer(player.steamId)}>
                    <td>
                      <button className={styles.playerButton} onClick={event => { event.stopPropagation(); togglePlayer(player.steamId); }}>
                        <span className={selectedPlayers.has(player.steamId) ? styles.selectedDot : styles.dot} />
                        <span><b>{player.name}</b><small>{player.isBot ? 'BOT' : player.steamId.slice(-6)}</small></span>
                      </button>
                    </td>
                    <td><b>{player.totalKills}</b><span className={styles.muted}> - {player.totalDeaths}</span></td>
                    <td>{adr.toFixed(1)}</td>
                    <td><span className={kast >= 75 ? styles.goodValue : ''}>{kast.toFixed(1)}%</span></td>
                    <td><span className={hs >= 40 ? styles.goodValue : ''}>{hs}%</span></td>
                    <td>{player.tradeKills || '—'}</td>
                    <td>{multiKills || '—'}</td>
                    <td>{player.clutchesWon > 0 ? <b className={styles.clutchValue}>{player.clutchesWon}/{player.clutchAttempts}</b> : `${player.clutchesWon}/${player.clutchAttempts}`}</td>
                    <td><span className={`${styles.ratingPill} ${rating >= 1.1 ? styles.high : rating < 0.9 ? styles.low : ''}`}>{rating.toFixed(2)}</span></td>
                  </tr>
                  {expanded && (
                    <tr className={styles.breakdownRow}>
                      <td colSpan={9}>
                        {breakdown.length > 0 ? (
                          <div className={styles.breakdown}>
                            <span className={styles.breakdownTitle}>Rating 分解</span>
                            <div className={styles.breakdownGrid}>
                              {breakdown.map(item => {
                                const tone = item.value >= 0.1 ? styles.barHigh : item.value <= -0.02 ? styles.barLow : styles.barMid;
                                return (
                                  <span className={styles.breakdownItem} key={item.label}>
                                    <small>{item.label}</small>
                                    <span className={styles.barTrack}><i className={tone} style={{ width: `${Math.max(4, Math.abs(item.value) / peak * 100)}%` }} /></span>
                                    <b className={tone}>{item.value >= 0 ? '+' : ''}{item.value.toFixed(2)}</b>
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        ) : <span className={styles.muted}>本场没有可用的 Rating 分解</span>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );

  const duration = match.durationSeconds > 0
    ? Math.round(match.durationSeconds / 60)
    : match.endedAt
      ? Math.round((new Date(match.endedAt).getTime() - new Date(match.startedAt).getTime()) / 60000)
      : null;
  const myRating = calcRating(me.totalKills, me.totalDeaths, me.totalAssists, me.totalDamage, me.totalHeadshotKills, match.roundsPlayed, me);

  return <div className={styles.page}>
    <button className={styles.back} onClick={() => navigate(-1)}>← 返回比赛列表</button>

    <header className={`${styles.matchHero} ${heroClass}`}>
      <div><span className={styles.kicker}>MATCH #{match.matchId} · {formatTime(match.startedAt)}</span>
        <h1>{mapLabel(match.map)}</h1><p>{match.roundsPlayed} 回合 · {duration ?? '—'} 分钟 · Competitive</p></div>
      <div className={styles.scoreBoard}>
        <span className={styles.result}>{statusLabel}</span>
        <div><b>{playerWins}</b><i>:</i><b>{opponentWins}</b></div><small>我方 · 敌方</small>
      </div>
    </header>

    <section className={styles.snapshot}>
      <div className={styles.snapshotLead}><span>YOUR IMPACT</span><strong>{myRating.toFixed(2)}</strong><small>Rating 2.0</small></div>
      <div><span>K / D / A</span><b>{me.totalKills} / {me.totalDeaths} / {me.totalAssists}</b></div>
      <div><span>ADR</span><b>{calcAdr(me.totalDamage, match.roundsPlayed).toFixed(1)}</b></div>
      <div><span>KAST</span><b>{calcKast(me.kastRounds, match.roundsPlayed).toFixed(1)}%</b></div>
      <div><span>补枪击杀</span><b>{me.tradeKills}</b></div>
      <div><span>残局</span><b>{me.clutchesWon}/{me.clutchAttempts}</b></div>
    </section>

    <section className={styles.panel}><div className={styles.sectionTitle}><div><span>SCOREBOARD</span><h2>玩家表现</h2></div><p>点击玩家切换伤害曲线并展开 Rating 分解</p></div>
      {renderTeam('我方', myTeam, true)}{renderTeam('敌方', enemyTeam, false)}
    </section>

    <div className={styles.analysisGrid}>
      <section className={styles.panel}><div className={styles.sectionTitle}><div><span>ROUND IMPACT</span><h2>比赛高光</h2></div></div>
        <div className={styles.highlightList}>{highlights.length ? highlights.map((player, index) => <div className={styles.highlight} key={`${player.roundId}-${player.steamId}-${index}`}>
          <span className={styles.roundIndex}>R{roundDisplayNumber.get(player.roundNumber) ?? player.roundNumber + 1}</span><div><b>{player.name}</b><small>{player.team}</small></div>
          <div className={styles.badges}>{eventBadges(player).map(badge => <span key={badge.label} className={styles[badge.tone]}>{badge.label}</span>)}</div>
        </div>) : <p className={styles.empty}>本场没有事件高光</p>}</div>
      </section>

      <section className={styles.panel}><div className={styles.sectionTitle}><div><span>DAMAGE FLOW</span><h2>逐回合伤害</h2></div></div>
        <ResponsiveContainer width="100%" height={300}><LineChart data={damageData}>
          <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/><XAxis dataKey="round" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}/>
          <YAxis tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}/><Tooltip/><Legend wrapperStyle={{ fontSize: 11 }}/>
          {selectedIds.map((playerId, index) => {
            const player = players.find(item => item.steamId === playerId);
            return <Line key={playerId} type="monotone" dataKey={playerId} name={player?.name ?? playerId} stroke={colors[index % colors.length]} strokeWidth={2.2} dot={false}/>;
          })}
        </LineChart></ResponsiveContainer>
      </section>
    </div>

    <section className={styles.panel}><div className={styles.sectionTitle}><div><span>ROUND LOG</span><h2>回合时间线</h2></div></div>
      <div className={styles.roundGrid}>{roundTimeline.map(({ round, displayNumber, player, won, decided, playerScore, opponentScore }) => <article key={round.roundId} className={`${styles.roundCard} ${decided ? (won ? styles.roundWin : styles.roundLoss) : ''}`}>
        <div className={styles.roundTop}><b>R{displayNumber}</b><span>{playerScore}:{opponentScore}</span></div>
        <div className={styles.roundResult}>{!decided ? '待定' : won ? 'WON' : 'LOST'} <small className={player?.team === 'CT' ? 'team-ct' : 'team-t'}>{player?.team ?? '?'}</small></div>
        <p>{roundEndReasonLabel(round.endReason)}</p>
        <div className={styles.roundStats}><span>{player?.kills ?? 0}K</span><span>{player?.damage ?? 0} DMG</span><span>{player?.survived ? 'SURVIVED' : `${player?.deaths ?? 0}D`}</span></div>
        <div className={styles.badges}>{eventBadges(player).map(badge => <span key={badge.label} className={styles[badge.tone]}>{badge.label}</span>)}</div>
      </article>)}</div>
    </section>
  </div>;
}

import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import { calcAdr, calcHsPct, calcKast, calcKd, calcRating } from '../rating';
import { roundEndReasonLabel } from '../reasons';
import type { MatchDetailResponse, RoundPlayer } from '../types';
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
  if (player.multikill >= 2) badges.push({ label: player.multikill >= 5 ? 'ACE' : `${player.multikill}K`, tone: 'kill' });
  if (player.tradeKills > 0) badges.push({ label: `补枪 ×${player.tradeKills}`, tone: 'trade' });
  if (player.traded) badges.push({ label: '被补枪', tone: 'support' });
  if (player.clutchAttempt) badges.push({ label: `${player.clutchWon ? '赢下' : '尝试'} 1v${player.clutchSize}`, tone: player.clutchWon ? 'clutchWin' : 'clutch' });
  return badges;
}

export default function MatchDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { steamId } = useConfig();
  const [data, setData] = useState<MatchDetailResponse | null>(null);
  const [selectedPlayers, setSelectedPlayers] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id) return;
    api.matchDetail(Number(id)).then(detail => {
      setData(detail);
      const initiallySelected = detail.matchPlayers
        .filter(player => !player.isBot || player.steamId === steamId)
        .slice(0, 5)
        .map(player => player.steamId);
      setSelectedPlayers(new Set(initiallySelected));
    }).catch(err => setError(err instanceof Error ? err.message : String(err)));
  }, [id, steamId]);

  if (error) return <div className={styles.page}>数据加载失败：{error}</div>;
  if (!data) return <div className={styles.page}>加载中...</div>;
  if (data.match.modeFamily === 'deathmatch') return <DeathmatchDetail data={data} />;
  const { match, matchPlayers, roundPlayers, rounds } = data;
  const firstCompetitiveRoundNumber = rounds.find(round => {
    const sides = new Set(roundPlayers
      .filter(player => player.roundNumber === round.roundNumber)
      .map(player => player.team));
    return sides.has('T') && sides.has('CT');
  })?.roundNumber;
  const initialSide = (playerId: string) => roundPlayers.find(player =>
    player.roundNumber === firstCompetitiveRoundNumber && player.steamId === playerId)?.team;
  const myInitialSide = initialSide(steamId);
  const hasFixedScore = match.teamAScore + match.teamBScore === match.roundsPlayed;

  let fallbackWins = 0;
  for (const round of rounds) {
    const player = roundPlayers.find(p => p.roundNumber === round.roundNumber && p.steamId === steamId);
    if (player?.team === round.winnerTeam) fallbackWins++;
  }
  const playerWins = hasFixedScore
    ? (myInitialSide === 'CT' ? match.teamAScore : match.teamBScore)
    : fallbackWins;
  const opponentWins = hasFixedScore
    ? (myInitialSide === 'CT' ? match.teamBScore : match.teamAScore)
    : match.roundsPlayed - fallbackWins;
  const matchWon = playerWins > opponentWins;
  const me = matchPlayers.find(player => player.steamId === steamId);

  const rows = matchPlayers.map(player => {
    const rating = calcRating(player.totalKills, player.totalDeaths, player.totalAssists, player.totalDamage,
      player.totalHeadshotKills, match.roundsPlayed, player);
    return {
      player,
      rating,
      adr: calcAdr(player.totalDamage, match.roundsPlayed),
      kd: calcKd(player.totalKills, player.totalDeaths),
      hs: calcHsPct(player.totalHeadshotKills, player.totalKills),
      kast: calcKast(player.kastRounds, match.roundsPlayed),
      side: initialSide(player.steamId) === myInitialSide ? 'mine' : 'enemy',
    };
  }).sort((a, b) => b.rating - a.rating);

  const myTeam = rows.filter(row => row.side === 'mine');
  const enemyTeam = rows.filter(row => row.side === 'enemy');
  const highlights = roundPlayers
    .filter(player => eventBadges(player).length > 0)
    .sort((a, b) => a.roundNumber - b.roundNumber);

  let runningPlayer = 0;
  let runningOpponent = 0;
  const roundTimeline = rounds.map(round => {
    const player = roundPlayers.find(p => p.roundNumber === round.roundNumber && p.steamId === steamId);
    const won = player?.team === round.winnerTeam;
    if (hasFixedScore) {
      runningPlayer = myInitialSide === 'CT' ? round.teamAScore : round.teamBScore;
      runningOpponent = myInitialSide === 'CT' ? round.teamBScore : round.teamAScore;
    } else if (won) runningPlayer++;
    else runningOpponent++;
    return { round, player, won, playerScore: runningPlayer, opponentScore: runningOpponent };
  });

  const damageData = rounds.map(round => {
    const row: Record<string, number | string> = { round: `R${round.roundNumber + 1}` };
    for (const player of roundPlayers.filter(p => p.roundNumber === round.roundNumber && selectedPlayers.has(p.steamId))) {
      row[player.name] = player.damage;
    }
    return row;
  });

  const togglePlayer = (playerId: string) => setSelectedPlayers(current => {
    const next = new Set(current);
    if (next.has(playerId)) next.delete(playerId); else next.add(playerId);
    return next;
  });

  const renderTeam = (title: string, teamRows: typeof rows, mine: boolean) => (
    <section className={styles.teamBlock}>
      <div className={styles.teamHeading}>
        <div><span className={mine ? styles.mineMarker : styles.enemyMarker} />{title}</div>
        <strong>{mine ? playerWins : opponentWins}</strong>
      </div>
      <div className={styles.tableScroll}>
        <table className={styles.performanceTable}>
          <thead><tr><th>玩家</th><th>K-D</th><th>ADR</th><th>KAST</th><th>补枪</th><th>多杀</th><th>残局</th><th>Rating</th></tr></thead>
          <tbody>{teamRows.map(({ player, rating, adr, kast }) => {
            const multiKills = player.multikill2 + player.multikill3 + player.multikill4 + player.multikill5;
            return <tr key={player.steamId} className={player.steamId === steamId ? styles.me : ''}>
              <td><button className={styles.playerButton} onClick={() => togglePlayer(player.steamId)}>
                <span className={selectedPlayers.has(player.steamId) ? styles.selectedDot : styles.dot} />
                <span><b>{player.name}</b><small>{player.isBot ? 'BOT' : player.steamId.slice(-6)}</small></span>
              </button></td>
              <td><b>{player.totalKills}</b><span className={styles.muted}> - {player.totalDeaths}</span></td>
              <td>{adr.toFixed(1)}</td>
              <td><span className={kast >= 75 ? styles.goodValue : ''}>{kast.toFixed(1)}%</span></td>
              <td>{player.tradeKills || '—'}</td>
              <td>{multiKills || '—'}</td>
              <td>{player.clutchesWon > 0 ? <b className={styles.clutchValue}>{player.clutchesWon}/{player.clutchAttempts}</b> : `${player.clutchesWon}/${player.clutchAttempts}`}</td>
              <td><span className={`${styles.ratingPill} ${rating >= 1.1 ? styles.high : rating < 0.9 ? styles.low : ''}`}>{rating.toFixed(2)}</span></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </section>
  );

  const duration = match.endedAt ? Math.round((new Date(match.endedAt).getTime() - new Date(match.startedAt).getTime()) / 60000) : null;
  const myRating = me ? calcRating(me.totalKills, me.totalDeaths, me.totalAssists, me.totalDamage, me.totalHeadshotKills, match.roundsPlayed, me) : 0;

  return <div className={styles.page}>
    <button className={styles.back} onClick={() => navigate(-1)}>← 返回比赛列表</button>

    <header className={`${styles.matchHero} ${matchWon ? styles.heroWin : styles.heroLoss}`}>
      <div><span className={styles.kicker}>MATCH #{match.matchId} · {formatTime(match.startedAt)}</span>
        <h1>{mapLabel(match.map)}</h1><p>{match.roundsPlayed} 回合 · {duration ?? '—'} 分钟 · Competitive</p></div>
      <div className={styles.scoreBoard}>
        <span className={styles.result}>{matchWon ? 'VICTORY' : 'DEFEAT'}</span>
        <div><b>{playerWins}</b><i>:</i><b>{opponentWins}</b></div><small>我方 · 敌方</small>
      </div>
    </header>

    {me && <section className={styles.snapshot}>
      <div className={styles.snapshotLead}><span>YOUR IMPACT</span><strong>{myRating.toFixed(2)}</strong><small>Rating 2.0</small></div>
      <div><span>K / D / A</span><b>{me.totalKills} / {me.totalDeaths} / {me.totalAssists}</b></div>
      <div><span>ADR</span><b>{calcAdr(me.totalDamage, match.roundsPlayed).toFixed(1)}</b></div>
      <div><span>KAST</span><b>{calcKast(me.kastRounds, match.roundsPlayed).toFixed(1)}%</b></div>
      <div><span>补枪击杀</span><b>{me.tradeKills}</b></div>
      <div><span>残局</span><b>{me.clutchesWon}/{me.clutchAttempts}</b></div>
    </section>}

    <section className={styles.panel}><div className={styles.sectionTitle}><div><span>SCOREBOARD</span><h2>玩家表现</h2></div><p>点击玩家可切换伤害曲线</p></div>
      {renderTeam('我方', myTeam, true)}{renderTeam('敌方', enemyTeam, false)}
    </section>

    <div className={styles.analysisGrid}>
      <section className={styles.panel}><div className={styles.sectionTitle}><div><span>ROUND IMPACT</span><h2>比赛高光</h2></div></div>
        <div className={styles.highlightList}>{highlights.length ? highlights.map((player, index) => <div className={styles.highlight} key={`${player.roundId}-${player.steamId}-${index}`}>
          <span className={styles.roundIndex}>R{player.roundNumber + 1}</span><div><b>{player.name}</b><small>{player.team}</small></div>
          <div className={styles.badges}>{eventBadges(player).map(badge => <span key={badge.label} className={styles[badge.tone]}>{badge.label}</span>)}</div>
        </div>) : <p className={styles.empty}>本场没有事件高光</p>}</div>
      </section>

      <section className={styles.panel}><div className={styles.sectionTitle}><div><span>DAMAGE FLOW</span><h2>逐回合伤害</h2></div></div>
        <ResponsiveContainer width="100%" height={300}><LineChart data={damageData}>
          <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/><XAxis dataKey="round" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}/>
          <YAxis tick={{ fill: 'var(--text-secondary)', fontSize: 11 }}/><Tooltip/><Legend wrapperStyle={{ fontSize: 11 }}/>
          {matchPlayers.filter(player => selectedPlayers.has(player.steamId)).map((player, index) => <Line key={player.steamId} type="monotone" dataKey={player.name} stroke={colors[index % colors.length]} strokeWidth={2.2} dot={false}/>) }
        </LineChart></ResponsiveContainer>
      </section>
    </div>

    <section className={styles.panel}><div className={styles.sectionTitle}><div><span>ROUND LOG</span><h2>回合时间线</h2></div></div>
      <div className={styles.roundGrid}>{roundTimeline.map(({ round, player, won, playerScore, opponentScore }) => <article key={round.roundId} className={`${styles.roundCard} ${won ? styles.roundWin : styles.roundLoss}`}>
        <div className={styles.roundTop}><b>R{round.roundNumber + 1}</b><span>{playerScore}:{opponentScore}</span></div>
        <div className={styles.roundResult}>{won ? 'WON' : 'LOST'} <small className={player?.team === 'CT' ? 'team-ct' : 'team-t'}>{player?.team ?? '?'}</small></div>
        <p>{roundEndReasonLabel(round.endReason)}</p>
        <div className={styles.roundStats}><span>{player?.kills ?? 0}K</span><span>{player?.damage ?? 0} DMG</span><span>{player?.survived ? 'SURVIVED' : `${player?.deaths ?? 0}D`}</span></div>
        <div className={styles.badges}>{eventBadges(player).map(badge => <span key={badge.label} className={styles[badge.tone]}>{badge.label}</span>)}</div>
      </article>)}</div>
    </section>
  </div>;
}

import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { mapLabel } from '../maps';
import type { MatchSummary } from '../types';
import styles from './DeathmatchSessions.module.css';

interface Props { matches: MatchSummary[]; steamId: string }
interface SessionCard { match: MatchSummary; score: number; kills: number; deaths: number; kpm: number; streak: number }

export default function DeathmatchSessions({ matches, steamId }: Props) {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionCard[]>([]);

  useEffect(() => {
    const deathmatches = matches.filter(match => match.modeFamily === 'deathmatch').slice(0, 4);
    Promise.all(deathmatches.map(match => api.matchDetail(match.matchId))).then(details => {
      setSessions(details.flatMap(detail => {
        const player = detail.matchPlayers.find(item => item.steamId === steamId);
        if (!player) return [];
        const minutes = Math.max(1 / 60, detail.match.durationSeconds / 60);
        return [{
          match: detail.match,
          score: player.score,
          kills: player.totalKills,
          deaths: player.totalDeaths,
          kpm: player.totalKills / minutes,
          streak: player.dmMaxKillStreak,
        }];
      }));
    });
  }, [matches, steamId]);

  if (sessions.length === 0) return null;
  return <section className={styles.section}>
    <div className={styles.heading}><div><span>DEATHMATCH TRAINING</span><h2>最近死斗</h2></div><small>独立于竞技 Rating</small></div>
    <div className={styles.grid}>{sessions.map(session => <button key={session.match.matchId} className={styles.card} onClick={() => navigate(`/matches/${session.match.matchId}`)}>
      <div className={styles.top}><span>DM · {session.match.ruleset.toUpperCase()}</span><b>{session.score} pts</b></div>
      <h3>{mapLabel(session.match.map)}</h3>
      <div className={styles.stats}><div><span>K / D</span><b>{session.kills} / {session.deaths}</b></div><div><span>KPM</span><b>{session.kpm.toFixed(2)}</b></div><div><span>STREAK</span><b>{session.streak}</b></div></div>
    </button>)}</div>
  </section>;
}

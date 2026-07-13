import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { mapLabel } from '../maps';
import type { MatchSummary } from '../types';
import styles from './DeathmatchOverview.module.css';

interface Props { matches: MatchSummary[]; steamId: string }
interface Session {
  match: MatchSummary; score: number; kills: number; deaths: number; damage: number;
  kpm: number; dpm: number; kd: number; streak: number; longest: number; avgLife: number;
  burst5: number; burst10: number;
}

export default function DeathmatchOverview({ matches, steamId }: Props) {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const deathmatches = matches.filter(match => match.modeFamily === 'deathmatch');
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
          damage: player.totalDamage,
          kpm: player.totalKills / minutes,
          dpm: player.totalDamage / minutes,
          kd: player.totalKills / Math.max(1, player.totalDeaths),
          streak: player.dmMaxKillStreak,
          longest: player.dmLongestLifeSeconds,
          avgLife: player.dmAliveSeconds / Math.max(1, player.dmSpawnCount),
          burst5: player.dmBurst5s2 + player.dmBurst5s3 + player.dmBurst5s4,
          burst10: player.dmBurst10s2 + player.dmBurst10s3 + player.dmBurst10s4,
        }];
      }));
    }).finally(() => setLoading(false));
  }, [matches, steamId]);

  if (loading) return <div className={styles.empty}>加载死斗训练数据...</div>;
  if (sessions.length === 0) return <div className={styles.empty}>暂无死斗训练记录</div>;

  const chronological = [...sessions].reverse().map((session, index) => ({
    label: `#${index + 1}`, KPM: Number(session.kpm.toFixed(2)), DPM: Math.round(session.dpm), KD: Number(session.kd.toFixed(2)), Score: session.score,
  }));
  const average = (pick: (session: Session) => number) => sessions.reduce((sum, session) => sum + pick(session), 0) / sessions.length;
  const best = sessions.reduce((current, session) => session.score > current.score ? session : current, sessions[0]);

  return <div className={styles.page}>
    <header className={styles.hero}>
      <div><span>DEATHMATCH TRAINING LOG</span><h1>{sessions.length} 次训练</h1><p>连续作战效率、爆发火力与生存质量</p></div>
      <div className={styles.heroScore}><small>BEST SCORE</small><strong>{best.score}</strong><span>{mapLabel(best.match.map)}</span></div>
    </header>

    <section className={styles.metrics}>
      <article><span>平均 KPM</span><b>{average(session => session.kpm).toFixed(2)}</b><small>每分钟击杀</small></article>
      <article><span>平均 DPM</span><b>{Math.round(average(session => session.dpm))}</b><small>每分钟伤害</small></article>
      <article><span>平均 K/D</span><b>{average(session => session.kd).toFixed(2)}</b><small>对枪效率</small></article>
      <article><span>最高连杀</span><b>{Math.max(...sessions.map(session => session.streak))}</b><small>单条生命</small></article>
      <article><span>平均生命</span><b>{average(session => session.avgLife).toFixed(1)}s</b><small>存活质量</small></article>
    </section>

    <div className={styles.charts}>
      <section className={styles.panel}><div className={styles.title}><span>COMBAT PACE</span><h2>KPM / K/D 趋势</h2></div>
        <ResponsiveContainer width="100%" height={260}><LineChart data={chronological}>
          <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/><XAxis dataKey="label"/><YAxis yAxisId="left"/><YAxis yAxisId="right" orientation="right"/>
          <Tooltip/><Line yAxisId="left" type="monotone" dataKey="KPM" stroke="#df6b35" strokeWidth={2.5}/><Line yAxisId="right" type="monotone" dataKey="KD" stroke="#7557ed" strokeWidth={2.2}/>
        </LineChart></ResponsiveContainer>
      </section>
      <section className={styles.panel}><div className={styles.title}><span>OUTPUT</span><h2>Score / DPM</h2></div>
        <ResponsiveContainer width="100%" height={260}><BarChart data={chronological}>
          <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/><XAxis dataKey="label"/><YAxis/><Tooltip/>
          <Bar dataKey="Score" fill="#df6b35" radius={[5,5,0,0]}/><Bar dataKey="DPM" fill="#fac2a3" radius={[5,5,0,0]}/>
        </BarChart></ResponsiveContainer>
      </section>
    </div>

    <section className={styles.sessions}><div className={styles.sectionTitle}><div><span>SESSION HISTORY</span><h2>死斗记录</h2></div><small>点击查看生命与爆发详情</small></div>
      <div className={styles.grid}>{sessions.map(session => <button key={session.match.matchId} onClick={() => navigate(`/matches/${session.match.matchId}`)}>
        <div><span>DM · {session.match.ruleset.toUpperCase()}</span><b>{session.score} pts</b></div><h3>{mapLabel(session.match.map)}</h3>
        <dl><div><dt>K/D</dt><dd>{session.kills}/{session.deaths}</dd></div><div><dt>KPM</dt><dd>{session.kpm.toFixed(2)}</dd></div><div><dt>STREAK</dt><dd>{session.streak}</dd></div><div><dt>BURST</dt><dd>{session.burst5}/{session.burst10}</dd></div></dl>
      </button>)}</div>
    </section>
  </div>;
}

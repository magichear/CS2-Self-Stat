// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api } from '../api';
import { mapLabel } from '../maps';
import type { DeathmatchOverviewResponse } from '../types';
import styles from './DeathmatchOverview.module.css';

interface Props {
  steamId: string;
}

export default function DeathmatchOverview({ steamId }: Props) {
  const navigate = useNavigate();
  const [dm, setDm] = useState<DeathmatchOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!steamId) return;
    setLoading(true);
    setError('');
    api.deathmatchOverview(steamId)
      .then(setDm)
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [steamId]);

  if (loading) return <div className={styles.empty}>加载死斗训练数据...</div>;
  if (error) return <div className={styles.empty}>数据加载失败：{error}</div>;
  if (!dm || dm.sessionCount === 0) return <div className={styles.empty}>暂无死斗训练记录</div>;

  const totalMinutes = dm.totalSessionSec / 60;
  const avgKpm = dm.totalKills / Math.max(1, dm.totalSessionSec) * 60;
  const avgDpm = dm.totalDamage / Math.max(1, dm.totalSessionSec) * 60;
  const avgKd = dm.totalDeaths > 0 ? dm.totalKills / dm.totalDeaths : dm.totalKills;
  const hsPct = dm.totalKills > 0 ? Math.round(dm.totalHeadshots / dm.totalKills * 100) : 0;
  const avgLife = dm.totalSpawns > 0 ? dm.totalAliveSec / dm.totalSpawns : 0;
  const highScoreSession = dm.sessions.reduce<(typeof dm.sessions)[number] | null>(
    (best, session) => !best || session.score > best.score ? session : best,
    null,
  );
  const chronological = [...dm.sessions]
    .reverse()
    .slice(-20)
    .map((session, index) => ({
      label: `#${index + 1}`,
      KPM: Number(session.kpm.toFixed(2)),
      KD: Number(session.kd.toFixed(2)),
    }));
  const mapData = dm.perMap.map(item => ({
    map: mapLabel(item.map),
    KPM: Number(item.avgKpm.toFixed(2)),
    DPM: Math.round(item.avgDpm),
  }));

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  return <div className={styles.page}>
    <header className={styles.hero}>
      <div>
        <span>DEATHMATCH TRAINING LOG</span>
        <h1>{dm.sessionCount} 次训练</h1>
        <p>{Math.round(totalMinutes)} 分钟 · KPM {avgKpm.toFixed(2)} · DPM {Math.round(avgDpm)}</p>
      </div>
      <div className={styles.heroScore}>
        <small>BEST SCORE</small>
        <strong>{highScoreSession?.score ?? 0}</strong>
        <span>{highScoreSession ? mapLabel(highScoreSession.map) : '—'}</span>
      </div>
    </header>

    <section className={styles.metrics}>
      <article><span>训练场次</span><b>{dm.sessionCount}</b><small>已完成死斗</small></article>
      <article><span>平均 KPM</span><b>{avgKpm.toFixed(2)}</b><small>每分钟击杀</small></article>
      <article><span>平均 DPM</span><b>{Math.round(avgDpm)}</b><small>每分钟伤害</small></article>
      <article><span>平均 K/D</span><b>{avgKd.toFixed(2)}</b><small>对枪效率</small></article>
      <article><span>HS%</span><b>{hsPct}%</b><small>爆头占比</small></article>
      <article><span>最高连杀</span><b>{dm.maxStreak}</b><small>单条生命</small></article>
      <article><span>最长生命</span><b>{Math.round(dm.maxLongestLife)}s</b><small>单次存活</small></article>
      <article><span>平均生命</span><b>{avgLife.toFixed(1)}s</b><small>存活质量</small></article>
    </section>

    <section className={styles.impact}>
      {[
        ['5s 2K', dm.totalBurst5_2],
        ['5s 3K', dm.totalBurst5_3],
        ['5s 4K+', dm.totalBurst5_4],
        ['10s 2K', dm.totalBurst10_2],
        ['10s 3K', dm.totalBurst10_3],
        ['10s 4K+', dm.totalBurst10_4],
        ['场均击杀', Math.round(dm.totalKills / Math.max(1, dm.sessionCount))],
        ['场均死亡', Math.round(dm.totalDeaths / Math.max(1, dm.sessionCount))],
        ['场均得分', Math.round(dm.totalScore / Math.max(1, dm.sessionCount))],
        ['总伤害', dm.totalDamage],
      ].map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}
    </section>

    <div className={styles.charts}>
      <section className={styles.panel}>
        <div className={styles.title}><span>COMBAT PACE</span><h2>KPM / K/D 趋势</h2></div>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={chronological}>
            <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/>
            <XAxis dataKey="label"/><YAxis yAxisId="left"/><YAxis yAxisId="right" orientation="right"/>
            <Tooltip/>
            <Line yAxisId="left" type="monotone" dataKey="KPM" stroke="#df6b35" strokeWidth={2.5}/>
            <Line yAxisId="right" type="monotone" dataKey="KD" stroke="#7557ed" strokeWidth={2.2}/>
          </LineChart>
        </ResponsiveContainer>
      </section>
      <section className={styles.panel}>
        <div className={styles.title}><span>MAP OUTPUT</span><h2>地图 KPM / DPM</h2></div>
        {mapData.length > 0 ? (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={mapData} layout="vertical">
              <CartesianGrid strokeDasharray="4 5" stroke="var(--border)"/>
              <XAxis type="number"/><YAxis type="category" dataKey="map" width={86}/><Tooltip/>
              <Bar dataKey="KPM" fill="#df6b35" radius={[0, 5, 5, 0]}/>
              <Bar dataKey="DPM" fill="#fac2a3" radius={[0, 5, 5, 0]}/>
            </BarChart>
          </ResponsiveContainer>
        ) : <div className={styles.noChart}>暂无地图数据</div>}
      </section>
    </div>

    <section className={styles.sessions}>
      <div className={styles.sectionTitle}>
        <div><span>SESSION HISTORY</span><h2>死斗记录</h2></div>
        <small>点击查看生命与爆发详情</small>
      </div>
      <div className={styles.grid}>{dm.sessions.map(session => <button key={session.matchId} onClick={() => navigate(`/matches/${session.matchId}`)}>
        <div><span>DM · {session.ruleset.toUpperCase()}</span><b>{session.score} pts</b></div>
        <h3>{mapLabel(session.map)}</h3>
        <time>{formatDate(session.startedAt)}</time>
        <dl>
          <div><dt>K/D</dt><dd>{session.kills}/{session.deaths}</dd></div>
          <div><dt>KPM</dt><dd>{session.kpm.toFixed(2)}</dd></div>
          <div><dt>DPM</dt><dd>{Math.round(session.dpm)}</dd></div>
          <div><dt>HS%</dt><dd>{Math.round(session.headshotPct)}%</dd></div>
          <div><dt>STREAK</dt><dd>{session.streak}</dd></div>
          <div><dt>时长</dt><dd>{Math.round(session.durationSeconds / 60)}m</dd></div>
        </dl>
      </button>)}</div>
    </section>
  </div>;
}

// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useNavigate } from 'react-router-dom';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import { calcHsPct, calcKd } from '../rating';
import type { MatchDetailResponse } from '../types';
import styles from './DeathmatchDetail.module.css';

interface Props { data: MatchDetailResponse; steamId?: string }

export default function DeathmatchDetail({ data, steamId: requestedSteamId }: Props) {
  const navigate = useNavigate();
  const { steamId: configSteamId } = useConfig();
  const steamId = requestedSteamId ?? configSteamId;
  const { match, matchPlayers } = data;
  const minutes = Math.max(1 / 60, match.durationSeconds / 60);
  const rows = matchPlayers.map(player => ({
    player,
    kd: calcKd(player.totalKills, player.totalDeaths),
    hs: calcHsPct(player.totalHeadshotKills, player.totalKills),
    kpm: player.totalKills / minutes,
    dpm: player.totalDamage / minutes,
  })).sort((a, b) => b.player.score - a.player.score);
  const me = rows.find(row => row.player.steamId === steamId) ?? rows[0];
  const selectedId = me?.player.steamId ?? steamId;
  const myLives = data.deathmatchLives.filter(life => life.steamId === selectedId);
  const bestLives = [...myLives].sort((a, b) => b.kills - a.kills || b.damage - a.damage || b.durationSeconds - a.durationSeconds).slice(0, 8);
  const ruleset = match.ruleset === 'ffa' ? 'FREE FOR ALL' : match.ruleset === 'team_dm' ? 'TEAM DEATHMATCH' : 'RESPAWN';
  const best = {
    score: Math.max(0, ...rows.map(row => row.player.score)),
    kills: Math.max(0, ...rows.map(row => row.player.totalKills)),
    deaths: Math.min(...rows.map(row => row.player.totalDeaths)),
    assists: Math.max(0, ...rows.map(row => row.player.totalAssists)),
    kd: Math.max(0, ...rows.map(row => row.kd)),
    kpm: Math.max(0, ...rows.map(row => row.kpm)),
    dpm: Math.max(0, ...rows.map(row => row.dpm)),
    hs: Math.max(0, ...rows.map(row => row.hs)),
    spawns: Math.min(...rows.map(row => row.player.dmSpawnCount)),
    streak: Math.max(0, ...rows.map(row => row.player.dmMaxKillStreak)),
    longest: Math.max(0, ...rows.map(row => row.player.dmLongestLifeSeconds)),
  };
  const hi = (value: number, maximum: number) => value === maximum && maximum > 0 ? styles.best : undefined;
  const lo = (value: number, minimum: number) => value === minimum ? styles.best : undefined;

  if (rows.length === 0) {
    return <div className={styles.page}>
      <button className={styles.back} onClick={() => navigate(-1)}>← 返回比赛列表</button>
      <div className={styles.emptyState}>
        <h1>{mapLabel(match.map)}</h1>
        <p>这场死斗没有可展示的玩家结算数据。</p>
      </div>
    </div>;
  }

  return <div className={styles.page}>
    <button className={styles.back} onClick={() => navigate(-1)}>← 返回比赛列表</button>
    <header className={styles.hero}>
      <div><span>DEATHMATCH SESSION · {ruleset}</span><h1>{mapLabel(match.map)}</h1>
        <p>{Math.round(match.durationSeconds / 60)} 分钟 · game_type {match.gameType} / game_mode {match.gameMode}</p></div>
      <div className={styles.modeMark}>DM</div>
    </header>

    {me && <section className={styles.snapshot}>
      <div className={styles.lead}><span>YOUR SCORE</span><strong>{me.player.score}</strong></div>
      <div><span>K / D</span><b>{me.player.totalKills} / {me.player.totalDeaths}</b></div>
      <div><span>KPM</span><b>{me.kpm.toFixed(2)}</b></div>
      <div><span>DPM</span><b>{Math.round(me.dpm)}</b></div>
      <div><span>最长连杀</span><b>{me.player.dmMaxKillStreak}</b></div>
      <div><span>最长存活</span><b>{Math.round(me.player.dmLongestLifeSeconds)}s</b></div>
    </section>}

    {me && <section className={styles.metricGrid}>
      <article><span>平均生命</span><b>{(me.player.dmAliveSeconds / Math.max(1, me.player.dmSpawnCount)).toFixed(1)}s</b><small>每次出生的平均存活时间</small></article>
      <article><span>每生命击杀</span><b>{(me.player.totalKills / Math.max(1, me.player.dmSpawnCount)).toFixed(2)}</b><small>生命利用效率</small></article>
      <article><span>每生命伤害</span><b>{Math.round(me.player.totalDamage / Math.max(1, me.player.dmSpawnCount))}</b><small>平均输出</small></article>
      <article><span>存活占比</span><b>{(me.player.dmAliveSeconds / Math.max(1, match.durationSeconds) * 100).toFixed(1)}%</b><small>会话内存活时间</small></article>
    </section>}

    <section className={styles.panel}>
      <div className={styles.title}><div><span>SESSION LEADERBOARD</span><h2>死斗排名</h2></div>
        <p>死斗不计算竞技 KAST、残局、补枪和回合多杀</p></div>
      <div className={styles.tableScroll}><table>
        <thead><tr><th>#</th><th>玩家</th><th>Score</th><th>K</th><th>D</th><th>A</th><th>K/D</th><th>KPM</th><th>DPM</th><th>HS%</th><th>重生</th><th>最长连杀</th><th>最长存活</th></tr></thead>
        <tbody>{rows.map(({ player, kd, hs, kpm, dpm }, index) => <tr key={player.steamId} className={player.steamId === steamId ? styles.me : ''}>
          <td><b>{index + 1}</b></td><td><strong>{player.name}</strong>{player.isBot && <small> BOT</small>}</td>
          <td className={`${styles.score} ${hi(player.score, best.score) ?? ''}`}>{player.score}</td><td className={hi(player.totalKills, best.kills)}>{player.totalKills}</td><td className={lo(player.totalDeaths, best.deaths)}>{player.totalDeaths}</td><td className={hi(player.totalAssists, best.assists)}>{player.totalAssists}</td>
          <td className={hi(kd, best.kd)}>{kd.toFixed(2)}</td><td className={hi(kpm, best.kpm)}>{kpm.toFixed(2)}</td><td className={hi(dpm, best.dpm)}>{Math.round(dpm)}</td><td className={hi(hs, best.hs)}>{hs}%</td>
          <td className={lo(player.dmSpawnCount, best.spawns)}>{player.dmSpawnCount}</td><td className={hi(player.dmMaxKillStreak, best.streak)}>{player.dmMaxKillStreak}</td><td className={hi(player.dmLongestLifeSeconds, best.longest)}>{Math.round(player.dmLongestLifeSeconds)}s</td>
        </tr>)}</tbody>
      </table></div>
    </section>

    {me && <div className={styles.analysisGrid}>
      <section className={styles.panel}>
        <div className={styles.title}><div><span>BURST FIREPOWER</span><h2>爆发击杀</h2></div><p>滚动时间窗口</p></div>
        <div className={styles.burstGrid}>
          <div><small>5 秒</small><span><b>{me.player.dmBurst5s2}</b> 2K</span><span><b>{me.player.dmBurst5s3}</b> 3K</span><span><b>{me.player.dmBurst5s4}</b> 4K+</span></div>
          <div><small>10 秒</small><span><b>{me.player.dmBurst10s2}</b> 2K</span><span><b>{me.player.dmBurst10s3}</b> 3K</span><span><b>{me.player.dmBurst10s4}</b> 4K+</span></div>
        </div>
      </section>
      <section className={styles.panel}>
        <div className={styles.title}><div><span>LIFE QUALITY</span><h2>最佳生命</h2></div><p>{myLives.length} 条生命记录</p></div>
        <div className={styles.lifeList}>{bestLives.map(life => <div key={life.lifeId}>
          <b>#{life.lifeIndex}</b><span>{life.kills} K</span><span>{life.damage} DMG</span><span>{life.durationSeconds.toFixed(1)}s</span><small>{life.endKind === 'death' ? '阵亡' : '结束时存活'}</small>
        </div>)}</div>
      </section>
    </div>}

    <section className={styles.cards}>
      <article><span>会话时长</span><b>{Math.round(match.durationSeconds / 60)} min</b></article>
      <article><span>总击杀</span><b>{matchPlayers.reduce((sum, player) => sum + player.totalKills, 0)}</b></article>
      <article><span>最高 Score</span><b>{rows[0]?.player.score ?? 0}</b></article>
      <article><span>最高连杀</span><b>{Math.max(0, ...matchPlayers.map(player => player.dmMaxKillStreak))}</b></article>
    </section>
  </div>;
}

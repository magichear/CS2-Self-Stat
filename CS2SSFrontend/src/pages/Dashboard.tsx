// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useEffect, useState } from 'react';
import { api } from '../api';
import { useConfig } from '../config';
import type { OverviewResponse, MatchWithStats } from '../types';
import { calcRating, calcAdr, calcKd, calcKda, calcHsPct, calcKast } from '../rating';
import { toPlayerMatchStats } from '../matchStats';
import StatCard from '../components/StatCard';
import RatingTrendChart from '../components/RatingTrendChart';
import MapPerformanceChart from '../components/MapPerformanceChart';
import RecentMatches from '../components/RecentMatches';
import DeathmatchOverview from '../components/DeathmatchOverview';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const { steamId } = useConfig();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [matches, setMatches] = useState<MatchWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'competitive' | 'deathmatch'>('competitive');

  useEffect(() => {
    setLoading(true);
    setError('');
    Promise.all([api.overview(), api.matchesWithStats(steamId)])
      .then(([overview, matchList]) => {
        setData(overview);
        setMatches(matchList);
      })
      .catch(err => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [steamId]);

  const competitiveMatches = matches.filter(match => match.modeFamily === 'competitive');
  const deathmatchMatches = matches.filter(match => match.modeFamily === 'deathmatch');
  const playerCompetitiveMatches = competitiveMatches.filter(match => Boolean(match.playerTeam || match.playerInitialTeam));

  useEffect(() => {
    if (!loading && competitiveMatches.length === 0 && deathmatchMatches.length > 0) {
      setMode('deathmatch');
    }
  }, [loading, competitiveMatches.length, deathmatchMatches.length]);

  if (loading) return <div className={styles.page}>加载中...</div>;
  if (error) return <div className={styles.page}>数据加载失败：{error}</div>;
  if (!data) return <div className={styles.page}>无数据</div>;

  const me = data.players.find(player => player.steamId === steamId);
  const aggregateRating = me
    ? calcRating(me.kills, me.deaths, me.assists, me.damage, me.headshots, me.totalRounds, me)
    : 0;
  const rating = playerCompetitiveMatches.length > 0
    ? playerCompetitiveMatches.reduce(
        (sum, match) => sum + (match.roundsPlayed > 0 ? toPlayerMatchStats(match).rating : 0),
        0,
      ) / playerCompetitiveMatches.length
    : aggregateRating;
  const adr = calcAdr(me?.damage ?? 0, me?.totalRounds ?? 0);
  const kd = calcKd(me?.kills ?? 0, me?.deaths ?? 0);
  const kda = calcKda(me?.kills ?? 0, me?.deaths ?? 0, me?.assists ?? 0);
  const hsPct = calcHsPct(me?.headshots ?? 0, me?.kills ?? 0);
  const kast = calcKast(me?.kastRounds ?? 0, me?.totalRounds ?? 0);

  return (
    <div className={styles.page}>
      <div className={styles.modeSwitch}>
        <button className={mode === 'competitive' ? styles.activeMode : ''} onClick={() => setMode('competitive')}>竞技档案 <small>{competitiveMatches.length}</small></button>
        <button className={mode === 'deathmatch' ? styles.activeDm : ''} onClick={() => setMode('deathmatch')}>死斗训练 <small>{deathmatchMatches.length}</small></button>
      </div>
      {mode === 'deathmatch'
        ? <DeathmatchOverview steamId={steamId} />
        : me ? <>
          <div className={styles.hero}>
            <div><span className={styles.eyebrow}>PLAYER DOSSIER</span><h1>{me.name}</h1></div>
            <div className={styles.heroRating}><small>OFFLINE RATING 2.0</small><strong>{rating.toFixed(2)}</strong></div>
          </div>

          <div className={styles.cards}>
            <StatCard label="总场次" value={me.matches} />
            <StatCard label="KAST" value={`${kast}%`} />
            <StatCard label="ADR" value={adr.toFixed(1)} />
            <StatCard label="场均K/D" value={kd.toFixed(2)} />
            <StatCard label="KDA" value={kda.toFixed(2)} />
            <StatCard label="KPR" value={(me.kills / Math.max(1, me.totalRounds)).toFixed(2)} />
            <StatCard label="HS%" value={`${hsPct}%`} />
            <StatCard label="残局" value={`${me.clutchesWon}/${me.clutchAttempts}`} />
          </div>

          <div className={styles.impactStrip}>
            <div><span>补枪击杀</span><b>{me.tradeKills}</b></div>
            <div><span>2K 回合</span><b>{me.multikill2}</b></div>
            <div><span>3K 回合</span><b>{me.multikill3}</b></div>
            <div><span>4K 回合</span><b>{me.multikill4}</b></div>
            <div><span>Ace</span><b>{me.multikill5}</b></div>
          </div>

          <div className={styles.charts}>
            <RatingTrendChart matches={playerCompetitiveMatches} steamId={me.steamId} />
            <MapPerformanceChart matches={playerCompetitiveMatches} steamId={me.steamId} />
          </div>

          <RecentMatches matches={playerCompetitiveMatches} steamId={me.steamId} />
        </> : <div className={styles.emptyMode}>暂无玩家 {steamId} 的竞技记录</div>}
    </div>
  );
}

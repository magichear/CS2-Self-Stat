import { useEffect, useState } from 'react';
import { api } from '../api';
import { useConfig } from '../config';
import type { OverviewResponse, MatchSummary } from '../types';
import { calcRating, calcAdr, calcKd, calcKda, calcHsPct } from '../rating';
import StatCard from '../components/StatCard';
import RatingTrendChart from '../components/RatingTrendChart';
import MapPerformanceChart from '../components/MapPerformanceChart';
import RecentMatches from '../components/RecentMatches';
import styles from './Dashboard.module.css';

export default function Dashboard() {
  const { steamId } = useConfig();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.overview(), api.matches()]).then(([ov, ms]) => {
      setData(ov);
      setMatches(ms);
      setLoading(false);
    });
  }, []);

  if (loading) return <div className={styles.page}>加载中...</div>;
  if (!data) return <div className={styles.page}>无数据</div>;

  const me = data.players.find(p => p.steamId === steamId);
  if (!me) return <div className={styles.page}>未找到玩家 {steamId}，请检查 config.json</div>;

  const rating = calcRating(me.kills, me.deaths, me.assists, me.damage, me.headshots, me.totalRounds);
  const adr = calcAdr(me.damage, me.totalRounds);
  const kd = calcKd(me.kills, me.deaths);
  const kda = calcKda(me.kills, me.deaths, me.assists);
  const hsPct = calcHsPct(me.headshots, me.kills);

  return (
    <div className={styles.page}>
      <h1>总览 — {me.name}</h1>

      <div className={styles.cards}>
        <StatCard label="总场次" value={me.matches} />
        <StatCard label="Rating" value={rating.toFixed(2)} rating={rating} />
        <StatCard label="ADR" value={adr.toFixed(1)} />
        <StatCard label="场均K/D" value={kd.toFixed(2)} />
        <StatCard label="场均KDA" value={kda.toFixed(2)} />
        <StatCard label="KPR" value={(me.kills / Math.max(1, me.totalRounds)).toFixed(2)} />
        <StatCard label="场均HS%" value={`${hsPct}%`} />
        <StatCard label="场均伤害" value={Math.round(me.damage / me.matches)} />
      </div>

      <div className={styles.charts}>
        <RatingTrendChart matches={matches} steamId={me.steamId} />
        <MapPerformanceChart matches={matches} steamId={me.steamId} />
      </div>

      <RecentMatches matches={matches} steamId={me.steamId} />
    </div>
  );
}

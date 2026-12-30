// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useConfig } from '../config';
import { mapLabel } from '../maps';
import { matchResult, orientedScore, toPlayerMatchStats } from '../matchStats';
import { resultColor } from '../result';
import type { MatchResult, MatchWithStats } from '../types';
import styles from './MatchList.module.css';

type WlFilter = 'all' | MatchResult;

export default function MatchList() {
  const { steamId } = useConfig();
  const [matches, setMatches] = useState<MatchWithStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mapFilter, setMapFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState('all');
  const [wlFilter, setWlFilter] = useState<WlFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [deleteError, setDeleteError] = useState('');
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setMatches(await api.matchesWithStats(steamId));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [steamId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => setPage(1), [mapFilter, modeFilter, wlFilter, dateFrom, dateTo, pageSize]);

  if (loading) return <div className={styles.page}>加载中...</div>;
  if (error) return <div className={styles.page}>数据加载失败：{error}</div>;

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const maps = [...new Set(matches.map(match => match.map))].sort((a, b) => mapLabel(a).localeCompare(mapLabel(b)));
  const fromTime = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : Number.NEGATIVE_INFINITY;
  const toTime = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Number.POSITIVE_INFINITY;
  const filtered = matches.filter(match => {
    const timestamp = new Date(match.startedAt).getTime();
    const wl = matchResult(match);
    return (mapFilter === 'all' || match.map === mapFilter)
      && (modeFilter === 'all' || match.modeFamily === modeFilter)
      && (wlFilter === 'all' || wl === wlFilter)
      && timestamp >= fromTime && timestamp <= toTime;
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const allFilteredSelected = filtered.length > 0 && filtered.every(match => selected.has(match.matchId));

  const clearFilters = () => {
    setMapFilter('all');
    setModeFilter('all');
    setWlFilter('all');
    setDateFrom('');
    setDateTo('');
  };

  const toggleSelect = (id: number) => setSelected(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(match => match.matchId)));
    }
  };

  const cancelDelete = () => {
    setDeleting(false);
    setSelected(new Set());
    setDeleteError('');
  };

  const handleDelete = async () => {
    if (selected.size === 0) return;
    setDeleteError('');
    try {
      await api.deleteMatches([...selected]);
      setSelected(new Set());
      setDeleting(false);
      await load();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div><span>MATCH ARCHIVE</span><h1>比赛列表</h1></div>
        <div className={styles.headingActions}>
          <b>{filtered.length} / {matches.length} 局</b>
          {deleting ? (
            <>
              <span className={styles.selectedCount}>已选 {selected.size} 局</span>
              <button className={styles.dangerButton} disabled={selected.size === 0} onClick={() => void handleDelete()}>确认删除</button>
              <button className={styles.cancelButton} onClick={cancelDelete}>取消</button>
            </>
          ) : (
            <button className={styles.deleteButton} onClick={() => { setDeleting(true); setSelected(new Set()); setDeleteError(''); }}>管理记录</button>
          )}
        </div>
      </div>
      {deleteError && <div className={styles.errorBanner}>删除失败：{deleteError}</div>}
      <div className={styles.filters}>
        <label><span>地图</span><select value={mapFilter} onChange={event => setMapFilter(event.target.value)}><option value="all">全部地图</option>{maps.map(map => <option value={map} key={map}>{mapLabel(map)}</option>)}</select></label>
        <label><span>模式</span><select value={modeFilter} onChange={event => setModeFilter(event.target.value)}><option value="all">全部模式</option><option value="competitive">竞技</option><option value="deathmatch">死斗</option></select></label>
        <label><span>结果</span><select value={wlFilter} onChange={event => setWlFilter(event.target.value as WlFilter)}><option value="all">全部结果</option><option value="W">胜 W</option><option value="L">负 L</option><option value="D">平 D</option></select></label>
        <label><span>开始日期</span><input type="date" value={dateFrom} max={dateTo || undefined} onChange={event => setDateFrom(event.target.value)} /></label>
        <label><span>结束日期</span><input type="date" value={dateTo} min={dateFrom || undefined} onChange={event => setDateTo(event.target.value)} /></label>
        <button onClick={clearFilters}>重置</button>
      </div>
      <div className={styles.tableWrap}><table>
        <thead>
          <tr>
            {deleting && <th className={styles.checkCell}><input type="checkbox" aria-label="全选" checked={allFilteredSelected} onChange={toggleSelectAll} /></th>}
            <th className={styles.wlCell}>结果</th>
            <th>地图</th>
            <th>日期</th>
            <th>比分</th>
            <th>回合</th>
            <th>K/D/A</th>
            <th>ADR</th>
            <th>Rating</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {paged.map(match => {
            const s = toPlayerMatchStats(match);
            const deathmatch = match.modeFamily === 'deathmatch';
            const wl = matchResult(match);
            const hasPlayer = Boolean(match.playerTeam || match.playerInitialTeam);
            const [playerWins, opponentWins] = hasPlayer ? orientedScore(match) : [match.teamAScore, match.teamBScore];
            const rcls = s.rating >= 1.1 ? 'high' : s.rating >= 0.9 ? 'mid' : 'low';
            return (
              <tr key={match.matchId} className={deleting && selected.has(match.matchId) ? styles.selectedRow : ''} onClick={() => { if (deleting) toggleSelect(match.matchId); }}>
                {deleting && <td className={styles.checkCell} onClick={event => event.stopPropagation()}><input type="checkbox" aria-label={`选择比赛 ${match.matchId}`} checked={selected.has(match.matchId)} onChange={() => toggleSelect(match.matchId)} /></td>}
                <td className={styles.wlCell} style={{ color: resultColor(wl) }}>{wl ?? '—'}</td>
                <td>{mapLabel(match.map)} {deathmatch && <small style={{ color: '#df6b35', fontWeight: 800 }}>DM</small>}</td>
                <td style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{formatDate(match.startedAt)}</td>
                <td>
                  {deathmatch
                    ? (hasPlayer ? <b>{s.score} pts</b> : <span className={styles.muted}>—</span>)
                    : <>
                      <span style={{ color: 'var(--win)', fontWeight: 600 }}>{playerWins}</span>
                      <span style={{ color: 'var(--text-secondary)' }}> : </span>
                      <span style={{ color: 'var(--lose)', fontWeight: 600 }}>{opponentWins}</span>
                    </>}
                </td>
                <td>{deathmatch ? `${Math.round((s.durationSeconds ?? 0) / 60)}m` : match.roundsPlayed}</td>
                <td>{hasPlayer ? `${s.kills}/${s.deaths}/${s.assists}` : <span className={styles.muted}>无玩家数据</span>}</td>
                <td>{hasPlayer ? (deathmatch ? `${Math.round(s.adr)} DPM` : s.adr.toFixed(1)) : '—'}</td>
                <td>{hasPlayer ? (deathmatch ? `${s.kpr.toFixed(2)} KPM` : <span className={`rating ${rcls}`}>{s.rating.toFixed(2)}</span>) : '—'}</td>
                <td><button className="btn" onClick={event => { event.stopPropagation(); navigate(`/matches/${match.matchId}`); }}>详情</button></td>
              </tr>
            );
          })}
          {paged.length === 0 && <tr><td colSpan={deleting ? 10 : 9} className={styles.empty}>没有符合条件的比赛</td></tr>}
        </tbody>
      </table></div>
      <div className={styles.pagination}>
        <label>每页 <select value={pageSize} onChange={event => setPageSize(Number(event.target.value))}><option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select></label>
        <div><button disabled={currentPage <= 1} onClick={() => setPage(1)}>«</button><button disabled={currentPage <= 1} onClick={() => setPage(value => value - 1)}>‹</button><span>第 {currentPage} / {totalPages} 页</span><button disabled={currentPage >= totalPages} onClick={() => setPage(value => value + 1)}>›</button><button disabled={currentPage >= totalPages} onClick={() => setPage(totalPages)}>»</button></div>
      </div>
    </div>
  );
}

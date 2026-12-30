// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// CS2 回合结束原因枚举，来自 CounterStrikeSharp RoundEndReason
// https://github.com/roflmuffin/CounterStrikeSharp/blob/main/managed/CounterStrikeSharp.API/Modules/Entities/Constants/RoundEndReason.cs

const REASON_MAP: Record<number, string> = {
  0: '未知',
  1: '炸弹爆炸',
  4: 'T成功逃脱',
  5: 'CT阻止逃脱',
  6: '逃脱T被消灭',
  7: '拆弹成功',
  8: 'CT胜利',
  9: 'T胜利',
  10: '平局',
  11: '人质全救',
  12: '目标保护',
  13: '人质未救',
  14: 'T未逃脱',
  16: '游戏开始',
  17: 'T投降',
  18: 'CT投降',
  19: 'T已下包',
  20: 'CT接触人质',
  21: '生存胜利',
  22: '生存平局',
};

export function roundEndReasonLabel(code: number | null): string {
  if (code === null) return '—';
  return REASON_MAP[code] ?? `未知(${code})`;
}

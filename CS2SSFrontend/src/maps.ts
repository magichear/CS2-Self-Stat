// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
// CS2 地图名 → 中文名映射
// 数据来源: CS:GO/CS2 官方中文译名
// https://wiki.biligame.com/csgo/地图概览

const MAP_NAMES: Record<string, string> = {
  // 服役/优先竞技地图
  'de_dust2': '炙热沙城 II',
  'de_anubis': '阿努比斯',
  'de_inferno': '炼狱小镇',
  'de_mirage': '荒漠迷城',
  'de_nuke': '核子危机',
  'de_vertigo': '殒命大厦',
  'de_ancient': '远古遗迹',
  // 非优先竞技地图
  'de_overpass': '死亡游乐园',
  'cs_office': '办公室',
  'cs_italy': '意大利小镇',
  // 其他常见地图
  'de_train': '列车停放站',
  'de_cache': '死城之谜',
  'de_cbble': '古堡激战',
  'de_canals': '运河激战',
  'de_shortdust': '短途沙城',
  'de_shortnuke': '短时核武',
  'de_basalt': '玄武岩',
  'de_iris': '鸢尾花',
  'de_thera': '锡拉岛',
  'de_whistle': '哨笛',
  'de_memento': '遗尘',
  'de_edin': '爱丁堡',
  'de_palais': '宫殿',
  'de_mills': '纺织坊',
  'de_assembly': '装配车间',
  'ar_shoots': '山林小寨',
  'ar_baggage': '行李仓库',
};

export function mapLabel(name: string): string {
  return MAP_NAMES[name] ?? name;
}

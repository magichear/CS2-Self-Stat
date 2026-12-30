// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import styles from './StatCard.module.css';

interface Props {
  label: string;
  value: string | number;
  sub?: string;
  rating?: number;
}

export default function StatCard({ label, value, sub, rating }: Props) {
  let ratingClass = '';
  if (rating !== undefined) {
    if (rating >= 1.1) ratingClass = 'high';
    else if (rating >= 0.9) ratingClass = 'mid';
    else ratingClass = 'low';
  }

  return (
    <div className={`card ${styles.card}`}>
      <div className="stat-label">{label}</div>
      <div className={`stat-value ${rating !== undefined ? `rating ${ratingClass}` : ''}`}>{value}</div>
      {sub && <div className={styles.sub}>{sub}</div>}
    </div>
  );
}

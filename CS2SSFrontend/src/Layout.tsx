// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
import { NavLink, Outlet } from 'react-router-dom';
import styles from './Layout.module.css';

export default function Layout() {
  return (
    <div className={styles.layout}>
      <nav className={styles.sidebar}>
        <div className={styles.logo}>CS2 <span>Self Stat</span></div>
        <NavLink to="/" end className={({ isActive }) => `${styles['nav-link']} ${isActive ? styles.active : ''}`}>总览</NavLink>
        <NavLink to="/matches" className={({ isActive }) => `${styles['nav-link']} ${isActive ? styles.active : ''}`}>比赛列表</NavLink>
      </nav>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}

import { useState } from 'react';
import Agents from './components/Agents';
import type { Tab } from './components/Chrome';
import Overview from './components/Overview';
import './components/Expo.css';

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  return tab === 'overview' ? <Overview onTab={setTab} /> : <Agents onTab={setTab} />;
}

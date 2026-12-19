import { useState } from 'react';
import Agents from './components/Agents';
import type { Tab } from './components/Chrome';
import Overview from './components/Overview';
import './components/Expo.css';

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [visit, setVisit] = useState(0);  // the HAI logo on the agents page opens a fresh home screen
  return tab === 'overview'
    ? <Overview key={visit} onTab={setTab} startHome={visit > 0} />
    : <Agents onTab={setTab} onHome={() => { setVisit(value => value + 1); setTab('overview'); }} />;
}

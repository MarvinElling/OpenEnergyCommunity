import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { useStore } from './state.ts';
import './styles.css';

const root = document.getElementById('root');
if (root === null) throw new Error('Wurzelelement #root fehlt');

void useStore.getState().load('./dachflaechen.geojson');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

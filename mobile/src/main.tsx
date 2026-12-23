import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { IS_NATIVE } from './native';
import './styles/classical.css';
import './styles/app.css';
import './styles/modern.css';
import './styles/lamplit.css';
import './styles/headache.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

if ('serviceWorker' in navigator && import.meta.env.PROD && !IS_NATIVE) {
  addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}

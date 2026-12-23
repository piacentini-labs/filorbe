import { createRoot } from 'react-dom/client';
import './styles/index.css';
import App from './App';

// Thème mémorisé appliqué avant le premier rendu (évite le flash) ; la valeur de référence vient de la base.
try {
  const t = localStorage.getItem('theme');
  const dark = t === 'dark' || ((t === null || t === 'system') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
} catch { /* stockage indisponible */ }

createRoot(document.getElementById('root')!).render(<App />);

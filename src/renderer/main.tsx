import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadTheme } from './lib/prefs';
import './styles/palette.css';
import './styles/app.css';

document.documentElement.dataset.theme = loadTheme();

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}

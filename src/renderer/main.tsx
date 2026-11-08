import { createRoot } from 'react-dom/client';
import { App } from './App';
import { loadTheme } from './lib/prefs';
import { applyTheme } from './lib/theme';
import './styles/palette.css';
import './styles/app.css';

applyTheme(loadTheme());

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(<App />);
}

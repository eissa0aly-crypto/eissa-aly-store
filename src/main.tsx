import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyTheme, getStoredTheme } from './theme/themeEngine';
import { applyFonts, getStoredFonts } from './theme/fontEngine';

// Apply locally cached theme and fonts before first React paint to prevent flash
applyTheme(getStoredTheme());
applyFonts(getStoredFonts());

createRoot(document.getElementById('root')!).render(<App />);

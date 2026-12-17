import { createRoot } from 'react-dom/client';
import App from './App';
import { prewarmHands } from './game/handPoses';
import './styles.css';

// The gloved hands and boots take a couple of seconds to build: start on them now, off the main
// thread, so they're ready by the time a match starts
void prewarmHands().catch(() => {}); // deployment reports a failure in the menu

// Note: no <StrictMode> on purpose – it mounts components twice in development,
// which would create two WebGL game engines for one network connection.
createRoot(document.getElementById('root')!).render(<App />);

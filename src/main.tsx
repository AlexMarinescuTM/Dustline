import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// Note: no <StrictMode> on purpose – it mounts components twice in development,
// which would create two WebGL game engines for one network connection.
createRoot(document.getElementById('root')!).render(<App />);

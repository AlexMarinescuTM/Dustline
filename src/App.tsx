import { useCallback, useState } from 'react';
import { GameView } from './components/GameView';
import { MainMenu, type PlayMode, type Settings } from './components/MainMenu';
import { Network, type Welcome } from './game/Network';

const STORAGE_KEY = 'dustline-settings';
const DEFAULTS: Settings = { name: '', sensitivity: 1, volume: 0.7, server: '' };

function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

function saveSettings(s: Settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable – settings just won't persist */
  }
}

type Screen = { kind: 'menu'; error?: string } | { kind: 'game'; net: Network; welcome: Welcome };

export default function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [settings, setSettings] = useState(loadSettings);
  const [connecting, setConnecting] = useState(false);
  const [mode, setMode] = useState<PlayMode>('offline');

  const changeSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const deploy = async (s: Settings, m: PlayMode) => {
    changeSettings(s);
    setMode(m);
    setConnecting(true);
    try {
      // Offline always uses the page's own host; the saved address is only for Play Online.
      const { net, welcome } = await Network.connect(s.name, m === 'online' ? s.server : '');
      setScreen({ kind: 'game', net, welcome });
    } catch (e) {
      setScreen({ kind: 'menu', error: e instanceof Error ? e.message : String(e) });
    } finally {
      setConnecting(false);
    }
  };

  const exit = useCallback(
    (error?: string) => {
      if (screen.kind === 'game') screen.net.close();
      setScreen({ kind: 'menu', error });
    },
    [screen],
  );

  if (screen.kind === 'game') {
    return (
      <GameView
        net={screen.net}
        welcome={screen.welcome}
        options={{ sensitivity: settings.sensitivity, volume: settings.volume }}
        onExit={exit}
      />
    );
  }
  return (
    <MainMenu
      settings={settings}
      mode={mode}
      connecting={connecting}
      error={screen.error}
      onChange={changeSettings}
      onDeploy={deploy}
    />
  );
}

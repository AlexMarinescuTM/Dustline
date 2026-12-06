import { useCallback, useState } from 'react';
import { GameView } from './components/GameView';
import { MainMenu, type Settings } from './components/MainMenu';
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

  const deploy = async (s: Settings) => {
    setSettings(s);
    saveSettings(s);
    setConnecting(true);
    try {
      const { net, welcome } = await Network.connect(s.name, s.server);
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
  return <MainMenu settings={settings} connecting={connecting} error={screen.error} onDeploy={deploy} />;
}

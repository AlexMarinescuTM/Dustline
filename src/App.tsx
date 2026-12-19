import { useCallback, useEffect, useState } from 'react';
import { GameView } from './components/GameView';
import { MainMenu, type PlayMode, type Settings } from './components/MainMenu';
import { DEFAULT_BINDINGS, DEFAULT_TOGGLES, parseBindings, parseToggles } from './game/controls';
import {
  CROSSHAIR_COLOR_DEFAULT,
  CROSSHAIR_DEFAULT,
  CROSSHAIR_TYPE_DEFAULT,
  parseCrosshairColor,
  parseCrosshairSize,
  parseCrosshairType,
} from './game/crosshair';
import { FOV_DEFAULT, parseFov } from './game/fov';
import { DEFAULT_GRAPHICS, parseGraphics } from './game/graphics';
import { DEFAULT_HITMARKER, parseHitmarker } from './game/hitmarker';
import { Network, type Welcome } from './game/Network';
import { handPartCount, prewarmHands } from './game/handPoses';
import { loadWeaponLooks } from './game/rifleLook';
import { loadMp5Look } from './game/mp5Model';
import { loadShotgunLook } from './game/shotgunModel';
import { loadSoldierLook } from './game/soldierLook';
import { DEFAULT_BOTS, DEFAULT_PRIMARY, DEFAULT_RULES, isPrimaryId, parseBotList, parseMatchRules, type BotSkill } from '../shared/constants';

const STORAGE_KEY = 'dustline-settings';
const DEFAULTS: Settings = {
  name: '',
  sensitivity: 1,
  volume: 0.7,
  menuMusicVolume: 0.45,
  fov: FOV_DEFAULT,
  crosshairType: CROSSHAIR_TYPE_DEFAULT,
  crosshairColor: CROSSHAIR_COLOR_DEFAULT,
  crosshairSize: CROSSHAIR_DEFAULT,
  hitmarker: { ...DEFAULT_HITMARKER },
  server: '',
  bots: Array<BotSkill>(DEFAULT_BOTS).fill('medium'),
  match: { ...DEFAULT_RULES },
  bindings: { ...DEFAULT_BINDINGS },
  toggles: { ...DEFAULT_TOGGLES },
  graphics: { ...DEFAULT_GRAPHICS },
  primary: DEFAULT_PRIMARY,
};

function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    // Older saves have no bot list, match rules, key bindings, toggles, FOV, crosshair type, color or
    // size, hitmarker options, or graphics, and a hand-edited one may be invalid
    return {
      ...DEFAULTS,
      ...saved,
      menuMusicVolume: typeof saved?.menuMusicVolume === 'number' && Number.isFinite(saved.menuMusicVolume)
        ? Math.max(0, Math.min(1, saved.menuMusicVolume)) : DEFAULTS.menuMusicVolume,
      bots: parseBotList(saved?.bots) ?? DEFAULTS.bots,
      match: parseMatchRules(saved?.match) ?? { ...DEFAULT_RULES },
      bindings: parseBindings(saved?.bindings),
      toggles: parseToggles(saved?.toggles),
      fov: parseFov(saved?.fov),
      crosshairType: parseCrosshairType(saved?.crosshairType),
      crosshairColor: parseCrosshairColor(saved?.crosshairColor),
      crosshairSize: parseCrosshairSize(saved?.crosshairSize),
      hitmarker: parseHitmarker(saved?.hitmarker),
      graphics: parseGraphics(saved?.graphics),
      primary: isPrimaryId(saved?.primary) ? saved.primary : DEFAULT_PRIMARY,
    };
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
  // Weapon and soldier finishes (rifleLook.ts, soldierLook.ts) load while you're in the menu; a match waits for them
  useEffect(() => {
    void loadWeaponLooks();
    void loadMp5Look();
    void loadShotgunLook();
    void loadSoldierLook();
  }, []);
  const [connecting, setConnecting] = useState('');
  const [mode, setMode] = useState<PlayMode>('offline');

  const changeSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  const deploy = async (s: Settings, m: PlayMode) => {
    changeSettings(s);
    setMode(m);
    setConnecting('Preparing…');
    try {
      await Promise.all([
        prewarmHands((n) => setConnecting(n === handPartCount ? 'Preparing…' : `Preparing ${Math.floor(100 * n / handPartCount)}%`)),
        loadWeaponLooks(), loadMp5Look(), loadShotgunLook(), loadSoldierLook(),
      ]);
      setConnecting('Connecting…');
      // Offline always uses the page's own host; the saved address is only for Play Online.
      // Bot and match choices go with Play Offline only; an online server keeps its own setup.
      const joining = m === 'online' ? Network.connect(s.name, s.server, undefined, undefined, s.primary) : Network.connect(s.name, '', s.bots, s.match, s.primary);
      const { net, welcome } = await joining;
      setScreen({ kind: 'game', net, welcome });
    } catch (e) {
      setScreen({ kind: 'menu', error: e instanceof Error ? e.message : String(e) });
    } finally {
      setConnecting('');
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
        options={{
          sensitivity: settings.sensitivity,
          volume: settings.volume,
          fov: settings.fov,
          bindings: settings.bindings,
          toggles: settings.toggles,
          graphics: settings.graphics,
          hitmarker: settings.hitmarker,
          primary: settings.primary,
        }}
        onLoadout={(primary) => changeSettings({ ...settings, primary })}
        crosshairType={settings.crosshairType}
        crosshairColor={settings.crosshairColor}
        crosshairSize={settings.crosshairSize}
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

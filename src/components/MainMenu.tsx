import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  BOT_NAMES,
  BOT_SKILLS,
  KILL_LIMIT,
  MATCH_TIME,
  MAX_BOTS,
  MAX_PLAYERS,
  MIN_BOTS,
  type BotSkill,
} from '../../shared/constants';
import { Controls } from './Hud';

export interface Settings {
  name: string;
  sensitivity: number;
  volume: number;
  server: string;
  /** Difficulty per bot; the length is the bot count. Sent with Play Offline. */
  bots: BotSkill[];
}

const SKILL_LABELS: Record<BotSkill, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/**
 * offline: the game server on this computer or the local network (the page's own host).
 * online: a server at an address the player types in.
 */
export type PlayMode = 'offline' | 'online';

type OptionView = 'controls' | 'sensitivity' | 'volume';
type View = PlayMode | OptionView | 'exit';

const OPTIONS: { view: OptionView; label: string }[] = [
  { view: 'controls', label: 'Controls' },
  { view: 'sensitivity', label: 'Mouse Sensitivity' },
  { view: 'volume', label: 'Volume' },
];

interface Props {
  settings: Settings;
  /** The play mode used last. The menu opens on it, and `error` is shown there. */
  mode: PlayMode;
  connecting: boolean;
  error?: string;
  /** Called on every settings change, so options are saved straight away. */
  onChange: (s: Settings) => void;
  onDeploy: (s: Settings, mode: PlayMode) => void;
}

/** The Up and Down arrows move between menu entries, like a console game menu. */
function arrowNav(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  const step = e.key === 'ArrowDown' ? 1 : -1;
  const next = i < 0 ? (step > 0 ? 0 : items.length - 1) : (i + step + items.length) % items.length;
  items[next]?.focus();
}

function Callsign({ value, onChange }: { value: string; onChange: (name: string) => void }) {
  return (
    <label>
      Callsign
      <input autoFocus maxLength={16} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Soldier" />
    </label>
  );
}

/** Easy / Medium / Hard buttons. `value` null: no button is lit (e.g. "All" when the bots differ). */
function SkillPicker({ value, label, onChange }: { value: BotSkill | null; label: string; onChange: (s: BotSkill) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {BOT_SKILLS.map((k) => (
        <button
          key={k}
          type="button"
          aria-pressed={value === k}
          className={`seg-btn ${k}${value === k ? ' on' : ''}`}
          onClick={() => onChange(k)}
        >
          {SKILL_LABELS[k]}
        </button>
      ))}
    </div>
  );
}

function BotSetup({ bots, onChange }: { bots: BotSkill[]; onChange: (bots: BotSkill[]) => void }) {
  const all = bots.every((b) => b === bots[0]) ? bots[0] : null;
  const setCount = (n: number) => {
    const count = Math.min(MAX_BOTS, Math.max(MIN_BOTS, n));
    // A new bot gets the same difficulty as the last one
    const extra = Array<BotSkill>(Math.max(0, count - bots.length)).fill(bots[bots.length - 1]);
    onChange([...bots.slice(0, count), ...extra]);
  };
  return (
    <div className="bots">
      <div className="bots-head">
        <div className="bots-field">
          <span className="field-label">Bots</span>
          <div className="stepper">
            <button type="button" aria-label="Fewer bots" disabled={bots.length <= MIN_BOTS} onClick={() => setCount(bots.length - 1)}>
              −
            </button>
            <b aria-live="polite">{bots.length}</b>
            <button type="button" aria-label="More bots" disabled={bots.length >= MAX_BOTS} onClick={() => setCount(bots.length + 1)}>
              +
            </button>
          </div>
        </div>
        <div className="bots-field">
          <span className="field-label">All bots</span>
          <SkillPicker value={all} label="Difficulty for all bots" onChange={(s) => onChange(bots.map(() => s))} />
        </div>
      </div>
      <div className="bot-list">
        {bots.map((skill, i) => (
          <div className="bot-row" key={i}>
            <span className="bot-name">{BOT_NAMES[i]}</span>
            <SkillPicker
              value={skill}
              label={`Difficulty for ${BOT_NAMES[i]}`}
              onChange={(s) => onChange(bots.map((b, j) => (j === i ? s : b)))}
            />
          </div>
        ))}
      </div>
      <p className="note">
        Friends who join take a bot's place. Your bot choices apply when you start a match on an empty server.
      </p>
    </div>
  );
}

export function MainMenu({ settings, mode, connecting, error, onChange, onDeploy }: Props) {
  const [view, setView] = useState<View>(mode);
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const optionsOpen = OPTIONS.some((o) => o.view === view);
  const errorBox = view === mode && error ? <div className="error">{error}</div> : null;

  const play = (m: PlayMode) => (e: FormEvent) => {
    e.preventDefault();
    onDeploy({ ...settings, name: settings.name.trim() || 'Soldier' }, m);
  };

  const exit = () => {
    setView('exit');
    // Browsers only allow this for windows a script opened; otherwise the Exit panel explains.
    window.close();
  };

  const itemClass = (v: View, extra = '') => `menu-item${extra}${view === v ? ' active' : ''}`;

  let panel: ReactNode;
  switch (view) {
    case 'offline':
      panel = (
        <form className="panel menu-panel" onSubmit={play('offline')}>
          <h2>Play Offline</h2>
          <p className="lead">
            Play on the game server running on this computer or your local network. No internet needed.
          </p>
          <Callsign value={settings.name} onChange={(name) => set({ name })} />
          <BotSetup bots={settings.bots} onChange={(bots) => set({ bots })} />
          {errorBox}
          <button className="btn" type="submit" disabled={connecting}>
            {connecting ? 'Connecting…' : 'Deploy'}
          </button>
        </form>
      );
      break;
    case 'online':
      panel = (
        <form className="panel menu-panel" onSubmit={play('online')}>
          <h2>Play Online</h2>
          <p className="lead">Join a game server on another computer, for example a friend's server over the internet.</p>
          <Callsign value={settings.name} onChange={(name) => set({ name })} />
          <label>
            Server address
            <input
              value={settings.server}
              onChange={(e) => set({ server: e.target.value })}
              placeholder="host:port, e.g. 203.0.113.5:3001"
            />
          </label>
          {errorBox}
          <button className="btn" type="submit" disabled={connecting || !settings.server.trim()}>
            {connecting ? 'Connecting…' : 'Connect'}
          </button>
          <div className="info">
            <h3>Playing with friends</h3>
            <p>
              Everyone opens the same address the host uses – on a LAN that's the host's IP, e.g.{' '}
              <code>http://192.168.1.20:5173</code>. Empty slots are filled with bots, so you can also play solo.
            </p>
            <h3>Hosting a game online</h3>
            <p>
              The host runs <code>npm run build</code> and <code>npm start</code>, then forwards port 3001 on their
              router or exposes it with a tunnel such as ngrok or Cloudflare Tunnel.
            </p>
          </div>
        </form>
      );
      break;
    case 'controls':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Controls</h2>
          <Controls />
        </div>
      );
      break;
    case 'sensitivity':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Mouse Sensitivity</h2>
          <label>
            Sensitivity <em>{settings.sensitivity.toFixed(2)}</em>
            <input
              type="range"
              min={0.2}
              max={3}
              step={0.05}
              value={settings.sensitivity}
              onChange={(e) => set({ sensitivity: Number(e.target.value) })}
            />
          </label>
          <p className="lead">Higher values turn faster. Changes are saved automatically.</p>
        </div>
      );
      break;
    case 'volume':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Volume</h2>
          <label>
            Volume <em>{Math.round(settings.volume * 100)}%</em>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              onChange={(e) => set({ volume: Number(e.target.value) })}
            />
          </label>
          <p className="lead">Changes are saved automatically.</p>
        </div>
      );
      break;
    case 'exit':
      panel = (
        <div className="panel menu-panel">
          <h2>Exit</h2>
          <p className="lead">
            Browsers only let a page close windows it opened itself, so close this tab to leave the game.
          </p>
        </div>
      );
      break;
  }

  return (
    <div className="menu">
      <div className="menu-bg" />
      <div className="menu-inner">
        <header>
          <div className="logo">
            <span>DUST</span>LINE
          </div>
          <div className="subtitle">
            FREE FOR ALL · UP TO {MAX_PLAYERS} PLAYERS · FIRST TO {KILL_LIMIT} KILLS OR {MATCH_TIME / 60} MINUTES
          </div>
        </header>

        <div className="menu-main">
          <nav className="menu-nav" aria-label="Main menu" onKeyDown={arrowNav}>
            <button type="button" className={itemClass('offline')} onClick={() => setView('offline')}>
              Play Offline
            </button>
            <button type="button" className={itemClass('online')} onClick={() => setView('online')}>
              Play Online
            </button>
            <button
              type="button"
              className={`menu-item${optionsOpen ? ' open' : ''}`}
              aria-expanded={optionsOpen}
              onClick={() => setView('controls')}
            >
              Options
            </button>
            {optionsOpen &&
              OPTIONS.map((o) => (
                <button key={o.view} type="button" className={itemClass(o.view, ' sub')} onClick={() => setView(o.view)}>
                  {o.label}
                </button>
              ))}
            <button type="button" className={itemClass('exit', ' exit')} onClick={exit}>
              Exit
            </button>
            <div className="menu-hint">↑ ↓ move · Enter select</div>
          </nav>

          {/* key: remount on every switch, so the panel animates in and the callsign gets focus */}
          <div key={view} className="menu-panel-host">
            {panel}
          </div>
        </div>
      </div>
    </div>
  );
}

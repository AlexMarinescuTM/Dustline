import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import {
  BOT_NAMES,
  BOT_SKILLS,
  MAX_BOTS,
  MAX_KILL_LIMIT,
  MAX_MATCH_MINUTES,
  MAX_PLAYERS,
  MIN_BOTS,
  MIN_KILL_LIMIT,
  MIN_MATCH_MINUTES,
  parseMatchRules,
  type BotSkill,
  type MatchRules,
  type PrimaryId,
} from '../../shared/constants';
import {
  ACTIONS,
  DEFAULT_BINDINGS,
  DEFAULT_TOGGLES,
  RESERVED,
  TOGGLE_ACTIONS,
  actionName,
  isDefault,
  keyLabel,
  mouseCode,
  rebind,
  togglesDefault,
  usesBrowserModifier,
  type Action,
  type Bindings,
  type Toggles,
} from '../game/controls';
import {
  CROSSHAIR_COLORS,
  CROSSHAIR_MAX,
  CROSSHAIR_MIN,
  CROSSHAIR_TYPES,
  crosshairColorName,
  parseCrosshairColor,
  parseCrosshairSize,
  type CrosshairType,
} from '../game/crosshair';
import { FOV_DEFAULT, FOV_MAX, FOV_MIN, parseFov } from '../game/fov';
import type { GraphicsSettings } from '../game/graphics';
import type { HitmarkerSettings } from '../game/hitmarker';
import { mountMenuSound, playMenuSound, setMenuVolume } from '../game/menuSound';
import { Crosshair } from './Hud';
import { MenuDust } from './MenuDust';
import { LoadoutPicker } from './Loadout';

export interface Settings {
  name: string;
  sensitivity: number;
  volume: number;
  menuMusicVolume: number;
  /** Horizontal field of view on a 16:9 screen, in degrees (src/game/fov.ts). */
  fov: number;
  /** Crosshair type, color ("#rrggbb") and size, a percentage of the full size (src/game/crosshair.ts). */
  crosshairType: CrosshairType;
  crosshairColor: string;
  crosshairSize: number;
  /** Hitmarker on or off, its sound, and red on headshots (src/game/hitmarker.ts). */
  hitmarker: HitmarkerSettings;
  server: string;
  /** Difficulty per bot; the length is the bot count. Sent with Play Offline. */
  bots: BotSkill[];
  /** Time limit and kill limit. Sent with Play Offline. */
  match: MatchRules;
  /** Key or mouse button for each action. */
  bindings: Bindings;
  /** Sprint, crouch and aim: toggle (true) or hold (false). */
  toggles: Toggles;
  /** VSync and the FPS / frame time counters. */
  graphics: GraphicsSettings;
  /** The loadout's primary weapon (the Loadout screen). */
  primary: PrimaryId;
}

const SKILL_LABELS: Record<BotSkill, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/**
 * offline: the game server on this computer or the local network (the page's own host).
 * online: a server at an address the player types in.
 */
export type PlayMode = 'offline' | 'online';

type OptionView = 'controls' | 'sensitivity' | 'fov' | 'crosshair' | 'graphics' | 'volume';
type View = PlayMode | 'loadout' | OptionView | 'exit';

const OPTIONS: { view: OptionView; label: string }[] = [
  { view: 'controls', label: 'Controls' },
  { view: 'sensitivity', label: 'Mouse Sensitivity' },
  { view: 'fov', label: 'Field of View' },
  { view: 'crosshair', label: 'Crosshair' },
  { view: 'graphics', label: 'Graphics' },
  { view: 'volume', label: 'Volume' },
];

const GRAPHICS_SWITCHES: { key: keyof GraphicsSettings; label: string }[] = [
  { key: 'vsync', label: 'VSync' },
  { key: 'showFps', label: 'Show FPS counter' },
  { key: 'showFrameTime', label: 'Show frame time' },
  { key: 'ambientOcclusion', label: 'Ambient occlusion' },
  { key: 'bloom', label: 'Bloom' },
  { key: 'motionBlur', label: 'Motion blur' },
];

const HITMARKER_SWITCHES: { key: keyof HitmarkerSettings; label: string }[] = [
  { key: 'show', label: 'Show hitmarker' },
  { key: 'sound', label: 'Hitmarker sound' },
  { key: 'headRed', label: 'Red on headshots' },
];

interface Props {
  settings: Settings;
  /** The play mode used last. The menu opens on it, and `error` is shown there. */
  mode: PlayMode;
  connecting: string;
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

const minutes = (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;

/** Time limit (MIN_MATCH_MINUTES..MAX_MATCH_MINUTES) and kill limit (MIN_KILL_LIMIT..MAX_KILL_LIMIT). */
function MatchSetup({ rules, onChange }: { rules: MatchRules; onChange: (rules: MatchRules) => void }) {
  const set = (patch: Partial<MatchRules>) => onChange(parseMatchRules({ ...rules, ...patch }) ?? rules);
  return (
    <div className="match-rules">
      <label>
        <span>
          Time limit <em>{rules.minutes} min</em>
        </span>
        <input
          type="range"
          min={MIN_MATCH_MINUTES}
          max={MAX_MATCH_MINUTES}
          step={1}
          value={rules.minutes}
          aria-valuetext={minutes(rules.minutes)}
          onChange={(e) => set({ minutes: Number(e.target.value) })}
        />
        <small className="range-ends" aria-hidden="true">
          <span>{MIN_MATCH_MINUTES} min</span>
          <span>{MAX_MATCH_MINUTES} min</span>
        </small>
      </label>
      <label>
        <span>
          Kill limit <em>{rules.killLimit} kills</em>
        </span>
        <input
          type="range"
          min={MIN_KILL_LIMIT}
          max={MAX_KILL_LIMIT}
          step={1}
          value={rules.killLimit}
          aria-valuetext={`${rules.killLimit} kills`}
          onChange={(e) => set({ killLimit: Number(e.target.value) })}
        />
        <small className="range-ends" aria-hidden="true">
          <span>{MIN_KILL_LIMIT}</span>
          <span>{MAX_KILL_LIMIT}</span>
        </small>
      </label>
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
        Friends who join take a bot's place. Your bot choices, time limit and kill limit apply when you start a match
        on an empty server.
      </p>
    </div>
  );
}

/**
 * Calls `onInput` with the next key or mouse button pressed anywhere on the page, or null for Esc.
 * The press, and afterwards its release (plus the click it makes), are kept from reaching the
 * page, so binding a key or a click can't also press a menu button. Returns a cancel function.
 */
function captureInput(onInput: (code: string | null) => void): () => void {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  let done = false;
  const stopListening = () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('mousedown', onMouse, true);
    window.removeEventListener('contextmenu', stop, true);
  };
  /** Eats the events that belong to the captured press, and nothing else. */
  const eatRelease = (types: string[], same: (e: Event) => boolean) => {
    const remove = () => types.forEach((t) => window.removeEventListener(t, eat, true));
    const eat = (e: Event) => {
      if (!same(e)) return;
      stop(e);
      if (e.type === 'keyup' || e.type === 'mouseup') setTimeout(remove, 0); // a click follows mouseup in the same task
    };
    types.forEach((t) => window.addEventListener(t, eat, true));
    setTimeout(remove, 3000); // in case the release never comes (e.g. the window lost focus)
  };
  const onKey = (e: globalThis.KeyboardEvent) => {
    stop(e);
    if (e.repeat || done) return;
    done = true;
    stopListening();
    eatRelease(['keyup'], (ev) => (ev as globalThis.KeyboardEvent).code === e.code);
    onInput(e.code === RESERVED ? null : e.code);
  };
  const onMouse = (e: MouseEvent) => {
    stop(e);
    if (done) return;
    done = true;
    stopListening();
    eatRelease(['mouseup', 'click', 'auxclick', 'contextmenu'], (ev) => (ev as MouseEvent).button === e.button);
    onInput(mouseCode(e.button));
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('mousedown', onMouse, true);
  window.addEventListener('contextmenu', stop, true);
  return () => {
    done = true;
    stopListening();
  };
}

/**
 * An Off / On switch for each of a group of options (Graphics, Hitmarker). `disabled`: rows that
 * don't apply right now, greyed out (their value is kept).
 */
function Switches<T extends { [K in keyof T]: boolean }>({
  rows,
  values,
  disabled = [],
  onChange,
}: {
  rows: { key: keyof T & string; label: string }[];
  values: T;
  disabled?: (keyof T)[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="switches">
      {rows.map(({ key, label }) => {
        const off = disabled.includes(key);
        return (
          <div className={`switch-row${off ? ' disabled' : ''}`} key={key}>
            <span className="switch-label">{label}</span>
            <div className="seg" role="group" aria-label={label}>
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  disabled={off}
                  aria-pressed={values[key] === on}
                  className={`seg-btn${values[key] === on ? ' on' : ''}`}
                  onClick={() => onChange({ ...values, [key]: on })}
                >
                  {on ? 'On' : 'Off'}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** One button per crosshair type, each showing that crosshair in the chosen color (at a fixed size, so they compare). */
function CrosshairTypePicker({
  value,
  color,
  onChange,
}: {
  value: CrosshairType;
  color: string;
  onChange: (t: CrosshairType) => void;
}) {
  return (
    <div className="xhair-types" role="radiogroup" aria-label="Crosshair type">
      {CROSSHAIR_TYPES.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-label={label}
          title={label}
          className={`xhair-type${value === id ? ' on' : ''}`}
          onClick={() => onChange(id)}
        >
          <Crosshair type={id} color={color} size={CROSSHAIR_MAX} spreadGap={6} />
        </button>
      ))}
    </div>
  );
}

/** A swatch per color preset, and a last one that opens the system's color picker for any other color. */
function CrosshairColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const custom = !CROSSHAIR_COLORS.some((c) => c.hex === value);
  return (
    <div className="xhair-colors" role="radiogroup" aria-label="Crosshair color">
      {CROSSHAIR_COLORS.map(({ hex, label }) => (
        <button
          key={hex}
          type="button"
          role="radio"
          aria-checked={value === hex}
          aria-label={label}
          title={label}
          className={`xhair-swatch${value === hex ? ' on' : ''}`}
          style={{ '--swatch': hex } as CSSProperties}
          onClick={() => onChange(hex)}
        />
      ))}
      <div
        className={`xhair-swatch custom${custom ? ' on' : ''}`}
        title="Custom color"
        style={{ '--swatch': value } as CSSProperties}
      >
        <input
          type="color"
          aria-label="Custom crosshair color"
          value={value}
          onChange={(e) => onChange(parseCrosshairColor(e.target.value))}
        />
      </div>
    </div>
  );
}

type ControlSettings = Pick<Settings, 'bindings' | 'toggles'>;

/**
 * Click an action, then press a key or mouse button for it. A key that another action uses
 * is swapped between the two, so every action keeps one. Sprint, crouch and aim can be held or toggled.
 */
function ControlsEditor({
  bindings,
  toggles,
  onChange,
}: ControlSettings & { onChange: (patch: Partial<ControlSettings>) => void }) {
  const [listening, setListening] = useState<Action | null>(null);
  const [notice, setNotice] = useState('');
  const latest = useRef({ bindings, toggles, onChange });
  latest.current = { bindings, toggles, onChange };

  useEffect(() => {
    if (!listening) return;
    // Nothing keeps focus, so Space or Enter can't also press a button
    (document.activeElement as HTMLElement | null)?.blur?.();
    return captureInput((code) => {
      if (code) {
        const { bindings: before, toggles: modes, onChange: change } = latest.current;
        const { bindings: after, swapped } = rebind(before, listening, code);
        change({ bindings: after });
        setNotice(
          swapped
            ? `${keyLabel(code)} was used by ${actionName(swapped, modes)}, which now uses ${keyLabel(after[swapped])}.`
            : '',
        );
      }
      setListening(null);
    });
  }, [listening]);

  const revert = () => {
    onChange({ bindings: { ...DEFAULT_BINDINGS }, toggles: { ...DEFAULT_TOGGLES } });
    setNotice('All controls are back to their defaults.');
  };

  return (
    <>
      <div className="bindings" style={{ gridTemplateRows: `repeat(${Math.ceil((ACTIONS.length + 2) / 2)}, auto)` }}>
        <div className="binding fixed">
          <span>Look around</span>
          <kbd>Mouse</kbd>
        </div>
        {ACTIONS.map(({ id }) => {
          const label = actionName(id, toggles);
          return (
            <div className={`binding${listening === id ? ' listening' : ''}`} key={id}>
              <span>{label}</span>
              <button
                type="button"
                className={`bind-btn${bindings[id] ? '' : ' unbound'}`}
                aria-label={`${label}: ${keyLabel(bindings[id])}. Click to change`}
                onClick={() => {
                  setNotice('');
                  setListening(id);
                }}
              >
                {listening === id ? '…' : keyLabel(bindings[id])}
              </button>
            </div>
          );
        })}
        <div className="binding fixed">
          <span>Release mouse</span>
          <kbd title="The browser always uses Esc to release the mouse">Esc</kbd>
        </div>
      </div>
      <div className="modes">
        {TOGGLE_ACTIONS.map((a) => {
          const name = actionName(a);
          return (
            <div className="mode-row" key={a}>
              <span>{name}</span>
              <div className="seg" role="group" aria-label={`${name}: hold or toggle`}>
                {[false, true].map((toggle) => (
                  <button
                    key={String(toggle)}
                    type="button"
                    aria-pressed={toggles[a] === toggle}
                    className={`seg-btn${toggles[a] === toggle ? ' on' : ''}`}
                    onClick={() => {
                      setNotice('');
                      onChange({ toggles: { ...toggles, [a]: toggle } });
                    }}
                  >
                    {toggle ? 'Toggle' : 'Hold'}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {notice && (
        <p className="note" aria-live="polite">
          {notice}
        </p>
      )}
      {usesBrowserModifier(bindings) && (
        <p className="note warn">
          Careful with Ctrl and Cmd: a web page can't block browser shortcuts, so for example Ctrl + W while moving
          forward can close the tab.
        </p>
      )}
      <button
        type="button"
        className="btn ghost revert"
        disabled={isDefault(bindings) && togglesDefault(toggles)}
        onClick={revert}
      >
        Revert to default
      </button>
      {listening && (
        <div className="bind-modal" role="dialog" aria-live="assertive">
          <div className="bind-box">
            <div className="bind-action">{actionName(listening, toggles)}</div>
            <div className="bind-title">Press a key or mouse button</div>
            <div className="bind-hint">Esc cancels</div>
          </div>
        </div>
      )}
    </>
  );
}

export function MainMenu({ settings, mode, connecting, error, onChange, onDeploy }: Props) {
  const [view, setView] = useState<View>(mode);
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const root = useRef<HTMLDivElement>(null);
  const volume = useRef(settings.volume);
  volume.current = settings.volume;

  useEffect(() => {
    setMenuVolume(settings.volume, settings.menuMusicVolume);
  }, [settings.volume, settings.menuMusicVolume]);
  useEffect(mountMenuSound, []);

  // A slider clicks when it is let go, and the custom crosshair color when its picker closes with a
  // choice: the native change event. (React's onChange fires on every step.) The Volume slider
  // clicks at its new volume, as a preview.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onSliderSet = (e: Event) => {
      const input = e.target as HTMLInputElement;
      if (input.type !== 'range' && input.type !== 'color') return;
      playMenuSound(input.dataset.volume !== undefined ? Number(input.value) : volume.current);
    };
    el.addEventListener('change', onSliderSet);
    return () => {
      el.removeEventListener('change', onSliderSet);
    };
  }, []);

  /** Every button in the menu clicks; Deploy and Connect (the submit buttons) clack. */
  const clickSound = (e: ReactMouseEvent<HTMLDivElement>) => {
    const button = (e.target as HTMLElement).closest('button');
    if (button && !button.disabled) playMenuSound(volume.current, button.type === 'submit' ? 'confirm' : 'click');
  };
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
          <MatchSetup rules={settings.match} onChange={(match) => set({ match })} />
          <BotSetup bots={settings.bots} onChange={(bots) => set({ bots })} />
          {errorBox}
          <button className="btn" type="submit" disabled={!!connecting}>
            {connecting || 'Deploy'}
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
          <button className="btn" type="submit" disabled={!!connecting || !settings.server.trim()}>
            {connecting || 'Connect'}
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
    case 'loadout':
      panel = (
        <div className="panel menu-panel">
          <h2>Loadout</h2>
          <p className="lead">
            Choose your primary weapon. Changes are saved automatically; in a match, the join and pause screens can
            change it too, from your next spawn.
          </p>
          <LoadoutPicker value={settings.primary} onChange={(primary) => set({ primary })} />
        </div>
      );
      break;
    case 'controls':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Controls</h2>
          <ControlsEditor bindings={settings.bindings} toggles={settings.toggles} onChange={set} />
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
    case 'fov':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Field of View</h2>
          <label>
            Field of view <em>{settings.fov}°</em>
            <input
              type="range"
              min={FOV_MIN}
              max={FOV_MAX}
              step={1}
              value={settings.fov}
              onChange={(e) => set({ fov: parseFov(Number(e.target.value)) })}
            />
          </label>
          <p className="lead">
            How wide you see, measured across a 16:9 screen ({FOV_MIN}°–{FOV_MAX}°, default {FOV_DEFAULT}°).
            Wider shows more around you; narrower makes distant targets bigger. Changes are saved automatically
            and apply from the next match.
          </p>
        </div>
      );
      break;
    case 'crosshair':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Crosshair</h2>
          <div className="xhair-field">
            <span className="field-label">
              Type <em>{CROSSHAIR_TYPES.find((t) => t.id === settings.crosshairType)?.label}</em>
            </span>
            <CrosshairTypePicker
              value={settings.crosshairType}
              color={settings.crosshairColor}
              onChange={(crosshairType) => set({ crosshairType })}
            />
          </div>
          <div className="xhair-field">
            <span className="field-label">
              Color{' '}
              <em>
                {crosshairColorName(settings.crosshairColor)}
                {crosshairColorName(settings.crosshairColor) === 'Custom' && ` ${settings.crosshairColor.toUpperCase()}`}
              </em>
            </span>
            <CrosshairColorPicker value={settings.crosshairColor} onChange={(crosshairColor) => set({ crosshairColor })} />
          </div>
          <label>
            Size <em>{settings.crosshairSize}%</em>
            <input
              type="range"
              min={CROSSHAIR_MIN}
              max={CROSSHAIR_MAX}
              step={1}
              value={settings.crosshairSize}
              onChange={(e) => set({ crosshairSize: parseCrosshairSize(Number(e.target.value)) })}
            />
          </label>
          {/* The gap of a rifle held still, on a 1080p screen at the default field of view */}
          <div className="crosshair-preview" aria-hidden="true">
            <Crosshair
              type={settings.crosshairType}
              color={settings.crosshairColor}
              size={settings.crosshairSize}
              spreadGap={13}
            />
          </div>
          <div className="xhair-field">
            <span className="field-label">Hitmarker</span>
            <Switches
              rows={HITMARKER_SWITCHES}
              values={settings.hitmarker}
              disabled={settings.hitmarker.show ? [] : ['headRed']}
              onChange={(hitmarker) => set({ hitmarker })}
            />
          </div>
        </div>
      );
      break;
    case 'graphics':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Graphics</h2>
          <Switches rows={GRAPHICS_SWITCHES} values={settings.graphics} onChange={(graphics) => set({ graphics })} />
        </div>
      );
      break;
    case 'volume':
      panel = (
        <div className="panel menu-panel">
          <div className="eyebrow">OPTIONS</div>
          <h2>Volume</h2>
          <label>
            Master volume <em>{Math.round(settings.volume * 100)}%</em>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.volume}
              data-volume=""
              onChange={(e) => set({ volume: Number(e.target.value) })}
            />
          </label>
          <label>
            Menu music <em>{Math.round(settings.menuMusicVolume * 100)}%</em>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.menuMusicVolume}
              onChange={(e) => set({ menuMusicVolume: Number(e.target.value) })}
            />
          </label>
          <p className="lead">Music plays in the menu and fades out when you deploy. Set it to 0% to mute it. Changes are saved automatically.</p>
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
    <div className="menu" ref={root} onClick={clickSound}>
      <div className="menu-bg">
        <MenuDust />
      </div>
      <div className="menu-inner">
        <header>
          <div className="logo">
            <span className="logo-word">
              <span className="logo-dust">DUST</span>
              <span className="logo-sheen" aria-hidden="true">
                <span>DUST</span>
              </span>
            </span>
            LINE
          </div>
          <div className="subtitle">
            FREE FOR ALL · UP TO {MAX_PLAYERS} PLAYERS · FIRST TO {settings.match.killLimit} KILLS OR{' '}
            {minutes(settings.match.minutes).toUpperCase()}
          </div>
        </header>

        <div className="menu-main">
          <nav className="menu-nav" aria-label="Main menu" onKeyDown={arrowNav}>
            <button type="button" className={itemClass('offline')} onClick={() => setView('offline')}>
              <span>Play Offline</span>
            </button>
            <button type="button" className={itemClass('online')} onClick={() => setView('online')}>
              <span>Play Online</span>
            </button>
            <button type="button" className={itemClass('loadout')} onClick={() => setView('loadout')}>
              <span>Loadout</span>
            </button>
            <button
              type="button"
              className={`menu-item${optionsOpen ? ' open' : ''}`}
              aria-expanded={optionsOpen}
              onClick={() => setView('controls')}
            >
              <span>Options</span>
            </button>
            {optionsOpen &&
              OPTIONS.map((o) => (
                <button key={o.view} type="button" className={itemClass(o.view, ' sub')} onClick={() => setView(o.view)}>
                  <span>{o.label}</span>
                </button>
              ))}
            <button type="button" className={itemClass('exit', ' exit')} onClick={exit}>
              <span>Exit</span>
            </button>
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

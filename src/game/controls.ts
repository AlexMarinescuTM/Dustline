// Remappable controls. A binding is a KeyboardEvent.code (the physical key, e.g. "KeyC") or
// "Mouse<button>" for a mouse button (Mouse0 = left, Mouse1 = middle, Mouse2 = right).

export type Action =
  | 'forward'
  | 'back'
  | 'left'
  | 'right'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'leanLeft'
  | 'leanRight'
  | 'fire'
  | 'aim'
  | 'reload'
  | 'rifle'
  | 'pistol'
  | 'grenade'
  | 'throwGrenade'
  | 'switchWeapon'
  | 'scoreboard';

/** Every action, in the order the Controls list shows them. */
export const ACTIONS: { id: Action; label: string }[] = [
  { id: 'forward', label: 'Move forward' },
  { id: 'back', label: 'Move back' },
  { id: 'left', label: 'Move left' },
  { id: 'right', label: 'Move right' },
  { id: 'jump', label: 'Jump' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'crouch', label: 'Crouch' },
  { id: 'leanLeft', label: 'Lean left' },
  { id: 'leanRight', label: 'Lean right' },
  { id: 'fire', label: 'Fire' },
  { id: 'aim', label: 'Aim down sights' },
  { id: 'reload', label: 'Reload' },
  { id: 'rifle', label: 'Primary weapon' }, // (its id is still 'rifle', so saved bindings keep working)
  { id: 'pistol', label: 'Pistol' },
  { id: 'grenade', label: 'Grenade' },
  { id: 'throwGrenade', label: 'Quick throw grenade' },
  { id: 'switchWeapon', label: 'Switch weapon' },
  { id: 'scoreboard', label: 'Scoreboard' },
];

/** An action's binding, or '' when it has none. */
export type Bindings = Record<Action, string>;

export const DEFAULT_BINDINGS: Readonly<Bindings> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  leanLeft: 'KeyQ',
  leanRight: 'KeyE',
  fire: 'Mouse0',
  aim: 'Mouse2',
  reload: 'KeyR',
  rifle: 'Digit1',
  pistol: 'Digit2',
  grenade: 'Digit3',
  throwGrenade: 'KeyG',
  switchWeapon: 'KeyX',
  scoreboard: 'Tab',
};

/** Esc always releases the mouse (the browser insists) and cancels a rebind, so it can't be bound. */
export const RESERVED = 'Escape';

export const mouseCode = (button: number) => `Mouse${button}`;

const isAction = (v: string): v is Action => ACTIONS.some((a) => a.id === v);
const isCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{1,32}$/.test(v) && v !== RESERVED;

/**
 * Bindings from saved settings. Valid saved entries are kept; an action that has none (or a
 * duplicate) gets its default, unless that key is already taken, in which case it is unbound.
 *
 * Settings saved before leaning existed still have Switch weapon on Q, its old default. It moves
 * to X, its new default, when nothing uses X, so that Q leans left as it does for new players.
 */
export function parseBindings(v: unknown): Bindings {
  const out = { ...DEFAULT_BINDINGS } as Bindings;
  if (!v || typeof v !== 'object') return out;
  let saved = v as Record<string, unknown>;
  const beforeLean = !Object.hasOwn(saved, 'leanLeft') && !Object.hasOwn(saved, 'leanRight');
  if (beforeLean && saved.switchWeapon === 'KeyQ' && !ACTIONS.some(({ id }) => saved[id] === 'KeyX')) {
    saved = { ...saved, switchWeapon: 'KeyX' };
  }
  const used = new Set<string>();
  const kept = new Set<Action>();
  for (const { id } of ACTIONS) {
    const code = Object.hasOwn(saved, id) ? saved[id] : undefined;
    if (isCode(code) && !used.has(code)) {
      out[id] = code;
      used.add(code);
      kept.add(id);
    } else if (code === '') {
      out[id] = ''; // deliberately unbound
      kept.add(id);
    }
  }
  for (const { id } of ACTIONS) {
    if (kept.has(id)) continue;
    const def = DEFAULT_BINDINGS[id];
    out[id] = used.has(def) ? '' : def;
    used.add(def);
  }
  return out;
}

/**
 * Binds `code` to `action`. If another action already uses that key, the two swap,
 * so every action keeps a key. Returns the new bindings and the action that was moved, if any.
 */
export function rebind(b: Bindings, action: Action, code: string): { bindings: Bindings; swapped: Action | null } {
  if (!isAction(action) || !isCode(code) || b[action] === code) return { bindings: b, swapped: null };
  const other = ACTIONS.find((a) => a.id !== action && b[a.id] === code)?.id ?? null;
  const next = { ...b, [action]: code };
  if (other) next[other] = b[action];
  return { bindings: next, swapped: other };
}

export const isDefault = (b: Bindings) => ACTIONS.every(({ id }) => b[id] === DEFAULT_BINDINGS[id]);

/** Actions that work either while their key is held, or as a toggle: press once to start, again to stop. */
export type ToggleAction = 'sprint' | 'crouch' | 'aim';
export const TOGGLE_ACTIONS: ToggleAction[] = ['sprint', 'crouch', 'aim'];
export const isToggleAction = (a: Action): a is ToggleAction => (TOGGLE_ACTIONS as Action[]).includes(a);

/** true: toggle, false: hold. */
export type Toggles = Record<ToggleAction, boolean>;
export const DEFAULT_TOGGLES: Readonly<Toggles> = { sprint: false, crouch: false, aim: false };

/** Toggles from saved settings; anything but `true` means hold. */
export function parseToggles(v: unknown): Toggles {
  const saved = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { sprint: saved.sprint === true, crouch: saved.crouch === true, aim: saved.aim === true };
}

export const togglesDefault = (t: Toggles) => TOGGLE_ACTIONS.every((a) => t[a] === DEFAULT_TOGGLES[a]);

/** An action's name, with the mode for sprint, crouch and aim: "Reload", "Crouch (toggle)"... */
export function actionName(a: Action, toggles?: Toggles): string {
  const label = ACTIONS.find((x) => x.id === a)?.label ?? a;
  if (!toggles || !isToggleAction(a)) return label;
  return `${label} (${toggles[a] ? 'toggle' : 'hold'})`;
}

const NAMED: Record<string, string> = {
  Mouse0: 'Left click',
  Mouse1: 'Middle click',
  Mouse2: 'Right click',
  Mouse3: 'Mouse 4',
  Mouse4: 'Mouse 5',
  Space: 'Space',
  ShiftLeft: 'Left Shift',
  ShiftRight: 'Right Shift',
  ControlLeft: 'Left Ctrl',
  ControlRight: 'Right Ctrl',
  AltLeft: 'Left Alt',
  AltRight: 'Right Alt',
  MetaLeft: 'Left Cmd',
  MetaRight: 'Right Cmd',
  CapsLock: 'Caps Lock',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  IntlBackslash: '\\',
};

/** What to print for a binding: "C", "Left Shift", "Right click"... */
export function keyLabel(code: string): string {
  if (!code) return '—';
  if (NAMED[code]) return NAMED[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(.+)$/.exec(code);
  if (m) return `Num ${m[1]}`;
  m = /^Mouse(\d+)$/.exec(code);
  if (m) return `Mouse ${Number(m[1]) + 1}`;
  return code.replace(/([a-z])([A-Z])/g, '$1 $2'); // e.g. "PageUp" -> "Page Up"
}

/** Ctrl and Cmd shortcuts such as Ctrl+W (close tab) can't be blocked by a web page. */
export const usesBrowserModifier = (b: Bindings) => ACTIONS.some(({ id }) => /^(Control|Meta)/.test(b[id]));

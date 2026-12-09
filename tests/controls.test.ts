import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  DEFAULT_BINDINGS,
  actionName,
  isDefault,
  keyLabel,
  parseBindings,
  parseToggles,
  rebind,
  type Action,
  type Bindings,
} from '../src/game/controls';

/** True if no key is bound to two actions (unbound actions don't count). */
function noSharedKeys(b: Bindings) {
  const keys = ACTIONS.map(({ id }) => b[id]).filter((k) => k !== '');
  return new Set(keys).size === keys.length;
}

/** A save from before leaning existed: Switch weapon on Q, and no lean keys at all. */
function beforeLean(extra: Record<string, string> = {}) {
  const old: Record<string, string> = { ...DEFAULT_BINDINGS, switchWeapon: 'KeyQ', ...extra };
  delete old.leanLeft;
  delete old.leanRight;
  return old;
}

describe('DEFAULT_BINDINGS', () => {
  it('binds every action, each to its own key', () => {
    for (const { id } of ACTIONS) expect(DEFAULT_BINDINGS[id]).not.toBe('');
    expect(noSharedKeys(DEFAULT_BINDINGS)).toBe(true);
  });
});

describe('parseBindings', () => {
  it.each([undefined, null, 'KeyW', 42, true])('gives the defaults for %j', (v) => {
    expect(parseBindings(v)).toEqual(DEFAULT_BINDINGS);
  });

  it('keeps valid saved keys', () => {
    const b = parseBindings({ ...DEFAULT_BINDINGS, crouch: 'ControlLeft', reload: 'KeyF' });
    expect(b.crouch).toBe('ControlLeft');
    expect(b.reload).toBe('KeyF');
  });

  it('moves an old save’s Switch weapon from Q to X, so Q and E lean', () => {
    const b = parseBindings(beforeLean());
    expect(b.switchWeapon).toBe('KeyX');
    expect(b.leanLeft).toBe('KeyQ');
    expect(b.leanRight).toBe('KeyE');
    expect(noSharedKeys(b)).toBe(true);
  });

  it('leaves Switch weapon on Q when the old save already uses X, and leaves Lean left unbound', () => {
    const b = parseBindings(beforeLean({ reload: 'KeyX' }));
    expect(b.switchWeapon).toBe('KeyQ');
    expect(b.reload).toBe('KeyX');
    expect(b.leanLeft).toBe('');
    expect(b.leanRight).toBe('KeyE');
  });

  it('does not move a Q that was chosen after leaning existed', () => {
    const b = parseBindings({ ...DEFAULT_BINDINGS, switchWeapon: 'KeyQ', leanLeft: 'KeyZ' });
    expect(b.switchWeapon).toBe('KeyQ');
    expect(b.leanLeft).toBe('KeyZ');
  });

  it('gives a newer action its default key when it is free', () => {
    const old: Record<string, string> = { ...DEFAULT_BINDINGS };
    delete old.grenade;
    delete old.throwGrenade;
    const b = parseBindings(old);
    expect(b.grenade).toBe(DEFAULT_BINDINGS.grenade);
    expect(b.throwGrenade).toBe(DEFAULT_BINDINGS.throwGrenade);
  });

  it('leaves a newer action unbound when its default key is taken', () => {
    const old: Record<string, string> = { ...DEFAULT_BINDINGS, reload: 'KeyG' };
    delete old.throwGrenade;
    const b = parseBindings(old);
    expect(b.reload).toBe('KeyG');
    expect(b.throwGrenade).toBe('');
  });

  it('keeps a deliberately unbound action unbound', () => {
    expect(parseBindings({ ...DEFAULT_BINDINGS, scoreboard: '' }).scoreboard).toBe('');
  });

  it('gives the second of two actions saved on one key its default instead', () => {
    const b = parseBindings({ ...DEFAULT_BINDINGS, jump: 'KeyF', reload: 'KeyF' });
    expect(b.jump).toBe('KeyF');
    expect(b.reload).toBe(DEFAULT_BINDINGS.reload);
  });

  it.each(['Escape', 'Key W', 'a'.repeat(40), 5, null, {}])('rejects a broken key (%j) for its default', (code) => {
    expect(parseBindings({ ...DEFAULT_BINDINGS, fire: code }).fire).toBe(DEFAULT_BINDINGS.fire);
  });

  it('ignores keys that are not actions, and inherited ones', () => {
    const save = Object.assign(Object.create({ reload: 'KeyZ' }), DEFAULT_BINDINGS, { fly: 'KeyF' });
    delete save.reload; // only the inherited one is left
    const b = parseBindings(save);
    expect(b).toEqual(DEFAULT_BINDINGS);
    expect(Object.keys(b).sort()).toEqual(ACTIONS.map((a) => a.id).sort());
  });

  it('never binds one key to two actions, whatever was saved', () => {
    const messy = [
      Object.fromEntries(ACTIONS.map(({ id }) => [id, 'KeyQ'])),
      { forward: 'KeyE', back: 'KeyQ', switchWeapon: 'KeyQ' },
      { jump: 'Digit3', crouch: 'KeyG', aim: 'KeyX', fire: 'Tab' },
      beforeLean({ forward: 'KeyE' }),
      { ...DEFAULT_BINDINGS, leanLeft: 'Mouse0', leanRight: 'Mouse2' },
    ];
    for (const save of messy) expect(noSharedKeys(parseBindings(save))).toBe(true);
  });
});

describe('rebind', () => {
  it('binds a free key', () => {
    const { bindings, swapped } = rebind({ ...DEFAULT_BINDINGS }, 'reload', 'KeyF');
    expect(bindings.reload).toBe('KeyF');
    expect(swapped).toBeNull();
  });
  it('swaps with the action that had the key, so both keep one', () => {
    const { bindings, swapped } = rebind({ ...DEFAULT_BINDINGS }, 'reload', 'KeyC');
    expect(bindings.reload).toBe('KeyC');
    expect(bindings.crouch).toBe(DEFAULT_BINDINGS.reload);
    expect(swapped).toBe('crouch');
    expect(noSharedKeys(bindings)).toBe(true);
  });
  it('changes nothing for the same key, Escape, a broken key or an unknown action', () => {
    const b = { ...DEFAULT_BINDINGS };
    expect(rebind(b, 'reload', 'KeyR').bindings).toBe(b);
    expect(rebind(b, 'reload', 'Escape').bindings).toBe(b);
    expect(rebind(b, 'reload', 'Key R').bindings).toBe(b);
    expect(rebind(b, 'fly' as Action, 'KeyF').bindings).toBe(b);
  });
  it('isDefault notices any change', () => {
    expect(isDefault({ ...DEFAULT_BINDINGS })).toBe(true);
    expect(isDefault(rebind({ ...DEFAULT_BINDINGS }, 'reload', 'KeyF').bindings)).toBe(false);
  });
});

describe('parseToggles and actionName', () => {
  it('only a saved true turns a toggle on', () => {
    expect(parseToggles({ sprint: true, crouch: 'true', aim: 1 })).toEqual({ sprint: true, crouch: false, aim: false });
    expect(parseToggles(null)).toEqual({ sprint: false, crouch: false, aim: false });
  });
  it('names the mode of a toggle action only', () => {
    const t = parseToggles({ crouch: true });
    expect(actionName('crouch', t)).toBe('Crouch (toggle)');
    expect(actionName('sprint', t)).toBe('Sprint (hold)');
    expect(actionName('reload', t)).toBe('Reload');
  });
});

describe('keyLabel', () => {
  it.each([
    ['KeyC', 'C'],
    ['Digit3', '3'],
    ['Mouse0', 'Left click'],
    ['Mouse2', 'Right click'],
    ['Mouse5', 'Mouse 6'],
    ['ShiftLeft', 'Left Shift'],
    ['Numpad1', 'Num 1'],
    ['PageUp', 'Page Up'],
    ['', '—'],
  ])('%j reads as %j', (code, label) => {
    expect(keyLabel(code)).toBe(label);
  });
});

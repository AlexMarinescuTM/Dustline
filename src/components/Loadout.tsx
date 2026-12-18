// The loadout: which primary weapon you carry. You always have the M9 pistol and two frag grenades
// as well. Picked in the main menu (Loadout), on the join screen and on the pause screen; a change
// mid-match comes with your next spawn.
import { memo } from 'react';
import { GRENADE, PISTOL, PRIMARIES, WEAPONS, type PrimaryId } from '../../shared/constants';
import { GUN_ICON_BOX, GUN_ICONS } from './gunIcons';

const ROLE: Record<PrimaryId, string> = {
  rifle: 'Automatic · all ranges',
  mp5: 'Automatic · close quarters',
  shotgun: 'Pump action · buckshot, close range',
  sniper: 'Bolt action · 4× / 8× scope',
};

/** How each gun rates, 0..1 against the best (the bars on its card). A shotgun's damage is a whole shell's, every pellet striking. */
function ratings(id: PrimaryId) {
  const w = WEAPONS[id];
  return [
    { label: 'Damage', value: Math.min(1, (w.damage * (w.pellets?.count ?? 1)) / 75) },
    { label: 'Fire rate', value: Math.min(1, 0.06 / w.fireInterval) },
    { label: 'Accuracy', value: Math.min(1, 0.0006 / w.adsSpread) },
  ];
}

/**
 * Each gun from its right side, traced from its real model (gunIcons.ts): the whole gun, then the
 * furniture and metal, then the furniture, each lighter than the one under it, so the black parts
 * show darkest and the stock, grip and handguard lightest.
 */
function GunIcon({ id }: { id: PrimaryId }) {
  const g = GUN_ICONS[id];
  return (
    <svg className="loadout-icon" viewBox={`0 0 ${GUN_ICON_BOX.w} ${GUN_ICON_BOX.h}`} aria-hidden="true">
      <g transform={`translate(${g.x} ${g.y})`} fillRule="evenodd">
        <path d={g.all} fillOpacity={0.4} />
        <path d={g.mid} fillOpacity={0.37} />
        <path d={g.light} />
      </g>
    </svg>
  );
}

interface Props {
  value: PrimaryId;
  onChange: (primary: PrimaryId) => void;
  /** Smaller cards without the bars (the join and pause screens). */
  compact?: boolean;
}

/** The primary weapon picker: a card for each gun, the chosen one lit. */
export const LoadoutPicker = memo(function LoadoutPicker({ value, onChange, compact = false }: Props) {
  return (
    <div className={`loadout${compact ? ' compact' : ''}`}>
      <div className="loadout-cards" role="radiogroup" aria-label="Primary weapon">
        {PRIMARIES.map((id) => {
          const w = WEAPONS[id];
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={value === id}
              className={`loadout-card${value === id ? ' on' : ''}`}
              onClick={(e) => {
                e.stopPropagation(); // (in a match, a click on the screen grabs the mouse)
                onChange(id);
              }}
            >
              <GunIcon id={id} />
              <span className="loadout-name">{w.name}</span>
              <span className="loadout-role">
                {ROLE[id]} · {w.shells ? `${w.magSize} + 1 shells` : `${w.magSize} rounds`}
              </span>
              {!compact && (
                <span className="loadout-stats">
                  {ratings(id).map((r) => (
                    <span key={r.label} className="loadout-stat">
                      <span>{r.label}</span>
                      <span className="loadout-bar">
                        <span style={{ width: `${Math.round(r.value * 100)}%` }} />
                      </span>
                    </span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="loadout-also">
        Also carried: {PISTOL.name} · {GRENADE.count} × {GRENADE.name} grenades
      </div>
    </div>
  );
});

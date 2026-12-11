// The loadout: which primary weapon you carry. You always have the M9 pistol and two frag grenades
// as well. Picked in the main menu (Loadout), on the join screen and on the pause screen; a change
// mid-match comes with your next spawn.
import { GRENADE, PISTOL, PRIMARIES, WEAPONS, type PrimaryId } from '../../shared/constants';

const ROLE: Record<PrimaryId, string> = {
  rifle: 'Automatic · all ranges',
  sniper: 'Bolt action · 4× / 8× scope',
};

/** How each gun rates, 0..1 against the best (the bars on its card). */
function ratings(id: PrimaryId) {
  const w = WEAPONS[id];
  return [
    { label: 'Damage', value: Math.min(1, w.damage / 75) },
    { label: 'Fire rate', value: Math.min(1, 0.06 / w.fireInterval) },
    { label: 'Accuracy', value: Math.min(1, 0.0006 / w.adsSpread) },
  ];
}

/** Each gun side on, as a small silhouette. */
function GunIcon({ id }: { id: PrimaryId }) {
  if (id === 'sniper') {
    return (
      <svg className="loadout-icon" viewBox="0 0 120 30" aria-hidden="true">
        <rect x="38" y="4" width="34" height="5" rx="2" />
        <rect x="31" y="3" width="8" height="7" rx="2" />
        <rect x="47" y="9" width="3" height="4" />
        <rect x="63" y="9" width="3" height="4" />
        <rect x="70" y="13" width="44" height="2.6" rx="1" />
        <rect x="112" y="12.2" width="7" height="4.2" rx="1" />
        <path d="M6 12 H70 V19 H40 L36 27 H29 L31 20 H22 L18 23 H6 Z" />
        <rect x="44" y="18" width="7" height="6" rx="1" />
      </svg>
    );
  }
  return (
    <svg className="loadout-icon" viewBox="0 0 120 30" aria-hidden="true">
      <rect x="44" y="5" width="12" height="5" rx="1.5" />
      <path d="M10 11 H86 V18 H62 L58 28 H50 L53 18 H34 L30 22 H10 Z" />
      <rect x="64" y="17" width="9" height="11" rx="1.5" transform="rotate(8 68 22)" />
      <rect x="86" y="12.5" width="22" height="3" rx="1" />
      <rect x="106" y="11.5" width="6" height="5" rx="1" />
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
export function LoadoutPicker({ value, onChange, compact = false }: Props) {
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
                {ROLE[id]} · {w.magSize} rounds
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
}

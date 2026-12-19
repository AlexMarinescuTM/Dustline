import { memo, type MouseEvent } from 'react';
import { ACTIONS, actionName, keyLabel, type Bindings, type Toggles } from '../game/controls';
import { crosshairParts, crosshairStyle, type CrosshairType } from '../game/crosshair';
import type { GraphicsSettings } from '../game/graphics';
import type { HitmarkerSettings } from '../game/hitmarker';
import type { HudState } from '../game/hud';
import type { PrimaryId } from '../../shared/constants';
import type { RankInfo } from '../../shared/rank';
import { hex } from './util';
import { LoadoutPicker } from './Loadout';
import { Scoreboard } from './Scoreboard';
import { RankInsignia } from './RankInsignia';

const fmtTime = (s: number) => {
  const t = Math.ceil(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

interface Props {
  hud: HudState;
  bindings: Bindings;
  toggles: Toggles;
  /** Which frame counters to show. */
  graphics: Pick<GraphicsSettings, 'showFps' | 'showFrameTime'>;
  /** Whether to draw the hitmarker, and whether a headshot's is red (src/game/hitmarker.ts). */
  hitmarker: Pick<HitmarkerSettings, 'show' | 'headRed'>;
  /** Crosshair type, color ("#rrggbb") and size, a percentage of the full size (src/game/crosshair.ts). */
  crosshairType: CrosshairType;
  crosshairColor: string;
  crosshairSize: number;
  onLeave: () => void;
  /** The join screen's button: into the match. */
  onJoin: () => void;
  /** A new loadout picked on the join or pause screen (it comes with the next spawn). */
  onLoadout: (primary: PrimaryId) => void;
}

export function Hud({ hud, bindings, toggles, graphics, hitmarker, crosshairType, crosshairColor, crosshairSize, onLeave, onJoin, onLoadout }: Props) {
  const me = hud.players.find((p) => p.id === hud.myId);
  const others = hud.players.filter((p) => p.id !== hud.myId);
  const best = others.reduce((m, p) => Math.max(m, p.kills), 0);
  const lowHp = hud.alive && hud.hp < 40 ? ((40 - hud.hp) / 40) * 0.55 : 0;
  const lowAmmo = !hud.grenadeOut && hud.ammo <= Math.ceil(hud.magSize / 4);
  const leave = (e: MouseEvent) => {
    e.stopPropagation();
    onLeave();
  };
  const join = (e: MouseEvent) => {
    e.stopPropagation();
    onJoin();
  };
  const fighting = hud.players.filter((p) => !p.waiting).length;

  return (
    <div className="hud">
      <div className="vignette" style={{ opacity: Math.max(hud.damageFlash * 0.85, lowHp) }} />

      {/* Score / timer */}
      <div className="topbar">
        <div className="chip" style={{ borderColor: me ? hex(me.color) : undefined }}>
          <b>{me?.kills ?? 0}</b>
          <span>YOU</span>
        </div>
        <div className="timer">
          {fmtTime(hud.timeLeft)}
          <small>{hud.phase === 'playing' ? `FREE FOR ALL · FIRST TO ${hud.killLimit}` : 'NEXT MATCH'}</small>
        </div>
        <div className="chip">
          <b>{best}</b>
          <span>BEST RIVAL</span>
        </div>
      </div>

      {(graphics.showFps || graphics.showFrameTime) && <FrameCounters hud={hud} graphics={graphics} />}

      {/* Kill feed */}
      <div className="killfeed">
        {hud.killFeed.map((k) => (
          <div key={k.key} className={`kf ${k.mine ? 'mine' : ''}`}>
            <span style={{ color: hex(k.killerColor) }}>{k.killer}</span>
            <span className="kf-gun">
              {k.grenade ? <GrenadeIcon /> : '━╾'}
              {k.head && <em> ✜</em>}
            </span>
            <span style={{ color: hex(k.victimColor) }}>{k.victim}</span>
          </div>
        ))}
      </div>

      {/* Crosshair + hit markers */}
      {hud.alive && !hud.ads && (
        <Crosshair type={crosshairType} color={crosshairColor} size={crosshairSize} spreadGap={hud.crosshairGap} />
      )}
      {hud.scopeZoom !== null && (
        <div className="scope-info">
          <span>
            {hud.scopeZoom}× <small className="scope-hint">scroll to zoom</small>
          </span>
          {hud.breath && (
            <>
              <span className={`scope-breath${hud.breath.gasping ? ' gasping' : ''}`}>
                <span style={{ transform: `scaleX(${hud.breath.left})` }} />
              </span>
              <small>{hud.breath.gasping ? 'Out of breath' : `Hold ${keyLabel(bindings.sprint)} to steady`}</small>
            </>
          )}
        </div>
      )}
      {hitmarker.show && hud.hitMarker && (
        <div
          key={hud.hitMarker.key}
          className={`hitmarker ${hud.hitMarker.head && hitmarker.headRed ? 'head' : ''} ${hud.hitMarker.kill ? 'kill' : ''}`}
        >
          <i /><i /><i /><i />
        </div>
      )}
      {hud.killPopup && (
        <div key={hud.killPopup.key} className="kill-popup">
          {hud.killPopup.head ? 'HEADSHOT' : 'ELIMINATED'} <b>{hud.killPopup.name}</b>
          {hud.killPopup.xp > 0 && <span>+{hud.killPopup.xp} XP</span>}
        </div>
      )}
      {/* XP just earned, and a promotion (shared/rank.ts) */}
      {hud.xp.popups.length > 0 && (
        <div className="xp-popups">
          {hud.xp.popups.map((x) => (
            <div key={x.key} className={`xp-popup ${x.reason}`}>
              +{x.amount} <small>{x.reason === 'kill' ? 'KILL' : x.reason === 'headshot' ? 'HEADSHOT' : 'ASSIST'}</small>
            </div>
          ))}
        </div>
      )}
      {hud.xp.promoted && hud.alive && (
        <div key={hud.xp.promoted.key} className="promoted">
          <small>PROMOTED</small>
          <RankInsignia level={hud.xp.promoted.level} size={46} />
          <b>{hud.xp.promoted.name}</b>
          <span>Level {hud.xp.promoted.level}</span>
        </div>
      )}
      {hud.deployed && hud.alive && !hud.matchEnd && <XpBar rank={hud.xp.rank} />}

      {/* Damage direction */}
      <div className="dmg-ring">
        {hud.damage.map((d) => (
          <div key={d.key} className="dmg" style={{ transform: `rotate(${d.angle}deg)`, opacity: d.opacity }}>
            <i />
          </div>
        ))}
      </div>

      {/* Health + ammo */}
      {hud.alive && (
        <>
          <div className="health">
            <div className="label">HEALTH</div>
            <div className="bar">
              <div className={`fill ${hud.hp <= 30 ? 'low' : ''}`} style={{ transform: `scaleX(${hud.hp / 100})` }} />
            </div>
            <div className="hp-num">{Math.ceil(hud.hp)}</div>
          </div>
          <div className="ammo">
            <div className="gun-name">{hud.weaponName}</div>
            {hud.grenadeOut ? (
              <div className="count">
                {hud.grenades}
                <small> LEFT</small>
              </div>
            ) : (
              <div className={`count ${lowAmmo ? 'low' : ''}`}>
                {hud.ammo}
                <small> / {hud.reserve}</small>
              </div>
            )}
            {!hud.grenadeOut && (
              <div className={`nades ${hud.grenades === 0 ? 'none' : ''}`}>
                <GrenadeIcon />
                <span>FRAG ×{hud.grenades}</span>
              </div>
            )}
            {hud.grenadeOut ? (
              <div className="hint">
                {[bindings.fire && `${keyLabel(bindings.fire).toUpperCase()} THROW`, bindings.aim && `${keyLabel(bindings.aim).toUpperCase()} LOB`].filter(Boolean).join(' · ')}
              </div>
            ) : hud.reloading ? (
              <div className="reload">
                <div style={{ transform: `scaleX(${hud.reloadProgress})` }} />
                <span>RELOADING</span>
              </div>
            ) : hud.ammo === 0 && hud.reserve === 0 ? (
              <div className="hint">NO AMMO – GET A KILL TO SCAVENGE</div>
            ) : lowAmmo ? (
              <div className="hint">{bindings.reload ? `PRESS ${keyLabel(bindings.reload).toUpperCase()} TO RELOAD` : 'LOW AMMO'}</div>
            ) : null}
          </div>
        </>
      )}
      {hud.shielded && <div className="shield-note">SPAWN PROTECTION</div>}

      {/* Death */}
      {hud.deployed && !hud.alive && hud.phase === 'playing' && !hud.matchEnd && (
        <div className="death">
          {hud.killedBy ? (
            <div className="death-title">
              ELIMINATED BY <b style={{ color: hex(hud.killedBy.color) }}>{hud.killedBy.name}</b>
            </div>
          ) : (
            <div className="death-title">DEPLOYING…</div>
          )}
          {hud.killedBy && <div className="death-sub">Respawning in {hud.respawnIn.toFixed(1)}s</div>}
        </div>
      )}

      {(hud.showScores || (!hud.alive && hud.killedBy) || (hud.phase === 'ended' && !hud.matchEnd)) && !hud.matchEnd && (
        <Scoreboard players={hud.players} myId={hud.myId} />
      )}

      {hud.matchEnd && (
        <div className="overlay match-end">
          <div className="panel">
            <div className="eyebrow">MATCH OVER</div>
            <h1>
              {hud.matchEnd.winner === hud.myId
                ? 'VICTORY'
                : hud.matchEnd.winner
                  ? `${hud.matchEnd.standings.find((s) => s.id === hud.matchEnd!.winner)?.name ?? '?'} WINS`
                  : 'DRAW'}
            </h1>
            <Scoreboard players={hud.matchEnd.standings} myId={hud.myId} embedded />
            <div className="match-xp">
              <b>+{hud.xp.matchXp.toLocaleString()} XP</b> this match · {hud.xp.rank.name}, level {hud.xp.rank.level}
            </div>
            <div className="next">Next match in {Math.ceil(hud.matchEnd.restartIn)}s</div>
            <button className="btn ghost" onClick={leave}>
              Leave match
            </button>
          </div>
        </div>
      )}

      {!hud.deployed && !hud.matchEnd && (
        <div className="overlay join">
          <div className="panel">
            <div className="eyebrow">FREE FOR ALL</div>
            <h2>JOIN MATCH</h2>
            <div className="join-info">
              {hud.phase === 'playing' ? (
                <>
                  {fighting} {fighting === 1 ? 'soldier' : 'soldiers'} fighting · first to {hud.killLimit} kills · {fmtTime(hud.timeLeft)} left
                </>
              ) : (
                <>Next match in {fmtTime(hud.timeLeft)}</>
              )}
            </div>
            <LoadoutPicker value={hud.loadout} onChange={onLoadout} compact />
            <button className="btn join-btn" autoFocus onClick={join}>
              Join match
            </button>
            <Controls bindings={bindings} toggles={toggles} />
            <button className="btn ghost" onClick={leave}>
              Leave match
            </button>
          </div>
        </div>
      )}

      {hud.deployed && !hud.locked && !hud.matchEnd && (
        <div className="overlay pause">
          <div className="panel">
            <h2>{hud.alive ? 'CLICK TO PLAY' : 'CLICK TO RESUME'}</h2>
            <LoadoutPicker value={hud.loadout} onChange={onLoadout} compact />
            <p className="loadout-note">A new loadout comes with your next spawn.</p>
            <Controls bindings={bindings} toggles={toggles} />
            <button className="btn ghost" onClick={leave}>
              Leave match
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A small frag grenade: the body, the fuze and the lever down its side. */
/** Your rank at the top of the screen, under the timer: the level and its name, and the XP to the next. */
const XpBar = memo(function XpBar({ rank }: { rank: RankInfo }) {
  const fill = rank.xpForNext ? rank.xpIntoLevel / rank.xpForNext : 1;
  return (
    <div className="xp-bar">
      <div className="xp-label">
        <span>
          <RankInsignia level={rank.level} size={18} className="xp-insignia" />
          <b>{rank.level}</b> {rank.name}
        </span>
        <span>{rank.xpForNext === null ? `${rank.xp.toLocaleString()} XP · top rank` : `${rank.xpIntoLevel.toLocaleString()} / ${rank.xpForNext.toLocaleString()} XP`}</span>
      </div>
      <div className="xp-track">
        <span style={{ transform: `scaleX(${fill})` }} />
      </div>
    </div>
  );
});

function GrenadeIcon() {
  return (
    <svg className="nade-icon" viewBox="0 0 14 18" aria-hidden="true">
      <circle cx="7" cy="11.5" r="5.5" fill="currentColor" />
      <rect x="5" y="3.5" width="4" height="3.5" rx="0.6" fill="currentColor" />
      <path d="M8.5 3.6 L11.6 3.2 L12.4 9.5" stroke="currentColor" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      <circle cx="3.6" cy="4.6" r="1.6" stroke="currentColor" strokeWidth="0.9" fill="none" />
    </svg>
  );
}

/** FPS and frame time in the top-left corner (Options → Graphics). Dashes until the first half second is measured. */
function FrameCounters({ hud, graphics }: Pick<Props, 'hud' | 'graphics'>) {
  const f = hud.frames;
  return (
    <div className="frame-counters">
      {graphics.showFps && (
        <div>
          <b>{f ? Math.round(f.fps) : '–'}</b> FPS <span>· 1% low {f ? Math.round(f.lowFps) : '–'}</span>
        </div>
      )}
      {graphics.showFrameTime && (
        <div>
          <b>{f ? f.frameMs.toFixed(1) : '–'}</b> ms <span>· P99 {f ? f.p99Ms.toFixed(1) : '–'} · max {f ? f.maxMs.toFixed(1) : '–'}</span>
          <div>&gt;33 ms {f?.over33 ?? '–'} · &gt;50 ms {f?.over50 ?? '–'}</div>
        </div>
      )}
    </div>
  );
}

/**
 * The crosshair of a type and color: lines around a gap and a circle on the gap's edge, which widen
 * with the gun's spread (`spreadGap`, in pixels), and a dot in the middle.
 */
export function Crosshair({
  type,
  color,
  size,
  spreadGap,
}: {
  type: CrosshairType;
  color: string;
  size: number;
  spreadGap: number;
}) {
  return (
    <div className="crosshair" style={crosshairStyle(size, spreadGap, color)}>
      {crosshairParts(type).map((part) => (
        <i key={part} className={part} />
      ))}
    </div>
  );
}

/** The current key for every action (read-only; they are changed in Options > Controls). */
export const Controls = memo(function Controls({ bindings, toggles }: { bindings: Bindings; toggles: Toggles }) {
  const rows: [string, string][] = [
    ['Mouse', 'Look around'],
    ...ACTIONS.map(({ id }): [string, string] => [keyLabel(bindings[id]), actionName(id, toggles)]),
    ['Esc', 'Release mouse'],
  ];
  return (
    <div className="controls" style={{ gridTemplateRows: `repeat(${Math.ceil(rows.length / 2)}, auto)` }}>
      {rows.map(([k, v]) => (
        <div key={v}>
          <kbd>{k}</kbd>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
});

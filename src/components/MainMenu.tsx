import { useState, type FormEvent } from 'react';
import { MAX_PLAYERS, KILL_LIMIT, MATCH_TIME } from '../../shared/constants';
import { Controls } from './Hud';

export interface Settings {
  name: string;
  sensitivity: number;
  volume: number;
  server: string;
}

interface Props {
  settings: Settings;
  connecting: boolean;
  error?: string;
  onDeploy: (s: Settings) => void;
}

export function MainMenu({ settings, connecting, error, onDeploy }: Props) {
  const [s, setS] = useState(settings);
  const [advanced, setAdvanced] = useState(!!settings.server);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onDeploy({ ...s, name: s.name.trim() || 'Soldier' });
  };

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

        <div className="menu-grid">
          <form className="panel" onSubmit={submit}>
            <label>
              Callsign
              <input
                autoFocus
                maxLength={16}
                value={s.name}
                onChange={(e) => setS({ ...s, name: e.target.value })}
                placeholder="Soldier"
              />
            </label>
            <label>
              Mouse sensitivity <em>{s.sensitivity.toFixed(2)}</em>
              <input
                type="range"
                min={0.2}
                max={3}
                step={0.05}
                value={s.sensitivity}
                onChange={(e) => setS({ ...s, sensitivity: Number(e.target.value) })}
              />
            </label>
            <label>
              Volume <em>{Math.round(s.volume * 100)}%</em>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={s.volume}
                onChange={(e) => setS({ ...s, volume: Number(e.target.value) })}
              />
            </label>
            {advanced ? (
              <label>
                Server address <em>optional</em>
                <input
                  value={s.server}
                  onChange={(e) => setS({ ...s, server: e.target.value })}
                  placeholder="same as this page (e.g. 192.168.1.20:3001)"
                />
              </label>
            ) : (
              <button type="button" className="link" onClick={() => setAdvanced(true)}>
                Connect to another server…
              </button>
            )}
            {error && <div className="error">{error}</div>}
            <button className="btn" type="submit" disabled={connecting}>
              {connecting ? 'Connecting…' : 'Deploy'}
            </button>
          </form>

          <div className="panel info">
            <h3>Controls</h3>
            <Controls />
            <h3>Playing with friends</h3>
            <p>
              Everyone opens the same address the host uses – on a LAN that's the host's IP, e.g.{' '}
              <code>http://192.168.1.20:5173</code>. Empty slots are filled with bots, so you can also play solo.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

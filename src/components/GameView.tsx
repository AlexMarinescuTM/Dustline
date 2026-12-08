import { useEffect, useRef, useState } from 'react';
import { Engine, type EngineOptions } from '../game/Engine';
import type { HudState } from '../game/hud';
import type { Network, Welcome } from '../game/Network';
import { Hud } from './Hud';

interface Props {
  net: Network;
  welcome: Welcome;
  options: EngineOptions;
  /** Crosshair size, a percentage of the full size (src/game/crosshair.ts). */
  crosshairSize: number;
  onExit: (error?: string) => void;
}

export function GameView({ net, welcome, options, crosshairSize, onExit }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const [hud, setHud] = useState<HudState | null>(null);

  useEffect(() => {
    const engine = new Engine(hostRef.current!, net, welcome.id, welcome.killLimit, options, setHud);
    engineRef.current = engine;
    net.onClose = () => exitRef.current('Lost connection to the game server.');
    return () => {
      net.onClose = null;
      engine.dispose();
      engineRef.current = null;
    };
    // The engine lives for the whole match; it is recreated only when the view remounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net]);

  return (
    <div className="game" onClick={() => engineRef.current?.lock()}>
      <div ref={hostRef} className="canvas-host" />
      {hud && (
        <Hud
          hud={hud}
          bindings={options.bindings}
          toggles={options.toggles}
          graphics={options.graphics}
          crosshairSize={crosshairSize}
          onLeave={() => exitRef.current()}
        />
      )}
    </div>
  );
}

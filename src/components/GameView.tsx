import { useCallback, useEffect, useRef, useState } from 'react';
import { Engine, type EngineOptions } from '../game/Engine';
import type { HudState } from '../game/hud';
import type { Network, Welcome } from '../game/Network';
import type { CrosshairType } from '../game/crosshair';
import type { PrimaryId } from '../../shared/constants';
import { Hud } from './Hud';

interface Props {
  net: Network;
  welcome: Welcome;
  options: EngineOptions;
  /** Crosshair type, color ("#rrggbb") and size, a percentage of the full size (src/game/crosshair.ts). */
  crosshairType: CrosshairType;
  crosshairColor: string;
  crosshairSize: number;
  onExit: (error?: string) => void;
  /** A new loadout picked in the match (saved with the settings). */
  onLoadout: (primary: PrimaryId) => void;
}

export function GameView({ net, welcome, options, crosshairType, crosshairColor, crosshairSize, onExit, onLoadout }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const exitRef = useRef(onExit);
  exitRef.current = onExit;
  const loadoutRef = useRef(onLoadout);
  loadoutRef.current = onLoadout;
  // The same functions every render, so the HUD's memoised parts (the loadout picker) don't redraw for them
  const leave = useCallback(() => exitRef.current(), []);
  const join = useCallback(() => engineRef.current?.deploy(), []);
  const pickLoadout = useCallback((primary: PrimaryId) => {
    engineRef.current?.setLoadout(primary);
    loadoutRef.current(primary);
  }, []);
  const [hud, setHud] = useState<HudState | null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const lost = () => exitRef.current('Graphics context lost. Try joining again.');
    // Context loss is dispatched on the canvas and does not bubble.
    host.addEventListener('webglcontextlost', lost, true);
    let engine: Engine;
    try {
      engine = new Engine(host, net, welcome.id, welcome.killLimit, options, setHud);
    } catch (error) {
      host.removeEventListener('webglcontextlost', lost, true);
      console.error('Game initialization failed', error);
      exitRef.current('Could not start the game. Check WebGL 2 and hardware acceleration, then retry.');
      return;
    }
    engineRef.current = engine;
    net.onClose = () => exitRef.current('Lost connection to the game server.');
    return () => {
      host.removeEventListener('webglcontextlost', lost, true);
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
          hitmarker={options.hitmarker}
          crosshairType={crosshairType}
          crosshairColor={crosshairColor}
          crosshairSize={crosshairSize}
          onLeave={leave}
          onJoin={join}
          onLoadout={pickLoadout}
        />
      )}
    </div>
  );
}

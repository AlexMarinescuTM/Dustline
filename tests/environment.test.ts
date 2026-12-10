import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { blocked, clutterLayout, type Piece } from '../src/game/clutter';
import { useGrade } from '../src/game/grade';
import { WEATHER, weather } from '../src/game/weathering';
import { ARENA, MAP_BOXES, SPAWN_POINTS } from '../shared/map';

// The grittier environment: ground clutter that is only for show (clutter.ts), the colour grade
// (grade.ts) and the weathering patched into the level's materials (weathering.ts).

const layout = clutterLayout();
const all = (): [string, Piece][] => Object.entries(layout).flatMap(([k, list]) => (list as Piece[]).map((p): [string, Piece] => [k, p]));

describe('the ground clutter', () => {
  it('is laid out the same every time, so every player sees the same', () => {
    expect(clutterLayout()).toEqual(layout);
  });

  it('has plenty of each kind', () => {
    expect(layout.stones.length).toBeGreaterThan(700);
    expect(layout.rubble.length).toBeGreaterThan(300);
    expect(layout.grass.length).toBeGreaterThan(250);
    expect(layout.litter.length).toBeGreaterThan(50);
  });

  it('is inside the arena, and never inside a box: it is not solid, so a player must not see it poke out of a wall', () => {
    for (const [, p] of all()) {
      expect(Math.abs(p.pos[0])).toBeLessThan(ARENA);
      expect(Math.abs(p.pos[2])).toBeLessThan(ARENA);
      expect(blocked(p.pos[0], p.pos[2], 0)).toBe(false);
    }
  });

  it('is low enough to walk through without noticing (under 0.35 m), and small', () => {
    for (const [kind, p] of all()) {
      const top = kind === 'grass' ? p.scale[1] : p.pos[1] + p.scale[1];
      expect(top).toBeLessThan(0.35);
      expect(Math.max(p.scale[0], p.scale[2])).toBeLessThan(kind === 'grass' ? 0.55 : 0.4); // a tuft's card is a little wider than it is tall
    }
  });

  it('keeps the grass off the spawn points', () => {
    for (const g of layout.grass) for (const s of SPAWN_POINTS) expect(Math.hypot(g.pos[0] - s.pos[0], g.pos[2] - s.pos[2])).toBeGreaterThan(1.1);
  });

  it('heaps the rubble at the foot of the walls and concrete', () => {
    const near = layout.rubble.filter((p) => blocked(p.pos[0], p.pos[2], 1.2, MAP_BOXES.filter((b) => b.kind !== 'crate' && b.kind !== 'container')));
    expect(near.length).toBe(layout.rubble.length);
  });
});

describe('the colour grade', () => {
  it("goes into three.js's tone mapping once, and the renderer uses it", () => {
    const renderer = { toneMapping: THREE.NoToneMapping } as unknown as THREE.WebGLRenderer;
    useGrade(renderer);
    expect(renderer.toneMapping).toBe(THREE.CustomToneMapping);
    const chunk = THREE.ShaderChunk.tonemapping_pars_fragment;
    expect(chunk).toContain('An olive-brown cast');
    expect(chunk).not.toContain('vec3 CustomToneMapping( vec3 color ) { return color; }');
    useGrade(renderer);
    expect(THREE.ShaderChunk.tonemapping_pars_fragment).toBe(chunk);
  });
});

describe('the weathering', () => {
  it("patches the standard material's shader where it means to (world position, normal and the grime after the colour map)", () => {
    {
      const m = weather(new THREE.MeshStandardMaterial(), WEATHER.concrete, 'test');
      const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
      m.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
      expect(shader.vertexShader).toContain('vWorldPos = (modelMatrix * wPos).xyz;');
      expect(shader.vertexShader).toContain('instanceMatrix * wPos');
      expect(shader.fragmentShader).toContain('float wNoise(vec3 x)');
      expect(shader.fragmentShader.indexOf('weather.x')).toBeGreaterThan(shader.fragmentShader.indexOf('vec4 diffuseColor'));
      expect((shader.uniforms.weather.value as THREE.Vector4).x).toBeCloseTo(WEATHER.concrete.grime);
      expect(m.customProgramCacheKey()).toBe('weather-test');
    }
  });
});

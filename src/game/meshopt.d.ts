// Three bundles this helper with its addons, without a corresponding @types/three declaration.
declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    supported: boolean;
    ready: Promise<void>;
    simplify<T extends Uint16Array | Uint32Array>(
      indices: T, positions: Float32Array, stride: number, targetCount: number, error: number, flags: string[],
    ): [T, number];
  };
}

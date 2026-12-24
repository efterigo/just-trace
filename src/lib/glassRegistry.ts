import { createContext, useCallback, useContext, useEffect, useRef } from 'react';

// 0: Bento panel, 1: Input capsule, 2: Sliding tab lens, 3: Top-bar pill.
export type GlassKind = 0 | 1 | 2 | 3;

export interface GlassSurfaceEntry {
  id: string;
  element: HTMLElement;
  kind: GlassKind;
  radius: number;
  order: number;
}

export class GlassRegistry {
  private entries = new Map<string, GlassSurfaceEntry>();

  register(entry: GlassSurfaceEntry): void {
    this.entries.set(entry.id, entry);
  }

  unregister(id: string): void {
    this.entries.delete(id);
  }

  snapshot(): GlassSurfaceEntry[] {
    return Array.from(this.entries.values()).sort((a, b) => a.order - b.order);
  }
}

export const GlassRegistryContext = createContext<GlassRegistry | null>(null);

export function useGlassSurface<T extends HTMLElement = HTMLElement>(
  id: string,
  kind: GlassKind,
  radius: number,
  order: number
) {
  const registry = useContext(GlassRegistryContext);
  const elRef = useRef<T | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!registry || !el) return;
    registry.register({ id, element: el, kind, radius, order });
    return () => {
      registry.unregister(id);
    };
  }, [registry, id, kind, radius, order]);

  const setRef = useCallback(
    (node: T | null) => {
      if (elRef.current && elRef.current !== node && registry) {
        registry.unregister(id);
      }
      elRef.current = node;
      if (node && registry) {
        registry.register({ id, element: node, kind, radius, order });
      }
    },
    [registry, id, kind, radius, order]
  );

  return setRef;
}

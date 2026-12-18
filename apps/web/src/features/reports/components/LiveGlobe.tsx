'use client';

import type { LivePoint } from '@erp/contracts';
import { useColorScheme } from '@mui/material/styles';
import { type Ref, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import Globe, { type GlobeMethods } from 'react-globe.gl';
import { MeshBasicMaterial } from 'three';
import { feature } from 'topojson-client';
import countries110m from 'world-atlas/countries-110m.json';

/** Lo que el panel puede pedirle al globo: acercar, alejar e ir a un lugar. */
export type LiveGlobeHandle = { zoom: (factor: number) => void; goTo: (lat: number, lng: number) => void };

export type LiveGlobeColors = { visitors: string; orders: string };

type Marker = LivePoint & { kind: 'visitors' | 'orders' };
type Country = { type: 'Feature'; properties: { name: string }; geometry: { type: string; coordinates: unknown } };

// Países del mapa (una vez por carga del módulo).
const topology = countries110m as unknown as Parameters<typeof feature>[0];
type Ring = [number, number][];
/** Un polígono con menos de 3 puntos distintos (el mapa trae alguno, ej. en Corea del Norte) rompe los hexágonos de h3. */
const usable = (rings: Ring[]) => new Set((rings[0] ?? []).map(([x, y]) => `${x},${y}`)).size >= 3;
const COUNTRIES = (feature(topology, topology.objects.countries!) as unknown as { features: Country[] }).features.flatMap((f): Country[] => {
  if (f.geometry.type !== 'MultiPolygon') return usable(f.geometry.coordinates as Ring[]) ? [f] : [];
  const polygons = (f.geometry.coordinates as Ring[][]).filter(usable);
  return polygons.length ? [{ ...f, geometry: { type: 'MultiPolygon', coordinates: polygons } }] : [];
});

/** Latitud media de un país: los del norte en verde agua y los del sur en azul, como en Shopify. */
function meanLat(geometry: Country['geometry']): number {
  let total = 0;
  let count = 0;
  const walk = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      total += c[1] as number;
      count += 1;
    } else if (Array.isArray(c)) c.forEach(walk);
  };
  walk(geometry.coordinates);
  return count ? total / count : 0;
}

/** Mezcla dos colores #rrggbb (t de 0 a 1). */
function mix(a: string, b: string, t: number): string {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Globo 3D con los continentes en hexágonos; los visitantes de ahora y los pedidos de hoy son puntos con un pulso. */
export default function LiveGlobe({
  visitors,
  orders,
  colors,
  controlRef,
}: {
  visitors: LivePoint[];
  orders: LivePoint[];
  colors: LiveGlobeColors;
  /** No se llama "ref": el componente se carga con next/dynamic. */
  controlRef?: Ref<LiveGlobeHandle>;
}) {
  // El tema usa variables CSS: el modo real viene de useColorScheme (palette.mode queda en "light").
  const { mode, systemMode } = useColorScheme();
  const dark = (mode === 'system' ? systemMode : mode) === 'dark';
  const box = useRef<HTMLDivElement>(null);
  const globe = useRef<GlobeMethods | undefined>(undefined);
  const [size, setSize] = useState({ width: 0, height: 0 });

  // El globo ocupa todo su contenedor (y se ajusta al cambiar el tamaño de la ventana).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useImperativeHandle(controlRef, () => ({
    zoom: (factor) => {
      const g = globe.current;
      if (!g) return;
      const pov = g.pointOfView();
      g.pointOfView({ altitude: Math.min(4, Math.max(0.4, pov.altitude * factor)) }, 400);
    },
    goTo: (lat, lng) => {
      const g = globe.current;
      if (!g) return;
      g.controls().autoRotate = false;
      g.pointOfView({ lat, lng, altitude: 1.4 }, 1200);
    },
  }));

  // Sin iluminación: las luces del globo aclaraban la esfera hasta dejarla blanca (sobre todo en modo oscuro).
  const material = useMemo(() => new MeshBasicMaterial({ color: dark ? '#12324a' : '#d9ecf8' }), [dark]);
  useEffect(() => () => material.dispose(), [material]);

  const north = dark ? '#3fc8b4' : '#5fd6c2';
  const south = dark ? '#4f8fdc' : '#7aa9ea';
  const markers = useMemo<Marker[]>(
    () => [...visitors.map((p) => ({ ...p, kind: 'visitors' as const })), ...orders.map((p) => ({ ...p, kind: 'orders' as const }))],
    [visitors, orders],
  );
  const max = Math.max(1, ...markers.map((m) => m.count));

  const ready = () => {
    const g = globe.current;
    if (!g) return;
    // Vista inicial sobre América (como en Shopify) y un giro lento hasta que el usuario lo mueva.
    g.pointOfView({ lat: 15, lng: -50, altitude: 2.1 }, 0);
    const controls = g.controls();
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.25;
    controls.enableZoom = true;
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
    });
  };

  return (
    <div ref={box} style={{ position: 'absolute', inset: 0 }} aria-label="Globo con los visitantes y pedidos" role="img">
      {size.width > 0 && (
        <Globe
          ref={globe}
          width={size.width}
          height={size.height}
          backgroundColor="rgba(0,0,0,0)"
          globeMaterial={material}
          showAtmosphere
          atmosphereColor={dark ? '#3f8fd8' : '#9cc9f0'}
          atmosphereAltitude={0.18}
          hexPolygonsData={COUNTRIES}
          hexPolygonResolution={3}
          hexPolygonMargin={0.35}
          hexPolygonAltitude={0.004}
          hexPolygonColor={(d) => mix(south, north, Math.min(1, Math.max(0, (meanLat((d as Country).geometry) + 40) / 100)))}
          hexPolygonLabel={(d) => (d as Country).properties.name}
          pointsData={markers}
          pointLat="lat"
          pointLng="lng"
          pointAltitude={0.012}
          pointRadius={(d) => 0.35 + 0.5 * Math.sqrt((d as Marker).count / max)}
          pointColor={(d) => ((d as Marker).kind === 'orders' ? colors.orders : colors.visitors)}
          pointLabel={(d) => {
            const m = d as Marker;
            return `${m.label}: ${m.count} ${m.kind === 'orders' ? (m.count === 1 ? 'pedido' : 'pedidos') : m.count === 1 ? 'visitante' : 'visitantes'}`;
          }}
          ringsData={markers}
          ringLat="lat"
          ringLng="lng"
          ringColor={(d: object) => {
            const c = (d as Marker).kind === 'orders' ? colors.orders : colors.visitors;
            return (t: number) => `${c}${Math.round((1 - t) * 255).toString(16).padStart(2, '0')}`;
          }}
          ringMaxRadius={3}
          ringPropagationSpeed={1.5}
          ringRepeatPeriod={1400}
          onGlobeReady={ready}
        />
      )}
    </div>
  );
}

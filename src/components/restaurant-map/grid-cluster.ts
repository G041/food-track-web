import type { MapMarker } from './types';

// Agrupado simple por grilla para el mapa de Expo Go (react-native-maps no agrupa por su cuenta).
// El mapa real (MapLibre, web y nativo) usa el agrupado propio de MapLibre: ver pins.ts.

export type MapRegion = { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number };
export type GridCluster = { key: string; latitude: number; longitude: number; count: number };

/** Celdas de la grilla a lo ancho de la pantalla. */
const COLUMNS = 6;
/** Por debajo de este ancho de mapa (grados, ~zoom 15) cada lugar tiene su pin, como en el mapa real. */
const INDIVIDUAL_DELTA = 0.012;
/** Margen alrededor de la zona visible, en proporción a su tamaño: evita huecos al mover el mapa. */
const MARGIN = 0.25;

/**
 * Lo que hay que dibujar para una zona del mapa: solo los lugares dentro de la zona visible,
 * y los que quedan muy juntos, agrupados en un círculo con la cantidad.
 */
export function clusterForRegion(markers: MapMarker[], region: MapRegion, alwaysShowId?: number | null) {
  const halfLat = region.latitudeDelta * (0.5 + MARGIN);
  const halfLng = region.longitudeDelta * (0.5 + MARGIN);
  const inView = markers.filter(
    (m) => Math.abs(m.latitude - region.latitude) <= halfLat && Math.abs(m.longitude - region.longitude) <= halfLng,
  );

  if (region.longitudeDelta <= INDIVIDUAL_DELTA) return { pins: inView, clusters: [] as GridCluster[] };

  const cellLng = region.longitudeDelta / COLUMNS;
  // Celdas cuadradas en pantalla: un grado de latitud ocupa más que uno de longitud lejos del ecuador.
  const cellLat = cellLng * Math.cos((region.latitude * Math.PI) / 180);
  const cells = new Map<string, MapMarker[]>();
  const pins: MapMarker[] = [];
  for (const m of inView) {
    if (m.id === alwaysShowId) {
      pins.push(m);
      continue;
    }
    const key = `${Math.floor(m.longitude / cellLng)}:${Math.floor(m.latitude / cellLat)}`;
    const cell = cells.get(key);
    if (cell) cell.push(m);
    else cells.set(key, [m]);
  }

  const clusters: GridCluster[] = [];
  for (const [key, cell] of cells) {
    if (cell.length === 1) {
      pins.push(cell[0]);
      continue;
    }
    clusters.push({
      key: `${key}:${cell.length}`,
      latitude: cell.reduce((sum, m) => sum + m.latitude, 0) / cell.length,
      longitude: cell.reduce((sum, m) => sum + m.longitude, 0) / cell.length,
      count: cell.length,
    });
  }
  return { pins, clusters };
}

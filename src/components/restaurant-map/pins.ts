import type {
  CircleLayerSpecification,
  FilterSpecification,
  SymbolLayerSpecification,
} from '@maplibre/maplibre-gl-style-spec';

import type { CategorySlug } from '@/lib/api';
import { CATEGORIES, categoryMeta } from '@/lib/categories';

import type { MapMarker } from './types';

// Los lugares se dibujan como capas del mapa (GPU) y no como una vista de React por lugar:
// con cientos de marcadores, una vista por pin traba el mapa en web (nodos DOM) y lo cuelga
// en nativo (vistas reposicionadas en cada cuadro). Los pines cercanos se agrupan en un círculo
// con la cantidad; el agrupado lo hace MapLibre fuera del hilo de JS.
// Lo comparten index.web.tsx (MapLibre GL JS) y native-map.tsx (MapLibre Native).

export const PIN_SOURCE = 'restaurants';
export const CLUSTER_LAYER = 'restaurants-clusters';
export const CLUSTER_COUNT_LAYER = 'restaurants-cluster-count';
export const PIN_LAYER = 'restaurants-pins';

/** Radio de agrupado, en píxeles. */
export const CLUSTER_RADIUS = 50;
/** Hasta este zoom se agrupa: desde el 15 (el zoom al que el mapa enfoca un lugar) cada lugar tiene su pin. */
export const CLUSTER_MAX_ZOOM = 14;

/** Nombre de la imagen del pin de una categoría dentro del estilo del mapa. */
export const pinImageName = (slug: CategorySlug) => `pin-${slug}`;
export const PIN_SLUGS = CATEGORIES.map((c) => c.slug);

export type PinProperties = { id: number; category: CategorySlug };
export type PinCollection = GeoJSON.FeatureCollection<GeoJSON.Point, PinProperties>;

export function toPinCollection(markers: MapMarker[]): PinCollection {
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature',
      id: m.id,
      geometry: { type: 'Point', coordinates: [m.longitude, m.latitude] },
      // categoryMeta cae en la primera categoría si llega una desconocida: siempre hay imagen de pin.
      properties: { id: m.id, category: categoryMeta(m.category).slug },
    })),
  };
}

type WithoutSource<T> = Omit<T, 'source'>;

// Colores fijos: los tokens del tema son variables CSS en web y el mapa no las entiende.
const CLUSTER_COLOR = '#E4572E';

export const clusterLayer: WithoutSource<CircleLayerSpecification> = {
  id: CLUSTER_LAYER,
  type: 'circle',
  filter: ['has', 'point_count'],
  paint: {
    'circle-color': CLUSTER_COLOR,
    'circle-radius': ['step', ['get', 'point_count'], 16, 10, 19, 50, 23, 200, 27],
    'circle-stroke-width': 2,
    'circle-stroke-color': '#ffffff',
  },
};

export const clusterCountLayer: WithoutSource<SymbolLayerSpecification> = {
  id: CLUSTER_COUNT_LAYER,
  type: 'symbol',
  filter: ['has', 'point_count'],
  layout: {
    'text-field': ['to-string', ['get', 'point_count']],
    // Fuente de los estilos de OpenFreeMap (las sirve su servidor de glifos).
    'text-font': ['Noto Sans Bold'],
    'text-size': 13,
    'text-allow-overlap': true,
    'text-ignore-placement': true,
  },
  paint: { 'text-color': '#ffffff' },
};

/** Pines sueltos. El seleccionado se saca de la capa: lo dibuja el mapa aparte, más grande. */
export function pinLayer(selectedId: number | null | undefined): WithoutSource<SymbolLayerSpecification> {
  const notCluster: FilterSpecification = ['!', ['has', 'point_count']];
  return {
    id: PIN_LAYER,
    type: 'symbol',
    filter: selectedId == null ? notCluster : ['all', notCluster, ['!=', ['get', 'id'], selectedId]],
    layout: {
      'icon-image': ['concat', 'pin-', ['get', 'category']],
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'icon-ignore-placement': true,
    },
  };
}

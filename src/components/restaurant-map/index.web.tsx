import 'maplibre-gl/dist/maplibre-gl.css';

import Ionicons from '@expo/vector-icons/Ionicons';
import { setWorkerUrl, type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layer, Map, Marker, Source, type MapRef } from 'react-map-gl/maplibre';
import { StyleSheet, View } from 'react-native';

import { categoryMeta } from '@/lib/categories';
import { colors } from '@/theme/tokens';

import { useMapStyle } from './map-tones';
import {
  CLUSTER_LAYER,
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS,
  PIN_LAYER,
  PIN_SLUGS,
  PIN_SOURCE,
  clusterCountLayer,
  clusterLayer,
  pinImageName,
  pinLayer,
  toPinCollection,
} from './pins';
import { type RestaurantMapProps } from './types';

export type { MapMarker, RestaurantMapProps } from './types';

// Metro no empaqueta el worker de MapLibre: se copia a public/ en postinstall.
setWorkerUrl('/maplibre-gl-worker.mjs');

// Imágenes de los pines (public/map-pins, generadas con scripts/generate-map-pins.browser.js), a 3x.
const PIN_PIXEL_RATIO = 3;
const PIN_IMAGE_IDS = new Set(PIN_SLUGS.map(pinImageName));
const INTERACTIVE_LAYERS = [CLUSTER_LAYER, PIN_LAYER];
const pinBitmaps: Record<string, Promise<ImageBitmap>> = {};

function loadPinBitmap(id: string) {
  pinBitmaps[id] ??= fetch(`/map-pins/${id}.png`)
    .then((r) => {
      if (!r.ok) throw new Error(`pin ${r.status}`);
      return r.blob();
    })
    .then((blob) => createImageBitmap(blob));
  pinBitmaps[id].catch(() => delete pinBitmaps[id]);
  return pinBitmaps[id];
}

/** Registra en el estilo la imagen de un pin. Al cambiar de estilo (tema o tono) el mapa las vuelve a pedir. */
async function addPinImage(map: MapLibreMap, id: string) {
  if (!PIN_IMAGE_IDS.has(id)) return;
  try {
    const bitmap = await loadPinBitmap(id);
    if (!map.hasImage(id)) map.addImage(id, bitmap, { pixelRatio: PIN_PIXEL_RATIO });
  } catch {
    // Sin la imagen el pin no se dibuja; el resto del mapa sigue funcionando.
  }
}

const SELECTED_PIN_SIZE = 44;
const PIN_TIP_HEIGHT = 8;
// The geographic anchor is the tip; visually center the circular marker above it.
const SELECTED_PIN_CENTER_OFFSET = SELECTED_PIN_SIZE / 2 + PIN_TIP_HEIGHT - 1;

export default function RestaurantMap({
  markers = [],
  selectedId,
  onMarkerPress,
  onMapPress,
  userLocation,
  focus,
  previewFocus,
  focusCenterY,
  initialCenter,
  initialZoom = 12,
  pickedPoint,
  onPick,
}: RestaurantMapProps) {
  const mapRef = useRef<MapRef | null>(null);
  const [overPin, setOverPin] = useState(false);
  const data = useMemo(() => toPinCollection(markers), [markers]);
  const pins = useMemo(() => pinLayer(selectedId), [selectedId]);
  const selected = selectedId == null ? undefined : markers.find((m) => m.id === selectedId);
  const selectedMeta = selected && categoryMeta(selected.category);

  // El mapa pide las imágenes de los pines a medida que el estilo las necesita.
  const setMap = useCallback((ref: MapRef | null) => {
    mapRef.current = ref;
    const map = ref?.getMap();
    map?.setMissingStyleImageResolver((id) => addPinImage(map, id));
  }, []);
  // Estilo según el tema y el tono que eligió el usuario (Perfil → Apariencia → Tono del mapa).
  const mapStyle = useMapStyle();

  const focusMap = useCallback((target: NonNullable<RestaurantMapProps['focus']>, centerRestaurantPin = false) => {
    const map = mapRef.current;
    if (!map) return;
    const offsetY = focusCenterY == null ? 0 : focusCenterY - map.getCanvas().clientHeight / 2
      + (centerRestaurantPin ? SELECTED_PIN_CENTER_OFFSET : 0);
    map.flyTo({
      center: [target.longitude, target.latitude],
      zoom: target.zoom ?? Math.max(map.getZoom(), 14),
      duration: 700,
      offset: [0, offsetY],
    });
  }, [focusCenterY]);

  useEffect(() => {
    if (focus) focusMap(focus);
  }, [focus, focusMap]);

  useEffect(() => {
    if (previewFocus) focusMap(previewFocus, true);
  }, [previewFocus, focusMap]);

  return (
    <View style={styles.container}>
      <Map
        ref={setMap}
        initialViewState={{ ...initialCenter, zoom: initialZoom }}
        onLoad={() => {
          const target = previewFocus ?? focus;
          if (target) focusMap(target, !!previewFocus);
        }}
        mapStyle={mapStyle as never}
        attributionControl={{ compact: true }}
        style={{ position: 'absolute', inset: 0 }}
        cursor={onPick ? 'crosshair' : overPin ? 'pointer' : 'grab'}
        interactiveLayerIds={INTERACTIVE_LAYERS}
        onMouseEnter={() => setOverPin(true)}
        onMouseLeave={() => setOverPin(false)}
        onClick={(e) => {
          const feature = e.features?.[0];
          if (feature?.layer.id === PIN_LAYER) {
            onMarkerPress?.(Number(feature.properties.id));
            return;
          }
          if (feature?.layer.id === CLUSTER_LAYER && feature.geometry.type === 'Point') {
            // Tocar un grupo acerca el mapa hasta que se separa.
            const center = feature.geometry.coordinates as [number, number];
            const map = e.target;
            (map.getSource(PIN_SOURCE) as GeoJSONSource | undefined)
              ?.getClusterExpansionZoom(Number(feature.properties.cluster_id))
              .then((zoom) => map.easeTo({ center, zoom: Math.min(zoom, CLUSTER_MAX_ZOOM + 1), duration: 500 }))
              .catch(() => {});
            return;
          }
          const coords = { latitude: e.lngLat.lat, longitude: e.lngLat.lng };
          onPick?.(coords);
          onMapPress?.(coords);
        }}>
        {userLocation && (
          <Marker {...userLocation} anchor="center">
            <View style={styles.userHalo}>
              <View style={styles.userDot} />
            </View>
          </Marker>
        )}

        {markers.length > 0 && (
          <Source
            id={PIN_SOURCE}
            type="geojson"
            data={data}
            cluster
            clusterRadius={CLUSTER_RADIUS}
            clusterMaxZoom={CLUSTER_MAX_ZOOM}>
            <Layer {...clusterLayer} />
            <Layer {...clusterCountLayer} />
            <Layer {...pins} />
          </Source>
        )}

        {/* Solo el lugar seleccionado es una vista de React: más grande y por encima del resto. */}
        {selected && selectedMeta && (
          <Marker
            latitude={selected.latitude}
            longitude={selected.longitude}
            anchor="bottom"
            style={{ zIndex: 2, cursor: 'pointer' }}
            onClick={(e) => {
              e.originalEvent.stopPropagation();
              onMarkerPress?.(selected.id);
            }}>
            <View accessibilityLabel={selected.label} style={styles.pinWrap}>
              <View style={[styles.pin, { backgroundColor: selectedMeta.color }]}>
                <Ionicons name={selectedMeta.icon} size={20} color="#fff" />
              </View>
              <View style={[styles.pinTip, { borderTopColor: selectedMeta.color }]} />
            </View>
          </Marker>
        )}

        {pickedPoint && (
          <Marker
            {...pickedPoint}
            anchor="bottom"
            draggable
            onDragEnd={(e) => onPick?.({ latitude: e.lngLat.lat, longitude: e.lngLat.lng })}>
            <Ionicons name="location" size={44} color={colors.primary} />
          </Marker>
        )}
      </Map>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden', backgroundColor: colors.mapBg },
  pinWrap: { alignItems: 'center' },
  // Pin del lugar seleccionado. Los demás son imágenes de una capa del mapa (ver pins.ts).
  pin: {
    width: SELECTED_PIN_SIZE,
    height: SELECTED_PIN_SIZE,
    borderRadius: SELECTED_PIN_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#fff',
  },
  pinTip: {
    width: 0,
    height: 0,
    marginTop: -1,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderTopWidth: PIN_TIP_HEIGHT,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  userHalo: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(37, 117, 252, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#2575FC',
    borderWidth: 2,
    borderColor: '#fff',
  },
});

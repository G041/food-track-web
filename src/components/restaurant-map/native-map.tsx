import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Camera,
  GeoJSONSource,
  Images,
  Layer,
  Map,
  Marker,
  ViewAnnotation,
  type CameraRef,
  type GeoJSONSourceRef,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { categoryMeta } from '@/lib/categories';
import { colors } from '@/theme/tokens';

import { useMapStyle } from './map-tones';
import {
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS,
  PIN_SOURCE,
  clusterCountLayer,
  clusterLayer,
  pinLayer,
  toPinCollection,
} from './pins';
import { type RestaurantMapProps } from './types';

// Imágenes de los pines por categoría (assets/map-pins, generadas con scripts/generate-map-pins.browser.js).
// Las claves son los nombres que usa la capa de pines: pinImageName(slug).
const PIN_IMAGES = {
  'pin-restaurante': require('@/assets/map-pins/pin-restaurante.png'),
  'pin-bar': require('@/assets/map-pins/pin-bar.png'),
  'pin-merienda': require('@/assets/map-pins/pin-merienda.png'),
  'pin-bodegon': require('@/assets/map-pins/pin-bodegon.png'),
  'pin-comida-rapida': require('@/assets/map-pins/pin-comida-rapida.png'),
};

// Mapa nativo (iOS/Android) con MapLibre Native. Misma interfaz y mismo estilo de mapa que index.web.tsx.
// Lo carga index.tsx solo fuera de Expo Go (Expo Go no trae el módulo nativo de MapLibre).
export default function NativeMap({
  markers = [],
  selectedId,
  onMarkerPress,
  onMapPress,
  userLocation,
  focus,
  initialCenter,
  initialZoom = 12,
  pickedPoint,
  onPick,
}: RestaurantMapProps) {
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const sourceRef = useRef<GeoJSONSourceRef>(null);
  const data = useMemo(() => toPinCollection(markers), [markers]);
  const pins = useMemo(() => pinLayer(selectedId), [selectedId]);
  const selected = selectedId == null ? undefined : markers.find((m) => m.id === selectedId);
  const selectedMeta = selected && categoryMeta(selected.category);
  // En nativo, tocar un marcador también puede disparar el toque del mapa: se ignora ese segundo evento.
  const lastMarkerPress = useRef(0);
  // Estilo según el tema y el tono que eligió el usuario (Perfil → Apariencia → Tono del mapa).
  const mapStyle = useMapStyle();

  useEffect(() => {
    if (!focus) return;
    (async () => {
      const zoom = focus.zoom ?? Math.max((await mapRef.current?.getZoom()) ?? 0, 14);
      cameraRef.current?.flyTo({ center: [focus.longitude, focus.latitude], zoom, duration: 700 });
    })();
  }, [focus]);

  return (
    <View style={styles.container}>
      <Map
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle as never}
        logo={false}
        attributionPosition={{ bottom: 8, left: 8 }}
        compass={false}
        onPress={(e) => {
          if (Date.now() - lastMarkerPress.current < 400) return;
          const [longitude, latitude] = e.nativeEvent.lngLat;
          onPick?.({ latitude, longitude });
          onMapPress?.({ latitude, longitude });
        }}>
        <Camera
          ref={cameraRef}
          initialViewState={{ center: [initialCenter.longitude, initialCenter.latitude], zoom: initialZoom }}
        />

        {userLocation && (
          <Marker id="user-location" lngLat={[userLocation.longitude, userLocation.latitude]} anchor="center">
            <View style={styles.userHalo}>
              <View style={styles.userDot} />
            </View>
          </Marker>
        )}

        {markers.length > 0 && (
          <>
            <Images images={PIN_IMAGES} />
            <GeoJSONSource
              ref={sourceRef}
              id={PIN_SOURCE}
              data={data}
              cluster
              clusterRadius={CLUSTER_RADIUS}
              clusterMaxZoom={CLUSTER_MAX_ZOOM}
              onPress={(e) => {
                // El toque no sigue hasta el mapa (que deseleccionaría el lugar).
                e.stopPropagation();
                lastMarkerPress.current = Date.now();
                const feature = e.nativeEvent.features[0];
                if (!feature || feature.geometry.type !== 'Point') return;
                const clusterId = feature.properties?.cluster_id;
                if (clusterId == null) {
                  onMarkerPress?.(Number(feature.properties?.id));
                  return;
                }
                // Tocar un grupo acerca el mapa hasta que se separa.
                const center = feature.geometry.coordinates as [number, number];
                sourceRef.current
                  ?.getClusterExpansionZoom(Number(clusterId))
                  .then((zoom) =>
                    cameraRef.current?.easeTo({ center, zoom: Math.min(zoom, CLUSTER_MAX_ZOOM + 1), duration: 500 }),
                  )
                  .catch(() => {});
              }}>
              <Layer {...clusterLayer} />
              <Layer {...clusterCountLayer} />
              <Layer {...pins} />
            </GeoJSONSource>
          </>
        )}

        {/* Solo el lugar seleccionado es una vista de React: más grande y por encima del resto. */}
        {selected && selectedMeta && (
          <Marker
            key={selected.id}
            id={`restaurant-${selected.id}`}
            lngLat={[selected.longitude, selected.latitude]}
            anchor="bottom"
            onPress={() => {
              lastMarkerPress.current = Date.now();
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
          <ViewAnnotation
            id="picked-point"
            lngLat={[pickedPoint.longitude, pickedPoint.latitude]}
            anchor="bottom"
            draggable
            onDragEnd={(e) => {
              const [longitude, latitude] = e.nativeEvent.lngLat;
              onPick?.({ latitude, longitude });
            }}>
            <Ionicons name="location" size={44} color={colors.primary} />
          </ViewAnnotation>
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
    width: 44,
    height: 44,
    borderRadius: 22,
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
    borderTopWidth: 8,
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

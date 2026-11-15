import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import {
  Animated,
  FlatList,
  PanResponder,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type ViewStyle,
} from 'react-native';

import type { SheetSnap } from '@/features/map/sheet-store';
import { colors, font, MAX_CONTENT_WIDTH, radius, shadow, space } from '@/theme/tokens';

// Cabecera visible al plegar el panel, con una separación compacta sobre las tabs.
const HANDLE_AREA = 72;
const COLLAPSED_NAV_GAP = 12;
// Keep room for three 44pt action targets, the photo footer and card padding.
const MIN_COMPACT_CARD_HEIGHT = 220;
const COMPACT_HEADER_HEIGHT = 33;
const ORDER: SheetSnap[] = ['collapsed', 'half', 'full'];
const native = Platform.OS !== 'web';

/**
 * Panel deslizable sobre el mapa con tres posiciones (como Airbnb):
 * escondido (asoma la manija), a media altura, o completo (tapa el mapa).
 * Se arrastra desde la manija/título; tocarla alterna entre posiciones.
 *
 * La lista es virtualizada: solo se montan las tarjetas cercanas a la zona visible. Con cientos de
 * lugares, montar todas las tarjetas a la vez trababa la pantalla del mapa y podía cerrar la app.
 */
export function NearbySheet<T>({
  snap,
  animated = true,
  onSnapChange,
  fullTop,
  bottomInset,
  title,
  subtitle,
  headerAccessory,
  floatingOverMap,
  scrollKey,
  onCompactIndexChange,
  onTopChange,
  data,
  keyExtractor,
  renderItem,
  empty,
}: {
  snap: SheetSnap;
  animated?: boolean;
  onSnapChange: (snap: SheetSnap) => void;
  /** Hasta dónde sube el panel abierto por completo (debajo del buscador). */
  fullTop: number;
  /** Espacio ocupado por la barra de tabs flotante. */
  bottomInset: number;
  title: string;
  subtitle?: string;
  headerAccessory?: ReactNode;
  /** Controles que flotan sobre el borde del panel (p. ej. "centrar en mí"). */
  floatingOverMap?: ReactNode;
  /** Cuando cambia, la lista vuelve arriba. */
  scrollKey?: unknown;
  onCompactIndexChange?: (index: number) => void;
  /** Top edge of the snapped sheet, relative to its map container. */
  onTopChange?: (top: number) => void;
  data: readonly T[];
  keyExtractor: (item: T) => string;
  renderItem: (item: T, layout: { compact: boolean; cardHeight: number }) => ReactElement;
  /** Qué mostrar cuando no hay elementos (error o sin resultados). */
  empty?: ReactNode;
}) {
  const { height: windowHeight } = useWindowDimensions();
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [headerHeight, setHeaderHeight] = useState(29);
  const compact = snap === 'half';
  // En iOS instalada, visualViewport (y useWindowDimensions en web) puede excluir zonas
  // del sistema. El panel debe llegar al borde real de su contenedor, igual que las tabs.
  const sheetHeight = measuredHeight ?? Math.max(0, windowHeight - fullTop);

  const positions = useMemo(() => {
    const collapsed = Math.max(0, sheetHeight - (bottomInset + COLLAPSED_NAV_GAP + HANDLE_AREA));
    const halfVisibleHeight = Math.max(
      Math.round((sheetHeight + fullTop) * 0.5),
      MIN_COMPACT_CARD_HEIGHT + COMPACT_HEADER_HEIGHT + bottomInset + 22 + space.xs * 2,
    );
    const half = Math.min(collapsed, Math.max(0, sheetHeight - halfVisibleHeight));
    return { full: 0, half, collapsed } as Record<SheetSnap, number>;
  }, [sheetHeight, bottomInset, fullTop]);

  useEffect(() => {
    onTopChange?.(fullTop + positions[snap]);
  }, [fullTop, positions, snap, onTopChange]);

  // Leave room for the raised central map button as well as the tab bar.
  const compactHeight = Math.max(0, sheetHeight - positions.half - headerHeight - bottomInset - 22 - space.xs);

  const [y] = useState(() => new Animated.Value(positions[snap]));
  const current = useRef(positions[snap]);
  const start = useRef(0);
  const latest = useRef({ positions, snap, onSnapChange });
  useEffect(() => {
    latest.current = { positions, snap, onSnapChange };
  });
  const listRef = useRef<FlatList<T>>(null);
  // Gesto de cierre desde la lista: con la lista en el primer elemento, seguir tirando hacia abajo
  // arrastra el panel y, al soltar, lo baja a la posición siguiente.
  const scrollOffset = useRef(0);
  const listDrag = useRef({ startY: 0, startX: 0, lastY: 0, lastT: 0, vy: 0, active: false });

  function settleFromList(dy: number) {
    const { positions, snap, onSnapChange } = latest.current;
    const idx = ORDER.indexOf(snap);
    const travelled = start.current + dy - positions[snap];
    const lower = ORDER[Math.max(0, idx - 1)];
    const distance = Math.max(1, positions[lower] - positions[snap]);
    // Un tirón rápido o recorrer ~25% del tramo baja una posición; si no, vuelve a su lugar.
    if (lower !== snap && (listDrag.current.vy > 0.5 || travelled > distance * 0.25)) onSnapChange(lower);
    else Animated.spring(y, { toValue: positions[snap], useNativeDriver: native, bounciness: 2 }).start();
  }

  const listTouch = {
    onTouchStart: (e: { nativeEvent: { pageX: number; pageY: number; timestamp?: number } }) => {
      const d = listDrag.current;
      d.startY = d.lastY = e.nativeEvent.pageY;
      d.startX = e.nativeEvent.pageX;
      d.lastT = e.nativeEvent.timestamp ?? Date.now();
      d.vy = 0;
      d.active = false;
    },
    onTouchMove: (e: { nativeEvent: { pageX: number; pageY: number; timestamp?: number } }) => {
      const d = listDrag.current;
      const { snap, positions } = latest.current;
      if (snap === 'collapsed') return;
      const pageY = e.nativeEvent.pageY;
      const dy = pageY - d.startY;
      if (!d.active) {
        const downward = dy > 8 && dy > Math.abs(e.nativeEvent.pageX - d.startX);
        if (!downward || scrollOffset.current > 1) return;
        d.active = true;
        y.stopAnimation();
        start.current = current.current;
      }
      const t = e.nativeEvent.timestamp ?? Date.now();
      if (t > d.lastT) d.vy = (pageY - d.lastY) / (t - d.lastT);
      d.lastY = pageY;
      d.lastT = t;
      y.setValue(Math.min(positions.collapsed, Math.max(0, start.current + dy)));
    },
    // En touchend pageY no es fiable: se usa la última posición vista en onTouchMove.
    onTouchEnd: () => {
      const d = listDrag.current;
      if (!d.active) return;
      d.active = false;
      settleFromList(d.lastY - d.startY);
    },
    onTouchCancel: () => {
      const d = listDrag.current;
      if (!d.active) return;
      d.active = false;
      settleFromList(d.lastY - d.startY);
    },
  };
  const scrollEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (scrollEndTimer.current) clearTimeout(scrollEndTimer.current);
  }, [compact, compactHeight, scrollKey]);

  useEffect(() => {
    const id = y.addListener(({ value }) => (current.current = value));
    return () => y.removeListener(id);
  }, [y]);

  const previousSnap = useRef(snap);
  useLayoutEffect(() => {
    // Layout measurements and tab returns settle before paint. Only deliberate
    // snap changes animate; correcting the container height must never slide in.
    const shouldAnimate = animated && previousSnap.current !== snap;
    previousSnap.current = snap;
    y.stopAnimation();
    if (shouldAnimate) {
      Animated.spring(y, { toValue: positions[snap], useNativeDriver: native, bounciness: 2, speed: 14 }).start();
    } else {
      y.setValue(positions[snap]);
      current.current = positions[snap];
    }
  }, [snap, positions, animated, y]);

  useEffect(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    if (compact) onCompactIndexChange?.(0);
  }, [scrollKey, compact, onCompactIndexChange]);

  // Los handlers leen refs solo cuando ocurre el gesto (no durante el render).
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
          y.stopAnimation();
          start.current = current.current;
        },
        onPanResponderMove: (_e, g) => {
          y.setValue(Math.min(latest.current.positions.collapsed, Math.max(0, start.current + g.dy)));
        },
        onPanResponderRelease: (_e, g) => {
          const { positions, snap, onSnapChange } = latest.current;
          // Un toque (sin arrastre) alterna; un gesto rápido avanza una posición; si no, la más cercana.
          if (Math.abs(g.dy) < 6) {
            onSnapChange(snap === 'collapsed' ? 'half' : snap === 'half' ? 'full' : 'half');
            return;
          }
          const value = start.current + g.dy;
          const idx = ORDER.indexOf(snap);
          let next: SheetSnap;
          if (g.vy < -0.5) next = ORDER[Math.min(2, idx + 1)];
          else if (g.vy > 0.5) next = ORDER[Math.max(0, idx - 1)];
          else next = ORDER.reduce((a, b) => (Math.abs(positions[a] - value) <= Math.abs(positions[b] - value) ? a : b));
          if (next === snap) Animated.spring(y, { toValue: positions[snap], useNativeDriver: native, bounciness: 2 }).start();
          else onSnapChange(next);
        },
      }),
  );

  // La lista se desvanece al esconder el panel (solo queda la manija con el título).
  const listOpacity = y.interpolate({
    inputRange: [Math.max(0, positions.half - 1), Math.max(1, positions.collapsed)],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const floatingOpacity = y.interpolate({
    inputRange: [0, Math.max(1, positions.half * 0.6), Math.max(2, positions.half)],
    outputRange: [0, 0, 1],
    extrapolate: 'clamp',
  });

  return (
    <>
      <Animated.View
        pointerEvents="box-none"
        onLayout={(event) => {
          const height = event.nativeEvent.layout.height;
          // Hidden web tabs report zero height; wait for a visible layout.
          if (height > 0) setMeasuredHeight(height);
        }}
        style={[
          styles.sheet,
          { top: fullTop, bottom: 0, transform: [{ translateY: y }] },
          // Percentage positioning uses the real container height immediately,
          // before onLayout runs. Keep the collapsed handle visible from frame one.
          measuredHeight === null && snap === 'collapsed' && {
            transform: [{ translateY: '100%' }, { translateY: -(bottomInset + COLLAPSED_NAV_GAP + HANDLE_AREA) }],
          },
        ]}>
        {floatingOverMap && (
          <Animated.View pointerEvents={snap === 'full' ? 'none' : 'box-none'} style={[styles.floating, { opacity: floatingOpacity }]}>
            {floatingOverMap}
          </Animated.View>
        )}
        <View style={styles.panel}>
          <View
            {...responder.panHandlers}
            onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}
            style={[styles.header, Platform.OS === 'web' && ({ touchAction: 'none', cursor: 'grab' } as unknown as ViewStyle)]}
            accessibilityRole="adjustable"
            accessibilityLabel="Panel de lugares cercanos: arrastrá para abrir o cerrar">
            <View style={styles.handle} />
            {!compact && (
              <View style={styles.titleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.title}>{title}</Text>
                  {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
                </View>
                {headerAccessory}
              </View>
            )}
          </View>
          <Animated.View style={[{ opacity: listOpacity }, compact ? { height: compactHeight } : styles.listFill]}>
            <FlatList
              // Cada modo tiene su propia lista: en el compacto las tarjetas miden lo mismo y se pasan de a una.
              key={compact ? 'compact' : 'list'}
              ref={listRef}
              // Sin alto medido todavía no hay tamaño de tarjeta: no se monta nada hasta tenerlo.
              data={compact && compactHeight <= 0 ? [] : data}
              extraData={compactHeight}
              keyExtractor={keyExtractor}
              renderItem={({ item }) => (
                <View style={[styles.listInner, compact && { height: compactHeight, paddingBottom: space.xs }]}>
                  {renderItem(item, { compact, cardHeight: compactHeight - space.xs })}
                </View>
              )}
              getItemLayout={
                compact ? (_data, index) => ({ length: compactHeight, offset: compactHeight * index, index }) : undefined
              }
              ItemSeparatorComponent={compact ? undefined : ListGap}
              ListEmptyComponent={empty && !(compact && compactHeight <= 0) ? <View style={styles.listInner}>{empty}</View> : undefined}
              initialNumToRender={compact ? 2 : 4}
              maxToRenderPerBatch={4}
              windowSize={5}
              scrollEnabled={snap !== 'collapsed'}
              pagingEnabled={compact}
              directionalLockEnabled
              nestedScrollEnabled
              decelerationRate={compact ? 'fast' : 'normal'}
              scrollEventThrottle={32}
              bounces={false}
              {...listTouch}
              onScroll={(event) => {
                scrollOffset.current = event.nativeEvent.contentOffset.y;
                if (!compact || compactHeight <= 0) return;
                const index = Math.max(0, Math.round(event.nativeEvent.contentOffset.y / compactHeight));
                if (scrollEndTimer.current) clearTimeout(scrollEndTimer.current);
                // Wait for touch momentum / CSS scroll snapping to settle before moving the map.
                scrollEndTimer.current = setTimeout(() => onCompactIndexChange?.(index), 150);
              }}
              contentContainerStyle={[styles.list, { paddingBottom: compact ? 0 : bottomInset + space.xl }]}
              showsVerticalScrollIndicator={false}
            />
          </Animated.View>
        </View>
      </Animated.View>
    </>
  );
}

function ListGap() {
  return <View style={styles.listGap} />;
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0 },
  floating: { position: 'absolute', top: -64, left: 0, right: 0, paddingHorizontal: space.lg, alignItems: 'flex-end' },
  panel: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    ...shadow,
  },
  header: { paddingTop: space.sm, paddingBottom: space.md, paddingHorizontal: space.lg, alignItems: 'center' },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.line, marginBottom: space.sm },
  titleRow: { flexDirection: 'row', alignItems: 'center', width: '100%', maxWidth: MAX_CONTENT_WIDTH, gap: space.sm },
  title: { fontSize: font.size.md, fontWeight: '800', color: colors.ink, fontFamily: font.family, textAlign: 'center' },
  subtitle: { fontSize: font.size.xs, color: colors.inkSoft, fontFamily: font.family, textAlign: 'center', marginTop: 1 },
  listFill: { flex: 1 },
  list: { paddingHorizontal: space.lg, alignItems: 'stretch' },
  listGap: { height: space.xl },
  listInner: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
});

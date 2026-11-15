import { memo } from 'react';

import { RestaurantCard } from '@/components/restaurant-card';
import type { RatingStats, Restaurant } from '@/lib/api';
import { openDirections } from '@/lib/links';

/** Acciones de una tarjeta de la lista. El mismo objeto sirve para todas: reciben el lugar. */
export type NearbyCardActions = {
  toggleFavorite: (r: Restaurant, on: boolean) => void;
  locate: (r: Restaurant) => void;
  openMenu: (r: Restaurant) => void;
  rate: (r: Restaurant) => void;
  report: (r: Restaurant) => void;
};

/**
 * Tarjeta de la lista de cercanos. Está memoizada: al escribir en el buscador, elegir un pin o
 * pasar de tarjeta solo se vuelven a dibujar las tarjetas cuyos datos cambiaron.
 */
export const NearbyRestaurantCard = memo(function NearbyRestaurantCard({
  restaurant: r,
  distance,
  stats,
  myRating,
  favorite,
  highlighted,
  compactHeight,
  actions,
}: {
  restaurant: Restaurant;
  distance: number | null;
  stats?: RatingStats;
  myRating?: number;
  favorite: boolean;
  highlighted: boolean;
  compactHeight?: number;
  actions: NearbyCardActions;
}) {
  return (
    <RestaurantCard
      framed
      compactHeight={compactHeight}
      restaurant={r}
      distance={distance}
      stats={stats}
      myRating={myRating}
      favorite={favorite}
      highlighted={highlighted}
      onToggleFavorite={() => actions.toggleFavorite(r, !favorite)}
      onLocate={() => actions.locate(r)}
      onOpenMenu={() => actions.openMenu(r)}
      onRate={() => actions.rate(r)}
      onDirections={() => openDirections(r.latitude, r.longitude)}
      onReport={() => actions.report(r)}
    />
  );
});

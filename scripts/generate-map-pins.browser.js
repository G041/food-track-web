// Genera las imágenes de los pines del mapa (una por categoría), iguales al pin que antes se
// dibujaba con vistas de React: círculo de 32 con borde blanco de 2, ícono blanco de 15 y punta.
//
// El mapa las usa como íconos de una capa (src/components/restaurant-map/pins.ts):
//   - assets/map-pins/pin-<slug>.png, @2x y @3x → app nativa (native-map.tsx)
//   - public/map-pins/pin-<slug>.png (3x)        → web (index.web.tsx)
//
// Cómo regenerarlas (al sumar una categoría o cambiar un color o ícono):
//   1. Actualizar PINS acá abajo. Debe coincidir con src/lib/categories.ts; los números son los
//      códigos del ícono en node_modules/@expo/vector-icons/.../glyphmaps/Ionicons.json.
//   2. Abrir la app web (npm run web), que carga la fuente Ionicons, y pegar este archivo en la
//      consola del navegador. Devuelve { 'pin-<slug>@<n>x': dataURL }: guardar cada uno como PNG.

(() => {
  const PINS = [
    { slug: 'restaurante', color: '#E4572E', glyph: 62773 },
    { slug: 'bar', color: '#7A4EC7', glyph: 61843 },
    { slug: 'merienda', color: '#C27C2C', glyph: 61897 },
    { slug: 'bodegon', color: '#A3324A', glyph: 63028 },
    { slug: 'comida-rapida', color: '#2F8F5B', glyph: 62191 },
  ];
  const SIZE = 32; // diámetro del círculo
  const BORDER = 2;
  const ICON = 15;
  const TIP_WIDTH = 12;
  const TIP_HEIGHT = 8;
  const HEIGHT = SIZE - 1 + TIP_HEIGHT; // la punta se monta 1px sobre el círculo

  function draw({ color, glyph }, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE * scale;
    canvas.height = HEIGHT * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    const c = SIZE / 2;

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(c, c, c, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, c - BORDER, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(c - TIP_WIDTH / 2, SIZE - 1);
    ctx.lineTo(c + TIP_WIDTH / 2, SIZE - 1);
    ctx.lineTo(c, HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Ícono centrado por su caja real (no por la línea de texto).
    const char = String.fromCodePoint(glyph);
    ctx.fillStyle = '#ffffff';
    ctx.font = `${ICON}px ionicons`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(char);
    const x = c - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
    const y = c + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.fillText(char, x, y);

    return canvas.toDataURL('image/png');
  }

  if (!document.fonts.check(`${ICON}px ionicons`)) throw new Error('La fuente Ionicons todavía no cargó');
  const out = {};
  for (const pin of PINS) for (const scale of [1, 2, 3]) out[`pin-${pin.slug}@${scale}x`] = draw(pin, scale);
  return out;
})();

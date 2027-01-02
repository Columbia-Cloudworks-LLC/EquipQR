export const sidebarColors = [
  { id: 'yellow', name: 'Equipment Yellow', hex: '#FFBF19' },
  { id: 'orange', name: 'Safety Orange', hex: '#F97316' },
  { id: 'red', name: 'Signal Red', hex: '#EF4444' },
  { id: 'green', name: 'Forest Green', hex: '#22C55E' },
  { id: 'blue', name: 'Industrial Blue', hex: '#3B82F6' },
  { id: 'violet', name: 'Violet', hex: '#A78BFA' },
  { id: 'silver', name: 'Silver', hex: '#CBD5E1' },
  { id: 'graphite', name: 'Graphite', hex: '#343A40' },
] as const;

export function resolveSidebarColor(choice: unknown, organizationColor?: string | null) {
  const personal = sidebarColors.find(color => color.id === choice);
  if (personal) return personal.hex;
  // White is the existing organization setting's sentinel for no branding.
  const hex = organizationColor?.trim().replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, '#$1$1$2$2$3$3');
  if (hex && /^#[0-9a-f]{6}$/i.test(hex) && hex.toLowerCase() !== '#ffffff') return hex;
  return sidebarColors[0].hex;
}

// Choose the higher contrast of black and white using relative luminance.
export function sidebarInk(hex: string) {
  const [r, g, b] = [1, 3, 5].map(start => {
    const c = parseInt(hex.slice(start, start + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179 ? '#000000' : '#FFFFFF';
}

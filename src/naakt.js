const timberNames = {
  Eiken: 'Eikenhout',
  Vuren: 'Vurenhout',
  Beuken: 'Beukenhout'
};

export function resolvedNaakt(stair) {
  const [species = '', property = ''] = String(stair.material ?? '').split('·').map(part => part.trim());
  const automatic = {
    materialName: timberNames[species] ?? species,
    materialFeature: property,
    materialApplication: ['landing', 'quarter_turn', 'half_turn'].includes(stair.type)
      ? 'trapvlucht en bordes' : 'trapvlucht'
  };
  return Object.fromEntries(Object.entries(automatic).map(([key, fallback]) =>
    [key, String(stair[key] ?? '').trim() || fallback]));
}

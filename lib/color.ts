// Every stranger gets a stable hue derived from their (per-session) id, so the
// same person keeps the same colour on the map, in the request card and in chat.
export function peerHue(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function peerColor(id: string, lightness = 66): string {
  return `hsl(${peerHue(id)} 90% ${lightness}%)`;
}

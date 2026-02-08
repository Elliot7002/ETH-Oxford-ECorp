export const RELAYERS = new Set<string>();

export function addRelayer(addr: string) {
  RELAYERS.add(addr.toLowerCase());
}

export function requireRelayer(sender: string) {
  if (!RELAYERS.has(sender.toLowerCase())) {
    throw new Error("unauthorized relayer");
  }
}
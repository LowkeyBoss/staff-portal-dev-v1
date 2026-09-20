import "server-only";
import { isIP } from "node:net";

/** Defense in depth for legacy free-text fields. New writers must keep IPs solely
 * in the dedicated IP column, never in summary/detail/metadata/log messages. */
export function redactIpText(value: string): string {
  return value
    .replace(/(?:\d{1,3}\.){3}\d{1,3}/g, "[redacted]")
    .replace(/[a-fA-F0-9:]*:[a-fA-F0-9:]+(?:%[a-zA-Z0-9]+)?/g, (candidate) => isIP(candidate.split("%")[0]!) === 6 ? "[redacted]" : candidate);
}
export function redactNetworkData(value: unknown): unknown {
  if (typeof value === "string") return redactIpText(value);
  if (Array.isArray(value)) return value.map(redactNetworkData);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([key]) => !/(^ip$|ip.?address|remote.?addr|forwarded.?for|client.?ip)/i.test(key)).map(([key, val]) => [redactIpText(key), redactNetworkData(val)]));
  }
  return value;
}

/**
 * The one place that decides what a plan may use. Everything built today is free. A future paid plan has to be decided on
 * the server from a payment record, and must never trust a value sent by the browser.
 */
export type Capability = "import" | "local-analysis" | "explanations" | "export" | "training" | "cloud-library" | "sharing" | "remote-analysis" | "advanced-coaching";

const FREE: ReadonlySet<Capability> = new Set(["import", "local-analysis", "explanations", "export", "training", "cloud-library", "sharing"]);

/** `remote-analysis` and `advanced-coaching` do not exist yet, so nothing in the interface mentions them. */
export const can = (capability: Capability): boolean => FREE.has(capability);

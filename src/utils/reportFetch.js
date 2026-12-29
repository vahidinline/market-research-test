// Node injects an in-process transport. Browser calls keep using same-origin fetch.
let transport;
export function installReportTransport(fn) { transport = fn; }
export function reportFetch(...args) { return transport ? transport(...args) : fetch(...args); }

/** Just enough browser for the input class under node. Import first. */
const noop = () => {}, G = globalThis as unknown as Record<string, unknown>; G.addEventListener ??= noop; G.document ??= { addEventListener: noop }; G.innerWidth ??= 1920; G.innerHeight ??= 1080;
export {};

// Module hooks for tests: Node cannot load what Next.js compiles at build
// time, so these stand in for CSS modules (class names map to themselves) and
// next/font (empty class names). Registered by register-next-assets.mjs.

const CSS_MODULE = "export default new Proxy({}, { get: (_, key) => (typeof key === 'string' ? key : undefined) });";
const NEXT_FONT = "const font = () => ({ className: '', variable: '', style: { fontFamily: 'serif' } }); export default font; export const Instrument_Serif = font; export const Inter = font;";

export async function resolve(specifier, context, nextResolve) {
  if (specifier === "next/font/google" || specifier === "next/font/local") return { url: "next-font:stub", shortCircuit: true };
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === "next-font:stub") return { format: "module", source: NEXT_FONT, shortCircuit: true };
  if (url.endsWith(".module.css")) return { format: "module", source: CSS_MODULE, shortCircuit: true };
  if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
  return nextLoad(url, context);
}

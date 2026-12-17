/**
 * Viewport units under the 90% view. `zoom` on <html> also shrinks vh and vw, so a "100vh" page would stop at 90% of the window.
 * Every vh / vw (and dvh, svh, lvh, vmin, vmax) is divided by --apex-zoom, which globals.css sets beside the zoom and which is 1 elsewhere.
 */
const UNIT = /(?<![\w.#-])(-?(?:\d*\.)?\d+)((?:[dsl]?v(?:h|w|min|max)))\b/g;

module.exports = () => ({
  postcssPlugin: 'apex-zoom',
  OnceExit(root) {
    root.walkDecls((decl) => {
      if (!/\dv|\d[dsl]v/.test(decl.value) || decl.value.includes('--apex-zoom') || /url\(/.test(decl.value)) return;
      decl.value = decl.value.replace(UNIT, 'calc($1$2 / var(--apex-zoom, 1))');
    });
  },
});
module.exports.postcss = true;

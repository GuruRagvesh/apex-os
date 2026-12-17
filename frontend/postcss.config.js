const path = require('path');

module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
    // Our own plugin, after Tailwind so it also sees classes such as h-screen. A full path: the bundler does not look beside this file.
    [path.join(process.cwd(), 'postcss-apex-zoom.cjs')]: {},
  },
};

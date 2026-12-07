// Build: npx tailwindcss@3.4.17 -c tools/tailwind/tailwind.config.js -i tools/tailwind/input.css -o assets/tailwind.css --minify
// Run from the repo root after changing Tailwind classes in HTML/JS.
module.exports = {
  content: ['./index.html', './landing.html', './script.js', './catalogue-ui/**/*.{js,html}'],
  theme: { extend: {} },
  plugins: [],
};

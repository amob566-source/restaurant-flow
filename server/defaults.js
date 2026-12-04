// Which demo runs when no settings are given: the original teal look with the noodle-bar menu.
// THEME=noodle switches to the alternative red noodle-bar style (public/css/theme-noodle.css).
// To run the older "Corner Kitchen" café demo: npm run start:classic (uses config/classic.env).
'use strict';
module.exports = {
  theme: 'classic',
  seedFile: 'seed/noodle.json',
  dataDir: 'data-noodle',
};

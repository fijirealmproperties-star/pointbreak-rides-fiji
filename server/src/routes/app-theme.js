const express = require('express');
const { APP_THEMES, getActiveAppThemeId } = require('../app-themes');

module.exports = (db) => {
  const router = express.Router();

  router.get('/', (req, res) => {
    const themeId = getActiveAppThemeId(db);
    res.set('Cache-Control', 'no-store');
    const theme = APP_THEMES[themeId];
    res.json({
      themeId,
      stickerId: theme.stickerId || '',
      colors: theme.colors,
      decoration: theme.decoration,
      greeting: theme.greeting || '',
    });
  });

  return router;
};

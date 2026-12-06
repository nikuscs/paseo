// The rich composer input is iOS only (`src/composer/input/composer-editor.ios.tsx`); Android
// keeps the plain composer, so it doesn't link the library.
module.exports = {
  dependencies: {
    "react-native-enriched-html": {
      platforms: { android: null },
    },
  },
};

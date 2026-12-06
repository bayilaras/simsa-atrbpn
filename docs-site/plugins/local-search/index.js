const path = require('node:path');
const { buildDocsSearchIndex } = require('./indexer');

/**
 * Plugin pencarian lokal tanpa dependensi eksternal untuk Panduan SIMSA.
 * Menghasilkan berkas JSON di .docusaurus/simsa-local-search/default/search-index.json
 * yang dimuat malas (lazy-load) saat pengguna membuka kotak pencarian.
 */
module.exports = function simsaLocalSearchPlugin(context) {
  const docsDir = path.join(context.siteDir, 'docs');

  return {
    name: 'simsa-local-search',

    getPathsToWatch() {
      return [path.join(docsDir, '**/*.{md,mdx}')];
    },

    async loadContent() {
      return buildDocsSearchIndex(docsDir);
    },

    async contentLoaded({ content, actions }) {
      await actions.createData('search-index.json', JSON.stringify(content));
    },
  };
};

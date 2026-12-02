// Store imports can transitively load Next.js assets. These tests do not render them.
// eslint-disable-next-line node/no-deprecated-api -- Playwright loads these test modules with CommonJS.
require.extensions['.svg'] = (module) => {
  module.exports = ''
}

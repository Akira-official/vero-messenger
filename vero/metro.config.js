// Learn more: https://docs.expo.dev/guides/customizing-metro/
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite on web runs SQLite as WebAssembly in a worker.
config.resolver.assetExts.push('wasm');

// ...which needs SharedArrayBuffer, i.e. a cross-origin isolated page.
config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  middleware(req, res, next);
};

// libsodium on phones: Hermes has no WebAssembly. Only libsodium's CommonJS
// builds carry the pure-JS fallback (`useBackupModule`); the ESM builds that the
// package "exports" select for `import()` are wasm-only and fail with
// "Property 'WebAssembly' doesn't exist". Web/desktop keep the wasm ESM builds.
const LIBSODIUM_CJS = {
  'libsodium-wrappers': 'libsodium-wrappers/dist/modules/libsodium-wrappers.js',
  'libsodium-wrappers-sumo': 'libsodium-wrappers-sumo/dist/modules-sumo/libsodium-wrappers.js',
  libsodium: 'libsodium/dist/modules/libsodium.js',
  'libsodium-sumo': 'libsodium-sumo/dist/modules-sumo/libsodium-sumo.js',
};
const upstreamResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (platform !== 'web' && LIBSODIUM_CJS[moduleName]) {
    return { type: 'sourceFile', filePath: path.join(__dirname, 'node_modules', LIBSODIUM_CJS[moduleName]) };
  }
  // Those builds only require Node built-ins (fs, path, crypto) inside Node-only
  // branches; on phones they are never reached.
  if (platform !== 'web' && /[\\/]node_modules[\\/]libsodium[^\\/]*[\\/]/.test(context.originModulePath) && /^(node:)?(fs|path|crypto)$/.test(moduleName)) {
    return { type: 'empty' };
  }
  return (upstreamResolve || context.resolveRequest)(context, moduleName, platform);
};

// The Electron wrapper (desktop/) has its own dependencies and build output.
config.resolver.blockList = [].concat(config.resolver.blockList || [], [/[\\/]desktop[\\/](node_modules|release)[\\/].*/]);

module.exports = config;

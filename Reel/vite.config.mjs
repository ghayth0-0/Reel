import { defineConfig, transformWithEsbuild } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const r = (...p) => path.resolve(__dirname, ...p);

function jsxInJs() {
  return {
    name: 'jsx-in-js',
    enforce: 'pre',
    async transform(code, id) {
      if (!id.match(/\.js$/)) return null;
      if (id.includes('node_modules')) return null;
      return transformWithEsbuild(code, id, { loader: 'jsx', jsx: 'automatic' });
    },
  };
}

export default defineConfig({
  publicDir: 'assets',
  define: { __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production') },
  plugins: [
    jsxInJs(),
    react({ include: /\.(js|jsx|ts|tsx)$/ }),
  ],
  resolve: {
    alias: [
      { find: 'react-native-track-player', replacement: r('src/shims/react-native-track-player.js') },
      { find: 'react-native-gesture-handler', replacement: r('src/shims/react-native-gesture-handler.js') },
      { find: 'react-native-reanimated', replacement: r('src/shims/react-native-reanimated.js') },
      { find: 'react-native-safe-area-context', replacement: r('src/shims/react-native-safe-area-context.js') },
      { find: 'react-native-screens', replacement: r('src/shims/react-native-screens.js') },
      { find: 'react-native-svg', replacement: r('src/shims/react-native-svg.js') },
      { find: 'react-native-fs', replacement: r('src/shims/react-native-fs.js') },
      { find: 'react-native-document-picker', replacement: r('src/shims/react-native-document-picker.js') },
      { find: 'react-native-haptic-feedback', replacement: r('src/shims/react-native-haptic-feedback.js') },
      { find: 'react-native-keychain', replacement: r('src/shims/react-native-keychain.js') },
      { find: 'react-native-app-auth', replacement: r('src/shims/react-native-app-auth.js') },
      { find: 'react-native-mmkv', replacement: r('src/shims/react-native-mmkv.js') },
      { find: '@op-engineering/op-sqlite', replacement: r('src/shims/op-sqlite-web.js') },
      { find: '@react-navigation/native-stack', replacement: r('src/shims/native-stack.js') },
      { find: 'react-native', replacement: r('src/shims/react-native.js') },
    ],
    extensions: ['.web.js', '.web.jsx', '.web.ts', '.web.tsx', '.js', '.jsx', '.ts', '.tsx', '.json'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'zustand',
      '@react-navigation/native',
      '@react-navigation/bottom-tabs',
      '@react-navigation/stack',
    ],
    esbuildOptions: { loader: { '.js': 'jsx' } },
  },
  server: { host: '0.0.0.0', port: 5173 },
  build: { outDir: 'dist', sourcemap: false },
});
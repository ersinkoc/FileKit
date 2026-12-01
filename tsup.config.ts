import { defineConfig } from 'tsup'

export default defineConfig({
  // One build for both entries with shared chunks, so `@oxog/filekit` and
  // `@oxog/filekit/react` use the same copy of the core instead of each
  // bundling their own.
  entry: {
    index: 'src/index.ts',
    react: 'src/adapters/react/index.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  splitting: true,
  clean: true,
  minify: true,
  treeshake: true,
  sourcemap: true,
  target: 'es2020',
  // Exported functions and classes keep their names in the minified build.
  keepNames: true,
  outDir: 'dist',
  external: ['react', 'react-dom'],
  esbuildOptions(options) {
    options.jsx = 'automatic'
  },
})

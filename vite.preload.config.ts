import { defineConfig } from 'vite';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
    },
  },
  plugins: [
    {
      name: 'fix-inline-dynamic-imports-deprecation',
      config(config) {
        const output = config.build?.rollupOptions?.output;
        if (output && !Array.isArray(output) && output.inlineDynamicImports) {
          delete output.inlineDynamicImports;
          (output as any).codeSplitting = false;
        }
      },
    },
  ],
});

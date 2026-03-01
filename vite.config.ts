import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [
      react(),
      // 构建时自动复制 docs 目录到 dist
      viteStaticCopy({
        targets: [
          {
            src: 'docs',
            dest: ''
          }
        ]
      })
    ],
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    // 注意：禁止在 define 中注入任何 API 密钥，会暴露到前端代码中
    define: {},
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    }
  };
});

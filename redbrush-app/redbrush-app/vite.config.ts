import { defineConfig, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

/**
 * Dev-only /api/leads stub middleware (requirement A-STB-01).
 * Implements the G-11 contract with the real zod schema so the front-end is
 * built against the exact validation behavior the Phase C Cloud Function
 * will have. Nothing is persisted (A-STB-02).
 *
 * In built/preview-channel output there is no server; the client-side stub
 * in src/lib/api-client.ts (VITE_API_MODE=stub) covers those environments.
 */
function apiStubPlugin(): Plugin {
  return {
    name: 'api-stub',
    apply: 'serve',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api/leads', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: 'method-not-allowed' }));
          return;
        }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        let body: unknown;
        try {
          body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
        } catch {
          res.statusCode = 400;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify({ error: 'invalid-json' }));
          return;
        }
        const { leadSchema, zodErrorToFields } = await server.ssrLoadModule(
          '/src/shared/lead-schema.ts',
        );
        const parsed = leadSchema.safeParse(body);
        res.setHeader('content-type', 'application/json');
        if (!parsed.success) {
          res.statusCode = 400;
          res.end(
            JSON.stringify({ error: 'validation', fields: zodErrorToFields(parsed.error) }),
          );
          return;
        }
        // Simulate latency; honeypot-filled submissions still return ok (silent discard).
        await new Promise((r) => setTimeout(r, 400));
        console.log('[api-stub] valid lead received (discarded, not persisted)');
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true }));
      });
    },
  };
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), apiStubPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: isSsrBuild
    ? {
        ssr: true,
        outDir: 'dist/server',
        emptyOutDir: true,
      }
    : {
        outDir: 'dist/client',
        emptyOutDir: true,
        assetsDir: 'assets',
        sourcemap: false,
        rollupOptions: {
          // Two independent SPA entries. index.html is the public marketing
          // site (also prerendered); admin.html is the hidden dashboard, whose
          // Firebase Auth/Firestore bundle never loads on the public site and
          // is excluded from SSR/prerender entirely.
          input: {
            main: path.resolve(__dirname, 'index.html'),
            admin: path.resolve(__dirname, 'admin.html'),
          },
        },
      },
  ssr: {
    noExternal: ['@dr.pogodin/react-helmet'],
  },
}));

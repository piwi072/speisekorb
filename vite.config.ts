import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(() => {
  const isSingleFile = process.env.SINGLEFILE === '1'
  return {
    base: './',
    plugins: isSingleFile ? [react(), viteSingleFile()] : [react()],
    build: isSingleFile
      ? undefined
      : {
          rolldownOptions: {
            output: {
              manualChunks(id) {
                if (id.includes('@supabase/')) return 'supabase'
                if (id.includes('node_modules/react')) return 'vendor'
                if (id.includes('lucide-react')) return 'icons'
                return undefined
              },
            },
          },
        },
  }
})

import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(() => {
  const isSingleFile = process.env.SINGLEFILE === '1'
  return {
    base: './',
    plugins: isSingleFile ? [react(), viteSingleFile()] : [react()],
  }
})

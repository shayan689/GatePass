/** @type {import('next').NextConfig} */
export default {
  turbopack: { root: import.meta.dirname },
  // The logo is read at run time for emails; make sure the host ships it with the server code.
  outputFileTracingIncludes: { '/**': ['./public/vsp-logo.png'] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

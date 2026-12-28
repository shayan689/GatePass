// The visitor email layout. Tables and inline styles, because mail apps ignore most other CSS.
type Mail = {
  heading: string
  name: string
  intro: string
  rows: [label: string, value: string][]
  /** Pass link. When set, the QR code and the button are shown. */
  link?: string
  cancelled?: boolean
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ENTITIES[c])

export function mailHtml({ heading, name, intro, rows, link, cancelled }: Mail): string {
  const accent = cancelled ? '#c22118' : '#011d6b'
  const details = rows
    .map(([label, value]) => `<tr><td style="padding:6px 16px 6px 0;color:#667085;vertical-align:top">${escape(label)}</td><td style="padding:6px 0;font-weight:bold">${escape(value)}</td></tr>`)
    .join('')
  const pass = link
    ? `<tr><td align="center" style="padding:8px 32px 28px">
<img src="cid:qr" width="200" height="200" alt="Gatepass QR code" style="display:block">
<p style="margin:8px 0 20px;color:#667085;font-size:14px">Show this code at the gate</p>
<a href="${escape(link)}" style="display:inline-block;background:#011d6b;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 28px;border-radius:8px">Open my gatepass</a>
</td></tr>`
    : ''
  return `<!doctype html>
<html lang="en"><body style="margin:0;padding:24px 12px;background:#f4f5f9;font-family:Arial,Helvetica,sans-serif;color:#101828">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;border-top:6px solid ${accent}">
<tr><td align="center" style="padding:28px 32px 8px"><img src="cid:logo" width="170" alt="VSP AI &amp; Robotics" style="display:block"></td></tr>
<tr><td style="padding:12px 32px">
<h1 style="margin:0 0 16px;font-size:22px;color:${accent}">${escape(heading)}</h1>
<p style="margin:0 0 8px">Hello ${escape(name)},</p>
<p style="margin:0 0 16px;line-height:1.5">${escape(intro)}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="font-size:15px;border-top:1px solid #e4e7ec;border-bottom:1px solid #e4e7ec;width:100%">${details}</table>
</td></tr>
${pass}
<tr><td style="padding:16px 32px 24px;color:#667085;font-size:12px;line-height:1.5">${link ? 'This pass is for you only. Please do not forward it. Bring a photo ID.' : 'No action is needed.'}<br>VSP AI &amp; Robotics</td></tr>
</table>
</body></html>`
}

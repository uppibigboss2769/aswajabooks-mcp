# aswajabooks-mcp

Pelayan MCP (Model Context Protocol) untuk perpustakaan kitab Islam
[www.aswajabooks.com](https://www.aswajabooks.com) — مكتبة أهل السنة والجماعة.
Dijalankan sebagai Cloudflare Worker, dan disambung ke Claude sebagai *custom connector*.

Baca sahaja: data diambil daripada suapan Blogger awam laman dan halaman kitab.

## Alat

| Alat | Fungsi |
|---|---|
| `cari_kitab` | Cari kitab mengikut kata kunci (tajuk, pengarang, topik) |
| `kitab_terbaru` | Kitab terbaru dimuat naik |
| `senarai_kategori` | Semua label/kategori laman |
| `kitab_mengikut_kategori` | Kitab dalam satu label, cth. `فقه الشافعي` |
| `butiran_kitab` | Butiran penuh: pengarang, muhaqqiq, penerbit, cetakan, halaman, saiz fail, ringkasan, pautan muat turun |

## Pasang (Cloudflare + GitHub, auto-deploy)

1. Log masuk ke [dash.cloudflare.com](https://dash.cloudflare.com).
2. **Workers & Pages → Create → Import a repository** → sambung GitHub → pilih repo `aswajabooks-mcp`.
3. Biarkan tetapan lalai (arahan deploy: `npx wrangler deploy`) → **Deploy**.
4. Alamat connector: `https://aswajabooks-mcp.<akaun-anda>.workers.dev/mcp`

Setiap kali repo ini dikemas kini (push ke `main`), Cloudflare deploy semula secara automatik.

## Sambung ke Claude

claude.ai → Settings → Connectors → **Add custom connector** → tampal alamat `/mcp` di atas.
Connector terikat pada akaun, jadi ia tersedia di semua peranti (telefon, tablet, web).

## Uji di komputer (pilihan)

```bash
npm install
npx wrangler dev
# kemudian POST JSON-RPC ke http://localhost:8787/mcp
```

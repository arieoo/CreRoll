# CreRoll — Credit Roll & MOE Studio

Aplikasi web ringan untuk merancang, mem-preview, dan mengekspor **theatrical end-credit roll** serta **MOE (Main on End)** yang siap masuk ke **Adobe Premiere Pro** dan **Adobe After Effects**.

## Fitur Utama
- **3 Mode Kerja:**
  - **Credit Roll:** End-credit bergulir vertikal (*crawl*) dengan kecepatan anti-flicker bilangan bulat pixel per frame (`5 px/frame` @ 1080p → `10 px/frame` @ 4K, 24/25/30/60 fps).
  - **MOE (Main on End):** Kartu kredit tampil satu per satu di tengah layar dengan pengaturan *Fade In*, *Hold*, *Fade Out*, jeda antar kartu, dan pilihan animasi (*Fade Halus* atau *Fade + Slow Zoom 100% → 103%*).
  - **MOE + Roll:** Gabungan langsung dalam satu timeline — kartu `Kartu MOE` tampil lebih dulu, lalu berlanjut ke *Credit Roll* bergulir.
- **Live Cinema Preview (16:9):** Kontrol Play/Pause (`Space`), Step ±1 frame (`←` / `→`), scrubber timecode, lompat per kartu/seksi, serta overlay **Action Safe / Title Safe**.
- **Dual Editor (Visual + Teks) & Import CSV/TSV:** Edit per baris dengan dropdown format, urutkan (↑/↓), *auto-save* ke `localStorage`, atau pindah ke mode **Teks / Paste** untuk impor massal dari Excel & Google Sheets.
- **Dukungan Logo Image (`Logo` & `Logo sejajar`):** Upload PNG/SVG/WebP/JPG langsung per baris, atur tinggi (px), sejajarkan beberapa logo secara horizontal, serta centang **Putih Monokrom** untuk mengubah logo gelap menjadi putih bersih — ter-render di PNG/WebM dan auto-import (dengan fallback placeholder) di After Effects `.jsx`.
- **Kustomisasi Tipografi & Warna:** Font lokal **Montserrat** & **Crimson Text** (offline-ready), *color picker* per elemen, ukuran font, dan jarak kolom tengah.
- **3 Mode Export:**
  - **After Effects Script (`.jsx`):** Generate komposisi 4K/1080p dengan *Native Editable Text Layers* (termasuk keyframe opacity & zoom untuk kartu MOE, serta `ROLL_CONTROLLER` anti-flicker untuk Credit Roll) untuk Dynamic Link ke Premiere Pro.
  - **PNG Export:** Export **PNG Cards** per kartu (16:9 high-res) untuk MOE, dan **PNG Slices** (tinggi aman 4.000 px per file) untuk Credit Roll — mendukung background hitam atau transparan Alpha.
  - **Video WebM (`.webm`):** Rekam preview langsung dari browser.

## Cara Menjalankan
Cukup jalankan server statis lokal di folder ini (atau buka lewat GitHub Pages):

```bash
python -m http.server 4180
```

Lalu buka `http://127.0.0.1:4180/`.

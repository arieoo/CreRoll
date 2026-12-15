// CreRoll Studio — Credit Roll & MOE (Main on End) Live Engine + AE (.jsx) / PNG / WebM Exporters
(() => {
  const W = 1920, H = 1080;
  const cv = document.getElementById('previewCanvas');
  const ctx = cv.getContext('2d');

  const STORAGE_KEY = 'creroll_state_v2';

  const FORMAT_META = {
    'Kartu MOE':      { fields: 'both', rolePh: 'Jabatan / Peran (mis. Sutradara)', namePh: 'Nama', accent: 'accent-card' },
    'Kartu tengah':   { fields: 'both', rolePh: 'Jabatan / Peran', namePh: 'Nama', accent: 'accent-card' },
    'Judul seksi':    { fields: 'role', rolePh: 'Judul seksi (mis. Pemeran Utama)', accent: 'accent-section' },
    'Sub-judul':      { fields: 'role', rolePh: 'Sub-judul (mis. Nama Studio)', accent: 'accent-section' },
    'Jabatan + nama': { fields: 'both', rolePh: 'Jabatan (pakai \\n untuk baris baru)', namePh: 'Nama' },
    'Dua kolom':      { fields: 'both', rolePh: 'Jabatan / Peran', namePh: 'Nama' },
    'Daftar nama':    { fields: 'name', namePh: 'Nama / Organisasi' },
    'Teks tengah':    { fields: 'name', namePh: 'Teks tengah (pakai \\n untuk baris baru)' },
    'Judul film':     { fields: 'role', rolePh: 'Judul Film', accent: 'accent-title' },
    'Logo':           { fields: 'logo', accent: 'accent-logo' },
    'Logo sejajar':   { fields: 'logo', accent: 'accent-logo' },
  };

  function getFormatOrder(mode) {
    if (mode === 'moe') {
      return ['Kartu MOE', 'Logo', 'Logo sejajar', 'Judul film', 'Teks tengah', 'Judul seksi', 'Daftar nama'];
    }
    if (mode === 'both') {
      return ['Kartu MOE', 'Logo', 'Logo sejajar', 'Judul seksi', 'Dua kolom', 'Kartu tengah', 'Sub-judul', 'Jabatan + nama', 'Daftar nama', 'Teks tengah', 'Judul film'];
    }
    return ['Dua kolom', 'Judul seksi', 'Sub-judul', 'Kartu tengah', 'Jabatan + nama', 'Daftar nama', 'Teks tengah', 'Logo', 'Logo sejajar', 'Judul film'];
  }

  // ---- State ----
  const state = {
    mode: 'roll', // 'roll' | 'moe' | 'both'
    editorView: 'visual', // 'visual' | 'text'
    rows: [],
    logos: {}, // id -> { id, name, dataUrl, img, w, h, whiteCanvas }
    pendingLogoRowIdx: -1,
    modeTextCache: {
      roll: null,
      moe: null,
      both: null,
    },
    layout: { items: [], titleCenterY: H / 2, totalHeight: H + 200, sections: [] },
    moeCards: [],
    fps: 24,
    pxPerFrame: 5,
    exportScale: 2, // 2 = 4K (3840x2160), 1 = 1080p
    holdEnd: 3.0,
    fadeEnd: 1.5,
    blackTail: 0.5,
    moe: {
      fadeIn: 0.75,
      hold: 2.5,
      fadeOut: 0.75,
      gap: 0.5,
      toRollGap: 1.0,
      anim: 'fade', // 'fade' | 'zoom'
    },
    colors: {
      bg: '#000000',
      section: '#CCB58A',
      muted: '#9E9E9E',
      name: '#F5F5F0',
    },
    fonts: {
      sans: 'Montserrat',
      serif: 'Crimson Text',
    },
    sizes: {
      section: 26,
      subhead: 21,
      roleCol: 20,
      roleCard: 22,
      roleGov: 20,
      nameCol: 35,
      nameCard: 50,
      nameGov: 38,
      nameText: 34,
      titleEnd: 110,
      gapCenter: 28,
    },
    transparentPng: false,
    safeGuides: false,
    centerLine: false,
    currentFrame: 0,
    totalFrames: 1,
    moeTotalFrames: 0,
    rollStartFrame: 0,
    scrollFrames: 0,
    hasRollContent: false,
    playing: false,
    lastRaf: 0,
    accumSec: 0,
  };

  // ---- DOM refs ----
  const $ = id => document.getElementById(id);
  const dataEditor = $('dataEditor');
  const visualRowsEl = $('visualRows');
  const logoFileInput = $('logoFileInput');
  const saveStatusEl = $('saveStatus');
  const scrubber = $('scrubber');
  const timecodeEl = $('timecode');
  const btnPlay = $('btnPlay');
  const sectionJump = $('sectionJump');

  // ---- Logo Helpers ----
  function isLogoRowType(type) {
    return type === 'Logo' || type === 'Logo sejajar';
  }

  function parseLogoSpec(str, fallbackH = 140) {
    const res = { id: '', height: fallbackH, mono: false };
    if (!str) return res;
    const parts = String(str).split(';');
    for (const p of parts) {
      const [k, v] = p.split('=');
      if (!k || v === undefined) continue;
      const key = k.trim();
      const val = v.trim();
      if (key === 'id') res.id = val;
      else if (key === 'h') res.height = Math.max(40, Math.min(600, parseInt(val, 10) || fallbackH));
      else if (key === 'mono') res.mono = val === '1' || val === 'true';
    }
    return res;
  }

  function formatLogoSpec({ id, height, mono }) {
    return `id=${id || ''};h=${Math.round(height || 140)};mono=${mono ? 1 : 0}`;
  }

  function buildWhiteCanvas(img) {
    const iw = img.naturalWidth || 400;
    const ih = img.naturalHeight || 200;
    const c = document.createElement('canvas');
    c.width = iw;
    c.height = ih;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0, iw, ih);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#FFFFFF';
    g.fillRect(0, 0, iw, ih);
    return c;
  }

  function logoToPngBase64(entry) {
    if (!entry || !entry.img) return '';
    const iw = entry.w || entry.img.naturalWidth || 400;
    const ih = entry.h || entry.img.naturalHeight || 200;
    const c = document.createElement('canvas');
    c.width = iw;
    c.height = ih;
    const g = c.getContext('2d');
    g.drawImage(entry.img, 0, 0, iw, ih);
    return c.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
  }

  function registerLogo(id, name, dataUrl, onReady) {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 400;
      const h = img.naturalHeight || 200;
      let whiteCanvas = null;
      try { whiteCanvas = buildWhiteCanvas(img); } catch (e) {}
      state.logos[id] = { id, name, dataUrl, img, w, h, whiteCanvas };
      if (onReady) onReady();
      else {
        renderVisualRows();
        recompute();
      }
    };
    img.src = dataUrl;
  }

  function computeLogoRowBoxes(specs) {
    const gap = 72;
    const rawBoxes = specs.map(spec => {
      const entry = spec.id ? state.logos[spec.id] : null;
      const aspect = entry && entry.h ? (entry.w / entry.h) : 2.2;
      const h = spec.height || 140;
      const w = Math.round(h * aspect);
      return { spec, entry, w, h };
    });
    const totalW = rawBoxes.reduce((acc, b) => acc + b.w, 0) + gap * Math.max(0, rawBoxes.length - 1);
    const maxRowW = 1520; // Title Safe 80%
    const fitScale = totalW > maxRowW ? (maxRowW / totalW) : 1;
    const scaledGap = gap * fitScale;
    const finalTotalW = rawBoxes.reduce((acc, b) => acc + b.w * fitScale, 0) + scaledGap * Math.max(0, rawBoxes.length - 1);

    let cx = W / 2 - finalTotalW / 2;
    let maxH = 0;
    const boxes = rawBoxes.map(b => {
      const bw = Math.round(b.w * fitScale);
      const bh = Math.round(b.h * fitScale);
      const x = cx + bw / 2;
      cx += bw + scaledGap;
      if (bh > maxH) maxH = bh;
      return { spec: b.spec, entry: b.entry, w: bw, h: bh, x };
    });
    return { boxes, maxH: Math.max(60, maxH) };
  }

  function drawLogoBox(g, box, centerY) {
    const left = box.x - box.w / 2;
    const top = centerY - box.h / 2;
    if (box.entry && box.entry.img) {
      const src = (box.spec.mono && box.entry.whiteCanvas) ? box.entry.whiteCanvas : box.entry.img;
      g.drawImage(src, left, top, box.w, box.h);
    } else {
      g.save();
      g.strokeStyle = 'rgba(204, 181, 138, 0.55)';
      g.lineWidth = 2;
      g.setLineDash([8, 6]);
      g.strokeRect(left, top, box.w, box.h);
      g.setLineDash([]);
      g.font = `700 22px "${state.fonts.sans}", sans-serif`;
      g.fillStyle = 'rgba(204, 181, 138, 0.7)';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(box.spec.label ? `[ ${box.spec.label} ]` : '[ LOGO ]', box.x, centerY);
      g.restore();
    }
  }

  // ---- Persistence (localStorage Auto-Save) ----
  let saveTimer = null;
  function scheduleSave() {
    if (saveStatusEl) saveStatusEl.textContent = 'Menyimpan...';
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        state.modeTextCache[state.mode] = rowsToEditorText(state.rows);
        const savedLogos = {};
        Object.keys(state.logos).forEach(k => {
          savedLogos[k] = { name: state.logos[k].name, dataUrl: state.logos[k].dataUrl };
        });
        const payload = {
          mode: state.mode,
          editorView: state.editorView,
          modeTextCache: state.modeTextCache,
          logos: savedLogos,
          fps: state.fps,
          pxPerFrame: state.pxPerFrame,
          exportScale: state.exportScale,
          holdEnd: state.holdEnd,
          fadeEnd: state.fadeEnd,
          moe: state.moe,
          colors: state.colors,
          fonts: state.fonts,
          sizes: state.sizes,
          transparentPng: state.transparentPng,
        };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
          if (saveStatusEl) saveStatusEl.textContent = 'Tersimpan otomatis';
        } catch (quotaErr) {
          delete payload.logos;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
          if (saveStatusEl) saveStatusEl.textContent = 'Tersimpan (logo terlalu besar utk cache)';
        }
      } catch (e) {
        if (saveStatusEl) saveStatusEl.textContent = 'Auto-save nonaktif';
      }
    }, 300);
  }

  function loadSavedState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (d.mode && ['roll', 'moe', 'both'].includes(d.mode)) state.mode = d.mode;
      if (d.editorView && ['visual', 'text'].includes(d.editorView)) state.editorView = d.editorView;
      if (d.modeTextCache && typeof d.modeTextCache === 'object') {
        state.modeTextCache = {
          roll: d.modeTextCache.roll ?? null,
          moe: d.modeTextCache.moe ?? null,
          both: d.modeTextCache.both ?? null,
        };
      }
      if (typeof d.fps === 'number') state.fps = d.fps;
      if (typeof d.pxPerFrame === 'number') state.pxPerFrame = d.pxPerFrame;
      if (typeof d.exportScale === 'number') state.exportScale = d.exportScale;
      if (typeof d.holdEnd === 'number') state.holdEnd = d.holdEnd;
      if (typeof d.fadeEnd === 'number') state.fadeEnd = d.fadeEnd;
      if (d.moe) Object.assign(state.moe, d.moe);
      if (d.colors) Object.assign(state.colors, d.colors);
      if (d.fonts) Object.assign(state.fonts, d.fonts);
      if (d.sizes) Object.assign(state.sizes, d.sizes);
      if (typeof d.transparentPng === 'boolean') state.transparentPng = d.transparentPng;
      if (d.logos && typeof d.logos === 'object') {
        Object.keys(d.logos).forEach(id => {
          const item = d.logos[id];
          if (item && item.dataUrl) registerLogo(id, item.name || 'logo.png', item.dataUrl);
        });
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function syncControlsFromState() {
    $('colBg').value = state.colors.bg; $('colBgHex').value = state.colors.bg.toUpperCase();
    $('colSection').value = state.colors.section; $('colSectionHex').value = state.colors.section.toUpperCase();
    $('colMuted').value = state.colors.muted; $('colMutedHex').value = state.colors.muted.toUpperCase();
    $('colName').value = state.colors.name; $('colNameHex').value = state.colors.name.toUpperCase();
    $('fontSans').value = state.fonts.sans;
    $('fontSerif').value = state.fonts.serif;
    $('sizeSection').value = state.sizes.section; $('valSizeSection').textContent = `${state.sizes.section} px`;
    $('sizeRole').value = state.sizes.roleCol; $('valSizeRole').textContent = `${state.sizes.roleCol} px`;
    $('sizeName').value = state.sizes.nameCol; $('valSizeName').textContent = `${state.sizes.nameCol} px`;
    $('sizeCard').value = state.sizes.nameCard; $('valSizeCard').textContent = `${state.sizes.nameCard} px`;
    $('sizeTitle').value = state.sizes.titleEnd; $('valSizeTitle').textContent = `${state.sizes.titleEnd} px`;
    $('gapCenter').value = state.sizes.gapCenter; $('valGapCenter').textContent = `${state.sizes.gapCenter} px`;
    $('exportRes').value = String(state.exportScale);
    $('videoFps').value = String(state.fps);
    $('pxPerFrame').value = state.pxPerFrame;
    $('holdEnd').value = state.holdEnd; $('valHoldEnd').textContent = `${state.holdEnd} detik`;
    $('fadeEnd').value = state.fadeEnd; $('valFadeEnd').textContent = `${state.fadeEnd} detik`;
    $('moeFadeIn').value = state.moe.fadeIn; $('valMoeFadeIn').textContent = `${state.moe.fadeIn} detik`;
    $('moeHold').value = state.moe.hold; $('valMoeHold').textContent = `${state.moe.hold} detik`;
    $('moeFadeOut').value = state.moe.fadeOut; $('valMoeFadeOut').textContent = `${state.moe.fadeOut} detik`;
    $('moeGap').value = state.moe.gap; $('valMoeGap').textContent = `${state.moe.gap} detik`;
    $('moeToRollGap').value = state.moe.toRollGap; $('valMoeToRollGap').textContent = `${state.moe.toRollGap} detik`;
    $('moeAnim').value = state.moe.anim;
    $('chkTransparentPng').checked = state.transparentPng;
  }

  // ---- Visual Row Editor ----
  function syncEditorViewUI() {
    const isVisual = state.editorView === 'visual';
    document.querySelectorAll('.view-btn').forEach(b => b.classList.toggle('active', b.dataset.view === state.editorView));
    $('visualEditorWrap').classList.toggle('hidden', !isVisual);
    $('textEditorWrap').classList.toggle('hidden', isVisual);
  }

  function renderVisualRows(focusIdx = -1) {
    if (!visualRowsEl) return;
    visualRowsEl.innerHTML = '';
    const order = getFormatOrder(state.mode);
    const frag = document.createDocumentFragment();

    state.rows.forEach((row, idx) => {
      const [type, role, name] = row;
      const meta = FORMAT_META[type] || { fields: 'both', rolePh: 'Jabatan / Peran', namePh: 'Nama' };

      const item = document.createElement('div');
      item.className = 'row-item' + (meta.accent ? ' ' + meta.accent : '');

      const top = document.createElement('div');
      top.className = 'row-top';

      const num = document.createElement('span');
      num.className = 'row-num';
      num.textContent = String(idx + 1);

      const sel = document.createElement('select');
      sel.className = 'row-type';
      const opts = order.includes(type) ? order : [type, ...order];
      opts.forEach(fmt => {
        const o = document.createElement('option');
        o.value = fmt;
        o.textContent = fmt;
        if (fmt === type) o.selected = true;
        sel.appendChild(o);
      });
      sel.addEventListener('change', () => {
        const prevMeta = FORMAT_META[state.rows[idx][0]] || { fields: 'both' };
        const nextType = sel.value;
        const nextMeta = FORMAT_META[nextType] || { fields: 'both' };
        let rVal = state.rows[idx][1] || '';
        let nVal = state.rows[idx][2] || '';
        if (nextMeta.fields === 'logo' && prevMeta.fields !== 'logo') {
          const defH = nextType === 'Logo sejajar' ? 110 : (state.mode === 'moe' ? 200 : 140);
          rVal = formatLogoSpec({ id: '', height: defH, mono: false });
          nVal = '';
        } else if (prevMeta.fields === 'logo' && nextMeta.fields !== 'logo') {
          rVal = '';
          nVal = '';
        } else if (nextMeta.fields === 'role' && !rVal && nVal) { rVal = nVal; nVal = ''; }
        else if (nextMeta.fields === 'name' && !nVal && rVal) { nVal = rVal; rVal = ''; }
        else if (prevMeta.fields === 'role' && nextMeta.fields === 'name' && !nVal) { nVal = rVal; rVal = ''; }
        state.rows[idx] = [nextType, rVal, nVal];
        dataEditor.value = rowsToEditorText(state.rows);
        renderVisualRows();
        recompute();
        scheduleSave();
      });

      const acts = document.createElement('div');
      acts.className = 'row-actions';

      const mkAct = (label, title, cls, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'row-act' + (cls ? ' ' + cls : '');
        b.textContent = label;
        b.title = title;
        b.addEventListener('click', onClick);
        return b;
      };

      acts.appendChild(mkAct('↑', 'Pindah ke atas', '', () => {
        if (idx === 0) return;
        [state.rows[idx - 1], state.rows[idx]] = [state.rows[idx], state.rows[idx - 1]];
        dataEditor.value = rowsToEditorText(state.rows);
        renderVisualRows(idx - 1);
        recompute();
        scheduleSave();
      }));
      acts.appendChild(mkAct('↓', 'Pindah ke bawah', '', () => {
        if (idx >= state.rows.length - 1) return;
        [state.rows[idx], state.rows[idx + 1]] = [state.rows[idx + 1], state.rows[idx]];
        dataEditor.value = rowsToEditorText(state.rows);
        renderVisualRows(idx + 1);
        recompute();
        scheduleSave();
      }));
      acts.appendChild(mkAct('+', 'Sisipkan baris di bawah', '', () => {
        const inheritType = state.rows[idx][0];
        if (isLogoRowType(inheritType)) {
          const defH = inheritType === 'Logo sejajar' ? 110 : (state.mode === 'moe' ? 200 : 140);
          state.rows.splice(idx + 1, 0, [inheritType, formatLogoSpec({ id: '', height: defH, mono: false }), '']);
        } else {
          state.rows.splice(idx + 1, 0, [inheritType, '', '']);
        }
        dataEditor.value = rowsToEditorText(state.rows);
        renderVisualRows(idx + 1);
        recompute();
        scheduleSave();
      }));
      acts.appendChild(mkAct('×', 'Hapus baris', 'del', () => {
        state.rows.splice(idx, 1);
        dataEditor.value = rowsToEditorText(state.rows);
        renderVisualRows();
        recompute();
        scheduleSave();
      }));

      top.appendChild(num);
      top.appendChild(sel);
      top.appendChild(acts);

      let focusTarget = null;
      if (meta.fields === 'logo') {
        const defH = type === 'Logo sejajar' ? 110 : (state.mode === 'moe' ? 200 : 140);
        const spec = parseLogoSpec(role, defH);
        const entry = spec.id ? state.logos[spec.id] : null;

        const box = document.createElement('div');
        box.className = 'logo-controls';

        const thumb = document.createElement('div');
        thumb.className = 'logo-thumb';
        if (entry && entry.dataUrl) {
          const im = document.createElement('img');
          im.src = entry.dataUrl;
          if (spec.mono) im.className = 'mono-preview';
          thumb.appendChild(im);
        } else {
          const sp = document.createElement('span');
          sp.className = 'logo-thumb-empty';
          sp.textContent = 'LOGO';
          thumb.appendChild(sp);
        }

        const btnUp = document.createElement('button');
        btnUp.type = 'button';
        btnUp.className = 'btn btn-small btn-secondary';
        btnUp.textContent = entry ? 'Ganti' : 'Upload Logo';
        btnUp.addEventListener('click', () => {
          state.pendingLogoRowIdx = idx;
          logoFileInput.click();
        });

        const fname = document.createElement('span');
        fname.className = 'logo-fname';
        fname.title = entry ? entry.name : (name || 'Belum ada gambar');
        fname.textContent = entry ? entry.name : (name || 'Pilih PNG/SVG');

        const sizeWrap = document.createElement('label');
        sizeWrap.className = 'logo-size-wrap';
        sizeWrap.title = 'Tinggi logo (px @ 1080p, otomatis ×2 di 4K)';
        sizeWrap.textContent = 'T:';
        const sizeInp = document.createElement('input');
        sizeInp.type = 'number';
        sizeInp.className = 'logo-size-input';
        sizeInp.min = '40';
        sizeInp.max = '600';
        sizeInp.step = '10';
        sizeInp.value = String(spec.height);
        sizeInp.addEventListener('input', () => {
          const hVal = Math.max(40, Math.min(600, parseInt(sizeInp.value, 10) || defH));
          state.rows[idx][1] = formatLogoSpec({ id: spec.id, height: hVal, mono: spec.mono });
          spec.height = hVal;
          dataEditor.value = rowsToEditorText(state.rows);
          recompute();
          scheduleSave();
        });
        sizeWrap.appendChild(sizeInp);

        const monoLbl = document.createElement('label');
        monoLbl.className = 'logo-mono-lbl';
        monoLbl.title = 'Ubah logo menjadi putih monokrom (terbaik untuk PNG/SVG transparan)';
        const monoChk = document.createElement('input');
        monoChk.type = 'checkbox';
        monoChk.checked = spec.mono;
        monoChk.addEventListener('change', () => {
          spec.mono = monoChk.checked;
          state.rows[idx][1] = formatLogoSpec({ id: spec.id, height: spec.height, mono: spec.mono });
          const imEl = thumb.querySelector('img');
          if (imEl) imEl.classList.toggle('mono-preview', spec.mono);
          dataEditor.value = rowsToEditorText(state.rows);
          recompute();
          scheduleSave();
        });
        monoLbl.appendChild(monoChk);
        monoLbl.appendChild(document.createTextNode('Putih'));

        box.appendChild(thumb);
        box.appendChild(btnUp);
        box.appendChild(fname);
        box.appendChild(sizeWrap);
        box.appendChild(monoLbl);
        item.appendChild(top);
        item.appendChild(box);
        focusTarget = btnUp;
      } else {
        const fields = document.createElement('div');
        fields.className = 'row-fields' + (meta.fields !== 'both' ? ' single' : '');

        if (meta.fields === 'both' || meta.fields === 'role') {
          const inpRole = document.createElement('input');
          inpRole.type = 'text';
          inpRole.className = 'row-input';
          inpRole.placeholder = meta.rolePh || 'Jabatan / Peran';
          inpRole.value = String(role || '').replace(/\n/g, '\\n');
          inpRole.addEventListener('input', () => {
            state.rows[idx][1] = inpRole.value.replace(/\\n/g, '\n');
            dataEditor.value = rowsToEditorText(state.rows);
            recompute();
            scheduleSave();
          });
          fields.appendChild(inpRole);
          focusTarget = inpRole;
        }

        if (meta.fields === 'both' || meta.fields === 'name') {
          const inpName = document.createElement('input');
          inpName.type = 'text';
          inpName.className = 'row-input';
          inpName.placeholder = meta.namePh || 'Nama';
          inpName.value = String(name || '').replace(/\n/g, '\\n');
          inpName.addEventListener('input', () => {
            state.rows[idx][2] = inpName.value.replace(/\\n/g, '\n');
            dataEditor.value = rowsToEditorText(state.rows);
            recompute();
            scheduleSave();
          });
          fields.appendChild(inpName);
          if (!focusTarget) focusTarget = inpName;
        }

        item.appendChild(top);
        item.appendChild(fields);
      }

      frag.appendChild(item);

      if (idx === focusIdx) {
        requestAnimationFrame(() => {
          item.scrollIntoView({ block: 'center' });
          if (focusTarget) focusTarget.focus();
        });
      }
    });

    visualRowsEl.appendChild(frag);
  }

  // ---- Helpers ----
  function getDefaultRowsForMode(mode) {
    if (mode === 'moe') return (window.MOE_DATA || []).map(r => [...r]);
    if (mode === 'both') return (window.MOE_ROLL_DATA || []).map(r => [...r]);
    return (window.CREDITS_DATA || []).map(r => [...r]);
  }

  function isMoeRowType(type) {
    return /^kartu\s*moe$/i.test(String(type || '').trim());
  }

  function slugify(str) {
    return String(str || 'card')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'card';
  }

  function smoothstep(p) {
    const c = Math.min(1, Math.max(0, p));
    return c * c * (3 - 2 * c);
  }

  // ---- Data Serialization / Parsing ----
  function rowsToEditorText(rows) {
    return rows.map(([t, r, n]) =>
      `${t} | ${String(r || '').replace(/\n/g, '\\n')} | ${String(n || '').replace(/\n/g, '\\n')}`
    ).join('\n');
  }

  function parseCSVLine(line, sep) {
    const out = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQ) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') inQ = false;
        else cur += ch;
      } else {
        if (ch === '"') inQ = true;
        else if (ch === sep) { out.push(cur); cur = ''; }
        else cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function parseEditorText(text) {
    const lines = text.split(/\r?\n/);
    const rows = [];
    for (let raw of lines) {
      if (!raw.trim()) continue;
      let parts;
      if (raw.includes('|')) parts = raw.split('|').map(s => s.trim());
      else if (raw.includes('\t')) parts = raw.split('\t').map(s => s.trim());
      else parts = parseCSVLine(raw, ',').map(s => s.trim());

      if (parts[0] && /^(no|format tampil)$/i.test(parts[0])) continue;
      if (parts.length >= 5 && /^\d+$/.test(parts[0])) {
        parts = [parts[2], parts[3], parts[4]];
      }
      const type = parts[0] || (state.mode === 'moe' ? 'Kartu MOE' : 'Dua kolom');
      const role = (parts[1] || '').replace(/\\n/g, '\n');
      const name = (parts[2] || '').replace(/\\n/g, '\n');
      rows.push([type, role, name]);
    }
    return rows;
  }

  // ---- MOE Card Builder ----
  function buildMoeCards(rawRows) {
    const cards = [];
    let i = 0;
    while (i < rawRows.length) {
      const [rawType, role, name] = rawRows[i];
      const type = String(rawType || '').trim();

      if (type === 'Judul film') {
        const text = (role || name || 'JUDUL FILM').toUpperCase();
        cards.push({ kind: 'titleCard', label: text.replace(/\n/g, ' '), lines: text.split('\n') });
      } else if (type === 'Judul seksi' || type === 'Sub-judul') {
        const text = (role || name || '').toUpperCase();
        cards.push({ kind: 'sectionCard', label: text.replace(/\n/g, ' '), lines: text.split('\n') });
      } else if (type === 'Teks tengah') {
        const lines = [];
        const firstText = name || role || '';
        firstText.split('\n').forEach(l => lines.push(l));
        while (i + 1 < rawRows.length && rawRows[i + 1][0] === 'Teks tengah') {
          i++;
          (rawRows[i][2] || rawRows[i][1] || '').split('\n').forEach(l => lines.push(l));
        }
        cards.push({ kind: 'textCard', label: lines[0] || 'Teks Tengah', lines });
      } else if (type === 'Daftar nama') {
        const names = [name || role];
        while (i + 1 < rawRows.length && rawRows[i + 1][0] === 'Daftar nama') {
          i++;
          names.push(rawRows[i][2] || rawRows[i][1]);
        }
        cards.push({ kind: 'listCard', label: `Daftar (${names.length} nama)`, names });
      } else if (type === 'Logo') {
        const spec = parseLogoSpec(role, 200);
        spec.label = name || 'Logo';
        cards.push({ kind: 'logoCard', label: name || 'Logo', logos: [spec] });
      } else if (type === 'Logo sejajar') {
        const logos = [{ ...parseLogoSpec(role, 150), label: name || 'Logo' }];
        while (i + 1 < rawRows.length && rawRows[i + 1][0] === 'Logo sejajar') {
          i++;
          logos.push({ ...parseLogoSpec(rawRows[i][1], 150), label: rawRows[i][2] || 'Logo' });
        }
        cards.push({ kind: 'logoCard', label: logos.length > 1 ? `Logo (${logos.length})` : (logos[0].label || 'Logo'), logos });
      } else {
        // Kartu MOE, Kartu tengah, Jabatan + nama, Dua kolom -> group consecutive same role
        const names = [name];
        while (
          i + 1 < rawRows.length &&
          rawRows[i + 1][0] === rawType &&
          rawRows[i + 1][1] === role
        ) {
          i++;
          names.push(rawRows[i][2]);
        }
        const cleanNames = names.filter(n => n !== '');
        cards.push({
          kind: 'roleCard',
          label: role ? `${role.replace(/\n/g, ' ')}` : (cleanNames[0] || 'Kartu MOE'),
          roleLines: role ? role.toUpperCase().split('\n') : [],
          names: cleanNames.length ? cleanNames : [''],
        });
      }
      i++;
    }

    const fps = state.fps;
    const fIn = Math.round(state.moe.fadeIn * fps);
    const fHold = Math.round(state.moe.hold * fps);
    const fOut = Math.round(state.moe.fadeOut * fps);
    const fGap = Math.round(state.moe.gap * fps);
    const cardFrames = Math.max(1, fIn + fHold + fOut);
    const stepFrames = cardFrames + fGap;

    cards.forEach((c, idx) => {
      c.index = idx;
      c.startFrame = idx * stepFrames;
      c.fadeInEndFrame = c.startFrame + fIn;
      c.holdEndFrame = c.fadeInEndFrame + fHold;
      c.endFrame = c.startFrame + cardFrames;
    });

    const totalMoeFrames = cards.length ? cards[cards.length - 1].endFrame : 0;
    return { cards, totalMoeFrames };
  }

  // ---- Roll Layout Engine ----
  function groupData(raw) {
    const blocks = [];
    let i = 0;
    while (i < raw.length) {
      const [rawType, role, name] = raw[i];
      const type = isMoeRowType(rawType) ? 'Kartu tengah' : rawType;
      if (type === 'Kartu tengah' || type === 'Jabatan + nama' || type === 'Dua kolom') {
        const names = [name];
        while (i + 1 < raw.length) {
          const nextType = isMoeRowType(raw[i + 1][0]) ? 'Kartu tengah' : raw[i + 1][0];
          if (nextType === type && raw[i + 1][1] === role) {
            i++;
            names.push(raw[i][2]);
          } else break;
        }
        blocks.push({ type, role, names });
      } else if (type === 'Daftar nama') {
        const names = [name];
        while (i + 1 < raw.length && raw[i + 1][0] === 'Daftar nama') {
          i++;
          names.push(raw[i][2]);
        }
        blocks.push({ type, names });
      } else if (type === 'Teks tengah') {
        blocks.push({ type, text: name });
      } else if (type === 'Logo') {
        blocks.push({ type: 'Logo', logos: [{ ...parseLogoSpec(role, 140), label: name || 'Logo' }] });
      } else if (type === 'Logo sejajar') {
        const logos = [{ ...parseLogoSpec(role, 110), label: name || 'Logo' }];
        while (i + 1 < raw.length && raw[i + 1][0] === 'Logo sejajar') {
          i++;
          logos.push({ ...parseLogoSpec(raw[i][1], 110), label: raw[i][2] || 'Logo' });
        }
        blocks.push({ type: 'Logo sejajar', logos });
      } else {
        blocks.push({ type, role, name });
      }
      i++;
    }
    return blocks;
  }

  function buildLayout(rawRows) {
    const blocks = groupData(rawRows);
    const items = [];
    const sections = [{ label: 'Awal Roll', y: H + 120 }];
    let y = H + 120;
    let prevType = null;
    let titleCenterY = 0;

    for (let idx = 0; idx < blocks.length; idx++) {
      const b = blocks[idx];

      if (b.type === 'Kartu tengah') {
        if (prevType === 'Kartu tengah') y += 145;
        else if (prevType === 'Teks tengah') y += 220;
        else if (prevType !== null) y += 210;

        items.push({ kind: 'cardRole', text: b.role.toUpperCase(), y });
        y += 46;
        for (let k = 0; k < b.names.length; k++) {
          items.push({ kind: 'cardName', text: b.names[k], y });
          if (k < b.names.length - 1) y += Math.round(state.sizes.nameCard * 1.2);
        }
        y += 30;
      } else if (b.type === 'Judul seksi') {
        if (prevType === 'Kartu tengah') y += 230;
        else if (prevType === 'Dua kolom') y += 135;
        else if (prevType === 'Jabatan + nama') y += 180;
        else if (prevType === 'Daftar nama') y += 170;
        else if (prevType !== null) y += 140;

        sections.push({ label: b.role, y });
        items.push({ kind: 'section', text: b.role.toUpperCase(), y });
        y += 66;
      } else if (b.type === 'Sub-judul') {
        if (prevType === 'Judul seksi') y += 14;
        else y += 84;
        items.push({ kind: 'subhead', text: b.role.toUpperCase(), y });
        y += 50;
      } else if (b.type === 'Jabatan + nama') {
        if (prevType === 'Judul seksi') y += 14;
        else if (prevType === 'Daftar nama') y += 86;
        else if (prevType === 'Jabatan + nama') y += 62;
        else y += 54;

        const roleLines = b.role.split('\n');
        for (let r = 0; r < roleLines.length; r++) {
          items.push({ kind: 'govRole', text: roleLines[r], y });
          y += 28;
        }
        y += 12;
        for (let k = 0; k < b.names.length; k++) {
          items.push({ kind: 'govName', text: b.names[k], y });
          y += 46;
        }
      } else if (b.type === 'Dua kolom') {
        if (prevType === 'Dua kolom') y += 12;
        else if (prevType === 'Judul seksi') y += 4;
        const rowH = Math.round(state.sizes.nameCol * 1.37);
        for (let k = 0; k < b.names.length; k++) {
          items.push({
            kind: 'twoCol',
            role: k === 0 ? b.role.toUpperCase() : '',
            name: b.names[k],
            y
          });
          y += rowH;
        }
      } else if (b.type === 'Daftar nama') {
        if (prevType === 'Judul seksi') y += 4;
        const rowH = Math.round(state.sizes.nameCol * 1.31);
        if (b.names.length >= 6) {
          const colOffset = 225;
          for (let k = 0; k < b.names.length; k += 2) {
            const leftName = b.names[k];
            const rightName = b.names[k + 1];
            if (rightName) {
              items.push({ kind: 'listName', text: leftName, x: W / 2 - colOffset, y });
              items.push({ kind: 'listName', text: rightName, x: W / 2 + colOffset, y });
            } else {
              items.push({ kind: 'listName', text: leftName, x: W / 2, y });
            }
            y += rowH;
          }
        } else {
          for (let k = 0; k < b.names.length; k++) {
            items.push({ kind: 'listName', text: b.names[k], x: W / 2, y });
            y += rowH;
          }
        }
      } else if (b.type === 'Teks tengah') {
        if (prevType === 'Teks tengah') y += 14;
        const lines = b.text.split('\n');
        for (let r = 0; r < lines.length; r++) {
          items.push({ kind: 'centerText', text: lines[r], y });
          y += 44;
        }
      } else if (b.type === 'Logo' || b.type === 'Logo sejajar') {
        if (prevType === 'Judul seksi' || prevType === 'Sub-judul') y += 26;
        else if (prevType === 'Logo' || prevType === 'Logo sejajar') y += 70;
        else if (prevType !== null) y += 110;
        const { boxes, maxH } = computeLogoRowBoxes(b.logos);
        const centerY = y + maxH / 2;
        items.push({ kind: 'logoRow', boxes, y: centerY });
        y += maxH + 55;
      } else if (b.type === 'Judul film') {
        y += 780;
        const rawDist = y - H / 2;
        const snappedDist = Math.ceil(rawDist / state.pxPerFrame) * state.pxPerFrame;
        titleCenterY = H / 2 + snappedDist;
        sections.push({ label: 'Judul Penutup: ' + b.role, y: titleCenterY });
        items.push({ kind: 'titleEnd', text: b.role.toUpperCase(), y: titleCenterY });
        y = titleCenterY + 120;
      }
      prevType = b.type;
    }

    if (!titleCenterY) {
      const rawDist = Math.max(H, y + 200);
      titleCenterY = H / 2 + Math.ceil(rawDist / state.pxPerFrame) * state.pxPerFrame;
    }

    return { items, titleCenterY, totalHeight: y + 200, sections };
  }

  // ---- Drawing Primitives ----
  function measureTracked(g, text, tracking) {
    if (!tracking || text.length <= 1) return g.measureText(text).width;
    let total = 0;
    for (let i = 0; i < text.length; i++) total += g.measureText(text[i]).width;
    return total + tracking * (text.length - 1);
  }

  function drawTrackedText(g, text, x, y, tracking, align) {
    if (!tracking || text.length <= 1) {
      g.textAlign = align;
      g.fillText(text, x, y);
      return;
    }
    const totalW = measureTracked(g, text, tracking);
    let startX = x;
    if (align === 'center') startX = x - totalW / 2;
    else if (align === 'right') startX = x - totalW;
    g.textAlign = 'left';
    let cx = startX;
    for (let i = 0; i < text.length; i++) {
      g.fillText(text[i], cx, y);
      cx += g.measureText(text[i]).width + tracking;
    }
  }

  function clearBg(g, viewH, transparentBg) {
    if (transparentBg) {
      g.clearRect(0, 0, W, viewH);
    } else {
      g.fillStyle = state.colors.bg;
      g.fillRect(0, 0, W, viewH);
    }
  }

  // ---- Draw MOE Card ----
  function drawMoeCardOnContext(g, card, alpha, scale, transparentBg) {
    clearBg(g, H, transparentBg);
    if (!card || alpha <= 0.001) return;

    const sans = `"${state.fonts.sans}", sans-serif`;
    const serif = `"${state.fonts.serif}", serif`;
    const s = state.sizes;

    g.save();
    g.globalAlpha = alpha;
    g.textBaseline = 'middle';
    if (scale && scale !== 1) {
      g.translate(W / 2, H / 2);
      g.scale(scale, scale);
      g.translate(-W / 2, -H / 2);
    }

    if (card.kind === 'titleCard') {
      const lineH = Math.round(s.titleEnd * 1.18);
      const totalH = (card.lines.length - 1) * lineH;
      let y = H / 2 - totalH / 2;
      g.font = `700 ${s.titleEnd}px ${serif}`;
      g.fillStyle = state.colors.name;
      for (const line of card.lines) {
        drawTrackedText(g, line, W / 2, y, 14, 'center');
        y += lineH;
      }
    } else if (card.kind === 'sectionCard') {
      const sz = Math.round(s.section * 1.35);
      const lineH = Math.round(sz * 1.35);
      const totalH = (card.lines.length - 1) * lineH;
      let y = H / 2 - totalH / 2;
      g.font = `700 ${sz}px ${sans}`;
      g.fillStyle = state.colors.section;
      for (const line of card.lines) {
        drawTrackedText(g, line, W / 2, y, 8, 'center');
        y += lineH;
      }
    } else if (card.kind === 'textCard') {
      const sz = Math.round(s.nameText * 1.15);
      const lineH = Math.round(sz * 1.45);
      const totalH = (card.lines.length - 1) * lineH;
      let y = H / 2 - totalH / 2;
      g.font = `400 ${sz}px ${serif}`;
      g.fillStyle = state.colors.name;
      g.textAlign = 'center';
      for (const line of card.lines) {
        g.fillText(line, W / 2, y);
        y += lineH;
      }
    } else if (card.kind === 'listCard') {
      const sz = Math.round(s.nameCard * 0.82);
      const rowH = Math.round(sz * 1.35);
      g.font = `400 ${sz}px ${serif}`;
      g.fillStyle = state.colors.name;
      g.textAlign = 'center';
      if (card.names.length >= 6) {
        const rowsCount = Math.ceil(card.names.length / 2);
        let y = H / 2 - ((rowsCount - 1) * rowH) / 2;
        const colOffset = 250;
        for (let k = 0; k < card.names.length; k += 2) {
          const left = card.names[k];
          const right = card.names[k + 1];
          if (right) {
            g.fillText(left, W / 2 - colOffset, y);
            g.fillText(right, W / 2 + colOffset, y);
          } else {
            g.fillText(left, W / 2, y);
          }
          y += rowH;
        }
      } else {
        let y = H / 2 - ((card.names.length - 1) * rowH) / 2;
        for (const nm of card.names) {
          g.fillText(nm, W / 2, y);
          y += rowH;
        }
      }
    } else if (card.kind === 'logoCard') {
      const { boxes } = computeLogoRowBoxes(card.logos || []);
      for (const box of boxes) {
        drawLogoBox(g, box, H / 2);
      }
    } else {
      // roleCard (standard MOE card)
      const roleLead = Math.round(s.roleCard * 1.45);
      const nameLead = Math.round(s.nameCard * 1.24);
      const gapRoleToName = card.roleLines.length ? Math.round(s.roleCard * 1.35 + s.nameCard * 0.45) : 0;

      const roleBlockH = card.roleLines.length ? (card.roleLines.length - 1) * roleLead : 0;
      const nameBlockH = card.names.length ? (card.names.length - 1) * nameLead : 0;
      const totalSpan = roleBlockH + gapRoleToName + nameBlockH;

      let y = H / 2 - totalSpan / 2;

      if (card.roleLines.length) {
        g.font = `400 ${s.roleCard}px ${sans}`;
        g.fillStyle = state.colors.muted;
        for (let r = 0; r < card.roleLines.length; r++) {
          drawTrackedText(g, card.roleLines[r], W / 2, y, 4.5, 'center');
          if (r < card.roleLines.length - 1) y += roleLead;
        }
        y += gapRoleToName;
      }

      g.font = `400 ${s.nameCard}px ${serif}`;
      g.fillStyle = state.colors.name;
      g.textAlign = 'center';
      for (let k = 0; k < card.names.length; k++) {
        g.fillText(card.names[k], W / 2, y);
        y += nameLead;
      }
    }

    g.restore();
  }

  // ---- Draw Roll Items ----
  function drawItemsOnContext(g, scrollY, titleAlpha, viewH, transparentBg) {
    clearBg(g, viewH, transparentBg);

    const sans = `"${state.fonts.sans}", sans-serif`;
    const serif = `"${state.fonts.serif}", serif`;
    const s = state.sizes;
    g.textBaseline = 'middle';

    const pad = 180;
    const items = state.layout.items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const sy = it.y - scrollY;
      if (sy < -pad || sy > viewH + pad) continue;

      if (it.kind === 'section') {
        g.font = `700 ${s.section}px ${sans}`;
        g.fillStyle = state.colors.section;
        drawTrackedText(g, it.text, W / 2, sy, 6, 'center');
      } else if (it.kind === 'subhead') {
        g.font = `700 ${s.subhead}px ${sans}`;
        g.fillStyle = state.colors.muted;
        drawTrackedText(g, it.text, W / 2, sy, 4, 'center');
      } else if (it.kind === 'cardRole') {
        g.font = `400 ${s.roleCard}px ${sans}`;
        g.fillStyle = state.colors.muted;
        drawTrackedText(g, it.text, W / 2, sy, 4, 'center');
      } else if (it.kind === 'cardName') {
        g.font = `400 ${s.nameCard}px ${serif}`;
        g.fillStyle = state.colors.name;
        g.textAlign = 'center';
        g.fillText(it.text, W / 2, sy);
      } else if (it.kind === 'govRole') {
        g.font = `400 ${s.roleGov}px ${sans}`;
        g.fillStyle = state.colors.muted;
        drawTrackedText(g, it.text, W / 2, sy, 1, 'center');
      } else if (it.kind === 'govName') {
        g.font = `400 ${s.nameGov}px ${serif}`;
        g.fillStyle = state.colors.name;
        g.textAlign = 'center';
        g.fillText(it.text, W / 2, sy);
      } else if (it.kind === 'twoCol') {
        if (it.role) {
          g.font = `400 ${s.roleCol}px ${sans}`;
          g.fillStyle = state.colors.muted;
          drawTrackedText(g, it.role, W / 2 - s.gapCenter, sy + 1, 2.5, 'right');
        }
        g.font = `400 ${s.nameCol}px ${serif}`;
        g.fillStyle = state.colors.name;
        g.textAlign = 'left';
        g.fillText(it.name, W / 2 + s.gapCenter, sy);
      } else if (it.kind === 'listName') {
        g.font = `400 ${s.nameCol}px ${serif}`;
        g.fillStyle = state.colors.name;
        g.textAlign = 'center';
        g.fillText(it.text, it.x, sy);
      } else if (it.kind === 'centerText') {
        g.font = `400 ${s.nameText}px ${serif}`;
        g.fillStyle = state.colors.name;
        g.textAlign = 'center';
        g.fillText(it.text, W / 2, sy);
      } else if (it.kind === 'logoRow') {
        for (const box of it.boxes) {
          drawLogoBox(g, box, sy);
        }
      } else if (it.kind === 'titleEnd') {
        if (titleAlpha <= 0.001) continue;
        g.save();
        g.globalAlpha = titleAlpha;
        g.font = `700 ${s.titleEnd}px ${serif}`;
        g.fillStyle = state.colors.name;
        drawTrackedText(g, it.text, W / 2, sy, 14, 'center');
        g.restore();
      }
    }
  }

  function renderMoeAtFrame(f, targetCtx) {
    let activeCard = null;
    for (let i = 0; i < state.moeCards.length; i++) {
      const c = state.moeCards[i];
      if (f >= c.startFrame && f <= c.endFrame) {
        activeCard = c;
        break;
      }
    }
    if (!activeCard) {
      clearBg(targetCtx, H, false);
      return;
    }

    let alpha = 1;
    const fInDur = activeCard.fadeInEndFrame - activeCard.startFrame;
    const fOutDur = activeCard.endFrame - activeCard.holdEndFrame;

    if (f < activeCard.fadeInEndFrame && fInDur > 0) {
      alpha = smoothstep((f - activeCard.startFrame) / fInDur);
    } else if (f > activeCard.holdEndFrame && fOutDur > 0) {
      alpha = 1 - smoothstep((f - activeCard.holdEndFrame) / fOutDur);
    }

    const cardSpan = Math.max(1, activeCard.endFrame - activeCard.startFrame);
    const progress = Math.min(1, Math.max(0, (f - activeCard.startFrame) / cardSpan));
    const scale = state.moe.anim === 'zoom' ? 1 + 0.03 * progress : 1;

    drawMoeCardOnContext(targetCtx, activeCard, alpha, scale, false);
  }

  function renderRollAtLocalFrame(localF, targetCtx) {
    const t = localF / state.fps;
    const clampedF = Math.min(localF, state.scrollFrames);
    const scrollY = clampedF * state.pxPerFrame;

    const tScrollEnd = state.scrollFrames / state.fps;
    const tHoldEnd = tScrollEnd + state.holdEnd;
    let titleAlpha = 1;
    if (t > tHoldEnd && state.fadeEnd > 0) {
      const p = Math.min(1, Math.max(0, (t - tHoldEnd) / state.fadeEnd));
      titleAlpha = 1 - smoothstep(p);
    } else if (t > tHoldEnd && state.fadeEnd === 0) {
      titleAlpha = 0;
    }

    drawItemsOnContext(targetCtx, scrollY, titleAlpha, H, false);
  }

  function drawGuidesOverlay(targetCtx) {
    if (!state.safeGuides && !state.centerLine) return;
    targetCtx.save();
    if (state.safeGuides) {
      targetCtx.strokeStyle = 'rgba(204, 181, 138, 0.35)';
      targetCtx.lineWidth = 2;
      targetCtx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
      targetCtx.strokeStyle = 'rgba(110, 195, 255, 0.45)';
      targetCtx.setLineDash([10, 8]);
      targetCtx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
      targetCtx.setLineDash([]);
    }
    if (state.centerLine) {
      targetCtx.strokeStyle = 'rgba(255, 90, 90, 0.5)';
      targetCtx.lineWidth = 1.5;
      targetCtx.beginPath();
      targetCtx.moveTo(W / 2, 0);
      targetCtx.lineTo(W / 2, H);
      targetCtx.stroke();
    }
    targetCtx.restore();
  }

  function renderFrame(frameIdx, targetCtx = ctx, drawGuides = true) {
    const f = Math.max(0, Math.min(state.totalFrames, Math.round(frameIdx)));

    if (state.mode === 'moe') {
      renderMoeAtFrame(f, targetCtx);
    } else if (state.mode === 'roll') {
      renderRollAtLocalFrame(f, targetCtx);
    } else {
      // 'both' (MOE + Roll)
      if (state.moeCards.length && f < state.rollStartFrame) {
        if (f <= state.moeTotalFrames) {
          renderMoeAtFrame(f, targetCtx);
        } else {
          clearBg(targetCtx, H, false);
        }
      } else if (state.hasRollContent) {
        renderRollAtLocalFrame(Math.max(0, f - state.rollStartFrame), targetCtx);
      } else {
        clearBg(targetCtx, H, false);
      }
    }

    if (drawGuides) drawGuidesOverlay(targetCtx);
  }

  // ---- Timecode & UI Sync ----
  function fmtTimecode(frameIdx) {
    const totalSec = Math.floor(frameIdx / state.fps);
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    const ff = String(frameIdx % state.fps).padStart(2, '0');
    return `${mm}:${ss}:${ff}`;
  }

  function fmtMinSec(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(Math.floor(sec % 60)).padStart(2, '0');
    return `${m}:${s}`;
  }

  function syncModeUI() {
    document.querySelectorAll('.mode-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.mode === state.mode);
    });

    const isMoe = state.mode === 'moe';
    const isBoth = state.mode === 'both';

    $('groupMoeSettings').classList.toggle('hidden', !isMoe && !isBoth);
    $('rowMoeToRollGap').classList.toggle('hidden', !isBoth);
    $('groupRollSettings').classList.toggle('hidden', isMoe);

    $('badgeMode').textContent = isMoe ? 'Mode: MOE (Main on End)' : isBoth ? 'Mode: MOE + Roll' : 'Mode: Credit Roll';
    $('lblJump').textContent = isMoe ? 'Lompat ke Kartu:' : isBoth ? 'Lompat ke Kartu / Seksi:' : 'Lompat ke Seksi:';
    $('btnExportPNG').textContent = isMoe ? 'Export PNG Cards' : isBoth ? 'Export PNG (MOE + Roll)' : 'Export PNG Slices';
    $('btnAddMoeCard').classList.toggle('hidden', !isMoe && !isBoth);
    $('btnAddSection').classList.toggle('hidden', isMoe);
  }

  function recompute() {
    syncModeUI();

    let moeRows = [];
    let rollRows = [];

    if (state.mode === 'moe') {
      moeRows = state.rows;
    } else if (state.mode === 'roll') {
      rollRows = state.rows;
    } else {
      moeRows = state.rows.filter(r => isMoeRowType(r[0]));
      rollRows = state.rows.filter(r => !isMoeRowType(r[0]));
    }

    const moeRes = buildMoeCards(moeRows);
    state.moeCards = moeRes.cards;
    state.moeTotalFrames = moeRes.totalMoeFrames;
    state.hasRollContent = rollRows.length > 0;

    if (state.hasRollContent) {
      state.layout = buildLayout(rollRows);
      const scrollDist = Math.max(0, state.layout.titleCenterY - H / 2);
      state.scrollFrames = Math.round(scrollDist / state.pxPerFrame);
    } else {
      state.layout = { items: [], titleCenterY: H / 2, totalHeight: H + 200, sections: [] };
      state.scrollFrames = 0;
    }

    const tailFrames = Math.round((state.holdEnd + state.fadeEnd + state.blackTail) * state.fps);
    const blackTailFrames = Math.round(state.blackTail * state.fps);

    if (state.mode === 'moe') {
      state.rollStartFrame = 0;
      state.totalFrames = Math.max(1, state.moeTotalFrames + blackTailFrames);
    } else if (state.mode === 'roll') {
      state.rollStartFrame = 0;
      state.totalFrames = Math.max(1, state.scrollFrames + tailFrames);
    } else {
      const gapFrames = state.moeCards.length && state.hasRollContent
        ? Math.round(state.moe.toRollGap * state.fps)
        : 0;
      state.rollStartFrame = state.moeTotalFrames + gapFrames;
      const rollDurFrames = state.hasRollContent ? (state.scrollFrames + tailFrames) : blackTailFrames;
      state.totalFrames = Math.max(1, state.rollStartFrame + rollDurFrames);
    }

    scrubber.max = state.totalFrames;
    if (state.currentFrame > state.totalFrames) state.currentFrame = state.totalFrames;
    scrubber.value = state.currentFrame;

    // Status & badges
    if (state.mode === 'moe') {
      $('rowCount').textContent = `${state.rows.length} baris · ${state.moeCards.length} kartu MOE`;
    } else if (state.mode === 'both') {
      $('rowCount').textContent = `${state.rows.length} baris · ${state.moeCards.length} kartu MOE + Roll`;
    } else {
      $('rowCount').textContent = `${state.rows.length} baris`;
    }

    const outW = W * state.exportScale;
    const outH = H * state.exportScale;
    const outPx = state.pxPerFrame * state.exportScale;
    $('badgeRes').textContent = `${outW}×${outH} · ${state.fps} fps`;
    if (state.mode === 'moe') {
      const cardSec = (state.moe.fadeIn + state.moe.hold + state.moe.fadeOut).toFixed(2).replace(/\.00$/, '');
      $('badgeSpeed').textContent = `${state.moeCards.length} kartu · ${cardSec}s/kartu`;
    } else {
      $('badgeSpeed').textContent = `${outPx} px/frame (${state.exportScale === 2 ? '4K' : '1080p'})`;
    }
    $('badgeDuration').textContent = `Durasi: ${fmtMinSec(state.totalFrames / state.fps)}`;
    $('valPxPerFrame').textContent = `${state.pxPerFrame} px/frame (${state.pxPerFrame * state.fps} px/s)`;

    // Rebuild section/card jump dropdown
    const prevSel = sectionJump.value;
    sectionJump.innerHTML = '';

    if (state.moeCards.length) {
      state.moeCards.forEach((c, idx) => {
        // Jump to midpoint of hold so card is fully visible
        const targetFrame = Math.round((c.fadeInEndFrame + c.holdEndFrame) / 2);
        const opt = document.createElement('option');
        opt.value = targetFrame;
        opt.textContent = `${fmtMinSec(c.startFrame / state.fps)} — [MOE ${idx + 1}] ${c.label}`;
        sectionJump.appendChild(opt);
      });
    }

    if (state.hasRollContent && state.mode !== 'moe') {
      state.layout.sections.forEach(sec => {
        const localFrame = Math.max(0, Math.min(state.scrollFrames, Math.round((sec.y - H * 0.35) / state.pxPerFrame)));
        const targetFrame = state.rollStartFrame + localFrame;
        const opt = document.createElement('option');
        opt.value = targetFrame;
        const prefix = state.mode === 'both' ? '[Roll] ' : '';
        opt.textContent = `${fmtMinSec(targetFrame / state.fps)} — ${prefix}${sec.label}`;
        sectionJump.appendChild(opt);
      });
    }

    if (prevSel && [...sectionJump.options].some(o => o.value === prevSel)) {
      sectionJump.value = prevSel;
    }

    updateFrameUI();
  }

  function updateFrameUI() {
    scrubber.value = state.currentFrame;
    timecodeEl.textContent = `${fmtTimecode(state.currentFrame)} / ${fmtTimecode(state.totalFrames)}`;
    renderFrame(state.currentFrame);
  }

  function switchMode(newMode) {
    if (newMode === state.mode) return;
    setPlaying(false);
    // Save current editor text to cache for previous mode
    state.modeTextCache[state.mode] = dataEditor.value;
    state.mode = newMode;

    if (state.modeTextCache[newMode] !== null) {
      dataEditor.value = state.modeTextCache[newMode];
      state.rows = parseEditorText(dataEditor.value);
    } else {
      state.rows = getDefaultRowsForMode(newMode);
      dataEditor.value = rowsToEditorText(state.rows);
    }

    recompute();
    renderVisualRows();
    // Jump to a live preview frame so canvas isn't blank
    if (newMode === 'moe' || (newMode === 'both' && state.moeCards.length)) {
      const c0 = state.moeCards[0];
      state.currentFrame = c0 ? Math.round((c0.fadeInEndFrame + c0.holdEndFrame) / 2) : 0;
    } else {
      state.currentFrame = Math.min(state.scrollFrames, state.fps * 5);
    }
    updateFrameUI();
    scheduleSave();
  }

  // ---- Playback Loop ----
  function tick(now) {
    if (!state.playing) return;
    if (!state.lastRaf) state.lastRaf = now;
    const dt = (now - state.lastRaf) / 1000;
    state.lastRaf = now;
    state.accumSec += dt;
    const frameDur = 1 / state.fps;
    while (state.accumSec >= frameDur) {
      state.accumSec -= frameDur;
      state.currentFrame++;
      if (state.currentFrame >= state.totalFrames) {
        state.currentFrame = state.totalFrames;
        setPlaying(false);
        break;
      }
    }
    updateFrameUI();
    if (state.playing) requestAnimationFrame(tick);
  }

  function setPlaying(on) {
    state.playing = on;
    btnPlay.textContent = on ? '❚❚ Pause' : '▶ Play';
    if (on) {
      if (state.currentFrame >= state.totalFrames) state.currentFrame = 0;
      state.lastRaf = 0;
      state.accumSec = 0;
      requestAnimationFrame(tick);
    }
  }

  // ---- Helper Download ----
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  function hexToRgb01(hex) {
    const h = hex.replace('#', '');
    const r = parseInt(h.slice(0, 2), 16) / 255;
    const g = parseInt(h.slice(2, 4), 16) / 255;
    const b = parseInt(h.slice(4, 6), 16) / 255;
    return `[${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)}]`;
  }

  // ---- EXPORTER 1: After Effects (.jsx) — supports Roll, MOE, and MOE + Roll ----
  function exportAfterEffectsJSX() {
    const S = state.exportScale;
    const outW = W * S;
    const outH = H * S;
    const pxF = state.pxPerFrame * S;
    const psSansReg = state.fonts.sans === 'Montserrat' ? 'Montserrat-Regular' : state.fonts.sans;
    const psSansBold = state.fonts.sans === 'Montserrat' ? 'Montserrat-Bold' : state.fonts.sans + '-Bold';
    const psSerifReg = state.fonts.serif === 'Crimson Text' ? 'CrimsonText-Regular' : state.fonts.serif;
    const psSerifBold = state.fonts.serif === 'Crimson Text' ? 'CrimsonText-Bold' : state.fonts.serif + '-Bold';

    const modePrefix = state.mode === 'moe' ? 'MOE' : state.mode === 'both' ? 'MOE_AND_ROLL' : 'CREDIT_ROLL';
    const compName = `${modePrefix}_${S === 2 ? '4K' : '1080P'}_${state.fps}FPS`;

    const rollRows = state.mode === 'roll'
      ? state.rows
      : state.mode === 'both'
        ? state.rows.filter(r => !isMoeRowType(r[0]))
        : [];

    const moeCardsExport = state.moeCards.map(c => {
      let logoBoxes = null;
      if (c.kind === 'logoCard') {
        const { boxes } = computeLogoRowBoxes(c.logos || []);
        logoBoxes = boxes.map(b => ({
          id: b.spec.id || '',
          label: b.spec.label || 'Logo',
          mono: !!b.spec.mono,
          x: b.x * S,
          w: b.w * S,
          h: b.h * S,
        }));
      }
      return {
        kind: c.kind,
        label: c.label,
        lines: c.lines || null,
        roleLines: c.roleLines || [],
        names: c.names || [],
        logoBoxes,
        tStart: c.startFrame / state.fps,
        tFadeInEnd: c.fadeInEndFrame / state.fps,
        tHoldEnd: c.holdEndFrame / state.fps,
        tEnd: c.endFrame / state.fps,
      };
    });

    // Precompute Roll logo rows with exact scaled boxes and collect referenced logo PNGs
    const logoAssets = {};
    const collectLogo = (id) => {
      if (!id || logoAssets[id] || !state.logos[id]) return;
      const entry = state.logos[id];
      const b64 = logoToPngBase64(entry);
      if (b64) {
        logoAssets[id] = {
          name: (entry.name || (id + '.png')).replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.[^.]+$/, '') + '.png',
          w: entry.w || 400,
          h: entry.h || 200,
          b64,
        };
      }
    };
    moeCardsExport.forEach(c => {
      if (c.logoBoxes) c.logoBoxes.forEach(b => collectLogo(b.id));
    });
    const rollLogoMeta = {};
    rollRows.forEach((r, rIdx) => {
      if (isLogoRowType(r[0])) {
        const spec = parseLogoSpec(r[1], r[0] === 'Logo sejajar' ? 110 : 140);
        collectLogo(spec.id);
        const entry = spec.id ? state.logos[spec.id] : null;
        rollLogoMeta[rIdx] = {
          id: spec.id,
          label: r[2] || 'Logo',
          height: spec.height,
          mono: spec.mono,
          aspect: entry && entry.h ? (entry.w / entry.h) : 2.2,
        };
      }
    });

    const tRollStart = state.rollStartFrame / state.fps;
    const totalDur = state.totalFrames / state.fps;

    const jsx = `// Generated by CreRoll Studio (Mode: ${state.mode.toUpperCase()})
// Specs: ${outW}x${outH}, ${state.fps} fps
(function () {
    app.beginUndoGroup("Build ${compName}");
    var MODE = "${state.mode}";
    var W = ${outW}, H = ${outH}, S = ${S}, FPS = ${state.fps};
    var PX_PER_FRAME = ${pxF};
    var HOLD_END = ${state.holdEnd}, FADE_END = ${state.fadeEnd}, BLACK_TAIL = ${state.blackTail};
    var MOE_ANIM = "${state.moe.anim}";
    var T_ROLL_START = ${tRollStart.toFixed(6)};
    var TOTAL_DUR = ${Math.max(1, totalDur).toFixed(6)};
    var GAP_CENTER = ${state.sizes.gapCenter * S};

    var FONT_SANS_REG = "${psSansReg}";
    var FONT_SANS_BOLD = "${psSansBold}";
    var FONT_SERIF_REG = "${psSerifReg}";
    var FONT_SERIF_BOLD = "${psSerifBold}";

    var COL_BG = ${hexToRgb01(state.colors.bg)};
    var COL_SECTION = ${hexToRgb01(state.colors.section)};
    var COL_MUTED = ${hexToRgb01(state.colors.muted)};
    var COL_NAME = ${hexToRgb01(state.colors.name)};

    var MOE_CARDS = ${JSON.stringify(moeCardsExport, null, 2)};
    var ROLL_DATA = ${JSON.stringify(rollRows, null, 2)};
    var LOGO_ASSETS = ${JSON.stringify(logoAssets)};
    var ROLL_LOGO_META = ${JSON.stringify(rollLogoMeta)};
    var IMPORTED_LOGOS = {};

    function decodeBase64ToBinary(b64) {
        var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var out = [], i = 0, len = b64.length;
        while (i < len) {
            var c1 = chars.indexOf(b64.charAt(i++)), c2 = chars.indexOf(b64.charAt(i++));
            var c3 = chars.indexOf(b64.charAt(i++)), c4 = chars.indexOf(b64.charAt(i++));
            var n = (c1 << 18) | (c2 << 12) | ((c3 & 63) << 6) | (c4 & 63);
            out.push(String.fromCharCode((n >> 16) & 255));
            if (c3 !== -1 && b64.charAt(i - 2) !== "=") out.push(String.fromCharCode((n >> 8) & 255));
            if (c4 !== -1 && b64.charAt(i - 1) !== "=") out.push(String.fromCharCode(n & 255));
        }
        return out.join("");
    }

    function getLogoFootage(logoId) {
        if (!logoId || !LOGO_ASSETS[logoId]) return null;
        if (IMPORTED_LOGOS[logoId] !== undefined) return IMPORTED_LOGOS[logoId];
        try {
            var asset = LOGO_ASSETS[logoId];
            var dir = new Folder(Folder.temp.fsName + "/CreRoll_Assets");
            if (!dir.exists) dir.create();
            var f = new File(dir.fsName + "/" + logoId + "_" + asset.name);
            f.encoding = "BINARY";
            if (f.open("w")) {
                f.write(decodeBase64ToBinary(asset.b64));
                f.close();
                var io = new ImportOptions(f);
                var footage = app.project.importFile(io);
                IMPORTED_LOGOS[logoId] = footage;
                return footage;
            }
        } catch (e) {}
        IMPORTED_LOGOS[logoId] = null;
        return null;
    }

    function addLogoLayer(comp, parentLayer, layerName, logoId, x, y, targetW, targetH, mono) {
        var footage = getLogoFootage(logoId);
        var layer;
        if (footage) {
            layer = comp.layers.add(footage);
            layer.name = layerName;
            var sx = (targetW / Math.max(1, footage.width)) * 100;
            var sy = (targetH / Math.max(1, footage.height)) * 100;
            layer.property("Transform").property("Scale").setValue([sx, sy]);
            if (mono) {
                try {
                    var fillFx = layer.property("Effects").addProperty("ADBE Fill");
                    fillFx.property("ADBE Fill-0002").setValue([1, 1, 1, 1]);
                } catch (e) {}
            }
        } else {
            layer = comp.layers.addSolid([0.8, 0.71, 0.54], "PLACEHOLDER_" + layerName, Math.max(10, Math.round(targetW)), Math.max(10, Math.round(targetH)), 1.0, TOTAL_DUR);
        }
        layer.property("Transform").property("Position").setValue([x, y]);
        if (parentLayer) layer.parent = parentLayer;
        return layer;
    }

    function addTextLayer(comp, parentLayer, layerName, textStr, x, y, opts) {
        var layer = comp.layers.addText(textStr);
        layer.name = layerName;
        var prop = layer.property("Source Text");
        var td = prop.value;
        td.resetCharStyle();
        td.text = textStr;
        try { td.font = opts.font; } catch (e) {}
        td.fontSize = opts.size;
        td.fillColor = opts.color;
        td.applyFill = true;
        td.applyStroke = false;
        td.tracking = opts.tracking || 0;
        td.justification = opts.align || ParagraphJustification.CENTER_JUSTIFY;
        if (opts.leading) { td.autoLeading = false; td.leading = opts.leading; }
        prop.setValue(td);
        layer.property("Transform").property("Position").setValue([x, y]);
        if (parentLayer) layer.parent = parentLayer;
        return layer;
    }

    function applyMoeFade(layer, c) {
        layer.inPoint = c.tStart;
        layer.outPoint = c.tEnd;
        var op = layer.property("Transform").property("Opacity");
        var ease = new KeyframeEase(0, 50);
        if (c.tFadeInEnd > c.tStart) {
            op.setValueAtTime(c.tStart, 0);
            op.setValueAtTime(c.tFadeInEnd, 100);
        } else {
            op.setValueAtTime(c.tStart, 100);
        }
        if (c.tEnd > c.tHoldEnd) {
            op.setValueAtTime(c.tHoldEnd, 100);
            op.setValueAtTime(c.tEnd, 0);
        }
        for (var k = 1; k <= op.numKeys; k++) {
            op.setTemporalEaseAtKey(k, [ease], [ease]);
        }
    }

    function groupData(raw) {
        var blocks = [], i = 0;
        while (i < raw.length) {
            var type = raw[i][0], role = raw[i][1], name = raw[i][2];
            if (/^kartu\\s*moe$/i.test(type)) type = "Kartu tengah";
            if (type === "Kartu tengah" || type === "Jabatan + nama") {
                var names = [name];
                while (i + 1 < raw.length && raw[i + 1][0] === raw[i][0] && raw[i + 1][1] === role) { i++; names.push(raw[i][2]); }
                blocks.push({ type: type, role: role, names: names });
            } else if (type === "Dua kolom") {
                var rows = [], lastRole = null;
                while (i < raw.length && raw[i][0] === "Dua kolom") {
                    var r = raw[i][1], n = raw[i][2];
                    rows.push({ role: (r === lastRole ? "" : r.toUpperCase()), name: n });
                    lastRole = r; i++;
                }
                i--;
                blocks.push({ type: "Dua kolom", rows: rows });
            } else if (type === "Daftar nama") {
                var listNames = [name];
                while (i + 1 < raw.length && raw[i + 1][0] === "Daftar nama") { i++; listNames.push(raw[i][2]); }
                blocks.push({ type: "Daftar nama", names: listNames });
            } else if (type === "Teks tengah") {
                var lines = [name];
                while (i + 1 < raw.length && raw[i + 1][0] === "Teks tengah") { i++; lines.push(raw[i][2]); }
                blocks.push({ type: "Teks tengah", lines: lines });
            } else if (type === "Logo") {
                blocks.push({ type: "Logo", logos: [ROLL_LOGO_META[i] || { id: "", label: name || "Logo", height: 140, mono: false, aspect: 2.2 }] });
            } else if (type === "Logo sejajar") {
                var logoList = [ROLL_LOGO_META[i] || { id: "", label: name || "Logo", height: 110, mono: false, aspect: 2.2 }];
                while (i + 1 < raw.length && raw[i + 1][0] === "Logo sejajar") {
                    i++;
                    logoList.push(ROLL_LOGO_META[i] || { id: "", label: raw[i][2] || "Logo", height: 110, mono: false, aspect: 2.2 });
                }
                blocks.push({ type: "Logo sejajar", logos: logoList });
            } else {
                blocks.push({ type: type, role: role, name: name });
            }
            i++;
        }
        return blocks;
    }

    if (!app.project) app.newProject();
    var comp = app.project.items.addComp("${compName}", W, H, 1.0, TOTAL_DUR, FPS);
    comp.bgColor = COL_BG;
    var bgLayer = comp.layers.addSolid(COL_BG, "BG_SOLID", W, H, 1.0, TOTAL_DUR);

    // ---- Build MOE Cards ----
    if (MOE_CARDS.length > 0) {
        for (var m = 0; m < MOE_CARDS.length; m++) {
            var c = MOE_CARDS[m];
            var tag = "MOE_" + (m + 1 < 10 ? "0" : "") + (m + 1) + "_" + c.label.slice(0, 24);
            var cardNull = null;
            if (MOE_ANIM === "zoom") {
                cardNull = comp.layers.addNull();
                cardNull.name = tag + "_ZOOM";
                cardNull.property("Transform").property("Position").setValue([W / 2, H / 2]);
                cardNull.inPoint = c.tStart;
                cardNull.outPoint = c.tEnd;
                var sc = cardNull.property("Transform").property("Scale");
                sc.setValueAtTime(c.tStart, [100, 100]);
                sc.setValueAtTime(c.tEnd, [103, 103]);
            }

            if (c.kind === "titleCard") {
                var tLead = ${Math.round(state.sizes.titleEnd * 1.18) * S};
                var ty = H / 2 - ((c.lines.length - 1) * tLead) / 2 + ${Math.round(state.sizes.titleEnd * 0.32) * S};
                var tl = addTextLayer(comp, cardNull, tag, c.lines.join("\\r"), W / 2, ty, {
                    font: FONT_SERIF_BOLD, size: ${state.sizes.titleEnd * S}, color: COL_NAME, tracking: 130, leading: tLead, align: ParagraphJustification.CENTER_JUSTIFY
                });
                applyMoeFade(tl, c);
            } else if (c.kind === "sectionCard") {
                var sSz = ${Math.round(state.sizes.section * 1.35) * S};
                var sLead = Math.round(sSz * 1.35);
                var sy = H / 2 - ((c.lines.length - 1) * sLead) / 2 + Math.round(sSz * 0.32);
                var sl = addTextLayer(comp, cardNull, tag, c.lines.join("\\r"), W / 2, sy, {
                    font: FONT_SANS_BOLD, size: sSz, color: COL_SECTION, tracking: 230, leading: sLead, align: ParagraphJustification.CENTER_JUSTIFY
                });
                applyMoeFade(sl, c);
            } else if (c.kind === "textCard") {
                var txSz = ${Math.round(state.sizes.nameText * 1.15) * S};
                var txLead = Math.round(txSz * 1.45);
                var txy = H / 2 - ((c.lines.length - 1) * txLead) / 2 + Math.round(txSz * 0.3);
                var txl = addTextLayer(comp, cardNull, tag, c.lines.join("\\r"), W / 2, txy, {
                    font: FONT_SERIF_REG, size: txSz, color: COL_NAME, tracking: 0, leading: txLead, align: ParagraphJustification.CENTER_JUSTIFY
                });
                applyMoeFade(txl, c);
            } else if (c.kind === "listCard") {
                var lSz = ${Math.round(state.sizes.nameCard * 0.82) * S};
                var lLead = Math.round(lSz * 1.35);
                var ly = H / 2 - ((c.names.length - 1) * lLead) / 2 + Math.round(lSz * 0.3);
                var ll = addTextLayer(comp, cardNull, tag, c.names.join("\\r"), W / 2, ly, {
                    font: FONT_SERIF_REG, size: lSz, color: COL_NAME, tracking: 0, leading: lLead, align: ParagraphJustification.CENTER_JUSTIFY
                });
                applyMoeFade(ll, c);
            } else if (c.kind === "logoCard" && c.logoBoxes) {
                for (var lb = 0; lb < c.logoBoxes.length; lb++) {
                    var bx = c.logoBoxes[lb];
                    var lyr = addLogoLayer(comp, cardNull, tag + "_Logo" + (lb + 1), bx.id, bx.x, H / 2, bx.w, bx.h, bx.mono);
                    applyMoeFade(lyr, c);
                }
            } else {
                var roleSz = ${state.sizes.roleCard * S};
                var nameSz = ${state.sizes.nameCard * S};
                var rLead = Math.round(roleSz * 1.45);
                var nLead = Math.round(nameSz * 1.24);
                var gapRN = c.roleLines.length ? Math.round(roleSz * 1.35 + nameSz * 0.45) : 0;
                var totalSpan = (c.roleLines.length ? (c.roleLines.length - 1) * rLead : 0) + gapRN + (c.names.length ? (c.names.length - 1) * nLead : 0);
                var cy = H / 2 - totalSpan / 2;

                if (c.roleLines.length) {
                    var rl = addTextLayer(comp, cardNull, tag + "_Role", c.roleLines.join("\\r"), W / 2, cy + Math.round(roleSz * 0.3), {
                        font: FONT_SANS_REG, size: roleSz, color: COL_MUTED, tracking: 190, leading: rLead, align: ParagraphJustification.CENTER_JUSTIFY
                    });
                    applyMoeFade(rl, c);
                    cy += (c.roleLines.length - 1) * rLead + gapRN;
                }
                var nl = addTextLayer(comp, cardNull, tag + "_Name", c.names.join("\\r"), W / 2, cy + Math.round(nameSz * 0.32), {
                    font: FONT_SERIF_REG, size: nameSz, color: COL_NAME, tracking: 0, leading: nLead, align: ParagraphJustification.CENTER_JUSTIFY
                });
                applyMoeFade(nl, c);
            }
        }
    }

    // ---- Build Credit Roll ----
    var ctrl = null;
    if (ROLL_DATA.length > 0 && MODE !== "moe") {
        ctrl = comp.layers.addNull();
        ctrl.name = "ROLL_CONTROLLER";
        ctrl.property("Transform").property("Position").setValue([0, 0]);
        ctrl.inPoint = T_ROLL_START;
        ctrl.outPoint = TOTAL_DUR;

        var rollLayers = [];
        var blocks = groupData(ROLL_DATA);
        var y = H + 120 * S, prevType = null, titleCenterY = 0, titleLayer = null, secCounter = 0, lastSectionName = "Kredit";

        for (var idx = 0; idx < blocks.length; idx++) {
            var b = blocks[idx];
            if (b.type === "Kartu tengah") {
                if (prevType === "Kartu tengah") y += 145 * S;
                else if (prevType === "Teks tengah") y += 220 * S;
                else if (prevType !== null) y += 210 * S;
                rollLayers.push(addTextLayer(comp, ctrl, "Card_Role_" + b.role, b.role.toUpperCase(), W / 2, y, {
                    font: FONT_SANS_REG, size: ${state.sizes.roleCard * S}, color: COL_MUTED, tracking: 180, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += 48 * S;
                rollLayers.push(addTextLayer(comp, ctrl, "Card_Name_" + b.role, b.names.join("\\r"), W / 2, y, {
                    font: FONT_SERIF_REG, size: ${state.sizes.nameCard * S}, color: COL_NAME, tracking: 0,
                    leading: ${Math.round(state.sizes.nameCard * 1.2) * S}, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += (b.names.length - 1) * ${Math.round(state.sizes.nameCard * 1.2) * S} + 30 * S;
            } else if (b.type === "Judul seksi") {
                secCounter++; lastSectionName = b.role;
                if (prevType === "Kartu tengah") y += 230 * S;
                else if (prevType === "Dua kolom") y += 135 * S;
                else if (prevType === "Jabatan + nama") y += 180 * S;
                else if (prevType === "Daftar nama") y += 170 * S;
                else if (prevType !== null) y += 140 * S;
                rollLayers.push(addTextLayer(comp, ctrl, "SEC_" + secCounter + "_" + b.role.toUpperCase(), b.role.toUpperCase(), W / 2, y, {
                    font: FONT_SANS_BOLD, size: ${state.sizes.section * S}, color: COL_SECTION, tracking: 230, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += 66 * S;
            } else if (b.type === "Sub-judul") {
                lastSectionName = b.role;
                y += (prevType === "Judul seksi" ? 14 : 84) * S;
                rollLayers.push(addTextLayer(comp, ctrl, "SUB_" + b.role.toUpperCase(), b.role.toUpperCase(), W / 2, y, {
                    font: FONT_SANS_BOLD, size: ${state.sizes.subhead * S}, color: COL_MUTED, tracking: 190, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += 50 * S;
            } else if (b.type === "Jabatan + nama") {
                if (prevType === "Judul seksi") y += 14 * S;
                else if (prevType === "Daftar nama") y += 86 * S;
                else if (prevType === "Jabatan + nama") y += 62 * S;
                else y += 54 * S;
                var roleText = b.role.replace(/\\n/g, "\\r");
                var roleLineCount = roleText.split("\\r").length;
                rollLayers.push(addTextLayer(comp, ctrl, "Gov_Role_" + idx, roleText, W / 2, y, {
                    font: FONT_SANS_REG, size: ${state.sizes.roleGov * S}, color: COL_MUTED, tracking: 50,
                    leading: 28 * S, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += roleLineCount * 28 * S + 12 * S;
                rollLayers.push(addTextLayer(comp, ctrl, "Gov_Name_" + idx, b.names.join("\\r"), W / 2, y, {
                    font: FONT_SERIF_REG, size: ${state.sizes.nameGov * S}, color: COL_NAME, tracking: 0,
                    leading: 46 * S, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += b.names.length * 46 * S;
            } else if (b.type === "Dua kolom") {
                if (prevType === "Judul seksi") y += 4 * S;
                var leftLines = [], rightLines = [];
                for (var rIdx = 0; rIdx < b.rows.length; rIdx++) { leftLines.push(b.rows[rIdx].role); rightLines.push(b.rows[rIdx].name); }
                var rowLead = ${Math.round(state.sizes.nameCol * 1.48) * S};
                rollLayers.push(addTextLayer(comp, ctrl, "ColL_" + lastSectionName, leftLines.join("\\r"), W / 2 - GAP_CENTER, y - 3 * S, {
                    font: FONT_SANS_REG, size: ${state.sizes.roleCol * S}, color: COL_MUTED, tracking: 125, leading: rowLead, align: ParagraphJustification.RIGHT_JUSTIFY
                }));
                rollLayers.push(addTextLayer(comp, ctrl, "ColR_" + lastSectionName, rightLines.join("\\r"), W / 2 + GAP_CENTER, y, {
                    font: FONT_SERIF_REG, size: ${state.sizes.nameCol * S}, color: COL_NAME, tracking: 0, leading: rowLead, align: ParagraphJustification.LEFT_JUSTIFY
                }));
                y += b.rows.length * rowLead;
            } else if (b.type === "Daftar nama") {
                if (prevType === "Judul seksi") y += 4 * S;
                var listLead = 46 * S;
                if (b.names.length >= 6) {
                    var colL = [], colR = [], loneLast = null;
                    for (var k = 0; k < b.names.length; k += 2) {
                        if (k + 1 < b.names.length) { colL.push(b.names[k]); colR.push(b.names[k + 1]); }
                        else loneLast = b.names[k];
                    }
                    rollLayers.push(addTextLayer(comp, ctrl, "ListL_" + lastSectionName, colL.join("\\r"), W / 2 - 225 * S, y, {
                        font: FONT_SERIF_REG, size: ${state.sizes.nameCol * S}, color: COL_NAME, leading: listLead, align: ParagraphJustification.CENTER_JUSTIFY
                    }));
                    rollLayers.push(addTextLayer(comp, ctrl, "ListR_" + lastSectionName, colR.join("\\r"), W / 2 + 225 * S, y, {
                        font: FONT_SERIF_REG, size: ${state.sizes.nameCol * S}, color: COL_NAME, leading: listLead, align: ParagraphJustification.CENTER_JUSTIFY
                    }));
                    y += colL.length * listLead;
                    if (loneLast !== null) {
                        rollLayers.push(addTextLayer(comp, ctrl, "ListEnd_" + lastSectionName, loneLast, W / 2, y, {
                            font: FONT_SERIF_REG, size: ${state.sizes.nameCol * S}, color: COL_NAME, leading: listLead, align: ParagraphJustification.CENTER_JUSTIFY
                        }));
                        y += listLead;
                    }
                } else {
                    rollLayers.push(addTextLayer(comp, ctrl, "List_" + lastSectionName, b.names.join("\\r"), W / 2, y, {
                        font: FONT_SERIF_REG, size: ${state.sizes.nameCol * S}, color: COL_NAME, leading: listLead, align: ParagraphJustification.CENTER_JUSTIFY
                    }));
                    y += b.names.length * listLead;
                }
            } else if (b.type === "Teks tengah") {
                var formatted = [];
                for (var tIdx = 0; tIdx < b.lines.length; tIdx++) formatted.push(b.lines[tIdx].replace(/\\n/g, "\\r"));
                var joined = formatted.join("\\r\\r");
                rollLayers.push(addTextLayer(comp, ctrl, "Text_" + lastSectionName, joined, W / 2, y, {
                    font: FONT_SERIF_REG, size: ${state.sizes.nameText * S}, color: COL_NAME, leading: 44 * S, align: ParagraphJustification.CENTER_JUSTIFY
                }));
                y += joined.split("\\r").length * 44 * S;
            } else if (b.type === "Logo" || b.type === "Logo sejajar") {
                if (prevType === "Judul seksi" || prevType === "Sub-judul") y += 26 * S;
                else if (prevType === "Logo" || prevType === "Logo sejajar") y += 70 * S;
                else if (prevType !== null) y += 110 * S;
                var gapL = 72 * S, rawW = 0, rawBoxes = [];
                for (var li = 0; li < b.logos.length; li++) {
                    var lg = b.logos[li];
                    var lh = (lg.height || 140) * S;
                    var lw = Math.round(lh * (lg.aspect || 2.2));
                    rawBoxes.push({ lg: lg, w: lw, h: lh });
                    rawW += lw;
                }
                rawW += gapL * Math.max(0, rawBoxes.length - 1);
                var maxRowW = 1520 * S;
                var fScale = rawW > maxRowW ? (maxRowW / rawW) : 1;
                var sGap = gapL * fScale;
                var finW = 0, maxLH = 60 * S;
                for (var li2 = 0; li2 < rawBoxes.length; li2++) {
                    rawBoxes[li2].w = Math.round(rawBoxes[li2].w * fScale);
                    rawBoxes[li2].h = Math.round(rawBoxes[li2].h * fScale);
                    finW += rawBoxes[li2].w;
                    if (rawBoxes[li2].h > maxLH) maxLH = rawBoxes[li2].h;
                }
                finW += sGap * Math.max(0, rawBoxes.length - 1);
                var lcx = W / 2 - finW / 2;
                var lcy = y + maxLH / 2;
                for (var li3 = 0; li3 < rawBoxes.length; li3++) {
                    var rb = rawBoxes[li3];
                    rollLayers.push(addLogoLayer(comp, ctrl, "Logo_" + (rb.lg.label || idx) + "_" + (li3 + 1), rb.lg.id, lcx + rb.w / 2, lcy, rb.w, rb.h, rb.lg.mono));
                    lcx += rb.w + sGap;
                }
                y += maxLH + 55 * S;
            } else if (b.type === "Judul film") {
                y += 780 * S;
                var rawDist = y - H / 2;
                titleCenterY = H / 2 + Math.ceil(rawDist / PX_PER_FRAME) * PX_PER_FRAME;
                titleLayer = addTextLayer(comp, ctrl, "TITLE_END_" + b.role.toUpperCase(), b.role.toUpperCase(), W / 2, titleCenterY + 35 * S, {
                    font: FONT_SERIF_BOLD, size: ${state.sizes.titleEnd * S}, color: COL_NAME, tracking: 130, align: ParagraphJustification.CENTER_JUSTIFY
                });
                rollLayers.push(titleLayer);
                y = titleCenterY + 120 * S;
            }
            prevType = b.type;
        }

        if (!titleCenterY) titleCenterY = H / 2 + Math.ceil((y + 200 * S) / PX_PER_FRAME) * PX_PER_FRAME;
        var scrollDist = titleCenterY - H / 2;
        var scrollFrames = Math.round(scrollDist / PX_PER_FRAME);
        var tScrollEnd = T_ROLL_START + scrollFrames / FPS;
        var tHoldEnd = tScrollEnd + HOLD_END;
        var tFadeEnd = tHoldEnd + FADE_END;

        for (var rlIdx = 0; rlIdx < rollLayers.length; rlIdx++) {
            rollLayers[rlIdx].inPoint = T_ROLL_START;
            rollLayers[rlIdx].outPoint = TOTAL_DUR;
        }

        var posProp = ctrl.property("Transform").property("Position");
        posProp.setValueAtTime(T_ROLL_START, [0, 0]);
        posProp.setValueAtTime(tScrollEnd, [0, -scrollDist]);
        posProp.setInterpolationTypeAtKey(1, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
        posProp.setInterpolationTypeAtKey(2, KeyframeInterpolationType.LINEAR, KeyframeInterpolationType.LINEAR);
        posProp.expression = "var f = Math.min(Math.max(0, Math.round((time - " + T_ROLL_START.toFixed(6) + ") * " + FPS + ")), " + scrollFrames + ");\\n[0, -f * " + PX_PER_FRAME + "];";

        if (titleLayer && FADE_END > 0) {
            var opProp = titleLayer.property("Transform").property("Opacity");
            opProp.setValueAtTime(tHoldEnd, 100);
            opProp.setValueAtTime(tFadeEnd, 0);
            var easeEnd = new KeyframeEase(0, 50);
            opProp.setTemporalEaseAtKey(1, [easeEnd], [easeEnd]);
            opProp.setTemporalEaseAtKey(2, [easeEnd], [easeEnd]);
        }

        ctrl.moveToBeginning();
    }

    bgLayer.moveToEnd();
    bgLayer.locked = true;
    comp.openInViewer();
    app.endUndoGroup();
    alert("${compName} selesai dibuat! (" + comp.numLayers + " layer, 100% editable)");
})();
`;
    downloadBlob(new Blob([jsx], { type: 'text/javascript;charset=utf-8' }), `${compName.toLowerCase()}.jsx`);
  }

  // ---- EXPORTER 2: PNG (MOE Cards &/or Roll Slices) ----
  async function exportPngSlices() {
    const S = state.exportScale;
    const progBox = $('exportProgress');
    const progText = $('exportProgressText');
    const progBar = $('exportProgressBar');
    progBox.classList.remove('hidden');

    const off = document.createElement('canvas');
    off.width = W * S;
    const octx = off.getContext('2d');

    const doMoe = state.moeCards.length > 0 && (state.mode === 'moe' || state.mode === 'both');
    const doRoll = state.hasRollContent && (state.mode === 'roll' || state.mode === 'both');

    const sliceLogicH = Math.floor(4000 / S);
    const startY = H;
    const endY = state.layout.totalHeight;
    const totalLogicH = Math.max(sliceLogicH, endY - startY);
    const numSlices = doRoll ? Math.ceil(totalLogicH / sliceLogicH) : 0;
    const totalFiles = (doMoe ? state.moeCards.length : 0) + numSlices;
    let doneCount = 0;

    if (doMoe) {
      off.height = H * S;
      for (let i = 0; i < state.moeCards.length; i++) {
        const card = state.moeCards[i];
        octx.setTransform(S, 0, 0, S, 0, 0);
        drawMoeCardOnContext(octx, card, 1, 1, state.transparentPng);

        doneCount++;
        progText.textContent = `Menyimpan MOE PNG kartu ${i + 1} / ${state.moeCards.length}...`;
        progBar.style.width = `${Math.round((doneCount / Math.max(1, totalFiles)) * 100)}%`;

        const blob = await new Promise(res => off.toBlob(res, 'image/png'));
        const num = String(i + 1).padStart(2, '0');
        downloadBlob(blob, `moe-card-${num}-${slugify(card.label)}-${W * S}px.png`);
        await new Promise(r => setTimeout(r, 220));
      }
    }

    if (doRoll) {
      for (let i = 0; i < numSlices; i++) {
        const y0 = startY + i * sliceLogicH;
        const curLogicH = Math.min(sliceLogicH, endY - y0);
        off.height = Math.round(curLogicH * S);
        octx.setTransform(S, 0, 0, S, 0, 0);
        drawItemsOnContext(octx, y0, 1, curLogicH, state.transparentPng);

        doneCount++;
        progText.textContent = `Menyimpan Roll PNG bagian ${i + 1} / ${numSlices}...`;
        progBar.style.width = `${Math.round((doneCount / Math.max(1, totalFiles)) * 100)}%`;

        const blob = await new Promise(res => off.toBlob(res, 'image/png'));
        const num = String(i + 1).padStart(2, '0');
        downloadBlob(blob, `credit-roll-part-${num}-${W * S}px.png`);
        await new Promise(r => setTimeout(r, 250));
      }
    }

    progText.textContent = `Selesai! ${doneCount} file PNG (${W * S}px lebar) telah diunduh.`;
    setTimeout(() => progBox.classList.add('hidden'), 3500);
  }

  // ---- EXPORTER 3: Video WebM (Real-time MediaRecorder dari Canvas) ----
  let activeRecorder = null;
  function exportWebM() {
    if (activeRecorder) {
      activeRecorder.stop();
      return;
    }
    const stream = cv.captureStream(state.fps);
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9' : 'video/webm';
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 16_000_000 });
    const chunks = [];
    const prefix = state.mode === 'moe' ? 'moe' : state.mode === 'both' ? 'moe-and-roll' : 'credit-roll';
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      activeRecorder = null;
      $('btnExportWebM').textContent = 'Export Video (.webm)';
      $('exportProgress').classList.add('hidden');
      if (chunks.length) downloadBlob(new Blob(chunks, { type: mime }), `${prefix}-1080p-${state.fps}fps.webm`);
    };

    activeRecorder = rec;
    $('btnExportWebM').textContent = '■ Stop Rekam WebM';
    $('exportProgress').classList.remove('hidden');
    $('exportProgressText').textContent = 'Merekam preview WebM real-time (biarkan tab tetap aktif hingga selesai)...';

    setPlaying(false);
    state.currentFrame = 0;
    const prevGuides = state.safeGuides;
    const prevCenter = state.centerLine;
    state.safeGuides = false;
    state.centerLine = false;

    rec.start();
    const startWall = performance.now();
    function recTick(now) {
      if (!activeRecorder) {
        state.safeGuides = prevGuides;
        state.centerLine = prevCenter;
        updateFrameUI();
        return;
      }
      const elapsed = (now - startWall) / 1000;
      const f = Math.floor(elapsed * state.fps);
      if (f >= state.totalFrames) {
        state.safeGuides = prevGuides;
        state.centerLine = prevCenter;
        rec.stop();
        return;
      }
      state.currentFrame = f;
      renderFrame(f, ctx, false);
      scrubber.value = f;
      timecodeEl.textContent = `${fmtTimecode(f)} / ${fmtTimecode(state.totalFrames)}`;
      $('exportProgressBar').style.width = `${Math.round((f / state.totalFrames) * 100)}%`;
      requestAnimationFrame(recTick);
    }
    requestAnimationFrame(recTick);
  }

  // ---- Wire UI Events ----
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => switchMode(btn.dataset.mode));
  });

  document.querySelectorAll('.view-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const nextView = btn.dataset.view;
      if (nextView === state.editorView) return;
      state.editorView = nextView;
      syncEditorViewUI();
      if (nextView === 'visual') renderVisualRows();
      else dataEditor.value = rowsToEditorText(state.rows);
      scheduleSave();
    });
  });

  function jumpToLogoId(logoId) {
    if (!logoId) return;
    // Check MOE cards first
    for (let i = 0; i < state.moeCards.length; i++) {
      const c = state.moeCards[i];
      if (c.kind === 'logoCard' && c.logos && c.logos.some(l => l.id === logoId)) {
        state.currentFrame = Math.round((c.fadeInEndFrame + c.holdEndFrame) / 2);
        updateFrameUI();
        return;
      }
    }
    // Check Roll layout items
    for (let i = 0; i < state.layout.items.length; i++) {
      const it = state.layout.items[i];
      if (it.kind === 'logoRow' && it.boxes && it.boxes.some(b => b.spec && b.spec.id === logoId)) {
        const localF = Math.max(0, Math.min(state.scrollFrames, Math.round((it.y - H / 2) / state.pxPerFrame)));
        state.currentFrame = state.rollStartFrame + localF;
        updateFrameUI();
        return;
      }
    }
  }

  function addRowQuick(forcedType) {
    const lastType = state.rows.length ? state.rows[state.rows.length - 1][0] : (state.mode === 'moe' ? 'Kartu MOE' : 'Dua kolom');
    const type = forcedType || lastType;
    let newRow;
    if (isLogoRowType(type)) {
      const defH = type === 'Logo sejajar' ? 110 : (state.mode === 'moe' ? 200 : 140);
      newRow = [type, formatLogoSpec({ id: '', height: defH, mono: false }), ''];
    } else {
      newRow = [type, '', ''];
    }

    // In Roll / MOE+Roll mode, insert before closing "Judul film" so new items scroll through screen
    let insertIdx = state.rows.length;
    if (
      state.mode !== 'moe' &&
      type !== 'Judul film' &&
      state.rows.length > 0 &&
      state.rows[state.rows.length - 1][0] === 'Judul film'
    ) {
      insertIdx = state.rows.length - 1;
    }

    state.rows.splice(insertIdx, 0, newRow);
    dataEditor.value = rowsToEditorText(state.rows);
    renderVisualRows(insertIdx);
    recompute();
    scheduleSave();
    return insertIdx;
  }
  $('btnAddRow').addEventListener('click', () => addRowQuick());
  $('btnAddSection').addEventListener('click', () => addRowQuick('Judul seksi'));
  $('btnAddMoeCard').addEventListener('click', () => addRowQuick('Kartu MOE'));
  $('btnAddLogo').addEventListener('click', () => {
    const idx = addRowQuick('Logo');
    state.pendingLogoRowIdx = idx;
    logoFileInput.click();
  });

  logoFileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    const idx = state.pendingLogoRowIdx;
    e.target.value = '';
    if (!file || idx < 0 || idx >= state.rows.length) return;
    const reader = new FileReader();
    reader.onload = () => {
      const id = 'logo_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const defH = state.rows[idx][0] === 'Logo sejajar' ? 110 : (state.mode === 'moe' ? 200 : 140);
      const spec = parseLogoSpec(state.rows[idx][1], defH);
      spec.id = id;
      state.rows[idx][1] = formatLogoSpec(spec);
      state.rows[idx][2] = file.name;
      dataEditor.value = rowsToEditorText(state.rows);
      registerLogo(id, file.name, reader.result, () => {
        renderVisualRows(idx);
        recompute();
        jumpToLogoId(id);
        scheduleSave();
      });
    };
    reader.readAsDataURL(file);
  });

  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      $('tab-' + btn.dataset.tab).classList.add('active');
    });
  });

  dataEditor.addEventListener('input', () => {
    state.rows = parseEditorText(dataEditor.value);
    recompute();
    scheduleSave();
  });

  $('fileInput').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    state.rows = parseEditorText(text);
    dataEditor.value = rowsToEditorText(state.rows);
    renderVisualRows();
    state.currentFrame = 0;
    recompute();
    scheduleSave();
    e.target.value = '';
  });

  $('btnExportCSV').addEventListener('click', () => {
    const csv = ['Format Tampil,Jabatan / Peran,Nama']
      .concat(state.rows.map(([t, r, n]) =>
        [t, r.replace(/\n/g, '\\n'), n.replace(/\n/g, '\\n')]
          .map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')
      )).join('\r\n');
    const filename = state.mode === 'moe' ? 'moe-data.csv' : state.mode === 'both' ? 'moe-roll-data.csv' : 'credit-roll-data.csv';
    downloadBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), filename);
  });

  $('btnResetDefault').addEventListener('click', () => {
    state.rows = getDefaultRowsForMode(state.mode);
    dataEditor.value = rowsToEditorText(state.rows);
    state.modeTextCache[state.mode] = dataEditor.value;
    renderVisualRows();
    state.currentFrame = 0;
    recompute();
    scheduleSave();
  });

  function bindColor(pickerId, hexId, key) {
    const p = $(pickerId), h = $(hexId);
    p.addEventListener('input', () => { h.value = p.value.toUpperCase(); state.colors[key] = p.value; renderFrame(state.currentFrame); scheduleSave(); });
    h.addEventListener('input', () => {
      if (/^#[0-9A-Fa-f]{6}$/.test(h.value)) {
        p.value = h.value; state.colors[key] = h.value; renderFrame(state.currentFrame); scheduleSave();
      }
    });
  }
  bindColor('colBg', 'colBgHex', 'bg');
  bindColor('colSection', 'colSectionHex', 'section');
  bindColor('colMuted', 'colMutedHex', 'muted');
  bindColor('colName', 'colNameHex', 'name');

  $('fontSans').addEventListener('change', e => { state.fonts.sans = e.target.value; renderFrame(state.currentFrame); scheduleSave(); });
  $('fontSerif').addEventListener('change', e => { state.fonts.serif = e.target.value; renderFrame(state.currentFrame); scheduleSave(); });

  function bindSlider(id, labelId, suffix, onVal) {
    const el = $(id), lbl = $(labelId);
    el.addEventListener('input', () => {
      const v = parseFloat(el.value);
      if (lbl) lbl.textContent = `${v}${suffix}`;
      onVal(v);
      recompute();
      scheduleSave();
    });
  }
  bindSlider('sizeSection', 'valSizeSection', ' px', v => { state.sizes.section = v; state.sizes.subhead = Math.round(v * 0.8); });
  bindSlider('sizeRole', 'valSizeRole', ' px', v => { state.sizes.roleCol = v; state.sizes.roleGov = v; state.sizes.roleCard = v + 2; });
  bindSlider('sizeName', 'valSizeName', ' px', v => { state.sizes.nameCol = v; state.sizes.nameText = v - 1; state.sizes.nameGov = v + 3; });
  bindSlider('sizeCard', 'valSizeCard', ' px', v => { state.sizes.nameCard = v; });
  bindSlider('sizeTitle', 'valSizeTitle', ' px', v => { state.sizes.titleEnd = v; });
  bindSlider('gapCenter', 'valGapCenter', ' px', v => { state.sizes.gapCenter = v; });
  bindSlider('pxPerFrame', null, '', v => { state.pxPerFrame = Math.round(v); });
  bindSlider('holdEnd', 'valHoldEnd', ' detik', v => { state.holdEnd = v; });
  bindSlider('fadeEnd', 'valFadeEnd', ' detik', v => { state.fadeEnd = v; });

  // MOE sliders
  bindSlider('moeFadeIn', 'valMoeFadeIn', ' detik', v => { state.moe.fadeIn = v; });
  bindSlider('moeHold', 'valMoeHold', ' detik', v => { state.moe.hold = v; });
  bindSlider('moeFadeOut', 'valMoeFadeOut', ' detik', v => { state.moe.fadeOut = v; });
  bindSlider('moeGap', 'valMoeGap', ' detik', v => { state.moe.gap = v; });
  bindSlider('moeToRollGap', 'valMoeToRollGap', ' detik', v => { state.moe.toRollGap = v; });
  $('moeAnim').addEventListener('change', e => { state.moe.anim = e.target.value; renderFrame(state.currentFrame); scheduleSave(); });

  $('exportRes').addEventListener('change', e => { state.exportScale = parseInt(e.target.value, 10); recompute(); scheduleSave(); });
  $('videoFps').addEventListener('change', e => { state.fps = parseInt(e.target.value, 10); recompute(); scheduleSave(); });
  $('chkTransparentPng').addEventListener('change', e => { state.transparentPng = e.target.checked; scheduleSave(); });
  $('chkSafeGuides').addEventListener('change', e => { state.safeGuides = e.target.checked; renderFrame(state.currentFrame); });
  $('chkCenterLine').addEventListener('change', e => { state.centerLine = e.target.checked; renderFrame(state.currentFrame); });

  btnPlay.addEventListener('click', () => setPlaying(!state.playing));
  $('btnStepBack').addEventListener('click', () => { setPlaying(false); state.currentFrame = Math.max(0, state.currentFrame - 1); updateFrameUI(); });
  $('btnStepFwd').addEventListener('click', () => { setPlaying(false); state.currentFrame = Math.min(state.totalFrames, state.currentFrame + 1); updateFrameUI(); });
  $('btnResetTime').addEventListener('click', () => { setPlaying(false); state.currentFrame = 0; updateFrameUI(); });
  scrubber.addEventListener('input', () => { setPlaying(false); state.currentFrame = parseInt(scrubber.value, 10); updateFrameUI(); });
  sectionJump.addEventListener('change', () => {
    setPlaying(false);
    state.currentFrame = parseInt(sectionJump.value, 10) || 0;
    updateFrameUI();
  });

  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.code === 'Space') { e.preventDefault(); setPlaying(!state.playing); }
    else if (e.code === 'ArrowLeft') { e.preventDefault(); setPlaying(false); state.currentFrame = Math.max(0, state.currentFrame - 1); updateFrameUI(); }
    else if (e.code === 'ArrowRight') { e.preventDefault(); setPlaying(false); state.currentFrame = Math.min(state.totalFrames, state.currentFrame + 1); updateFrameUI(); }
  });

  $('btnExportJSX').addEventListener('click', exportAfterEffectsJSX);
  $('btnExportPNG').addEventListener('click', exportPngSlices);
  $('btnExportWebM').addEventListener('click', exportWebM);

  // ---- Init ----
  async function init() {
    await Promise.all([
      document.fonts.load('400 20px "Montserrat"'),
      document.fonts.load('700 26px "Montserrat"'),
      document.fonts.load('400 35px "Crimson Text"'),
      document.fonts.load('700 110px "Crimson Text"'),
    ]).catch(() => {});

    const restored = loadSavedState();
    syncControlsFromState();
    syncEditorViewUI();

    if (restored && state.modeTextCache[state.mode] !== null) {
      dataEditor.value = state.modeTextCache[state.mode];
      state.rows = parseEditorText(dataEditor.value);
    } else {
      state.rows = getDefaultRowsForMode(state.mode);
      dataEditor.value = rowsToEditorText(state.rows);
    }

    renderVisualRows();
    recompute();
    if (state.mode === 'moe' || (state.mode === 'both' && state.moeCards.length)) {
      const c0 = state.moeCards[0];
      state.currentFrame = c0 ? Math.round((c0.fadeInEndFrame + c0.holdEndFrame) / 2) : 0;
    } else {
      state.currentFrame = Math.min(state.scrollFrames, state.fps * 5);
    }
    updateFrameUI();
  }

  init();
})();

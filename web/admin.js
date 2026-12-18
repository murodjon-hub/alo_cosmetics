/* Admin page for the shop (Uzbek). No build step, no external libraries. */
(() => {
  'use strict';

  const tg = window.Telegram && window.Telegram.WebApp;
  const API = new URL('../api/admin/', location.href).toString();
  const LOW_STOCK = 3;

  const STATUS = {
    PENDING: 'Kutilmoqda',
    CONFIRMED: 'Tasdiqlangan',
    CONTACTED: "Bog'lanildi",
    SHIPPING: 'Yetkazilmoqda',
    DELIVERED: 'Yetkazib berildi',
    CANCELLED: 'Bekor qilingan',
  };
  const STATUS_ACTION = {
    CONFIRMED: 'Tasdiqlash',
    CONTACTED: "Bog'lanildi",
    SHIPPING: 'Yetkazishga berish',
    DELIVERED: 'Yetkazildi',
    CANCELLED: 'Bekor qilish',
  };

  const state = {
    tab: 'orders',
    currency: { code: 'UZS', decimals: 0 },
    stats: null,
    categories: [],
    orders: { status: '', items: [], page: 0, pageCount: 1, total: 0 },
    products: { categoryId: '', items: [], page: 0, pageCount: 1, total: 0 },
    customers: { items: [], page: 0, pageCount: 1, total: 0 },
    product: null, // product open in the editor
    order: null, // order open in the sheet
  };

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const factor = () => 10 ** state.currency.decimals;
  const toMinor = (major) => Math.round(Number(major) * factor());
  const toMajor = (minor) => minor / factor();

  function money(amount) {
    const cur = state.currency;
    const num = toMajor(amount).toLocaleString('ru-RU', { minimumFractionDigits: cur.decimals, maximumFractionDigits: cur.decimals });
    const symbol = { KRW: '₩', USD: '$', EUR: '€', RUB: '₽' }[cur.code];
    return cur.code === 'UZS' ? `${num} so'm` : symbol ? `${symbol}${num}` : `${num} ${cur.code}`;
  }

  const date = (iso) =>
    new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  let toastTimer;
  function toast(text, isError = false) {
    const el = $('#toast');
    el.textContent = text;
    el.className = 'toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3000);
  }

  function errorText(err) {
    const p = (err && err.params) || {};
    switch (err && err.code) {
      case 'UNAUTHORIZED': return 'Admin panelni bot ichidagi tugma orqali oching.';
      case 'FORBIDDEN': return "Sizda admin huquqi yo'q.";
      case 'NOT_FOUND': return "Ma'lumot topilmadi.";
      case 'DUPLICATE': return 'Bunday nom yoki hajm allaqachon mavjud.';
      case 'IN_USE': return "Bu yozuv ishlatilmoqda, o'chirib bo'lmaydi.";
      case 'INVALID_STATUS_TRANSITION': return "Buyurtma holatini bunday o'zgartirib bo'lmaydi.";
      case 'CONCURRENT_MODIFICATION': return "Buyurtma boshqa admin tomonidan o'zgartirildi. Sahifani yangilang.";
      case 'PHOTO_UPLOAD_FAILED': return "Rasmni Telegramga yuklab bo'lmadi. Avval botga /start yuboring.";
      case 'VALIDATION':
        if (p.field === 'reason') return 'Bekor qilish sababini yozing (kamida 3 ta belgi).';
        if (p.field === 'categories') return "Kategoriyalardan biri topilmadi. Sahifani yangilang.";
        if (p.field === 'photo') return "Rasm noto'g'ri (JPEG/PNG/WebP, 5 MB gacha).";
        return "Ma'lumotlar noto'g'ri kiritilgan.";
      case 'NETWORK': return 'Internet aloqasini tekshiring.';
      default: return "Xatolik yuz berdi. Qayta urinib ko'ring.";
    }
  }

  const fail = (err) => toast(errorText(err), true);

  function authHeaders() {
    return tg && tg.initData ? { Authorization: 'tma ' + tg.initData } : {};
  }

  async function api(path, options = {}) {
    const headers = { Accept: 'application/json', ...authHeaders() };
    let body;
    if (options.raw) {
      headers['Content-Type'] = options.raw.type;
      body = options.raw;
    } else if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(options.body);
    }
    let res;
    try {
      res = await fetch(API + path, { method: options.method || 'GET', headers, body });
    } catch (_) {
      throw { code: 'NETWORK' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: data.error || 'HTTP_ERROR', params: data.params || {}, status: res.status };
    return data;
  }

  /** Runs an async action with the button disabled; errors become a toast. */
  async function busy(button, fn) {
    if (button) button.disabled = true;
    try {
      return await fn();
    } catch (err) {
      fail(err);
      return undefined;
    } finally {
      if (button && button.isConnected) button.disabled = false;
    }
  }

  /** Destructive buttons need a second click within 4 seconds. */
  function armed(button) {
    if (button.classList.contains('armed')) return true;
    const label = button.textContent;
    button.classList.add('armed');
    button.textContent = button.dataset.confirm || 'Tasdiqlaysizmi?';
    setTimeout(() => {
      if (!button.isConnected) return;
      button.classList.remove('armed');
      button.textContent = label;
    }, 4000);
    return false;
  }

  // ---------- photos (fetched with the auth header, shown as blob URLs) ----------
  const photoCache = new Map();

  function thumb(p) {
    return `<div class="thumb">🌸${p.hasPhoto ? `<img data-photo="${esc(p.id)}" data-v="${esc(p.updatedAt)}" alt="" hidden>` : ''}</div>`;
  }

  function hydratePhotos(root = document) {
    $$('img[data-photo]', root).forEach(async (img) => {
      const key = img.dataset.photo + ':' + img.dataset.v;
      try {
        if (!photoCache.has(key)) {
          photoCache.set(
            key,
            fetch(`${API}products/${img.dataset.photo}/photo`, { headers: authHeaders() }).then((r) => {
              if (!r.ok) throw new Error('photo');
              return r.blob().then((b) => URL.createObjectURL(b));
            }),
          );
        }
        img.src = await photoCache.get(key);
        img.hidden = false;
      } catch (_) {
        photoCache.delete(key);
      }
    });
  }

  /** Downscales a picked image to a JPEG of at most 1280 px so uploads stay small. */
  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject({ code: 'VALIDATION', params: { field: 'photo' } })), 'image/jpeg', 0.86);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject({ code: 'VALIDATION', params: { field: 'photo' } });
      };
      img.src = url;
    });
  }

  // ---------- sheet ----------
  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').hidden = false;
    $('.sheet-panel').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    if (tg && tg.BackButton) tg.BackButton.show();
  }

  function closeSheet() {
    $('#sheet').hidden = true;
    $('#sheetBody').innerHTML = '';
    document.body.style.overflow = '';
    state.product = null;
    state.order = null;
    if (tg && tg.BackButton) tg.BackButton.hide();
  }

  // ---------- tabs ----------
  function switchTab(tab) {
    state.tab = tab;
    $$('.a-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    window.scrollTo(0, 0);
    render();
  }

  function render() {
    ({ orders: renderOrders, products: renderProducts, categories: renderCategories, customers: renderCustomers, stats: renderStats })[
      state.tab
    ]();
  }

  const loading = () => ($('#view').innerHTML = '<div class="skeleton" style="height:64px;margin-bottom:8px"></div>'.repeat(4));
  const empty = (icon, text) => `<div class="empty"><div class="big">${icon}</div>${esc(text)}</div>`;
  const moreButton = (list) =>
    list.page + 1 < list.pageCount ? '<button class="btn ghost more" data-act="more" type="button">Yana ko\'rsatish</button>' : '';

  function setPending(count) {
    const el = $('#pendingCount');
    el.hidden = !count;
    el.textContent = count > 99 ? '99+' : String(count);
  }

  async function refreshOverview() {
    const data = await api('overview');
    state.currency = data.currency;
    state.stats = data.stats;
    $('#shopName').textContent = data.shopName || '';
    setPending(data.stats.byStatus.PENDING);
    return data;
  }

  // ---------- orders ----------
  async function loadOrders(reset) {
    const o = state.orders;
    const page = reset ? 0 : o.page + 1;
    const qs = new URLSearchParams({ page: String(page) });
    if (o.status) qs.set('status', o.status);
    const data = await api('orders?' + qs);
    o.items = reset ? data.items : o.items.concat(data.items);
    o.page = data.page;
    o.pageCount = data.pageCount;
    o.total = data.total;
  }

  function orderRow(o) {
    return `
      <button class="a-row" data-act="order" data-id="${esc(o.id)}" type="button">
        <div class="body">
          <div class="title">${esc(o.number)} · ${esc(o.customerName)}</div>
          <div class="meta">${esc(date(o.createdAt))} · ${esc(o.phone)}</div>
        </div>
        <div class="end">
          <div class="sum">${esc(money(o.totalAmount))}</div>
          <span class="status ${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span>
        </div>
      </button>`;
  }

  function paintOrders() {
    const o = state.orders;
    const chips = [['', 'Hammasi'], ...Object.entries(STATUS)]
      .map(([code, label]) => `<button class="chip${o.status === code ? ' active' : ''}" data-act="order-filter" data-status="${code}" type="button">${esc(label)}</button>`)
      .join('');
    $('#view').innerHTML = `
      <div class="a-bar"><div class="chips">${chips}</div></div>
      <p class="a-total">Jami: ${o.total} ta</p>
      ${o.items.length ? o.items.map(orderRow).join('') : empty('📦', 'Buyurtmalar topilmadi.')}
      ${moreButton(o)}`;
  }

  async function renderOrders() {
    loading();
    try {
      await loadOrders(true);
      if (state.tab === 'orders') paintOrders();
    } catch (err) {
      $('#view').innerHTML = empty('⚠️', errorText(err));
    }
  }

  function orderSheet(o) {
    const tgLink = o.customer.username
      ? `<a href="https://t.me/${esc(o.customer.username)}" target="_blank" rel="noopener">@${esc(o.customer.username)}</a>`
      : esc(o.customer.firstName || '—');
    const actions = o.nextStatuses
      .map((s) => `<button class="btn small${s === 'CANCELLED' ? ' danger' : ''}" data-act="${s === 'CANCELLED' ? 'cancel-open' : 'status'}" data-status="${s}" type="button">${esc(STATUS_ACTION[s] || s)}</button>`)
      .join('');
    return `
      <h2>${esc(o.number)}</h2>
      <span class="status ${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span>
      ${actions ? `<h3>Holatni o'zgartirish</h3><div class="btn-row">${actions}</div>` : ''}
      <div id="cancelBox" class="form" hidden style="margin-top:10px">
        <div class="field"><label for="cancelReason">Bekor qilish sababi (mijozga yuboriladi)</label>
          <textarea id="cancelReason" rows="2" maxlength="500"></textarea></div>
        <button class="btn danger" data-act="cancel-confirm" type="button">Buyurtmani bekor qilish</button>
      </div>
      <h3>Mijoz</h3>
      <div class="a-card"><dl class="kv">
        <dt>Ism</dt><dd>${esc(o.customerName)}</dd>
        <dt>Telefon</dt><dd><a href="tel:${esc(o.phone)}">${esc(o.phone)}</a></dd>
        <dt>Telegram</dt><dd>${tgLink}</dd>
        <dt>Manzil</dt><dd>${esc(o.address)}</dd>
        ${o.note ? `<dt>Izoh</dt><dd>${esc(o.note)}</dd>` : ''}
        ${o.cancelReason ? `<dt>Bekor sababi</dt><dd>${esc(o.cancelReason)}</dd>` : ''}
        <dt>Sana</dt><dd>${esc(date(o.createdAt))}</dd>
      </dl></div>
      <h3>Mahsulotlar</h3>
      <div class="a-card"><table class="a-items">
        ${o.items.map((i) => `<tr><td>${esc(i.name)}<br><small>${esc(i.brand)} · ${i.sizeMl} ml · ${esc(money(i.unitPrice))} × ${i.quantity}</small></td><td class="n">${esc(money(i.lineTotal))}</td></tr>`).join('')}
        <tr><td><b>Jami</b></td><td class="n"><b>${esc(money(o.totalAmount))}</b></td></tr>
      </table></div>
      <h3>Holatlar tarixi</h3>
      <ul class="timeline">
        ${o.history.map((h) => `<li>${esc(STATUS[h.status] || h.status)}${h.reason ? ' — ' + esc(h.reason) : ''}<small>${esc(date(h.at))}</small></li>`).join('')}
      </ul>`;
  }

  async function openOrder(id) {
    try {
      state.order = await api('orders/' + id);
      openSheet(orderSheet(state.order));
    } catch (err) {
      fail(err);
    }
  }

  async function changeStatus(button, status, reason) {
    const id = state.order && state.order.id;
    if (!id) return;
    const updated = await busy(button, () => api(`orders/${id}/status`, { method: 'POST', body: { status, reason } }));
    if (!updated) return;
    state.order = updated;
    $('#sheetBody').innerHTML = orderSheet(updated);
    toast(`${updated.number}: ${STATUS[updated.status]}`);
    const row = state.orders.items.find((x) => x.id === updated.id);
    if (row) row.status = updated.status;
    if (state.tab === 'orders') paintOrders();
    refreshOverview().catch(() => undefined);
  }

  // ---------- products ----------
  async function loadCategories() {
    state.categories = await api('categories');
  }

  async function loadProducts(reset) {
    const p = state.products;
    const page = reset ? 0 : p.page + 1;
    const qs = new URLSearchParams({ page: String(page) });
    if (p.categoryId) qs.set('categoryId', p.categoryId);
    const data = await api('products?' + qs);
    p.items = reset ? data.items : p.items.concat(data.items);
    p.page = data.page;
    p.pageCount = data.pageCount;
    p.total = data.total;
  }

  function productRow(p) {
    const active = p.variants.filter((v) => v.isActive);
    const prices = active.map((v) => v.price);
    const stock = active.reduce((s, v) => s + v.stock, 0);
    const price = !prices.length
      ? '—'
      : Math.min(...prices) === Math.max(...prices)
        ? money(prices[0])
        : `${money(Math.min(...prices))} – ${money(Math.max(...prices))}`;
    const tag = !p.isActive
      ? '<span class="tag off">Faol emas</span>'
      : stock === 0
        ? '<span class="tag off">Tugagan</span>'
        : stock <= LOW_STOCK
          ? `<span class="tag low">Kam qoldi: ${stock}</span>`
          : `<span class="tag">Zaxira: ${stock}</span>`;
    return `
      <button class="a-row${p.isActive ? '' : ' off'}" data-act="product" data-id="${esc(p.id)}" type="button">
        ${thumb(p)}
        <div class="body">
          <div class="title">${esc(p.name)}</div>
          <div class="meta">${esc(p.brand)} · ${esc(categoryNames(p))}</div>
        </div>
        <div class="end"><div class="sum">${esc(price)}</div>${tag}</div>
      </button>`;
  }

  const categoryOptions = (selected, withAll) =>
    (withAll ? `<option value="">Barcha kategoriyalar</option>` : '') +
    state.categories
      .map((c) => `<option value="${esc(c.id)}"${c.id === selected ? ' selected' : ''}>${esc(c.name)}${c.isActive ? '' : ' (faol emas)'}</option>`)
      .join('');

  /** "Shampun, Erkaklar": main category first, then the extra ones. */
  function categoryNames(p) {
    const extra = (p.extraCategoryIds || [])
      .map((id) => state.categories.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => c.name);
    return [p.category.name, ...extra].join(', ');
  }

  /** Checkboxes for the extra categories; the main category's box is disabled. */
  function extraCategoryPicks(mainId, extraIds) {
    const extra = new Set(extraIds);
    return state.categories
      .map((c) => {
        const isMain = c.id === mainId;
        return `<label class="cat-pick${isMain ? ' main' : ''}">
          <input type="checkbox" data-extra-cat="${esc(c.id)}"${extra.has(c.id) || isMain ? ' checked' : ''}${isMain ? ' disabled' : ''}>
          <span>${esc(c.name)}${c.isActive ? '' : ' (faol emas)'}</span></label>`;
      })
      .join('');
  }

  function paintProducts() {
    const p = state.products;
    $('#view').innerHTML = `
      <div class="a-bar">
        <select id="productCategory" aria-label="Kategoriya">${categoryOptions(p.categoryId, true)}</select>
        <button class="btn" data-act="product-new" type="button">+ Yangi mahsulot</button>
      </div>
      <p class="a-total">Jami: ${p.total} ta</p>
      ${p.items.length ? p.items.map(productRow).join('') : empty('🛍', "Mahsulotlar yo'q.")}
      ${moreButton(p)}`;
    hydratePhotos($('#view'));
  }

  async function renderProducts() {
    loading();
    try {
      await Promise.all([loadCategories(), loadProducts(true)]);
      if (state.tab === 'products') paintProducts();
    } catch (err) {
      $('#view').innerHTML = empty('⚠️', errorText(err));
    }
  }

  const priceStep = () => (state.currency.decimals ? (1 / factor()).toFixed(state.currency.decimals) : '1');

  function variantInputs(prefix = '') {
    return `
      <input class="a-input" data-f="${prefix}size" type="number" inputmode="numeric" min="1" max="5000" step="1" placeholder="ml" aria-label="Hajm (ml)">
      <input class="a-input" data-f="${prefix}price" type="number" inputmode="decimal" min="0" step="${priceStep()}" placeholder="Narx" aria-label="Narx">
      <input class="a-input" data-f="${prefix}stock" type="number" inputmode="numeric" min="0" max="1000000" step="1" placeholder="Soni" aria-label="Zaxira">`;
  }

  function readVariant(row, prefix = '') {
    const sizeMl = Number($(`[data-f="${prefix}size"]`, row).value);
    const priceRaw = $(`[data-f="${prefix}price"]`, row).value;
    const stockRaw = $(`[data-f="${prefix}stock"]`, row).value;
    const price = toMinor(priceRaw);
    const stock = Number(stockRaw);
    if (!Number.isInteger(sizeMl) || sizeMl < 1 || priceRaw === '' || !(price >= 1) || stockRaw === '' || !Number.isInteger(stock) || stock < 0) {
      return null;
    }
    return { sizeMl, price, stock };
  }

  function productFields(p) {
    return `
      <div class="field"><label for="pName">Nomi</label><input id="pName" maxlength="128" value="${esc(p ? p.name : '')}"></div>
      <div class="field"><label for="pBrand">Brend</label><input id="pBrand" maxlength="64" value="${esc(p ? p.brand : '')}"></div>
      <div class="field"><label for="pCategory">Asosiy kategoriya</label><select id="pCategory">${categoryOptions(p ? p.category.id : '', false)}</select></div>
      <div class="field"><span class="label">Qo'shimcha kategoriyalar <small>(masalan: Shampun + Erkaklar)</small></span>
        <div class="cat-picks" id="pExtraCats">${extraCategoryPicks(p ? p.category.id : (state.categories[0] || {}).id, p ? p.extraCategoryIds : [])}</div></div>
      <div class="field"><label for="pDesc">Tavsif</label><textarea id="pDesc" rows="4" maxlength="2000">${esc(p ? p.description : '')}</textarea></div>`;
  }

  function readProductFields() {
    const body = {
      name: $('#pName').value.trim(),
      brand: $('#pBrand').value.trim(),
      categoryId: $('#pCategory').value,
      extraCategoryIds: $('[data-extra-cat]:checked:not(:disabled)').map((el) => el.dataset.extraCat),
      description: $('#pDesc').value.trim(),
    };
    if (body.name.length < 2 || body.brand.length < 1 || !body.categoryId) {
      toast('Nom, brend va kategoriyani kiriting.', true);
      return null;
    }
    return body;
  }

  function newProductSheet() {
    if (!state.categories.length) return `<h2>Yangi mahsulot</h2><p>Avval «Kategoriyalar» bo'limida kategoriya yarating.</p>`;
    return `
      <h2>Yangi mahsulot</h2>
      <div class="form">
        ${productFields(null)}
        <div class="field"><label for="pPhoto">Rasm (ixtiyoriy)</label><input id="pPhoto" type="file" accept="image/*"></div>
        <div>
          <h3>Hajmlar</h3>
          <div class="v-head"><span>Hajm</span><span>Narx (${esc(state.currency.code)})</span><span>Zaxira</span><span></span></div>
          <div id="newVariants"></div>
          <button class="btn ghost small" data-act="new-variant-row" type="button">+ Hajm qo'shish</button>
        </div>
        <button class="btn block" data-act="product-create" type="button">Saqlash</button>
      </div>`;
  }

  function addNewVariantRow() {
    const row = document.createElement('div');
    row.className = 'v-row';
    row.style.gridTemplateColumns = '1fr 1fr 1fr auto';
    row.innerHTML = `${variantInputs()}<button class="icon-btn danger" data-act="new-variant-remove" type="button" aria-label="Olib tashlash">✕</button>`;
    $('#newVariants').appendChild(row);
  }

  function variantRow(v) {
    return `
      <div class="v-row${v.isActive ? '' : ' off'}" data-vid="${esc(v.id)}">
        <span class="size">${v.sizeMl} ml</span>
        <input class="a-input" data-f="price" type="number" inputmode="decimal" min="0" step="${priceStep()}" value="${toMajor(v.price)}" aria-label="Narx">
        <input class="a-input" data-f="stock" type="number" inputmode="numeric" min="0" max="1000000" step="1" value="${v.stock}" aria-label="Zaxira">
        <div class="v-actions">
          <button class="icon-btn" data-act="variant-save" type="button" title="Saqlash" aria-label="Saqlash">💾</button>
          <button class="icon-btn" data-act="variant-toggle" type="button" title="${v.isActive ? "Sotuvdan olish" : 'Sotuvga qaytarish'}" aria-label="${v.isActive ? "Sotuvdan olish" : 'Sotuvga qaytarish'}">${v.isActive ? '🟢' : '🔴'}</button>
          <button class="icon-btn danger" data-act="variant-delete" data-confirm="?" type="button" title="O'chirish" aria-label="O'chirish">🗑</button>
        </div>
      </div>`;
  }

  function productSheet(p) {
    return `
      <h2>${esc(p.name)}</h2>
      <span class="tag${p.isActive ? '' : ' off'}">${p.isActive ? 'Sotuvda' : 'Faol emas'}</span>
      <h3>Rasm</h3>
      <div class="a-photo">
        ${thumb(p)}
        <div>
          <input id="pPhoto" type="file" accept="image/*" hidden>
          <button class="btn ghost small" data-act="photo-pick" type="button">${p.hasPhoto ? "Rasmni almashtirish" : 'Rasm yuklash'}</button>
          <div class="field"><div class="hint">Rasm bot orqali sizning Telegram chatingizga ham yuboriladi.</div></div>
        </div>
      </div>
      <h3>Ma'lumotlar</h3>
      <div class="form">
        ${productFields(p)}
        <button class="btn" data-act="product-save" type="button">Saqlash</button>
      </div>
      <h3>Hajmlar, narx (${esc(state.currency.code)}) va zaxira</h3>
      <div class="v-head"><span>Hajm</span><span>Narx</span><span>Zaxira</span><span></span></div>
      ${p.variants.map(variantRow).join('')}
      <div class="v-row" id="addVariant" style="grid-template-columns:64px 1fr 1fr auto">
        ${variantInputs('new-')}
        <button class="icon-btn" data-act="variant-add" type="button" title="Qo'shish" aria-label="Hajm qo'shish">➕</button>
      </div>
      <h3>Boshqaruv</h3>
      <div class="btn-row">
        <button class="btn ghost" data-act="product-toggle" type="button">${p.isActive ? 'Sotuvdan olish' : 'Sotuvga qaytarish'}</button>
        <button class="btn danger" data-act="product-delete" data-confirm="Ha, o'chirilsin" type="button">O'chirish</button>
      </div>`;
  }

  /** Re-renders the editor and the list row after any product change. */
  function productChanged(p, message) {
    state.product = p;
    $('#sheetBody').innerHTML = productSheet(p);
    hydratePhotos($('#sheetBody'));
    const list = state.products.items;
    const idx = list.findIndex((x) => x.id === p.id);
    if (idx >= 0) list[idx] = p;
    else list.unshift(p);
    if (state.tab === 'products') paintProducts();
    if (message) toast(message);
  }

  async function openProduct(id) {
    try {
      if (!state.categories.length) await loadCategories();
      const p = await api('products/' + id);
      state.product = p;
      openSheet(productSheet(p));
      hydratePhotos($('#sheetBody'));
    } catch (err) {
      fail(err);
    }
  }

  async function uploadPhoto(productId, file) {
    const blob = await shrinkImage(file);
    return api(`products/${productId}/photo`, { method: 'POST', raw: blob });
  }

  async function createProduct(button) {
    const body = readProductFields();
    if (!body) return;
    const rows = $$('#newVariants .v-row');
    const variants = rows.map((r) => readVariant(r));
    if (!variants.length || variants.includes(null)) return toast("Har bir hajm uchun ml, narx va sonini to'g'ri kiriting.", true);
    if (new Set(variants.map((v) => v.sizeMl)).size !== variants.length) return toast('Hajmlar takrorlanmasin.', true);
    const file = $('#pPhoto').files[0];
    await busy(button, async () => {
      let product = await api('products', { method: 'POST', body: { ...body, variants } });
      let message = "Mahsulot qo'shildi.";
      if (file) {
        try {
          product = await uploadPhoto(product.id, file);
        } catch (err) {
          message = "Mahsulot qo'shildi, lekin rasm yuklanmadi: " + errorText(err);
        }
      }
      state.products.total += 1;
      productChanged(product, message);
    });
  }

  // ---------- categories ----------
  function paintCategories() {
    $('#view').innerHTML = `
      <div class="c-row">
        <input class="a-input" id="newCategory" maxlength="64" placeholder="Yangi kategoriya nomi">
        <button class="btn small" data-act="category-create" type="button">Qo'shish</button>
      </div>
      <p class="a-total">Jami: ${state.categories.length} ta. Faol bo'lmagan kategoriya mijozlarga ko'rinmaydi.</p>
      ${state.categories
        .map(
          (c) => `
        <div class="c-row${c.isActive ? '' : ' off'}" data-cid="${esc(c.id)}">
          <input class="a-input" maxlength="64" value="${esc(c.name)}" aria-label="Kategoriya nomi">
          <span class="cnt">${c.productCount} ta</span>
          <button class="icon-btn" data-act="category-rename" type="button" title="Nomni saqlash" aria-label="Nomni saqlash">💾</button>
          <button class="icon-btn" data-act="category-toggle" type="button" title="${c.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}" aria-label="${c.isActive ? 'Faolsizlantirish' : 'Faollashtirish'}">${c.isActive ? '🟢' : '🔴'}</button>
        </div>`,
        )
        .join('') || empty('📂', "Kategoriyalar yo'q.")}`;
  }

  async function renderCategories() {
    loading();
    try {
      await loadCategories();
      if (state.tab === 'categories') paintCategories();
    } catch (err) {
      $('#view').innerHTML = empty('⚠️', errorText(err));
    }
  }

  function categoryChanged(c, message) {
    const idx = state.categories.findIndex((x) => x.id === c.id);
    if (idx >= 0) state.categories[idx] = c;
    else state.categories.push(c);
    paintCategories();
    toast(message);
  }

  // ---------- customers ----------
  async function loadCustomers(reset) {
    const c = state.customers;
    const data = await api('customers?page=' + (reset ? 0 : c.page + 1));
    c.items = reset ? data.items : c.items.concat(data.items);
    c.page = data.page;
    c.pageCount = data.pageCount;
    c.total = data.total;
  }

  function paintCustomers() {
    const c = state.customers;
    $('#view').innerHTML = `
      <p class="a-total">Jami: ${c.total} ta</p>
      ${c.items
        .map((u) => {
          const name = u.fullName || [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Mijoz';
          const handle = u.username ? `<a href="https://t.me/${esc(u.username)}" target="_blank" rel="noopener">@${esc(u.username)}</a>` : 'ID ' + esc(u.telegramId);
          return `
          <div class="a-row">
            <div class="body">
              <div class="title">${esc(name)}</div>
              <div class="meta">${handle}${u.phone ? ' · ' + esc(u.phone) : ''}</div>
            </div>
            <div class="end"><div class="meta">${esc(date(u.createdAt))}</div>${u.isBlocked ? '<span class="tag off">Botni bloklagan</span>' : ''}</div>
          </div>`;
        })
        .join('') || empty('👥', "Mijozlar hali yo'q.")}
      ${moreButton(c)}`;
  }

  async function renderCustomers() {
    loading();
    try {
      await loadCustomers(true);
      if (state.tab === 'customers') paintCustomers();
    } catch (err) {
      $('#view').innerHTML = empty('⚠️', errorText(err));
    }
  }

  // ---------- stats ----------
  async function renderStats() {
    loading();
    try {
      await refreshOverview();
      if (state.tab !== 'stats') return;
      const s = state.stats;
      $('#view').innerHTML = `
        <div class="tiles">
          <div class="tile"><div class="k">Yetkazilgan savdo</div><div class="v">${esc(money(s.deliveredSales))}</div></div>
          <div class="tile"><div class="k">Buyurtmalar</div><div class="v">${s.totalOrders}</div></div>
          <div class="tile"><div class="k">Yangi buyurtmalar</div><div class="v">${s.byStatus.PENDING}</div></div>
          <div class="tile"><div class="k">Mijozlar</div><div class="v">${s.totalCustomers}</div></div>
        </div>
        <h3 class="label">Holatlar bo'yicha</h3>
        <div class="a-card"><table class="a-items">
          ${Object.keys(STATUS).map((k) => `<tr><td><span class="status ${k}">${esc(STATUS[k])}</span></td><td class="n">${s.byStatus[k] || 0}</td></tr>`).join('')}
        </table></div>
        <h3 class="label">Eng ko'p sotilgan (yetkazilgan buyurtmalar)</h3>
        <div class="a-card">${
          s.bestSellers.length
            ? `<table class="a-items">${s.bestSellers.map((b) => `<tr><td>${esc(b.productName)}<br><small>${esc(b.brand)}</small></td><td class="n">${b.quantity} ta</td><td class="n">${esc(money(b.revenue))}</td></tr>`).join('')}</table>`
            : '<span class="a-total">Hali yetkazilgan buyurtma yo\'q.</span>'
        }</div>`;
    } catch (err) {
      $('#view').innerHTML = empty('⚠️', errorText(err));
    }
  }

  // ---------- events ----------
  const actions = {
    close: () => closeSheet(),

    more: (btn) =>
      busy(btn, async () => {
        if (state.tab === 'orders') { await loadOrders(false); paintOrders(); }
        else if (state.tab === 'products') { await loadProducts(false); paintProducts(); }
        else if (state.tab === 'customers') { await loadCustomers(false); paintCustomers(); }
      }),

    // orders
    'order-filter': (btn) => { state.orders.status = btn.dataset.status; renderOrders(); },
    order: (btn) => openOrder(btn.dataset.id),
    status: (btn) => changeStatus(btn, btn.dataset.status),
    'cancel-open': () => { $('#cancelBox').hidden = false; $('#cancelReason').focus(); },
    'cancel-confirm': (btn) => {
      const reason = $('#cancelReason').value.trim();
      if (reason.length < 3) return fail({ code: 'VALIDATION', params: { field: 'reason' } });
      return changeStatus(btn, 'CANCELLED', reason);
    },

    // products
    product: (btn) => openProduct(btn.dataset.id),
    'product-new': async () => {
      try {
        if (!state.categories.length) await loadCategories();
        openSheet(newProductSheet());
        if ($('#newVariants')) addNewVariantRow();
      } catch (err) { fail(err); }
    },
    'new-variant-row': () => { if ($$('#newVariants .v-row').length < 10) addNewVariantRow(); },
    'new-variant-remove': (btn) => btn.closest('.v-row').remove(),
    'product-create': (btn) => createProduct(btn),
    'product-save': (btn) => {
      const body = readProductFields();
      if (!body) return;
      return busy(btn, async () => productChanged(await api('products/' + state.product.id, { method: 'PATCH', body }), 'Saqlandi.'));
    },
    'product-toggle': (btn) =>
      busy(btn, async () => {
        const p = await api(`products/${state.product.id}/active`, { method: 'POST', body: { isActive: !state.product.isActive } });
        productChanged(p, p.isActive ? 'Sotuvga qaytarildi.' : 'Sotuvdan olindi.');
      }),
    'product-delete': (btn) => {
      if (!armed(btn)) return;
      const id = state.product.id;
      return busy(btn, async () => {
        const { result } = await api('products/' + id, { method: 'DELETE' });
        state.products.items = state.products.items.filter((x) => x.id !== id);
        state.products.total = Math.max(0, state.products.total - 1);
        closeSheet();
        if (state.tab === 'products') paintProducts();
        toast(result === 'archived' ? 'Mahsulot arxivlandi (buyurtmalar tarixida qoldi).' : "Mahsulot o'chirildi.");
      });
    },
    'photo-pick': () => $('#pPhoto').click(),

    // variants
    'variant-save': (btn) => {
      const row = btn.closest('.v-row');
      const price = toMinor($('[data-f="price"]', row).value);
      const stock = Number($('[data-f="stock"]', row).value);
      if (!(price >= 1) || !Number.isInteger(stock) || stock < 0) return toast("Narx yoki zaxira noto'g'ri.", true);
      return busy(btn, async () => productChanged(await api('variants/' + row.dataset.vid, { method: 'PATCH', body: { price, stock } }), 'Saqlandi.'));
    },
    'variant-toggle': (btn) => {
      const row = btn.closest('.v-row');
      const v = state.product.variants.find((x) => x.id === row.dataset.vid);
      return busy(btn, async () =>
        productChanged(await api(`variants/${v.id}/active`, { method: 'POST', body: { isActive: !v.isActive } }), v.isActive ? 'Hajm sotuvdan olindi.' : 'Hajm sotuvga qaytarildi.'),
      );
    },
    'variant-delete': (btn) => {
      if (!armed(btn)) return;
      const row = btn.closest('.v-row');
      return busy(btn, async () => {
        const { result, product } = await api('variants/' + row.dataset.vid, { method: 'DELETE' });
        productChanged(product, result === 'archived' ? 'Hajm buyurtmalarda ishtirok etgani uchun faolsizlantirildi.' : "Hajm o'chirildi.");
      });
    },
    'variant-add': (btn) => {
      const v = readVariant($('#addVariant'), 'new-');
      if (!v) return toast("Hajm (ml), narx va sonini to'g'ri kiriting.", true);
      return busy(btn, async () => productChanged(await api(`products/${state.product.id}/variants`, { method: 'POST', body: v }), "Hajm qo'shildi."));
    },

    // categories
    'category-create': (btn) => {
      const name = $('#newCategory').value.trim();
      if (name.length < 2) return toast('Kategoriya nomi kamida 2 ta belgi.', true);
      return busy(btn, async () => categoryChanged(await api('categories', { method: 'POST', body: { name } }), 'Kategoriya yaratildi.'));
    },
    'category-rename': (btn) => {
      const row = btn.closest('.c-row');
      const name = $('input', row).value.trim();
      if (name.length < 2) return toast('Kategoriya nomi kamida 2 ta belgi.', true);
      return busy(btn, async () => categoryChanged(await api('categories/' + row.dataset.cid, { method: 'PATCH', body: { name } }), 'Saqlandi.'));
    },
    'category-toggle': (btn) => {
      const row = btn.closest('.c-row');
      const c = state.categories.find((x) => x.id === row.dataset.cid);
      return busy(btn, async () =>
        categoryChanged(await api('categories/' + c.id, { method: 'PATCH', body: { isActive: !c.isActive } }), c.isActive ? 'Faolsizlantirildi.' : 'Faollashtirildi.'),
      );
    },
  };

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('.a-tab');
    if (tab) return switchTab(tab.dataset.tab);
    const el = e.target.closest('[data-act]');
    if (el && actions[el.dataset.act]) actions[el.dataset.act](el);
  });

  document.addEventListener('change', async (e) => {
    if (e.target.id === 'productCategory') {
      state.products.categoryId = e.target.value;
      renderProducts();
    } else if (e.target.id === 'pCategory') {
      // New main category: it can't also be an extra one.
      const box = $('#pExtraCats');
      const checked = $('[data-extra-cat]:checked:not(:disabled)', box).map((el) => el.dataset.extraCat);
      box.innerHTML = extraCategoryPicks(e.target.value, checked);
    } else if (e.target.id === 'pPhoto' && state.product && e.target.files[0]) {
      // Editing an existing product: upload straight away.
      toast('Rasm yuklanmoqda…');
      try {
        productChanged(await uploadPhoto(state.product.id, e.target.files[0]), 'Rasm yangilandi.');
      } catch (err) {
        fail(err);
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
  });

  // ---------- start ----------
  function gate(icon, title, text) {
    $('#view').innerHTML = `<div class="gate"><div class="big">${icon}</div><h2>${esc(title)}</h2><p>${esc(text)}</p></div>`;
  }

  async function start() {
    if (tg) {
      try {
        tg.ready();
        tg.expand();
        if (tg.BackButton) tg.BackButton.onClick(closeSheet);
      } catch (_) { /* older clients */ }
    }
    loading();
    try {
      await refreshOverview();
    } catch (err) {
      if (err.code === 'UNAUTHORIZED') return gate('🔐', 'Kirish kerak', 'Admin panelni Telegram botidagi «Admin panel» tugmasi orqali oching.');
      if (err.code === 'FORBIDDEN') return gate('⛔', "Ruxsat yo'q", "Bu sahifa faqat do'kon adminlari uchun.");
      return gate('⚠️', 'Xatolik', errorText(err));
    }
    $('#tabs').hidden = false;
    render();
  }

  start();
})();

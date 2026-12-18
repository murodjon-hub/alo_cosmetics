/* Telegram Mini App — cosmetics shop (Uzbek). No build step, no external libraries. */
(() => {
  'use strict';

  const tg = window.Telegram && window.Telegram.WebApp;
  const API = new URL('../api/', location.href).toString();
  const PAGE_SIZE = 20;

  const STATUS = {
    PENDING: 'Kutilmoqda',
    CONFIRMED: 'Tasdiqlangan',
    CONTACTED: "Bog'lanildi",
    SHIPPING: 'Yetkazilmoqda',
    DELIVERED: 'Yetkazib berildi',
    CANCELLED: 'Bekor qilingan',
  };

  const state = {
    tab: 'shop',
    config: null,
    me: null,
    categories: [],
    categoryIds: [], // selected chips; products must be in all of them
    query: '',
    products: [],
    page: 0,
    pageCount: 1,
    loadingProducts: false,
    productsRequest: 0,
    cart: null,
    checkoutKey: null,
  };

  // ---------- helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v) =>
    String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function money(amount) {
    const cur = (state.config && state.config.currency) || { code: 'UZS', decimals: 0 };
    const value = amount / 10 ** cur.decimals;
    const num = value.toLocaleString('ru-RU', { minimumFractionDigits: cur.decimals, maximumFractionDigits: cur.decimals });
    const symbol = { KRW: '₩', USD: '$', UZS: "so'm", EUR: '€', RUB: '₽' }[cur.code];
    return cur.code === 'UZS' ? `${num} so'm` : symbol ? `${symbol}${num}` : `${num} ${cur.code}`;
  }

  const date = (iso) =>
    new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  const imgUrl = (path) => (path ? new URL(path.replace(/^\/api\//, ''), API).toString() : null);

  function photo(product, emoji = '🌸') {
    const url = imgUrl(product.photoUrl);
    return url
      ? `${emoji}<img src="${esc(url)}" alt="" loading="lazy" onerror="this.remove()">`
      : emoji;
  }

  function haptic(type) {
    try {
      if (!tg || !tg.HapticFeedback) return;
      if (type === 'ok' || type === 'error') tg.HapticFeedback.notificationOccurred(type === 'ok' ? 'success' : 'error');
      else tg.HapticFeedback.impactOccurred('light');
    } catch (_) { /* older clients */ }
  }

  let toastTimer;
  function toast(text, isError = false) {
    const el = $('#toast');
    el.textContent = text;
    el.className = 'toast' + (isError ? ' error' : '');
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 2600);
  }

  function errorText(err) {
    const p = (err && err.params) || {};
    switch (err && err.code) {
      case 'OUT_OF_STOCK':
        return Number(p.available) > 0
          ? `«${p.name}» (${p.size} ml) dan faqat ${p.available} ta qoldi.`
          : `«${p.name}» (${p.size} ml) hozircha tugagan.`;
      case 'PRODUCT_UNAVAILABLE': return p.name ? `«${p.name}» hozir sotuvda emas.` : 'Mahsulot hozir sotuvda emas.';
      case 'CART_EMPTY': return "Savatchangiz bo'sh.";
      case 'CART_LIMIT': return `Bitta mahsulotdan ko'pi bilan ${p.max} ta buyurtma qilish mumkin.`;
      case 'CART_CHANGED': return "Narx yoki savatcha o'zgardi. Savatchani tekshirib, qayta urinib ko'ring.";
      case 'RATE_LIMITED': return "Juda ko'p urinish. Birozdan so'ng qayta urinib ko'ring.";
      case 'NOT_FOUND': return "Ma'lumot topilmadi.";
      case 'VALIDATION': return p.field === 'phone' ? "Telefon raqami noto'g'ri." : "Ma'lumotlar noto'g'ri kiritilgan.";
      case 'UNAUTHORIZED': return 'Ilovani bot ichidagi tugma orqali oching.';
      case 'NETWORK': return "Internet aloqasini tekshiring.";
      default: return "Xatolik yuz berdi. Qayta urinib ko'ring.";
    }
  }

  async function api(path, options = {}) {
    const headers = { Accept: 'application/json' };
    if (tg && tg.initData) headers.Authorization = 'tma ' + tg.initData;
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(API + path, {
        method: options.method || 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch (_) {
      throw { code: 'NETWORK' };
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: data.error || 'HTTP_ERROR', params: data.params || {}, status: res.status };
    return data;
  }

  function setCart(cart) {
    state.cart = cart;
    const badge = $('#cartBadge');
    const count = cart ? cart.lines.reduce((s, l) => s + l.quantity, 0) : 0;
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? '99+' : String(count);
  }

  // ---------- navigation ----------
  function switchTab(tab) {
    state.tab = tab;
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    closeSheet();
    window.scrollTo(0, 0);
    if (tab === 'shop') renderShop();
    else if (tab === 'cart') renderCart();
    else renderOrders();
    updateBackButton();
  }

  function updateBackButton() {
    if (!tg || !tg.BackButton) return;
    const show = !$('#sheet').hidden || state.tab !== 'shop' || state.subview;
    show ? tg.BackButton.show() : tg.BackButton.hide();
  }

  function goBack() {
    if (!$('#sheet').hidden) return closeSheet();
    if (state.subview) {
      const back = state.subview;
      state.subview = null;
      back();
      return updateBackButton();
    }
    if (state.tab !== 'shop') switchTab('shop');
  }

  function openSheet(html) {
    $('#sheetBody').innerHTML = html;
    $('#sheet').hidden = false;
    $('.sheet-panel').scrollTop = 0;
    document.body.style.overflow = 'hidden';
    updateBackButton();
  }

  function closeSheet() {
    $('#sheet').hidden = true;
    document.body.style.overflow = '';
    updateBackButton();
  }

  // ---------- shop ----------
  function renderShop() {
    const view = $('#view');
    const name = (state.me && state.me.firstName) || '';
    view.innerHTML = `
      <div class="topbar">
        <div>
          <h1>Xush kelibsiz${name ? ', ' + esc(name) : ''}</h1>
          <div class="sub">${esc((state.config && state.config.shopName) || '')}</div>
        </div>
        ${state.me && state.me.isAdmin ? '<a class="btn ghost" href="admin.html">Admin</a>' : ''}
      </div>
      <section class="hero">
        <h2>Koreya go‘zalligi endi sizga yaqin!</h2>
        <p>100% original kosmetika.</p>
        <button class="btn" id="heroAll" type="button">Hammasini ko'rish</button>      </section>
      <label class="search">
        <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
        <input id="search" type="search" placeholder="Mahsulot qidirish" value="${esc(state.query)}" enterkeyhint="search" autocomplete="off">
      </label>
      <div class="section-head"><h3>Kategoriyalar</h3><button id="allCats" type="button">Barchasi</button></div>
      <div class="chips" id="chips"></div>
      <div class="section-head"><h3 id="listTitle"></h3></div>
      <div class="grid" id="grid"></div>
      <div id="gridFooter"></div>`;

    $('#heroAll').onclick = () => clearCategories();
    $('#allCats').onclick = () => clearCategories();
    let t;
    $('#search').addEventListener('input', (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        const q = e.target.value.trim();
        if (q === state.query || (q.length === 1)) return;
        state.query = q;
        loadProducts(true);
      }, 350);
    });
    renderChips();
    renderProducts();
    if (!state.products.length) loadProducts(true);
  }

  const MAX_CHIPS = 5; // same limit as the API

  function renderChips() {
    const chips = $('#chips');
    if (!chips) return;
    const selected = new Set(state.categoryIds);
    chips.innerHTML =
      `<button class="chip${selected.size ? '' : ' active'}" data-cat="" type="button" aria-pressed="${!selected.size}">Hammasi</button>` +
      state.categories
        .map((c) => {
          const on = selected.has(c.id);
          return `<button class="chip${on ? ' active' : ''}" data-cat="${esc(c.id)}" type="button" aria-pressed="${on}">${on ? '✓ ' : ''}${esc(c.name)}</button>`;
        })
        .join('');
    chips.onclick = (e) => {
      const b = e.target.closest('[data-cat]');
      if (b) toggleCategory(b.dataset.cat);
    };
  }

  /** Tapping a chip adds/removes it; several chips narrow the list (e.g. Erkaklar + Shampun). */
  function toggleCategory(id) {
    if (!id) return clearCategories();
    const ids = state.categoryIds;
    if (ids.includes(id)) state.categoryIds = ids.filter((x) => x !== id);
    else if (ids.length >= MAX_CHIPS) return toast(`Ko'pi bilan ${MAX_CHIPS} ta kategoriya tanlash mumkin.`, true);
    else state.categoryIds = [...ids, id];
    haptic();
    renderChips();
    loadProducts(true);
  }

  function clearCategories() {
    haptic();
    state.categoryIds = [];
    renderChips();
    loadProducts(true);
  }

  function listTitle() {
    if (state.query) return `«${state.query}» bo'yicha`;
    const names = state.categoryIds
      .map((id) => state.categories.find((c) => c.id === id))
      .filter(Boolean)
      .map((c) => c.name);
    return names.length ? names.join(' + ') : 'Yangi kelganlar';
  }

  async function loadProducts(reset) {
    // A new filter (reset) always wins: quick chip taps must not be dropped while a request runs.
    if (state.loadingProducts && !reset) return;
    const request = ++state.productsRequest;
    state.loadingProducts = true;
    if (reset) {
      state.products = [];
      state.page = 0;
      renderProducts(true);
    }
    try {
      const params = new URLSearchParams({ page: String(state.page) });
      if (state.categoryIds.length) params.set('categoryIds', state.categoryIds.join(','));
      if (state.query) params.set('q', state.query);
      const res = await api('products?' + params);
      if (request !== state.productsRequest) return; // a newer filter replaced this one
      state.products = reset ? res.items : state.products.concat(res.items);
      state.pageCount = res.pageCount;
    } catch (err) {
      if (request === state.productsRequest) toast(errorText(err), true);
    } finally {
      if (request === state.productsRequest) {
        state.loadingProducts = false;
        renderProducts();
      }
    }
  }

  function productCard(p) {
    return `<button class="card" data-product="${esc(p.id)}" type="button">
      <div class="thumb">${photo(p)}${p.inStock ? '' : '<span class="out">Tugagan</span>'}</div>
      <div class="info">
        <span class="brand">${esc(p.brand)}</span>
        <span class="name">${esc(p.name)}</span>
        <span class="price">${p.minPrice != null ? (p.variants.length > 1 ? 'dan ' : '') + money(p.minPrice) : '—'}</span>
      </div>
    </button>`;
  }

  function renderProducts(loading = false) {
    const grid = $('#grid');
    if (!grid || state.tab !== 'shop') return;
    $('#listTitle').textContent = listTitle();
    const footer = $('#gridFooter');
    if (loading) {
      grid.innerHTML = Array.from({ length: 4 }, () => '<div class="skeleton" style="aspect-ratio:3/4"></div>').join('');
      footer.innerHTML = '';
      return;
    }
    if (!state.products.length) {
      grid.innerHTML = '';
      footer.innerHTML = `<div class="empty"><div class="big">🔎</div>Hech narsa topilmadi.</div>`;
      return;
    }
    grid.innerHTML = state.products.map(productCard).join('');
    footer.innerHTML =
      state.page + 1 < state.pageCount ? `<button class="btn ghost more" id="more" type="button">Yana ko'rsatish</button>` : '';
    const more = $('#more');
    if (more) more.onclick = () => { state.page += 1; loadProducts(false); };
  }

  // ---------- product details ----------
  async function openProduct(id) {
    haptic();
    let p = state.products.find((x) => x.id === id);
    try {
      p = await api('products/' + encodeURIComponent(id)); // fresh stock and prices
    } catch (err) {
      if (!p) return toast(errorText(err), true);
    }
    const firstAvailable = p.variants.find((v) => v.available > 0);
    const sel = { variant: firstAvailable || null, qty: 1 };

    openSheet(`
      <div class="detail-photo">${photo(p)}</div>
      <div class="detail">
        <div class="brand">${esc(p.brand)} · ${esc(p.category.name)}</div>
        <h2>${esc(p.name)}</h2>
        ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
        <div class="label">Hajmi</div>
        <div class="sizes" id="sizes">
          ${p.variants
            .map((v) => `<button class="size" data-variant="${esc(v.id)}" type="button" ${v.available > 0 ? '' : 'disabled'}>
              <b>${v.sizeMl} ml</b><small>${money(v.price)}${v.available > 0 ? '' : ' · tugagan'}</small></button>`)
            .join('')}
        </div>
        <div class="buy-row">
          <div class="stepper"><button id="qMinus" type="button" aria-label="Kamaytirish">−</button><span id="qVal">1</span><button id="qPlus" type="button" aria-label="Ko'paytirish">+</button></div>
          <button class="btn" id="addBtn" type="button"></button>
        </div>
      </div>`);

    const refresh = () => {
      document.querySelectorAll('#sizes .size').forEach((b) => b.classList.toggle('active', sel.variant && b.dataset.variant === sel.variant.id));
      const max = sel.variant ? sel.variant.available : 0;
      if (sel.qty > max) sel.qty = Math.max(1, max);
      $('#qVal').textContent = String(sel.qty);
      $('#qMinus').disabled = sel.qty <= 1;
      $('#qPlus').disabled = !sel.variant || sel.qty >= max;
      const add = $('#addBtn');
      add.disabled = !sel.variant;
      add.textContent = sel.variant ? `Savatga · ${money(sel.variant.price * sel.qty)}` : 'Mavjud emas';
    };
    $('#sizes').onclick = (e) => {
      const b = e.target.closest('[data-variant]');
      if (!b || b.disabled) return;
      haptic();
      sel.variant = p.variants.find((v) => v.id === b.dataset.variant);
      refresh();
    };
    $('#qMinus').onclick = () => { sel.qty = Math.max(1, sel.qty - 1); refresh(); };
    $('#qPlus').onclick = () => { sel.qty += 1; refresh(); };
    $('#addBtn').onclick = async () => {
      const btn = $('#addBtn');
      btn.disabled = true;
      try {
        setCart(await api('cart/items', { method: 'POST', body: { variantId: sel.variant.id, quantity: sel.qty } }));
        haptic('ok');
        toast("Savatga qo'shildi ✓");
        closeSheet();
      } catch (err) {
        haptic('error');
        toast(errorText(err), true);
        btn.disabled = false;
      }
    };
    refresh();
  }

  // ---------- cart ----------
  async function renderCart() {
    const view = $('#view');
    view.innerHTML = `<div class="page-title">Savatcha</div><div class="skeleton" style="height:90px"></div>`;
    try {
      setCart(await api('cart'));
    } catch (err) {
      view.innerHTML = `<div class="page-title">Savatcha</div><div class="empty">${esc(errorText(err))}</div>`;
      return;
    }
    drawCart();
  }

  function drawCart() {
    if (state.tab !== 'cart') return;
    const view = $('#view');
    const cart = state.cart;
    if (!cart.lines.length) {
      view.innerHTML = `<div class="page-title">Savatcha</div>
        <div class="empty"><div class="big">🛒</div>Savatchangiz bo'sh.<br><br>
        <button class="btn" id="toShop" type="button">Xarid qilish</button></div>`;
      $('#toShop').onclick = () => switchTab('shop');
      return;
    }
    const maxPer = (state.config && state.config.maxPerItem) || 20;
    view.innerHTML = `<div class="page-title">Savatcha</div>
      ${cart.hasUnavailable ? `<div class="notice">Ba'zi mahsulotlar endi mavjud emas yoki miqdori kam. Ularni o'zgartiring.</div>` : ''}
      <div id="lines">${cart.lines
        .map((l) => {
          const cap = Math.min(l.stock, maxPer);
          return `<div class="line" data-item="${esc(l.itemId)}">
            <div class="thumb">${photo(l, '🧴')}</div>
            <div class="body">
              <div class="title">${esc(l.name)}</div>
              <div class="meta">${esc(l.brand)} · ${l.sizeMl} ml · ${money(l.unitPrice)}</div>
              ${l.available ? '' : `<div class="warn">${l.stock > 0 ? `Faqat ${l.stock} ta qoldi` : 'Mavjud emas'}</div>`}
              <div class="row">
                <div class="stepper">
                  <button data-act="dec" type="button" aria-label="Kamaytirish">−</button>
                  <span>${l.quantity}</span>
                  <button data-act="inc" type="button" ${l.quantity >= cap ? 'disabled' : ''} aria-label="Ko'paytirish">+</button>
                </div>
                <span class="total">${money(l.lineTotal)}</span>
              </div>
              <button class="remove" data-act="del" type="button">O'chirish</button>
            </div>
          </div>`;
        })
        .join('')}</div>
      <div class="summary">
        <div class="r"><span>Mahsulotlar</span><span>${cart.lines.reduce((s, l) => s + l.quantity, 0)} ta</span></div>
        <div class="r"><span>To'lov</span><span>Naqd (yetkazilganda)</span></div>
        <div class="r total"><span>Jami</span><span>${money(cart.total)}</span></div>
      </div>
      <button class="btn block" id="toCheckout" type="button" ${cart.hasUnavailable ? 'disabled' : ''}>Buyurtma berish</button>`;

    $('#lines').onclick = async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const line = cart.lines.find((l) => l.itemId === b.closest('[data-item]').dataset.item);
      haptic();
      b.disabled = true;
      try {
        if (b.dataset.act === 'del' || (b.dataset.act === 'dec' && line.quantity <= 1)) {
          setCart(await api('cart/items/' + line.itemId, { method: 'DELETE' }));
        } else {
          const quantity = line.quantity + (b.dataset.act === 'inc' ? 1 : -1);
          setCart(await api('cart/items/' + line.itemId, { method: 'PATCH', body: { quantity } }));
        }
      } catch (err) {
        toast(errorText(err), true);
        await renderCart();
        return;
      }
      drawCart();
    };
    $('#toCheckout').onclick = () => renderCheckout();
  }

  // ---------- checkout ----------
  function newKey() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function renderCheckout() {
    const cart = state.cart;
    if (!cart || !cart.lines.length) return switchTab('cart');
    state.checkoutKey = newKey();
    state.subview = drawCart;
    updateBackButton();
    const me = state.me || {};
    const tgUser = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
    const defaultName = me.fullName || [tgUser && tgUser.first_name, tgUser && tgUser.last_name].filter(Boolean).join(' ');
    const view = $('#view');
    window.scrollTo(0, 0);
    view.innerHTML = `<div class="page-title">Rasmiylashtirish</div>
      <form class="form" id="checkoutForm" novalidate>
        <div class="field"><label for="fName">Ism familiya</label>
          <input id="fName" name="customerName" maxlength="128" autocomplete="name" value="${esc(defaultName)}" required></div>
        <div class="field"><label for="fPhone">Telefon raqam</label>
          <input id="fPhone" name="phone" type="tel" inputmode="tel" maxlength="24" autocomplete="tel" placeholder="+998 90 123 45 67" value="${esc(me.phone || '')}" required>
          <div class="hint">Kuryer siz bilan shu raqam orqali bog'lanadi.</div></div>
        <div class="field"><label for="fAddress">Yetkazib berish manzili</label>
          <textarea id="fAddress" name="address" rows="3" maxlength="500" placeholder="Shahar, tuman, ko'cha, uy, xonadon" required></textarea></div>
        <div class="field"><label for="fNote">Izoh (ixtiyoriy)</label>
          <textarea id="fNote" name="note" rows="2" maxlength="500" placeholder="Masalan: qo'ng'iroq qilmasdan oldin yozing"></textarea></div>
        <div class="pay">💵 To'lov: yetkazib berilganda naqd pul</div>
        <div class="summary">
          ${cart.lines.map((l) => `<div class="r"><span>${esc(l.name)} · ${l.sizeMl} ml × ${l.quantity}</span><span>${money(l.lineTotal)}</span></div>`).join('')}
          <div class="r total"><span>Jami</span><span>${money(cart.total)}</span></div>
        </div>
        <button class="btn block" id="placeOrder" type="submit">Buyurtmani tasdiqlash · ${money(cart.total)}</button>
      </form>`;

    $('#checkoutForm').onsubmit = async (e) => {
      e.preventDefault();
      const form = e.target;
      const data = Object.fromEntries(new FormData(form).entries());
      const checks = {
        customerName: (data.customerName || '').trim().length >= 2,
        phone: /^\+?[\d\s\-()]{7,24}$/.test((data.phone || '').trim()),
        address: (data.address || '').trim().length >= 5,
      };
      let firstBad = null;
      for (const [k, ok] of Object.entries(checks)) {
        const field = form.elements[k].closest('.field');
        field.classList.toggle('invalid', !ok);
        if (!ok && !firstBad) firstBad = form.elements[k];
      }
      if (firstBad) {
        haptic('error');
        firstBad.focus();
        return toast("Iltimos, maydonlarni to'g'ri to'ldiring.", true);
      }
      const btn = $('#placeOrder');
      btn.disabled = true;
      btn.textContent = 'Yuborilmoqda…';
      try {
        const res = await api('checkout', {
          method: 'POST',
          body: {
            customerName: data.customerName.trim(),
            phone: data.phone.trim(),
            address: data.address.trim(),
            note: (data.note || '').trim() || undefined,
            idempotencyKey: state.checkoutKey,
            expectedTotal: cart.total,
          },
        });
        haptic('ok');
        state.subview = null;
        state.me = Object.assign({}, state.me, { fullName: data.customerName.trim() });
        setCart({ total: 0, itemCount: 0, hasUnavailable: false, lines: [] });
        showOrderPlaced(res.order);
      } catch (err) {
        haptic('error');
        toast(errorText(err), true);
        btn.disabled = false;
        btn.textContent = `Buyurtmani tasdiqlash · ${money(cart.total)}`;
        if (err.code === 'CART_CHANGED' || err.code === 'OUT_OF_STOCK' || err.code === 'PRODUCT_UNAVAILABLE' || err.code === 'CART_EMPTY') {
          state.subview = null;
          setTimeout(() => renderCart(), 1200);
        }
      }
    };
  }

  function showOrderPlaced(order) {
    $('#view').innerHTML = `<div class="success">
      <div class="big">🎉</div>
      <h2>Buyurtma qabul qilindi!</h2>
      <p>Buyurtma raqami: <b>${esc(order.number)}</b><br>Tez orada siz bilan bog'lanamiz.</p>
      <button class="btn block" id="seeOrder" type="button">Buyurtmani ko'rish</button><br><br>
      <button class="btn ghost block" id="keepShopping" type="button">Xaridni davom ettirish</button>
    </div>`;
    updateBackButton();
    $('#seeOrder').onclick = () => { switchTab('orders'); openOrder(order.id); };
    $('#keepShopping').onclick = () => switchTab('shop');
  }

  // ---------- orders ----------
  async function renderOrders() {
    const view = $('#view');
    view.innerHTML = `<div class="page-title">Buyurtmalarim</div><div class="skeleton" style="height:70px"></div>`;
    let res;
    try {
      res = await api('orders');
    } catch (err) {
      view.innerHTML = `<div class="page-title">Buyurtmalarim</div><div class="empty">${esc(errorText(err))}</div>`;
      return;
    }
    if (state.tab !== 'orders') return;
    if (!res.items.length) {
      view.innerHTML = `<div class="page-title">Buyurtmalarim</div><div class="empty"><div class="big">📦</div>Hali buyurtmalar yo'q.</div>`;
      return;
    }
    view.innerHTML = `<div class="page-title">Buyurtmalarim</div><div id="orderList">${res.items
      .map((o) => `<button class="order" data-order="${esc(o.id)}" type="button">
        <div><div class="num">${esc(o.number)}</div><div class="date">${date(o.createdAt)}</div>
        <span class="status ${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span></div>
        <div class="sum">${money(o.totalAmount)}</div></button>`)
      .join('')}</div>`;
    $('#orderList').onclick = (e) => {
      const b = e.target.closest('[data-order]');
      if (b) openOrder(b.dataset.order);
    };
  }

  async function openOrder(id) {
    haptic();
    let o;
    try {
      o = await api('orders/' + encodeURIComponent(id));
    } catch (err) {
      return toast(errorText(err), true);
    }
    openSheet(`<div class="detail" style="padding-top:22px">
      <h2>${esc(o.number)}</h2>
      <span class="status ${esc(o.status)}">${esc(STATUS[o.status] || o.status)}</span>
      ${o.cancelReason ? `<div class="notice" style="margin-top:12px">Sabab: ${esc(o.cancelReason)}</div>` : ''}
      <div class="summary">
        ${o.items.map((i) => `<div class="r"><span>${esc(i.name)} · ${i.sizeMl} ml × ${i.quantity}</span><span>${money(i.lineTotal)}</span></div>`).join('')}
        <div class="r total"><span>Jami</span><span>${money(o.totalAmount)}</span></div>
      </div>
      <dl class="kv">
        <dt>Sana</dt><dd>${date(o.createdAt)}</dd>
        <dt>Qabul qiluvchi</dt><dd>${esc(o.customerName)}</dd>
        <dt>Telefon</dt><dd>${esc(o.phone)}</dd>
        <dt>Manzil</dt><dd>${esc(o.address)}</dd>
        ${o.note ? `<dt>Izoh</dt><dd>${esc(o.note)}</dd>` : ''}
        <dt>To'lov</dt><dd>Naqd (yetkazilganda)</dd>
      </dl>
      <div class="label">Holat tarixi</div>
      <ul class="timeline">${o.history.map((h) => `<li>${esc(STATUS[h.status] || h.status)}<small>${date(h.at)}</small></li>`).join('')}</ul>
      ${contactHtml()}
    </div>`);
  }

  function contactHtml() {
    const c = state.config && state.config.contact;
    if (!c || (!c.phone && !c.username)) return '';
    return `<div class="label">Savollar bo'lsa</div><dl class="kv">
      ${c.phone ? `<dt>Telefon</dt><dd><a href="tel:${esc(c.phone)}">${esc(c.phone)}</a></dd>` : ''}
      ${c.username ? `<dt>Telegram</dt><dd><a href="https://t.me/${esc(c.username)}">@${esc(c.username)}</a></dd>` : ''}
      ${c.hours ? `<dt>Ish vaqti</dt><dd>${esc(c.hours)}</dd>` : ''}</dl>`;
  }

  // ---------- boot ----------
  async function boot() {
    if (tg) {
      tg.ready();
      tg.expand();
      try { tg.setHeaderColor('#f4f7f3'); tg.setBackgroundColor('#f4f7f3'); } catch (_) { /* old client */ }
      if (tg.BackButton) tg.BackButton.onClick(goBack);
    }
    document.querySelectorAll('.tab').forEach((b) => (b.onclick = () => { haptic(); switchTab(b.dataset.tab); }));
    $('#sheet').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });
    $('#view').addEventListener('click', (e) => {
      const card = e.target.closest('[data-product]');
      if (card) openProduct(card.dataset.product);
    });

    renderShop();
    try {
      const [config, me, categories, cart] = await Promise.all([api('config'), api('me'), api('categories'), api('cart')]);
      state.config = config;
      state.me = me;
      state.categories = categories;
      setCart(cart);
      document.title = config.shopName;
      if (state.tab === 'shop') {
        renderShop();
        if (state.products.length) renderProducts();
      }
    } catch (err) {
      $('#view').innerHTML = `<div class="empty"><div class="big">⚠️</div>${esc(errorText(err))}</div>`;
    }
  }

  boot();
})();

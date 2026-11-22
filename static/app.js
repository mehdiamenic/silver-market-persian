'use strict';

const state = {
  user: null, demo: false, rate: null, history: [], listings: [], cartCount: 0,
  notices: [], filter: 'all', sort: 'newest', query: '', period: 'week',
  routeVersion: 0, deliveryDraft: {}, checkoutKey: null,
};

const number = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const dateFormat = new Intl.DateTimeFormat('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = new Intl.DateTimeFormat('fa-IR', { month: 'short', day: 'numeric' });
const root = document.querySelector('#root');
const iconPaths = {
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
  store: '<path d="M3 9h18l-2-6H5L3 9Zm1 0v11h16V9M9 20v-7h6v7M3 9c0 3 4 3 4 0 0 3 5 3 5 0 0 3 5 3 5 0 0 3 4 3 4 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  cart: '<path d="M2 3h3l3 12h11l3-9H6M8 15l-1 3h13"/><circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9Zm3 12c1 3 5 3 6 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  box: '<path d="m3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5M12 12v10M8 4l9 5"/>',
  shield: '<path d="m12 2 9 4v7c0 5-9 9-9 9s-9-4-9-9V6Z"/><path d="m8 12 3 3 5-6"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chart: '<path d="M3 3v18h18M6 15l5-5 4 3 6-8"/>',
  logout: '<path d="M9 3H3v18h6m6-16 7 7-7 7m-8-7h15"/>',
};

function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name] || iconPaths.box}</svg>`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function money(rials) {
  if (rials === null || rials === undefined) return 'در انتظار نرخ';
  return `${number.format(Number(rials) / 10)} <span class="unit">تومان</span>`;
}

function date(value) {
  return value ? dateFormat.format(new Date(value)) : '—';
}

function kindLabel(kind) { return kind === 'grain' ? 'ساچمه نقره' : 'نقره آب‌شده'; }
function imageFor(kind) { return `/static/assets/${kind === 'grain' ? 'grains' : 'melted'}.jpg`; }
function route() { return location.hash.slice(1) || '/home'; }
function go(path) { if (route() === path) renderRoute(); else location.hash = path; }
function panelRoute() { return state.user?.role === 'seller' ? '/seller/dashboard' : '/buyer/dashboard'; }

async function api(path, options = {}) {
  const headers = { Accept: 'application/json' };
  if (options.method && options.method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    const cookie = document.cookie.split('; ').find(value => value.startsWith('noghre_v2_csrf='));
    headers['X-CSRFToken'] = cookie ? decodeURIComponent(cookie.split('=')[1]) : '';
  }
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin', cache: 'no-store', ...options, headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data;
  try { data = await response.json(); }
  catch { throw new Error('پاسخ سرور قابل خواندن نیست. اتصال را بررسی و صفحه را تازه کنید.'); }
  if (!response.ok) {
    const error = new Error(data.error || 'درخواست انجام نشد. دوباره تلاش کنید.');
    error.status = response.status;
    throw error;
  }
  return data;
}

let toastTimer;
function toast(message) {
  const element = document.querySelector('#toast');
  element.textContent = message;
  element.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove('show'), 4000);
}

function navLink(path, label, name, active) {
  return `<a class="nav-link ${active ? 'active' : ''}" href="#${path}" ${active ? 'aria-current="page"' : ''}>${icon(name)}<span>${label}</span></a>`;
}

function shell(content, section = '') {
  const user = state.user;
  const unread = state.notices.filter(item => !item.is_read).length;
  root.innerHTML = `
    <div class="mobile-overlay" data-action="close-menu"></div>
    <aside class="sidebar" aria-label="منوی اصلی" ${window.matchMedia('(max-width:850px)').matches ? 'inert' : ''}>
      <a class="brand" href="#/home"><span class="brand-mark">ن</span><span><strong>نُقره</strong><small>بازار آنلاین نقره</small></span></a>
      <p class="nav-label">بازار نقره</p>
      <nav class="nav-links">
        ${navLink('/home', 'خانه و قیمت روز', 'home', section === 'home')}
        ${navLink('/products', 'محصولات آماده فروش', 'box', section === 'products')}
        ${navLink(user?.role === 'seller' ? '/seller/dashboard' : '/seller/login', 'پنل فروشندگان', 'store', section === 'seller')}
        ${navLink(user?.role === 'buyer' ? '/buyer/dashboard' : '/buyer/login', 'پنل خریداران', 'user', section === 'buyer')}
        ${navLink('/about', 'درباره ما', 'info', section === 'about')}
      </nav>
      ${user ? `<div class="nav-spacer"></div><p class="nav-label">حساب کاربری</p><nav class="nav-links">${navLink('/notifications', 'اعلان‌ها', 'bell', section === 'notifications')}<button class="nav-link logout" data-action="logout">${icon('logout')}خروج از حساب</button></nav>` : ''}
      <div class="sidebar-bottom"><strong>نقره با تحویل فیزیکی</strong><p>قیمت محموله‌ها بر پایهٔ وزن، عیار و نرخ مرجع محاسبه می‌شود.</p><a href="https://nerkhara.com/" target="_blank" rel="noopener">منبع نرخ · نرخ‌آرا</a></div>
    </aside>
    <div class="shell">
      <header class="topbar">
        <button class="icon-button mobile-menu" data-action="open-menu" aria-label="باز کردن منو">${icon('menu')}</button>
        <span class="top-title">خرید و فروش نقرهٔ ساچمه و آب‌شده</span>
        <div class="top-actions">
          ${user ? `<a class="icon-button" href="#/notifications" aria-label="اعلان‌ها">${icon('bell')}${unread ? `<span class="count">${number.format(unread)}</span>` : ''}</a>` : ''}
          <a class="icon-button" href="#/cart" aria-label="سبد خرید">${icon('cart')}${state.cartCount ? `<span class="count">${number.format(state.cartCount)}</span>` : ''}</a>
          <a class="user-link" href="#${user ? panelRoute() : '/buyer/login'}">${icon('user', 17)}${escapeHtml(user ? user.name : 'ورود / ثبت‌نام')}</a>
        </div>
      </header>
      ${state.demo ? '<div class="demo-banner">نسخهٔ آزمایشی · پرداخت شبیه‌سازی می‌شود و وجهی جابه‌جا نمی‌شود.</div>' : ''}
      <main id="content" class="main">${content}</main>
      <footer class="footer"><span>نُقره · بازار محموله‌های نقره با تحویل فیزیکی</span><span>همهٔ مبلغ‌های نمایشی به تومان · ثبت محاسبات در سرور به ریال</span></footer>
    </div>`;
}

function heading(title, subtitle, action = '') {
  return `<div class="page-heading"><div><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div>${action}</div>`;
}

function empty(title, description, link = '/products', label = 'مشاهدهٔ محصولات') {
  return `<div class="empty">${icon('box', 42)}<h2>${title}</h2><p>${description}</p><a class="btn" href="#${link}">${label}</a></div>`;
}

function roleGate(role) {
  if (!state.user) { go(`/${role}/login`); return false; }
  if (state.user.role !== role) {
    shell(`${heading(role === 'buyer' ? 'پنل خریداران' : 'پنل فروشندگان', '')}<div class="auth-gateway"><h2>حساب فعلی شما ${state.user.role === 'seller' ? 'فروشنده' : 'خریدار'} است.</h2><p class="muted">برای استفاده از این بخش، با حساب ${role === 'seller' ? 'فروشنده' : 'خریدار'} وارد شوید.</p><div class="inline-actions" style="justify-content:center;margin-top:20px"><button class="btn" data-action="switch-role" data-role="${role}">خروج و ورود به حساب ${role === 'seller' ? 'فروشنده' : 'خریدار'}</button><a class="btn secondary" href="#${panelRoute()}">پنل فعلی من</a></div></div>`, role);
    return false;
  }
  return true;
}

function priceStatus(rate) {
  if (!rate?.available) return '<span class="pill amber">در انتظار دریافت نرخ</span>';
  if (rate.is_demo) return '<span class="pill amber">نرخ نمایشی</span>';
  return `<span class="pill ${rate.fresh ? 'green' : 'amber'}">${rate.fresh ? 'نرخ به‌روز' : 'نرخ قدیمی'}</span>`;
}

function productCard(item) {
  const own = state.user?.role === 'seller' && item.seller.id === state.user.id;
  return `<article class="product-card">
    <div class="product-image"><img src="${imageFor(item.kind)}" alt="تصویر نمونهٔ ${kindLabel(item.kind)}" loading="lazy"><span class="pill">${item.kind === 'grain' ? 'ساچمه' : 'آب‌شده'}</span><span class="sample-label">تصویر نمونه</span></div>
    <div class="product-body">
      <div class="product-title"><h3>${kindLabel(item.kind)}</h3><span class="product-city">${icon('pin', 14)}${escapeHtml(item.city)}</span></div>
      <div class="specs"><span>${number.format(item.weight)} گرم</span><span>عیار ${number.format(item.purity)}</span></div>
      <p class="seller-name">${icon('store', 15)}${escapeHtml(item.seller.name)}</p>
      <div class="product-bottom"><strong class="price">${money(item.price_rials)}</strong>${own ? '<span class="pill">محمولهٔ شما</span>' : `<button class="add-button" data-action="add-cart" data-id="${item.id}" aria-label="افزودن ${kindLabel(item.kind)} ${number.format(item.weight)} گرمی به سبد">${icon('plus', 20)}</button>`}</div>
      <button class="product-detail-link" data-action="product-detail" data-id="${item.id}">جزئیات محموله</button>
    </div>
  </article>`;
}

function catalogTools() {
  return `<div class="catalog-tools"><div class="filters" role="group" aria-label="نوع نقره">${[['all', 'همه محصولات'], ['grain', 'ساچمه'], ['melted', 'آب‌شده']].map(([value, label]) => `<button class="filter ${state.filter === value ? 'active' : ''}" data-action="filter" data-value="${value}">${label}</button>`).join('')}</div><div class="catalog-options"><form class="search" data-form="search"><label class="sr-only" aria-label="جستجوی شهر یا فروشنده"><input name="q" placeholder="جستجوی شهر یا فروشنده…" value="${escapeHtml(state.query)}" aria-label="جستجوی شهر یا فروشنده"></label></form><select id="sort" aria-label="مرتب‌سازی"><option value="newest" ${state.sort === 'newest' ? 'selected' : ''}>جدیدترین</option><option value="price" ${state.sort === 'price' ? 'selected' : ''}>کمترین قیمت</option><option value="weight" ${state.sort === 'weight' ? 'selected' : ''}>کمترین وزن</option></select></div></div>`;
}

async function loadCatalog(home, ticket) {
  const params = new URLSearchParams({ sort: state.sort, q: state.query });
  if (state.filter !== 'all') params.set('kind', state.filter);
  const [products, market] = await Promise.all([api(`/products/?${params}`), api(`/market/?period=${state.period}`)]);
  if (ticket !== state.routeVersion) return;
  state.listings = products.listings;
  state.rate = market.rate;
  state.history = market.history;
  const rate = state.rate;
  const catalog = `${catalogTools()}<div class="product-grid">${state.listings.map(productCard).join('')}</div>${!state.listings.length ? empty('محموله‌ای پیدا نشد', 'نوع نقره یا عبارت جستجو را تغییر دهید.', '/products', 'همهٔ محصولات') : ''}`;
  const stats = `<div class="market-strip"><div class="market-stat"><span class="label">قیمت هر گرم نقرهٔ ۹۹۹</span><strong class="price">${money(rate.rial_per_gram)}</strong><div class="rate-meta">${priceStatus(rate)}<span>${rate.updated_at ? date(rate.updated_at) : '—'}</span></div></div><div class="market-stat"><span class="label">تغییر نسبت به ۲۴ ساعت قبل</span><strong style="color:${rate.change_pct < 0 ? 'var(--red)' : 'var(--green)'}" dir="ltr">${rate.available ? number.format(Math.abs(rate.change_pct)) + '٪ ' + (rate.change_pct < 0 ? '−' : '+') : '—'}</strong><span class="label">طبق گزارش منبع نرخ</span></div><div class="market-stat"><span class="label">مبنای محاسبهٔ محموله</span><strong>وزن × عیار</strong><span class="label">بدون ورود قیمت توسط فروشنده</span></div></div>`;
  const chart = `<section class="panel chart-panel" aria-label="نمودار قیمت نقره"><div class="chart-heading"><div><h2>روند قیمت نقره</h2><span class="label">قیمت هر گرم نقرهٔ ۹۹۹ · تومان</span></div><div class="segmented">${[['day', '۲۴ ساعت'], ['week', 'هفت روز'], ['month', 'یک ماه']].map(([value, label]) => `<button class="${state.period === value ? 'selected' : ''}" data-action="period" data-value="${value}">${label}</button>`).join('')}</div></div><div class="chart" id="price-chart"></div><div class="chart-labels" id="chart-labels"></div><div class="chart-note"><span>${rate.is_demo ? 'تاریخچهٔ این نمودار نمایشی است.' : 'نمودار از نرخ‌های ثبت‌شدهٔ همین سامانه ساخته می‌شود.'}</span><a href="https://nerkhara.com/" target="_blank" rel="noopener">${rate.is_demo ? 'منبع نسخهٔ متصل · نرخ‌آرا' : 'منبع · نرخ‌آرا'}</a></div></section>`;
  if (home) {
    shell(`<section class="hero"><div class="hero-copy"><div class="eyebrow">${icon('shield', 18)} خرید مستقیم از فروشندگان نقره</div><h1>خرید نقره،<br>با قیمت روز بازار</h1><p>ساچمه و نقرهٔ آب‌شده را با وزن و عیار مشخص انتخاب کنید و محموله را به‌صورت فیزیکی تحویل بگیرید.</p><a class="btn" href="#/products">مشاهدهٔ محموله‌های موجود</a></div><div class="hero-image"><img src="/static/assets/melted.jpg" alt="نقره و دانه‌های نقره، تصویر نمونه"><span class="hero-caption">نقرهٔ خام · ساچمه و آب‌شده</span></div></section>${stats}${chart}<section><div class="section-heading"><div><h2>آمادهٔ فروش</h2><p>قیمت هر محموله با نرخ مرجع محاسبه می‌شود.</p></div><span class="pill">${number.format(state.listings.length)} محموله</span></div>${catalog}</section>`, 'home');
    drawChart();
  } else {
    shell(`${heading('محموله‌های آمادهٔ فروش', 'وزن، عیار و فروشنده را مقایسه کنید؛ قیمت به‌صورت خودکار محاسبه می‌شود.', priceStatus(rate))}${catalog}`, 'products');
  }
}

function drawChart() {
  const container = document.querySelector('#price-chart');
  if (!container) return;
  const points = state.history;
  if (points.length < 2) {
    container.innerHTML = '<div class="loading">برای ترسیم روند، دست‌کم دو نرخ ثبت‌شده لازم است.</div>';
    return;
  }
  const width = 1000, height = 210, left = 85, right = 20, top = 12, bottom = 20;
  const values = points.map(point => point.value / 10);
  let min = Math.min(...values), max = Math.max(...values);
  const margin = (max - min) * .18 || max * .01;
  min -= margin; max += margin;
  const coordinate = (value, index) => [left + index / (values.length - 1) * (width - left - right), top + (max - value) / (max - min) * (height - top - bottom)];
  const coordinates = values.map(coordinate);
  const path = coordinates.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
  const baseline = height - bottom;
  let grid = '';
  for (let index = 0; index < 4; index++) {
    const y = top + index / 3 * (height - top - bottom);
    const label = max - index / 3 * (max - min);
    grid += `<line x1="${left}" x2="${width - right}" y1="${y}" y2="${y}" stroke="#e5ecef" stroke-dasharray="4 5"/><text x="${left - 13}" y="${y + 4}" text-anchor="end" fill="#8a9ba6" font-family="Vazirmatn" font-size="13">${number.format(Math.round(label))}</text>`;
  }
  container.innerHTML = `<svg viewBox="0 0 ${width} ${height}" direction="ltr" preserveAspectRatio="none" role="img" aria-label="نمودار تغییر قیمت نقره"><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#7899a7" stop-opacity=".22"/><stop offset="100%" stop-color="#7899a7" stop-opacity="0"/></linearGradient></defs>${grid}<path d="${path} L${coordinates.at(-1)[0]},${baseline} L${left},${baseline} Z" fill="url(#chart-fill)"/><path d="${path}" fill="none" stroke="#527b8d" stroke-width="2.5" vector-effect="non-scaling-stroke"/><circle cx="${coordinates.at(-1)[0]}" cy="${coordinates.at(-1)[1]}" r="4" fill="#3e697a"/></svg><div class="chart-tooltip"></div>`;
  document.querySelector('#chart-labels').innerHTML = `<span>${dateOnly.format(new Date(points.at(-1).time))}</span><span>${dateOnly.format(new Date(points[Math.floor(points.length / 2)].time))}</span><span>${dateOnly.format(new Date(points[0].time))}</span>`;
  container.onpointermove = event => {
    const rect = container.getBoundingClientRect();
    const fraction = ((event.clientX - rect.left) / rect.width * width - left) / (width - left - right);
    const index = Math.max(0, Math.min(points.length - 1, Math.round(fraction * (points.length - 1))));
    const tooltip = container.querySelector('.chart-tooltip');
    tooltip.textContent = `${number.format(values[index])} تومان · ${date(points[index].time)}`;
    tooltip.style.display = 'block';
    tooltip.style.left = `${Math.max(100, Math.min(rect.width - 100, event.clientX - rect.left))}px`;
    tooltip.style.top = '0';
  };
  container.onpointerleave = () => { container.querySelector('.chart-tooltip').style.display = 'none'; };
}

function field(name, label, type = 'text', options = {}) {
  return `<div class="field ${options.full ? 'full' : ''}"><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" type="${type}" ${options.required === false ? '' : 'required'} ${options.ltr ? 'dir="ltr"' : ''} ${options.autocomplete ? `autocomplete="${options.autocomplete}"` : ''} ${options.minlength ? `minlength="${options.minlength}"` : ''} maxlength="${options.maxlength || 120}" ${options.placeholder ? `placeholder="${options.placeholder}"` : ''} value="${escapeHtml(options.value || '')}"></div>`;
}

function renderAuth(role, register) {
  if (state.user) { roleGate(role); if (state.user.role === role) go(panelRoute()); return; }
  const seller = role === 'seller';
  const label = seller ? 'فروشندگان' : 'خریداران';
  const fields = `${register ? field('name', 'نام و نام خانوادگی', 'text', { full: true, autocomplete: 'name' }) : ''}${field('phone', 'شمارهٔ همراه', 'tel', { full: true, ltr: true, maxlength: 11, autocomplete: 'tel', placeholder: '09123456789' })}${register ? field('email', 'ایمیل', 'email', { full: true, ltr: true, autocomplete: 'email' }) : ''}${field('password', 'رمز عبور', 'password', { full: true, ltr: true, minlength: register ? 8 : 1, maxlength: 128, autocomplete: register ? 'new-password' : 'current-password' })}${register && seller ? `${field('store_name', 'نام فروشگاه', 'text', { full: true })}${field('city', 'شهر فعالیت')}${field('account_number', 'شمارهٔ حساب', 'text', { ltr: true, maxlength: 30 })}${field('iban', 'شمارهٔ شبا', 'text', { full: true, ltr: true, maxlength: 30, placeholder: 'IR…' })}` : ''}`;
  shell(`<div class="auth-layout"><section class="panel auth-form"><h1 style="font-size:1.7rem">پنل ${label}</h1><p class="muted" style="font-size:.9rem;margin-top:5px">${seller ? 'محموله‌ها، فروش و ارسال را مدیریت کنید.' : 'سبد خرید و سفارش‌هایتان را دنبال کنید.'}</p><div class="auth-tabs"><a class="auth-tab ${!register ? 'active' : ''}" href="#/${role}/login">ورود به حساب</a><a class="auth-tab ${register ? 'active' : ''}" href="#/${role}/register">ثبت‌نام ${seller ? 'فروشنده' : 'خریدار'}</a></div><form data-form="auth" data-role="${role}" data-register="${register}"><div class="form-grid">${fields}</div>${register ? `<p class="form-help">${seller ? 'شبا برای ثبت اطلاعات تسویهٔ فروشگاه دریافت می‌شود.' : 'این حساب برای خرید و پیگیری تحویل محموله‌ها ساخته می‌شود.'} رمز عبور دست‌کم ۸ نویسه باشد.</p>` : ''}<div class="form-actions"><button class="btn full" type="submit">${register ? 'ساخت حساب ' + (seller ? 'فروشنده' : 'خریدار') : 'ورود به پنل'}</button></div></form>${state.demo ? `<div class="demo-access"><p>برای دیدن امکانات، می‌توانید با حساب نمایشی وارد شوید.</p><button class="btn subtle full" data-action="demo-login" data-role="${role}">ورود با حساب نمایشی ${seller ? 'فروشنده' : 'خریدار'}</button></div>` : ''}</section><section class="auth-intro"><div class="eyebrow">${seller ? 'فروش در نُقره' : 'خرید در نُقره'}</div><h2 style="font-size:2rem">${seller ? 'نقرهٔ شما،<br>در دسترس خریداران' : 'از انتخاب محموله<br>تا تحویل در نشانی شما'}</h2><p>${seller ? 'نوع نقره، وزن و عیار را ثبت کنید. سامانه قیمت را بر پایهٔ نرخ مرجع محاسبه می‌کند.' : 'محصولات را مقایسه کنید، سبدتان را بسازید و پس از تأیید نهایی، اطلاعات تحویل را وارد کنید.'}</p><div class="benefit">${icon('chart')}<span>محاسبهٔ قیمت با نرخ مرجع و نمایش زمان به‌روزرسانی</span></div><div class="benefit">${icon('box')}<span>تحویل فیزیکی و پیگیری سفارش از پنل</span></div><img src="/static/assets/melted.jpg" alt="تصویر نمونهٔ نقرهٔ خام"></section></div>`, role);
}

function dashboardTabs(role, selected) {
  const links = role === 'buyer' ? [['dashboard', 'حساب من'], ['orders', 'سفارش‌های من'], ['profile', 'اطلاعات حساب']] : [['dashboard', 'نمای کلی'], ['listings', 'محموله‌های من'], ['sales', 'فروش و ارسال'], ['profile', 'اطلاعات فروشگاه']];
  return `<nav class="dashboard-tabs" aria-label="منوی پنل">${links.map(([path, label]) => `<a class="${path === selected ? 'active' : ''}" href="#/${role}/${path}">${label}</a>`).join('')}</nav>`;
}

function orderCard(order, seller = false) {
  const labels = { paid: 'آمادهٔ ارسال', cancelled: 'پرداخت لغو شد', expired: 'مهلت پرداخت تمام شد', pending: 'در انتظار پرداخت' };
  const shipped = order.status === 'paid' && order.lines.every(line => line.shipped_at);
  return `<article class="order-card"><div class="order-head"><div><strong dir="ltr">${escapeHtml(order.number)}</strong><span class="muted" style="font-size:.8rem;margin-right:12px">${date(order.created_at)}</span></div><span class="pill ${order.status === 'paid' ? 'green' : 'amber'}">${shipped ? 'ارسال‌شده' : labels[order.status]}</span></div>${order.lines.map(line => `<div class="order-line"><div><strong>${kindLabel(line.kind)} · ${number.format(line.weight)} گرم</strong><p class="muted" style="font-size:.82rem">عیار ${number.format(line.purity)} · ${escapeHtml(line.seller_name)}</p></div><strong class="price">${money(line.price_rials)}</strong></div>${order.status === 'paid' ? `<div class="contact-box">${seller ? (line.shipped_at ? `ارسال ثبت شد · کد رهگیری: <b dir="ltr">${escapeHtml(line.tracking_code)}</b>` : `<form class="inline-actions" data-form="ship" data-line="${line.id}"><input name="tracking_code" placeholder="کد رهگیری مرسوله" required minlength="5" maxlength="80" aria-label="کد رهگیری مرسوله"><button class="btn secondary" type="submit">ثبت ارسال</button></form>`) : `تماس با فروشنده: <a href="tel:${escapeHtml(line.seller_phone)}">${escapeHtml(line.seller_phone)}</a>${line.tracking_code ? `<p>کد رهگیری: <b dir="ltr">${escapeHtml(line.tracking_code)}</b></p>` : ''}`}</div>` : ''}`).join('')}${order.delivery ? `<div class="delivery-grid"><div><span class="label">گیرنده</span><p>${escapeHtml(order.delivery.recipient)}</p></div><div><span class="label">شمارهٔ تماس</span><p dir="ltr" style="text-align:right">${escapeHtml(order.delivery.phone)}</p></div><div class="wide"><span class="label">نشانی تحویل</span><p>${escapeHtml(order.delivery.city)}، ${escapeHtml(order.delivery.address)} · کد پستی ${escapeHtml(order.delivery.postal_code)}</p></div></div>` : ''}<div class="summary-row summary-total"><span>${seller ? 'مبلغ محموله‌های شما' : 'مبلغ سفارش'}</span><span class="price">${money(order.total_rials)}</span></div>${order.status === 'pending' && !seller ? `<p><a class="btn" href="#/payment/${order.id}">ادامهٔ پرداخت</a></p>` : ''}${order.demo ? '<small class="muted">پرداخت این سفارش آزمایشی است.</small>' : ''}</article>`;
}

async function renderBuyer(tab, ticket) {
  if (!roleGate('buyer')) return;
  const response = await api('/orders/');
  if (ticket !== state.routeVersion) return;
  const orders = response.orders;
  const paid = orders.filter(order => order.status === 'paid');
  let content;
  if (tab === 'profile') content = profilePanel(false);
  else if (tab === 'orders') content = orders.length ? `<div class="order-list">${orders.map(order => orderCard(order)).join('')}</div>` : empty('هنوز سفارشی ثبت نکرده‌اید', 'با انتخاب محموله‌ها و تکمیل پرداخت، سفارش شما اینجا نمایش داده می‌شود.');
  else content = `<div class="stats-grid"><div class="stat-card"><span class="label">سفارش‌های ثبت‌شده</span><strong>${number.format(paid.length)}</strong></div><div class="stat-card"><span class="label">محصول در سبد</span><strong>${number.format(state.cartCount)}</strong></div><div class="stat-card"><span class="label">جمع خریدها</span><strong class="price">${money(paid.reduce((sum, order) => sum + order.total_rials, 0))}</strong></div></div><div class="section-heading"><h2>آخرین سفارش‌ها</h2><a class="text-button" href="#/buyer/orders">همهٔ سفارش‌ها</a></div>${orders.length ? `<div class="order-list">${orders.slice(0, 3).map(order => orderCard(order)).join('')}</div>` : empty('برای اولین خرید آماده‌اید؟', 'محموله‌های فروشندگان را ببینید و انتخابتان را به سبد اضافه کنید.')} `;
  shell(`${heading('پنل خریدار', `${escapeHtml(state.user.name)}، خوش آمدید.`, '<a class="btn" href="#/cart">سبد خرید</a>')}${dashboardTabs('buyer', tab)}${content}`, 'buyer');
}

function profilePanel(seller) {
  const user = state.user;
  const fields = [['نام و نام خانوادگی', user.name], ['شمارهٔ همراه', user.phone], ['ایمیل', user.email], ['نوع حساب', seller ? 'فروشنده' : 'خریدار']];
  if (seller) fields.push(['نام فروشگاه', user.store_name], ['شهر', user.city], ['شبای ثبت‌شده', user.iban_masked]);
  return `<section class="panel"><div class="profile-grid">${fields.map(([label, value]) => `<div><span class="label">${label}</span><p class="account-value">${escapeHtml(value)}</p></div>`).join('')}</div>${state.demo ? '<div class="note warning">تأیید ایمیل، هویت و مالکیت حساب بانکی در این محیط آزمایشی متصل نشده است.</div>' : ''}</section>`;
}

async function renderSeller(tab, ticket) {
  if (!roleGate('seller')) return;
  const data = await api('/seller/');
  if (ticket !== state.routeVersion) return;
  state.user = data.profile;
  const available = data.listings.filter(item => item.state === 'available');
  const revenue = data.orders.reduce((sum, order) => sum + order.total_rials, 0);
  const labels = { available: 'آمادهٔ فروش', reserved: 'در انتظار پرداخت', sold: 'فروخته‌شده', withdrawn: 'برداشته‌شده' };
  const table = data.listings.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>محموله</th><th>وزن</th><th>عیار</th><th>قیمت محاسبه‌شده</th><th>وضعیت</th><th>عملیات</th></tr></thead><tbody>${data.listings.map(item => `<tr><td>${kindLabel(item.kind)}</td><td>${number.format(item.weight)} گرم</td><td>${number.format(item.purity)}</td><td class="price">${money(item.price_rials)}</td><td><span class="pill ${item.state === 'available' ? 'green' : ''}">${labels[item.state]}</span></td><td>${item.state === 'available' ? `<button class="text-button" data-action="withdraw" data-id="${item.id}">برداشتن آگهی</button>` : '—'}</td></tr>`).join('')}</tbody></table></div>` : empty('اولین محموله را ثبت کنید', 'وزن، عیار و نوع نقره را مشخص کنید؛ سامانه قیمت را محاسبه می‌کند.', '/seller/new', 'ثبت محموله');
  let content;
  if (tab === 'profile') content = profilePanel(true);
  else if (tab === 'sales') content = data.orders.length ? `<div class="order-list">${data.orders.map(order => orderCard(order, true)).join('')}</div>` : empty('هنوز فروشی ثبت نشده است', 'پس از تأیید پرداخت، اطلاعات گیرنده و محموله‌های فروخته‌شده در این بخش قرار می‌گیرد.', '/seller/listings', 'محموله‌های من');
  else if (tab === 'listings') content = table;
  else content = `<div class="stats-grid"><div class="stat-card"><span class="label">محمولهٔ آماده فروش</span><strong>${number.format(available.length)}</strong></div><div class="stat-card"><span class="label">فروش موفق</span><strong>${number.format(data.orders.length)}</strong></div><div class="stat-card"><span class="label">مبلغ فروش</span><strong class="price">${money(revenue)}</strong></div></div><div class="section-heading"><h2>محموله‌های فروشگاه</h2><a class="text-button" href="#/seller/sales">فروش و ارسال</a></div>${table}`;
  shell(`${heading('پنل فروشنده', escapeHtml(state.user.store_name), '<a class="btn" href="#/seller/new">' + icon('plus', 18) + 'ثبت محمولهٔ جدید</a>')}${dashboardTabs('seller', tab)}${content}`, 'seller');
}

async function renderNewListing(ticket) {
  if (!roleGate('seller')) return;
  const market = await api('/market/');
  if (ticket !== state.routeVersion) return;
  state.rate = market.rate;
  shell(`${heading('ثبت محمولهٔ نقره', 'هر آگهی برای فروش کل وزن اعلام‌شده ثبت می‌شود.', '<a class="btn secondary" href="#/seller/listings">بازگشت به محموله‌ها</a>')}<div class="cart-layout"><section class="panel"><form data-form="listing"><div class="form-grid"><div class="field"><label for="listing-kind">نوع نقره</label><select id="listing-kind" name="kind"><option value="grain">ساچمه</option><option value="melted">آب‌شده</option></select></div>${field('city', 'شهر ارسال', 'text', { value: state.user.city })}<div class="field"><label for="listing-weight">وزن محموله به گرم</label><input id="listing-weight" name="weight" type="number" min="0.001" max="100000" step="0.001" required placeholder="مثلاً ۱۰۰"></div><div class="field"><label for="listing-purity">عیار در هزار</label><input id="listing-purity" name="purity" type="number" min="1" max="1000" step="1" value="999" required></div><div class="field full"><label for="listing-description">توضیحات محموله</label><textarea id="listing-description" name="description" maxlength="1500" placeholder="شرایط بسته‌بندی و مشخصات محموله"></textarea></div></div><div class="note">قیمت را سامانه از نرخ مرجع، وزن و عیار محاسبه می‌کند. فروشنده مبلغی وارد نمی‌کند.</div><button class="btn" type="submit">ثبت و انتشار محموله</button></form></section><aside class="panel summary"><h2>برآورد قیمت محموله</h2><span class="label">نرخ هر گرم نقرهٔ ۹۹۹</span><p class="price" style="margin:8px 0">${money(state.rate.rial_per_gram)}</p>${priceStatus(state.rate)}<div class="summary-row summary-total"><span>قیمت محاسبه‌شده</span><strong id="listing-estimate">—</strong></div><p class="form-help">نرخ مرجع × وزن به گرم × عیار ÷ ۹۹۹</p><p class="form-help">مبلغ نهایی در تأیید خرید محاسبه می‌شود.</p></aside></div>`, 'seller');
}

async function renderCart(ticket) {
  if (!roleGate('buyer')) return;
  const data = await api('/cart/');
  if (ticket !== state.routeVersion) return;
  state.cartCount = data.items.length;
  const valid = data.items.length > 0 && data.items.every(item => item.state === 'available') && data.rate.fresh;
  const content = !data.items.length ? empty('سبد خرید شما خالی است', 'از میان محموله‌های ساچمه و آب‌شده انتخاب کنید. سبد شما در حساب کاربری نگهداری می‌شود.') : `<div class="cart-layout"><section class="cart-items">${data.items.map(item => `<article class="cart-row"><img class="cart-thumb" src="${imageFor(item.kind)}" alt="تصویر نمونهٔ محموله"><div class="cart-info"><h3>${kindLabel(item.kind)}</h3><p>${escapeHtml(item.seller.name)} · ${escapeHtml(item.city)}</p><div class="specs"><span>${number.format(item.weight)} گرم</span><span>عیار ${number.format(item.purity)}</span></div>${item.state !== 'available' ? '<span class="pill red">این محموله فعلاً قابل خرید نیست</span>' : ''}<button class="remove" data-action="remove-cart" data-id="${item.id}">حذف از سبد خرید</button></div><div class="cart-price"><strong class="price">${money(item.price_rials)}</strong><small class="muted">قیمت کل محموله</small></div></article>`).join('')}<a class="text-button" href="#/products">ادامهٔ انتخاب محصولات</a></section><aside class="panel summary"><h2>خلاصهٔ سبد خرید</h2><div class="summary-row"><span>تعداد محموله‌ها</span><span>${number.format(data.items.length)}</span></div><div class="summary-row"><span>کارمزد سامانه در این نسخه</span><span>صفر</span></div><div class="summary-row summary-total"><span>جمع مبلغ</span><strong class="price">${money(data.total_rials)}</strong></div>${valid ? '<a class="btn full" href="#/checkout">تأیید نهایی و پرداخت</a>' : '<button class="btn full" disabled>تأیید نهایی و پرداخت</button>'}<div class="form-help">در مرحلهٔ بعد، مشخصات گیرنده و نشانی تحویل را وارد می‌کنید.</div>${!data.rate.fresh ? '<div class="note warning">دریافت نرخ تازه برای ادامهٔ خرید لازم است.</div>' : ''}<div class="note">انتخاب در سبد، محموله را رزرو نمی‌کند. پس از ثبت اطلاعات گیرنده، محموله برای پرداخت ۱۰ دقیقه رزرو می‌شود.</div></aside></div>`;
  shell(`${heading('سبد خرید', 'انتخاب‌هایتان را بررسی کنید و سپس وارد مرحلهٔ اطلاعات تحویل شوید.')}${content}`, 'buyer');
}

async function renderCheckout(ticket) {
  if (!roleGate('buyer')) return;
  const data = await api('/cart/');
  if (ticket !== state.routeVersion) return;
  if (!data.items.length || !data.rate.fresh || data.items.some(item => item.state !== 'available')) { go('/cart'); return; }
  const draft = state.deliveryDraft;
  if (!state.checkoutKey) state.checkoutKey = crypto.randomUUID();
  shell(`${heading('اطلاعات گیرنده', 'پس از ثبت نشانی، وارد صفحهٔ پرداخت می‌شوید.')}<div class="steps"><span>سبد خرید</span><span class="current">اطلاعات تحویل</span><span>پرداخت</span><span>ثبت سفارش</span></div><div class="cart-layout"><section class="panel"><form data-form="checkout" data-listings="${escapeHtml(JSON.stringify(data.items.map(item => item.id)))}" data-total="${data.total_rials}" data-rate="${data.rate.id}"><div class="form-grid">${field('recipient', 'نام و نام خانوادگی گیرنده', 'text', { value: draft.recipient || state.user.name, autocomplete: 'name' })}${field('phone', 'شمارهٔ همراه گیرنده', 'tel', { value: draft.phone || state.user.phone, ltr: true, maxlength: 11, autocomplete: 'tel' })}${field('city', 'شهر تحویل', 'text', { value: draft.city || '', autocomplete: 'address-level2' })}${field('postal_code', 'کد پستی ده‌رقمی', 'text', { value: draft.postal_code || '', ltr: true, maxlength: 10, autocomplete: 'postal-code' })}<div class="field full"><label for="delivery-address">نشانی کامل، پلاک و واحد</label><textarea id="delivery-address" name="address" required minlength="10" maxlength="1000" autocomplete="street-address">${escapeHtml(draft.address || '')}</textarea></div></div><div class="note">اطلاعات تحویل پس از تأیید پرداخت، فقط در اختیار فروشندگان محموله‌های سفارش شما قرار می‌گیرد.</div><button class="btn" type="submit">ثبت اطلاعات و رفتن به پرداخت</button><a class="text-button" style="margin-right:15px" href="#/cart">بازگشت به سبد</a></form></section><aside class="panel summary"><h2>مرور سفارش</h2>${data.items.map(item => `<div class="summary-row"><span>${kindLabel(item.kind)} · ${number.format(item.weight)} گرم</span><span class="price">${money(item.price_rials)}</span></div>`).join('')}<div class="summary-row summary-total"><span>مبلغ قابل پرداخت</span><strong class="price">${money(data.total_rials)}</strong></div><p class="form-help">مبلغ در سرور دوباره محاسبه می‌شود. تغییر نرخ، نیاز به تأیید دوباره دارد.</p></aside></div>`, 'buyer');
}

async function renderPayment(id, ticket) {
  if (!roleGate('buyer')) return;
  const response = await api(`/payments/${id}/`);
  if (ticket !== state.routeVersion) return;
  const order = response.order;
  if (order.status === 'paid') { state.checkoutKey = null; await refreshAccount(); go('/buyer/orders'); return; }
  const pending = order.status === 'pending';
  shell(`${heading('پرداخت سفارش', 'مرحلهٔ آخر پیش از ثبت خرید')}<section class="panel payment-panel"><div class="payment-amount"><span class="pill amber">پرداخت آزمایشی</span><h2 style="margin-top:17px">سفارش ${escapeHtml(order.number)}</h2><strong class="price">${money(order.total_rials)}</strong></div>${pending ? `<div class="note warning">این صفحه شبیه‌ساز پرداخت است. شمارهٔ کارت یا اطلاعات بانکی وارد نکنید. هیچ وجهی جابه‌جا نمی‌شود.</div><div class="summary-row"><span>گیرنده</span><span>${escapeHtml(order.delivery.recipient)}</span></div><div class="summary-row"><span>شهر تحویل</span><span>${escapeHtml(order.delivery.city)}</span></div><div class="progress-expiry" data-expiry="${escapeHtml(order.expires_at)}">در حال محاسبهٔ زمان رزرو…</div><div class="payment-actions"><button class="btn" data-action="payment" data-id="${order.id}" data-result="success">شبیه‌سازی پرداخت موفق</button><button class="btn secondary" data-action="payment" data-id="${order.id}" data-result="cancel">لغو پرداخت و بازگشت به سبد</button></div>` : `<div class="note warning">${order.status === 'expired' ? 'مهلت رزرو تمام شده است. برای پرداخت، قیمت و سبد را دوباره تأیید کنید.' : 'پرداخت لغو شده و رزرو محموله‌ها آزاد شده است.'}</div><a class="btn full" href="#/cart">بازگشت به سبد خرید</a>`}</section>`, 'buyer');
  updateCountdown();
}

function updateCountdown() {
  const element = document.querySelector('[data-expiry]');
  if (!element) return;
  const seconds = Math.max(0, Math.floor((new Date(element.dataset.expiry).getTime() - Date.now()) / 1000));
  element.textContent = seconds ? `زمان باقی‌ماندهٔ رزرو: ${number.format(Math.floor(seconds / 60))} دقیقه و ${number.format(seconds % 60)} ثانیه` : 'مهلت رزرو پایان یافت. به سبد برگردید و دوباره تأیید کنید.';
  if (!seconds) document.querySelector('[data-result="success"]')?.setAttribute('disabled', '');
}

async function renderNotices(ticket) {
  if (!state.user) { go('/buyer/login'); return; }
  const response = await api('/notifications/');
  if (ticket !== state.routeVersion) return;
  state.notices = response.notifications;
  shell(`${heading('اعلان‌های من', 'خبر ثبت سفارش، فروش و ارسال محموله‌های شما')}<section class="panel">${state.notices.length ? state.notices.map(item => `<article class="notification"><span class="notification-icon">${icon(item.title.includes('ارسال') ? 'box' : 'bell')}</span><div><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.message)}</p><time>${date(item.created_at)}</time><p><a class="text-button" href="#/${state.user.role === 'seller' ? 'seller/sales' : 'buyer/orders'}">مشاهدهٔ سفارش‌ها</a></p></div></article>`).join('') : '<p class="muted">هنوز اعلانی ندارید. اعلان‌های مربوط به سفارش‌ها در این بخش ظاهر می‌شوند.</p>'}</section>`, 'notifications');
  await api('/notifications/read/', { method: 'POST' });
}

function renderAbout() {
  shell(`${heading('دربارهٔ نُقره', 'بازار محموله‌های نقره با قیمت روشن و تحویل فیزیکی')}<div class="about-grid"><section class="panel about-copy"><h2>از فروشنده تا خریدار</h2><p>نُقره برای خرید و فروش محموله‌های ساچمه و نقرهٔ آب‌شده طراحی شده است. فروشنده وزن و عیار را ثبت می‌کند؛ قیمت بر مبنای نرخ مرجع محاسبه می‌شود و خریدار محموله را به‌صورت فیزیکی دریافت می‌کند.</p><p>در خانه، نرخ و زمان به‌روزرسانی را می‌بینید. پس از انتخاب محموله‌ها و تأیید سبد، نشانی تحویل گرفته می‌شود و پرداخت انجام می‌شود. با تأیید پرداخت، محموله از فهرست فروش خارج و اطلاعات لازم برای ارسال در اختیار دو طرف قرار می‌گیرد.</p><div class="note">نرخ مبنا از <a href="https://nerkhara.com/en/api/" target="_blank" rel="noopener">نرخ‌آرا</a> دریافت می‌شود. دادهٔ این منبع تقریباً هر ده دقیقه تازه می‌شود. قیمت محموله برابر نرخ هر گرم نقرهٔ ۹۹۹ × وزن × عیار ÷ ۹۹۹ است.</div>${state.demo ? '<div class="note warning">این نسخه برای بررسی تجربهٔ کاربری و آموزش آماده شده است. پرداخت، تسویهٔ بانکی، احراز هویت و پیامک واقعی هنوز متصل نشده‌اند. اعلان‌های داخل پنل فعال‌اند.</div>' : ''}</section><img src="/static/assets/melted.jpg" alt="تصویر نمونهٔ نقرهٔ خام"></div><section class="panel faq"><h2>پرسش‌های رایج</h2><details><summary>آیا فروشنده قیمت را تعیین می‌کند؟</summary><p>فروشنده نوع، وزن و عیار را ثبت می‌کند. سامانه قیمت را از نرخ مرجع محاسبه می‌کند. در این نسخه کارمزد سامانه صفر در نظر گرفته شده است.</p></details><details><summary>محموله از چه زمانی رزرو می‌شود؟</summary><p>پس از تأیید سبد و ثبت اطلاعات گیرنده، برای پرداخت ده دقیقه رزرو می‌شود. لغو یا پایان مهلت، رزرو را آزاد می‌کند.</p></details><details><summary>اطلاعات فروشنده را کجا می‌بینم؟</summary><p>پس از پرداخت موفق، در جزئیات سفارش شمارهٔ تماس فروشنده و سپس کد رهگیری ارسال نمایش داده می‌شود.</p></details><details><summary>نمودار قیمت چه داده‌ای دارد؟</summary><p>در حالت متصل، نرخ‌های دریافت‌شده در همین سامانه ذخیره و رسم می‌شوند. در نصب نمایشی، تاریخچهٔ نمونه با برچسب مشخص نمایش داده می‌شود.</p></details></section><p class="form-help">تصاویر محموله‌ها در این نسخه نمونه‌اند. منابع تصاویر: PropertyRoom و Brasil Escola. عکس واقعی هر محموله در مرحلهٔ توسعهٔ بارگذاری تصویر اضافه می‌شود.</p>`, 'about');
}

async function refreshAccount() {
  if (!state.user) { state.cartCount = 0; state.notices = []; return; }
  const requests = [api('/notifications/')];
  if (state.user.role === 'buyer') requests.push(api('/cart/'));
  const results = await Promise.all(requests);
  state.notices = results[0].notifications;
  state.cartCount = results[1]?.items.length || 0;
}

async function renderRoute(options = {}) {
  const previousScroll = window.scrollY;
  const ticket = ++state.routeVersion;
  document.querySelector('#modal-root').innerHTML = '';
  const path = route();
  document.title = `${path.includes('cart') ? 'سبد خرید' : path.includes('seller') ? 'پنل فروشندگان' : path.includes('buyer') ? 'پنل خریداران' : 'بازار آنلاین نقره'} | نُقره`;
  shell('<div class="loading" role="status">در حال دریافت اطلاعات…</div>');
  try {
    if (path === '/home' || path === '/') await loadCatalog(true, ticket);
    else if (path === '/products') await loadCatalog(false, ticket);
    else if (/^\/(buyer|seller)\/(login|register)$/.test(path)) {
      const [, role, action] = path.split('/'); renderAuth(role, action === 'register');
    } else if (path === '/seller/new') await renderNewListing(ticket);
    else if (/^\/seller\/(dashboard|listings|sales|profile)$/.test(path)) await renderSeller(path.split('/')[2], ticket);
    else if (/^\/buyer\/(dashboard|orders|profile)$/.test(path)) await renderBuyer(path.split('/')[2], ticket);
    else if (path === '/cart') await renderCart(ticket);
    else if (path === '/checkout') await renderCheckout(ticket);
    else if (/^\/payment\/\d+$/.test(path)) await renderPayment(Number(path.split('/')[2]), ticket);
    else if (path === '/notifications') await renderNotices(ticket);
    else if (path === '/about') renderAbout();
    else shell(empty('صفحه پیدا نشد', 'از منوی اصلی صفحهٔ موردنظر را انتخاب کنید.', '/home', 'بازگشت به خانه'));
  } catch (error) {
    if (ticket !== state.routeVersion) return;
    shell(`<div class="empty"><h2>دریافت اطلاعات کامل نشد</h2><p>${escapeHtml(error.message)}</p><button class="btn" data-action="retry">تلاش دوباره</button></div>`);
  }
  if (ticket === state.routeVersion) window.scrollTo({ top: options.preserveScroll ? previousScroll : 0, behavior: 'instant' });
}

async function logOut(destination = '/home') {
  await api('/logout/', { method: 'POST' });
  state.user = null; state.cartCount = 0; state.notices = []; state.checkoutKey = null; state.deliveryDraft = {};
  await api('/session/');
  go(destination);
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const action = button.dataset.action;
  if (action === 'open-menu' || action === 'close-menu') {
    document.querySelector('.sidebar')?.classList.toggle('open', action === 'open-menu');
    document.querySelector('.mobile-overlay')?.classList.toggle('open', action === 'open-menu');
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) sidebar.inert = action !== 'open-menu';
    return;
  }
  if (action === 'close-modal') { document.querySelector('#modal-root').innerHTML = ''; return; }
  if (action === 'retry') { renderRoute(); return; }
  if (action === 'filter') { state.filter = button.dataset.value; renderRoute(); return; }
  if (action === 'period') { state.period = button.dataset.value; renderRoute(); return; }
  button.disabled = true;
  try {
    if (action === 'logout') await logOut();
    if (action === 'switch-role') await logOut(`/${button.dataset.role}/login`);
    if (action === 'demo-login') {
      const role = button.dataset.role;
      const response = await api('/login/', { method: 'POST', body: { role, phone: role === 'seller' ? '09120000002' : '09120000001', password: 'SilverDemo!2026' } });
      state.user = response.user;
      await refreshAccount(); go(panelRoute());
    }
    if (action === 'add-cart') {
      if (!state.user) { go('/buyer/login'); return; }
      if (state.user.role !== 'buyer') { toast('برای خرید با حساب خریدار وارد شوید.'); return; }
      const result = await api(`/cart/${button.dataset.id}/`, { method: 'POST' });
      state.cartCount = result.count;
      toast('محموله در سبد شما قرار گرفت. می‌توانید انتخاب محصولات را ادامه دهید.');
      document.querySelector('#modal-root').innerHTML = '';
      await renderRoute({ preserveScroll: true });
    }
    if (action === 'remove-cart') {
      await api(`/cart/${button.dataset.id}/`, { method: 'DELETE' });
      state.checkoutKey = null;
      toast('محموله از سبد برداشته شد.'); await renderRoute();
    }
    if (action === 'withdraw') {
      if (!confirm('آگهی این محموله از فهرست فروش برداشته شود؟')) return;
      await api(`/products/${button.dataset.id}/`, { method: 'DELETE' });
      toast('آگهی برداشته شد.'); await renderRoute();
    }
    if (action === 'product-detail') {
      const response = await api(`/products/${button.dataset.id}/`);
      const item = response.listing;
      const canBuy = item.state === 'available' && (!state.user || state.user.role === 'buyer');
      document.querySelector('#modal-root').innerHTML = `<div class="modal-shade"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-head"><h2 id="modal-title">${kindLabel(item.kind)}</h2><button class="icon-button" data-action="close-modal" aria-label="بستن">${icon('close')}</button></div><img src="${imageFor(item.kind)}" alt="تصویر نمونهٔ محموله"><p class="seller-name">${icon('store')} ${escapeHtml(item.seller.name)} · ${escapeHtml(item.city)}</p><div class="specs"><span>${number.format(item.weight)} گرم</span><span>عیار ${number.format(item.purity)}</span><span>فروش کل محموله</span></div><p>${escapeHtml(item.description || 'توضیح اضافه‌ای برای این محموله ثبت نشده است.')}</p><div class="summary-row summary-total"><span>قیمت محاسبه‌شده</span><strong class="price">${money(item.price_rials)}</strong></div>${canBuy ? `<button class="btn full" data-action="add-cart" data-id="${item.id}">افزودن به سبد خرید</button>` : ''}</section></div>`;
      document.querySelector('.modal [data-action="close-modal"]').focus();
    }
    if (action === 'payment') {
      await api(`/payments/${button.dataset.id}/`, { method: 'POST', body: { action: button.dataset.result } });
      state.checkoutKey = null;
      await refreshAccount();
      toast(button.dataset.result === 'success' ? 'پرداخت آزمایشی تأیید و سفارش ثبت شد.' : 'پرداخت لغو شد؛ محموله‌ها آزاد شدند.');
      go(button.dataset.result === 'success' ? '/buyer/orders' : '/cart');
    }
  } catch (error) { toast(error.message); }
  finally { if (button.isConnected) button.disabled = false; }
});

document.addEventListener('submit', async event => {
  const form = event.target.closest('form[data-form]');
  if (!form) return;
  event.preventDefault();
  if (!form.reportValidity()) return;
  const data = Object.fromEntries(new FormData(form));
  const action = form.dataset.form;
  if (action === 'search') { state.query = data.q; renderRoute(); return; }
  form.querySelector('.form-error')?.remove();
  const submit = form.querySelector('[type="submit"]');
  const original = submit.textContent;
  submit.disabled = true; submit.textContent = 'در حال ثبت…';
  try {
    if (action === 'auth') {
      const response = await api(form.dataset.register === 'true' ? '/register/' : '/login/', { method: 'POST', body: { ...data, role: form.dataset.role } });
      state.user = response.user; state.checkoutKey = null;
      await refreshAccount(); go(panelRoute());
    }
    if (action === 'listing') {
      await api('/products/', { method: 'POST', body: data });
      toast('محموله منتشر شد و در فهرست فروش قرار گرفت.'); go('/seller/listings');
    }
    if (action === 'checkout') {
      state.deliveryDraft = data;
      const result = await api('/checkout/', { method: 'POST', body: { ...data, key: state.checkoutKey, expected_total: Number(form.dataset.total), rate_id: Number(form.dataset.rate), listing_ids: JSON.parse(form.dataset.listings) } });
      go(`/payment/${result.order.id}`);
    }
    if (action === 'ship') {
      await api(`/orders/${form.dataset.line}/ship/`, { method: 'POST', body: data });
      toast('کد رهگیری برای خریدار ثبت شد.'); renderRoute();
    }
  } catch (error) {
    if (action === 'checkout' && error.status === 409) {
      state.checkoutKey = null;
      toast(error.message); await renderRoute();
    } else {
      const message = document.createElement('div');
      message.className = 'form-error'; message.setAttribute('role', 'alert'); message.textContent = error.message;
      form.prepend(message);
    }
  } finally {
    if (submit.isConnected) { submit.disabled = false; submit.textContent = original; }
  }
});

document.addEventListener('change', event => {
  if (event.target.id === 'sort') { state.sort = event.target.value; renderRoute(); }
});

document.addEventListener('input', event => {
  if (!['listing-weight', 'listing-purity'].includes(event.target.id)) return;
  const weight = Number(document.querySelector('#listing-weight')?.value);
  const purity = Number(document.querySelector('#listing-purity')?.value);
  const estimate = document.querySelector('#listing-estimate');
  if (estimate) estimate.innerHTML = weight > 0 && purity > 0 && state.rate?.available ? money(Math.round(state.rate.rial_per_gram * weight * purity / 999)) : '—';
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') document.querySelector('#modal-root').innerHTML = '';
  if (event.key === 'Tab' && document.querySelector('.modal')) {
    const elements = [...document.querySelectorAll('.modal button,.modal a,.modal input')];
    const first = elements[0], last = elements.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});

window.addEventListener('hashchange', renderRoute);
window.addEventListener('resize', () => {
  const sidebar = document.querySelector('.sidebar');
  if (sidebar) sidebar.inert = window.matchMedia('(max-width:850px)').matches && !sidebar.classList.contains('open');
});
setInterval(updateCountdown, 1000);
setInterval(async () => {
  if (document.hidden || !state.user) return;
  try {
    const response = await api('/notifications/');
    const previous = new Set(state.notices.map(item => item.id));
    const fresh = response.notifications.find(item => !previous.has(item.id) && !item.is_read);
    state.notices = response.notifications;
    const link = document.querySelector('.top-actions a[href="#/notifications"]');
    if (link) {
      link.querySelector('.count')?.remove();
      const count = state.notices.filter(item => !item.is_read).length;
      if (count) {
        const badge = document.createElement('span');
        badge.className = 'count';
        badge.textContent = number.format(count);
        link.append(badge);
      }
    }
    if (fresh) {
      toast(fresh.title);
      if (route() === '/seller/dashboard' || route() === '/seller/sales' || route() === '/buyer/orders') renderRoute();
    }
  } catch { /* The next poll retries after temporary network failures. */ }
}, 15000);

setInterval(async () => {
  if (document.hidden || !['/home', '/products'].includes(route())) return;
  if (document.querySelector('#modal-root').children.length) return;
  try {
    const response = await api('/market/');
    if (response.rate.id !== state.rate?.id || response.rate.fresh !== state.rate?.fresh) renderRoute();
  } catch { /* Existing data retains its visible timestamp. */ }
}, 60000);

async function start() {
  try {
    const response = await api('/session/');
    state.user = response.user; state.demo = response.demo_mode;
    await refreshAccount(); await renderRoute();
  } catch (error) {
    shell(`<div class="empty"><h1>اتصال به سرور برقرار نشد</h1><p>${escapeHtml(error.message)}</p><button class="btn" data-action="retry">تلاش دوباره</button></div>`);
  }
}

start();

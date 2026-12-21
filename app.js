import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  increment,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCw8KSWMgLOIbQF7Zpm5exa1Y5lRDy9Rhs",
  authDomain: "gerenciamento-de-vendas-3d.firebaseapp.com",
  projectId: "gerenciamento-de-vendas-3d",
  storageBucket: "gerenciamento-de-vendas-3d.firebasestorage.app",
  messagingSenderId: "213141621351",
  appId: "1:213141621351:web:c421198e9447a807aaa2c2",
  measurementId: "G-Z6YLXH5R9J",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const COL_VENDAS = "vendas_3d";
const COL_CATALOGO = "catalogo_3d";
const PUBLIC_SALES_DOC = doc(db, "metricas_publicas", "resumo");
const ADMIN_VISITS_DOC = doc(db, "metricas_admin", "acessos");
const VISIT_SESSION_KEY = "nucleo3d_visit_counted_v1";

const DEFAULT_VALOR_HORA_ENERGIA = 1.5;

const $ = (id) => document.getElementById(id);

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtMoney = (v) => brl.format(Number.isFinite(v) ? v : 0);
const fmtPct = (v) =>
  `${(Number.isFinite(v) ? v : 0).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;

function readNum(id) {
  const el = $(id);
  if (!el) return 0;
  const n = parseFloat(String(el.value ?? "").trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function readInt(id) {
  const n = Math.floor(readNum(id));
  return Number.isFinite(n) ? n : 0;
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function safeImageUrl(url) {
  try {
    const u = new URL(String(url || "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

const PLACEHOLDER_IMG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <rect width="400" height="300" fill="#eaf0f7"/>
      <text x="200" y="155" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#5a6d82">Sem imagem</text>
    </svg>`
  );

let toastTimer = null;
function toast(message, isError = false) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}

function showError(id, message) {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.hidden = !message;
}

function calcularCustosUnitario({
  peso = 0,
  precoRolo = 0,
  horas = 0,
  valorHoraEnergia = DEFAULT_VALOR_HORA_ENERGIA,
  extras = 0,
  taxaPct = 0,
  precoVenda = 0,
}) {
  const custoFilamento = (peso / 1000) * precoRolo;
  const custoEnergia = horas * valorHoraEnergia;
  const custoTaxa = precoVenda * (taxaPct / 100);
  const custoTotal = custoFilamento + custoEnergia + extras + custoTaxa;
  const lucro = precoVenda - custoTotal;
  const margem = precoVenda > 0 ? (lucro / precoVenda) * 100 : 0;
  return { custoFilamento, custoEnergia, custoTaxa, custoTotal, lucro, margem };
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

const state = {
  user: null,
  vendas: [],
  catalogo: [],
  filters: { query: "", material: "", stock: "all" },
  unsubVendas: null,
  unsubCatalogo: null,
  unsubPublicSales: null,
  unsubAdminVisits: null,
  savingVenda: false,
  savingCatalogo: false,
  editingProductId: null,
};

/* ---------- Auth & Abas ---------- */
function openLoginScreen() {
  showError("login-error", "");
  if ($("app")) $("app").hidden = true;
  if ($("login-screen")) $("login-screen").hidden = false;
  $("login-email")?.focus();
}

function closeLoginScreen() {
  showError("login-error", "");
  if ($("login-screen")) $("login-screen").hidden = true;
  if ($("app")) $("app").hidden = false;
  switchTab("catalogo");
}

function setAdminMode(isAdmin) {
  const vitrineAtivo = $("vitrine-btn")?.getAttribute("aria-pressed") === "true";
  document.body.classList.toggle("vitrine", !isAdmin || vitrineAtivo);

  document.querySelectorAll("[data-admin-only]").forEach((el) => {
    el.hidden = !isAdmin;
  });

  if ($("open-login-btn")) $("open-login-btn").hidden = isAdmin;
  if ($("logout-btn")) $("logout-btn").hidden = !isAdmin;
  if ($("user-email")) $("user-email").hidden = !isAdmin;

  if (!isAdmin) {
    exitEditMode();
    switchTab("catalogo");
  }
}

$("open-login-btn")?.addEventListener("click", openLoginScreen);
$("back-catalog-btn")?.addEventListener("click", closeLoginScreen);

$("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("login-error", "");
  const email = $("login-email")?.value.trim() || "";
  const password = $("login-password")?.value || "";
  if (!email || !password) return showError("login-error", "Preencha e-mail e senha.");

  const btn = $("login-btn");
  if (btn) { btn.disabled = true; btn.textContent = "Entrando…"; }
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showError("login-error", `Erro ao entrar (${err.code || err.message}).`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = "Entrar"; }
  }
});

$("logout-btn")?.addEventListener("click", async () => {
  try {
    await signOut(auth);
    toast("Sessão encerrada.");
  } catch (err) {
    toast(`Erro ao sair: ${err.code || err.message}`, true);
  }
});

function switchTab(name) {
  if (name === "vendas" && !state.user) name = "catalogo";
  document.querySelectorAll(".tab").forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    const active = panel.id === `tab-${name}`;
    panel.classList.toggle("active", active);
    panel.hidden = !active;
  });
}

document.querySelectorAll(".tab").forEach((btn) =>
  btn.addEventListener("click", () => switchTab(btn.dataset.tab))
);

/* ---------- Contadores: Vendas público | Acessos ADM ---------- */
function startPublicSalesCounterListener() {
  if (state.unsubPublicSales) return;
  state.unsubPublicSales = onSnapshot(
    PUBLIC_SALES_DOC,
    (snap) => {
      const sales = Number(snap.data()?.vendasRealizadas) || 0;
      if ($("public-sales-count")) {
        $("public-sales-count").textContent = sales.toLocaleString("pt-BR");
      }
    },
    () => {
      if ($("public-sales-count")) $("public-sales-count").textContent = "0";
    }
  );
}

function startAdminVisitsListener() {
  if (state.unsubAdminVisits) return;
  state.unsubAdminVisits = onSnapshot(
    ADMIN_VISITS_DOC,
    (snap) => {
      const visits = Number(snap.data()?.visitas) || 0;
      if ($("admin-visits-count")) {
        $("admin-visits-count").textContent = visits.toLocaleString("pt-BR");
      }
    },
    () => {
      if ($("admin-visits-count")) $("admin-visits-count").textContent = "—";
    }
  );
}

function stopAdminVisitsListener() {
  if (state.unsubAdminVisits) {
    state.unsubAdminVisits();
    state.unsubAdminVisits = null;
  }
  if ($("admin-visits-count")) $("admin-visits-count").textContent = "—";
}

async function trackVisitOncePerSession() {
  if (sessionStorage.getItem(VISIT_SESSION_KEY)) return;
  sessionStorage.setItem(VISIT_SESSION_KEY, "1");

  try {
    await updateDoc(ADMIN_VISITS_DOC, {
      visitas: increment(1),
      atualizadoEm: serverTimestamp(),
    });
  } catch (err) {
    if (err?.code === "not-found" && auth.currentUser) {
      await setDoc(
        ADMIN_VISITS_DOC,
        { visitas: 1, atualizadoEm: serverTimestamp() },
        { merge: true }
      ).catch(() => {});
    }
  }
}

/* ---------- Listeners Firestore ---------- */
function startPublicCatalogListener() {
  if (state.unsubCatalogo) return;
  state.unsubCatalogo = onSnapshot(
    collection(db, COL_CATALOGO),
    (snap) => {
      state.catalogo = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}), _ms: toMillis(d.data()?.createdAt) }))
        .sort((a, b) => b._ms - a._ms);
      renderMaterialFilter();
      renderCatalogo();
      renderProductSelect();
      updateSalePreview();
    },
    (err) => {
      if ($("catalog-empty")) {
        $("catalog-empty").textContent = "Não foi possível carregar o catálogo (verifique as regras do Firestore).";
        $("catalog-empty").hidden = false;
      }
      toast(`Erro ao carregar catálogo: ${err.code || err.message}`, true);
    }
  );
}

function startAdminListeners(uid) {
  if (!uid) return;
  if (state.unsubVendas) state.unsubVendas();
  state.unsubVendas = onSnapshot(
    query(collection(db, COL_VENDAS), where("uid", "==", uid)),
    (snap) => {
      state.vendas = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() || {}), _ms: toMillis(d.data()?.createdAt) }))
        .sort((a, b) => b._ms - a._ms);
      renderVendas();
    },
    (err) => {
      toast(`Erro ao carregar vendas: ${err.code || err.message}`, true);
    }
  );
  startAdminVisitsListener();
}

function stopAdminListeners() {
  if (state.unsubVendas) state.unsubVendas();
  state.unsubVendas = null;
  stopAdminVisitsListener();
}

onAuthStateChanged(auth, (user) => {
  state.user = user;
  if ($("login-screen")) $("login-screen").hidden = true;
  if ($("app")) $("app").hidden = false;

  if (user) {
    if ($("user-email")) $("user-email").textContent = user.email || "";
    if ($("login-password")) $("login-password").value = "";
    if ($("vitrine-btn")) $("vitrine-btn").setAttribute("aria-pressed", "false");
    setAdminMode(true);
    startAdminListeners(user.uid);
  } else {
    stopAdminListeners();
    state.vendas = [];
    renderVendas();
    setAdminMode(false);
  }
});

/* ---------- Catálogo & Filtros ---------- */
function renderMaterialFilter() {
  const select = $("catalog-material-filter");
  if (!select) return;
  const materiais = Array.from(new Set(state.catalogo.map((p) => String(p.material || "").trim()).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  const current = state.filters.material;
  select.innerHTML =
    `<option value="">Todos os materiais</option>` +
    materiais.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
  select.value = materiais.includes(current) ? current : "";
  state.filters.material = select.value;
}

function getFilteredCatalog() {
  const q = normalizeText(state.filters.query);
  const materialFilter = normalizeText(state.filters.material);
  const stockFilter = state.filters.stock;

  return state.catalogo.filter((p) => {
    const estoque = Math.max(0, Math.floor(Number(p.estoque) || 0));
    if (stockFilter === "in-stock" && estoque <= 0) return false;
    if (stockFilter === "out-of-stock" && estoque > 0) return false;
    if (materialFilter && normalizeText(p.material) !== materialFilter) return false;
    if (q) {
      const haystack = normalizeText(`${p.nome || ""} ${p.material || ""} ${p.descricao || ""}`);
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

function renderCatalogo() {
  const grid = $("catalog-grid");
  if (!grid) return;
  const hasCatalogItems = state.catalogo.length > 0;
  const filtered = getFilteredCatalog();

  if ($("catalog-empty")) {
    $("catalog-empty").textContent = "Seu catálogo está vazio.";
    $("catalog-empty").hidden = hasCatalogItems;
  }
  if ($("catalog-no-results")) $("catalog-no-results").hidden = !hasCatalogItems || filtered.length > 0;

  grid.innerHTML = filtered
    .map((p) => {
      const estoque = Math.max(0, Math.floor(Number(p.estoque) || 0));
      const semEstoque = estoque <= 0;
      const img = safeImageUrl(p.imagem) || PLACEHOLDER_IMG;

      const r = calcularCustosUnitario({
        peso: Number(p.peso) || 0,
        precoRolo: Number(p.precoRolo) || 0,
        horas: Number(p.horas) || 0,
        valorHoraEnergia: Number(p.valorHoraEnergia ?? DEFAULT_VALOR_HORA_ENERGIA),
        extras: Number(p.extras) || 0,
        taxaPct: Number(p.taxaPct) || 0,
        precoVenda: Number(p.precoSugerido) || 0,
      });
      const custoUnit = Number.isFinite(Number(p.custoTotal)) ? Number(p.custoTotal) : r.custoTotal;
      const lucroUnit = (Number(p.precoSugerido) || 0) - custoUnit;

      return `
        <article class="product-card">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome || "Produto")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='${PLACEHOLDER_IMG}';" />
            <span class="tag">${esc(p.material || "—")}</span>
            <span class="stock-badge ${semEstoque ? "out" : ""}">
              ${semEstoque ? "Esgotado" : `${estoque} un. disponível`}
            </span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${esc(p.nome || "Sem nome")}</h3>
            <p class="product-desc">${esc(p.descricao || "")}</p>
            <div class="product-price-row">
              <div class="product-price">${fmtMoney(Number(p.precoSugerido) || 0)}</div>
              <span class="product-stock-text ${semEstoque ? "out" : ""}">
                ${semEstoque ? "<strong>Sem estoque</strong>" : `Disponível: <strong>${estoque} un.</strong>`}
              </span>
            </div>
            <div class="metrics">
              <div><span>Peso</span><strong>${(Number(p.peso) || 0).toLocaleString("pt-BR")} g</strong></div>
              <div><span>Tempo</span><strong>${(Number(p.horas) || 0).toLocaleString("pt-BR")} h</strong></div>
              <div><span>Custo unit.</span><strong>${fmtMoney(custoUnit)}</strong></div>
              <div><span>Lucro unit.</span><strong class="${lucroUnit >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroUnit)}</strong></div>
            </div>
            <div class="product-actions">
              <button type="button" class="btn btn-secondary btn-sm admin-product-btn" data-action="edit-product" data-id="${esc(p.id)}">Editar</button>
              <button type="button" class="btn btn-danger btn-sm admin-product-btn" data-action="delete-product" data-id="${esc(p.id)}">Excluir</button>
            </div>
          </div>
        </article>`;
    })
    .join("");
}

$("catalog-search")?.addEventListener("input", (e) => { state.filters.query = e.target.value || ""; renderCatalogo(); });
$("catalog-material-filter")?.addEventListener("change", (e) => { state.filters.material = e.target.value || ""; renderCatalogo(); });
$("catalog-stock-filter")?.addEventListener("change", (e) => { state.filters.stock = e.target.value || "all"; renderCatalogo(); });
$("catalog-clear-filters")?.addEventListener("click", () => {
  state.filters = { query: "", material: "", stock: "all" };
  if ($("catalog-search")) $("catalog-search").value = "";
  if ($("catalog-material-filter")) $("catalog-material-filter").value = "";
  if ($("catalog-stock-filter")) $("catalog-stock-filter").value = "all";
  renderCatalogo();
});

$("catalog-grid")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || !state.user) return;
  const produto = state.catalogo.find((p) => p.id === btn.dataset.id);
  if (!produto) return;

  if (btn.dataset.action === "edit-product") startEditProduct(produto);
  if (btn.dataset.action === "delete-product") {
    if (!window.confirm(`Excluir "${produto.nome || "este item"}" do catálogo?`)) return;
    try {
      await deleteDoc(doc(db, COL_CATALOGO, produto.id));
      toast("Produto removido do catálogo.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.code || err.message}`, true);
    }
  }
});

/* ---------- Cadastro / Edição Admin ---------- */
function readCatalogForm() {
  return {
    nome: $("cat-nome")?.value.trim() || "",
    material: $("cat-material")?.value.trim() || "",
    estoque: readInt("cat-estoque"),
    peso: readNum("cat-peso"),
    precoRolo: readNum("cat-rolo"),
    horas: readNum("cat-horas"),
    valorHoraEnergia: readNum("cat-valor-hora-energia"),
    extras: readNum("cat-extras"),
    taxaPct: readNum("cat-taxa"),
    precoSugerido: readNum("cat-preco"),
    imagem: $("cat-imagem")?.value.trim() || "",
    descricao: $("cat-descricao")?.value.trim() || "",
  };
}

function updateCatalogPreview() {
  const f = readCatalogForm();
  const r = calcularCustosUnitario({
    peso: f.peso,
    precoRolo: f.precoRolo,
    horas: f.horas,
    valorHoraEnergia: f.valorHoraEnergia,
    extras: f.extras,
    taxaPct: f.taxaPct,
    precoVenda: f.precoSugerido,
  });
  if ($("pv-filamento")) $("pv-filamento").textContent = fmtMoney(r.custoFilamento);
  if ($("pv-energia")) $("pv-energia").textContent = fmtMoney(r.custoEnergia);
  if ($("pv-taxa")) $("pv-taxa").textContent = fmtMoney(r.custoTaxa);
  if ($("pv-custo")) $("pv-custo").textContent = fmtMoney(r.custoTotal);
  if ($("pv-lucro")) { $("pv-lucro").textContent = fmtMoney(r.lucro); $("pv-lucro").className = r.lucro >= 0 ? "profit-pos" : "profit-neg"; }
  if ($("pv-margem")) { $("pv-margem").textContent = fmtPct(r.margem); $("pv-margem").className = r.lucro >= 0 ? "profit-pos" : "profit-neg"; }
}

function startEditProduct(p) {
  state.editingProductId = p.id;
  $("cat-nome").value = p.nome || "";
  $("cat-material").value = p.material || "";
  $("cat-estoque").value = Number(p.estoque) || 0;
  $("cat-peso").value = p.peso ?? 0;
  $("cat-rolo").value = p.precoRolo ?? 110;
  $("cat-horas").value = p.horas ?? 0;
  $("cat-valor-hora-energia").value = p.valorHoraEnergia ?? DEFAULT_VALOR_HORA_ENERGIA;
  $("cat-extras").value = p.extras ?? 0;
  $("cat-taxa").value = p.taxaPct ?? 0;
  $("cat-preco").value = p.precoSugerido ?? 0;
  $("cat-imagem").value = p.imagem || "";
  $("cat-descricao").value = p.descricao || "";
  $("catalog-form-title").textContent = `Editando: ${p.nome}`;
  $("catalog-submit-btn").textContent = "Salvar alterações";
  $("catalog-cancel-edit").hidden = false;
  updateCatalogPreview();
  $("catalog-form-card")?.scrollIntoView({ behavior: "smooth" });
}

function exitEditMode() {
  state.editingProductId = null;
  $("catalog-form")?.reset();
  if ($("cat-valor-hora-energia")) $("cat-valor-hora-energia").value = DEFAULT_VALOR_HORA_ENERGIA.toFixed(2);
  if ($("catalog-form-title")) $("catalog-form-title").textContent = "Novo produto (Dados, Custos e Estoque)";
  if ($("catalog-submit-btn")) $("catalog-submit-btn").textContent = "Salvar no catálogo";
  if ($("catalog-cancel-edit")) $("catalog-cancel-edit").hidden = true;
  showError("catalog-error", "");
  updateCatalogPreview();
}

$("catalog-form")?.addEventListener("input", updateCatalogPreview);
$("catalog-cancel-edit")?.addEventListener("click", exitEditMode);
$("catalog-reset")?.addEventListener("click", exitEditMode);

$("catalog-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.savingCatalogo || !auth.currentUser) return;
  const f = readCatalogForm();
  if (!f.nome || !f.material) return showError("catalog-error", "Preencha nome e material.");

  const r = calcularCustosUnitario({
    peso: f.peso,
    precoRolo: f.precoRolo,
    horas: f.horas,
    valorHoraEnergia: f.valorHoraEnergia,
    extras: f.extras,
    taxaPct: f.taxaPct,
    precoVenda: f.precoSugerido,
  });

  const payload = {
    ...f,
    imagem: safeImageUrl(f.imagem),
    custoFilamento: r.custoFilamento,
    custoEnergia: r.custoEnergia,
    custoTaxa: r.custoTaxa,
    custoTotal: r.custoTotal,
  };

  state.savingCatalogo = true;
  try {
    if (state.editingProductId) {
      await updateDoc(doc(db, COL_CATALOGO, state.editingProductId), { ...payload, updatedAt: serverTimestamp() });
      toast("Produto atualizado!");
    } else {
      await addDoc(collection(db, COL_CATALOGO), { uid: auth.currentUser.uid, ...payload, createdAt: serverTimestamp() });
      toast("Produto salvo!");
    }
    exitEditMode();
  } catch (err) {
    showError("catalog-error", `Erro ao salvar: ${err.code || err.message}`);
  } finally {
    state.savingCatalogo = false;
  }
});

/* ---------- Vendas & KPIs ---------- */
function renderProductSelect() {
  const select = $("sale-product-select");
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    `<option value="">— Selecione um produto —</option>` +
    state.catalogo.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)} (${Number(p.estoque) || 0} un.)</option>`).join("");
  select.value = current;
}

function getSelectedProduct() {
  return state.catalogo.find((p) => p.id === $("sale-product-select")?.value) || null;
}

function updateSalePreview() {
  const produto = getSelectedProduct();
  const qtd = Math.max(0, readInt("sale-qtd"));
  const precoUnit = readNum("sale-preco");
  if (!produto) {
    if ($("sale-estoque-info")) $("sale-estoque-info").value = "—";
    if ($("pv-venda-total")) $("pv-venda-total").textContent = "R$ 0,00";
    if ($("pv-venda-custo")) $("pv-venda-custo").textContent = "R$ 0,00";
    if ($("pv-venda-lucro")) $("pv-venda-lucro").textContent = "R$ 0,00";
    if ($("pv-venda-estoque")) $("pv-venda-estoque").textContent = "—";
    return;
  }
  const r = calcularCustosUnitario({
    peso: Number(produto.peso) || 0,
    precoRolo: Number(produto.precoRolo) || 0,
    horas: Number(produto.horas) || 0,
    valorHoraEnergia: Number(produto.valorHoraEnergia ?? DEFAULT_VALOR_HORA_ENERGIA),
    extras: Number(produto.extras) || 0,
    taxaPct: Number(produto.taxaPct) || 0,
    precoVenda: precoUnit,
  });
  const total = precoUnit * qtd;
  const custo = r.custoTotal * qtd;
  $("sale-estoque-info").value = `${Number(produto.estoque) || 0} un.`;
  $("pv-venda-total").textContent = fmtMoney(total);
  $("pv-venda-custo").textContent = fmtMoney(custo);
  $("pv-venda-lucro").textContent = fmtMoney(total - custo);
  $("pv-venda-estoque").textContent = `${(Number(produto.estoque) || 0) - qtd} un.`;
}

$("sale-form")?.addEventListener("input", updateSalePreview);
$("sale-reset")?.addEventListener("click", () => {
  $("sale-form")?.reset();
  showError("sale-error", "");
  updateSalePreview();
});

$("sale-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.savingVenda || !auth.currentUser) return;
  const produto = getSelectedProduct();
  const cliente = $("sale-cliente")?.value.trim() || "";
  const quantidade = readInt("sale-qtd");
  const precoUnit = readNum("sale-preco");
  if (!produto || !cliente || quantidade < 1) return showError("sale-error", "Preencha os campos da venda.");

  state.savingVenda = true;
  try {
    const productRef = doc(db, COL_CATALOGO, produto.id);
    const saleRef = doc(collection(db, COL_VENDAS));
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists()) throw new Error("Produto não encontrado.");
      const data = snap.data();
      const estoqueAtual = Math.max(0, Math.floor(Number(data.estoque) || 0));
      if (estoqueAtual < quantidade) throw new Error("Estoque insuficiente.");
      const r = calcularCustosUnitario({
        peso: Number(data.peso) || 0,
        precoRolo: Number(data.precoRolo) || 0,
        horas: Number(data.horas) || 0,
        valorHoraEnergia: Number(data.valorHoraEnergia ?? DEFAULT_VALOR_HORA_ENERGIA),
        extras: Number(data.extras) || 0,
        taxaPct: Number(data.taxaPct) || 0,
        precoVenda: precoUnit,
      });
      const totalVenda = precoUnit * quantidade;
      const custoTotal = r.custoTotal * quantidade;

      tx.update(productRef, { estoque: estoqueAtual - quantidade });
      tx.set(saleRef, {
        uid: auth.currentUser.uid, produtoId: produto.id, nome: data.nome, cliente, quantidade,
        precoUnitario: precoUnit, precoVenda: totalVenda, custoTotal, lucro: totalVenda - custoTotal,
        createdAt: serverTimestamp(),
      });
      tx.set(
        PUBLIC_SALES_DOC,
        { vendasRealizadas: increment(quantidade), atualizadoEm: serverTimestamp() },
        { merge: true }
      );
    });
    toast("Venda registrada e estoque atualizado.");
    $("sale-form").reset();
    updateSalePreview();
  } catch (err) {
    showError("sale-error", err.message);
  } finally {
    state.savingVenda = false;
  }
});

function renderVendas() {
  const faturamento = state.vendas.reduce((s, v) => s + (Number(v.precoVenda) || 0), 0);
  const custo = state.vendas.reduce((s, v) => s + (Number(v.custoTotal) || 0), 0);
  const lucro = faturamento - custo;
  $("kpi-faturamento").textContent = fmtMoney(faturamento);
  $("kpi-custo").textContent = fmtMoney(custo);
  $("kpi-lucro").textContent = fmtMoney(lucro);
  $("kpi-margem").textContent = fmtPct(faturamento > 0 ? (lucro / faturamento) * 100 : 0);

  if ($("sales-empty")) $("sales-empty").hidden = state.vendas.length > 0;
  $("sales-body").innerHTML = state.vendas
    .map((v) => {
      const data = new Date(v._ms || Date.now()).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
      return `
        <tr>
          <td>${esc(data)}</td>
          <td>${esc(v.cliente || "—")}</td>
          <td>${esc(v.nome)}</td>
          <td class="num">${Number(v.quantidade) || 1}</td>
          <td class="num">${fmtMoney(Number(v.custoTotal) || 0)}</td>
          <td class="num">${fmtMoney(Number(v.precoVenda) || 0)}</td>
          <td class="num profit-pos">${fmtMoney(Number(v.lucro) || 0)}</td>
          <td><button type="button" class="btn btn-danger btn-sm" data-del-sale="${esc(v.id)}">Excluir</button></td>
        </tr>`;
    })
    .join("");
}

$("sales-body")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-del-sale]");
  if (!btn || !state.user) return;
  try {
    await deleteDoc(doc(db, COL_VENDAS, btn.dataset.delSale));
    toast("Venda excluída.");
  } catch (err) {
    toast(`Erro ao excluir venda: ${err.code || err.message}`, true);
  }
});

$("vitrine-btn")?.addEventListener("click", () => {
  const btn = $("vitrine-btn");
  const ativo = btn.getAttribute("aria-pressed") !== "true";
  btn.setAttribute("aria-pressed", String(ativo));
  document.body.classList.toggle("vitrine", ativo);
});

startPublicCatalogListener();
startPublicSalesCounterListener();
trackVisitOncePerSession();
updateCatalogPreview();

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, collection, addDoc, setDoc, updateDoc, deleteDoc, doc,
  increment, onSnapshot, runTransaction, serverTimestamp, writeBatch,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyCw8KSWMgLOIbQF7Zpm5exa1Y5lRDy9Rhs",
  authDomain: "gerenciamento-de-vendas-3d.firebaseapp.com",
  projectId: "gerenciamento-de-vendas-3d",
  storageBucket: "gerenciamento-de-vendas-3d.firebasestorage.app",
  messagingSenderId: "213141621351",
  appId: "1:213141621351:web:c421198e9447a807aaa2c2",
  measurementId: "G-Z6YLXH5R9J",
});
const auth = getAuth(app);
const db = getFirestore(app);

const COL_VENDAS = "vendas_3d";
const COL_CATALOGO = "catalogo_3d";
const PUBLIC_SALES_DOC = doc(db, "metricas_publicas", "resumo");
const ADMIN_VISITS_DOC = doc(db, "metricas_admin", "acessos");
const VISIT_KEY = "nucleo3d_visit_counted_v1";
const ENERGIA_PADRAO = 1.5;
const SEM_CATEGORIA = "Sem categoria";

const $ = (id) => document.getElementById(id);
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtMoney = (v) => brl.format(Number.isFinite(v) ? v : 0);
const fmtNum = (v) => (Number(v) || 0).toLocaleString("pt-BR");
const fmtPct = (v) => `${(Number.isFinite(v) ? v : 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const int = (v) => Math.max(0, Math.floor(Number(v) || 0));
// Vendas antigas sem quantidade contam como 1 unidade
const qtdVenda = (v) => int(v.quantidade) || 1;
const readText = (id) => $(id).value.trim();
const readNum = (id) => {
  const n = parseFloat(readText(id).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const normalize = (v) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const categoriaDe = (p) => String(p.categoria || "").trim() || SEM_CATEGORIA;
const toMillis = (ts) => ts?.toMillis?.() ?? 0;
const sortDocs = (snap) => snap.docs
  .map((d) => ({ id: d.id, ...d.data(), _ms: toMillis(d.data().createdAt) || Date.now() }))
  .sort((a, b) => b._ms - a._ms);

// Aceita http(s) e caminhos relativos do próprio site
function safeImageUrl(url) {
  const value = String(url || "").trim();
  if (!value) return "";
  try {
    const u = new URL(value, document.baseURI);
    return ["http:", "https:"].includes(u.protocol) ? u.href : "";
  } catch {
    return "";
  }
}

const PLACEHOLDER = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#eaf0f7"/><text x="200" y="155" text-anchor="middle" font-family="sans-serif" fill="#5a6d82">Sem imagem</text></svg>');

let toastTimer;
function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 4500);
}
function showError(id, message) {
  $(id).textContent = message;
  $(id).hidden = !message;
}
const errText = (err) => err.code || err.message;

/* ---------- Cálculos ---------- */
function calcular({ peso, precoRolo, horas, valorHoraEnergia, extras, taxaPct }, precoVenda) {
  const custoFilamento = ((Number(peso) || 0) / 1000) * (Number(precoRolo) || 0);
  const custoEnergia = (Number(horas) || 0) * Number(valorHoraEnergia ?? ENERGIA_PADRAO);
  const custoTaxa = precoVenda * ((Number(taxaPct) || 0) / 100);
  const custoTotal = custoFilamento + custoEnergia + (Number(extras) || 0) + custoTaxa;
  const lucro = precoVenda - custoTotal;
  return { custoFilamento, custoEnergia, custoTaxa, custoTotal, lucro, margem: precoVenda > 0 ? (lucro / precoVenda) * 100 : 0 };
}

const state = {
  user: null, vendas: [], vendasCarregadas: false, catalogo: [],
  filters: { query: "", category: "", material: "", stock: "all" },
  unsubVendas: null, unsubVisits: null, saving: false, editingId: null,
};

/* ---------- Auth e abas ---------- */
function showLogin(show) {
  showError("login-error", "");
  $("login-screen").hidden = !show;
  $("app").hidden = show;
  if (show) $("login-email").focus();
}

function switchTab(name) {
  if (name === "vendas" && !state.user) name = "catalogo";
  document.querySelectorAll(".tab").forEach((b) => {
    const active = b.dataset.tab === name;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    const active = p.id === `tab-${name}`;
    p.classList.toggle("active", active);
    p.hidden = !active;
  });
}

function setAdminMode(isAdmin) {
  document.body.classList.toggle("vitrine", !isAdmin);
  document.querySelectorAll("[data-admin-only]").forEach((el) => { el.hidden = !isAdmin; });
  $("vitrine-btn").setAttribute("aria-pressed", "false");
  $("open-login-btn").hidden = isAdmin;
  $("logout-btn").hidden = !isAdmin;
  $("user-email").hidden = !isAdmin;
  if (!isAdmin) {
    exitEditMode();
    switchTab("catalogo");
  }
  renderCatalogo();
}

document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
$("open-login-btn").addEventListener("click", () => showLogin(true));
$("back-catalog-btn").addEventListener("click", () => showLogin(false));

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("login-error", "");
  const email = readText("login-email");
  const password = $("login-password").value;
  if (!email || !password) return showError("login-error", "Preencha e-mail e senha.");
  const btn = $("login-btn");
  btn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showError("login-error", `Erro ao entrar (${errText(err)}).`);
  } finally {
    btn.disabled = false;
  }
});

$("logout-btn").addEventListener("click", async () => {
  try {
    await signOut(auth);
    toast("Sessão encerrada.");
  } catch (err) {
    toast(`Erro ao sair: ${errText(err)}`, true);
  }
});

onAuthStateChanged(auth, (user) => {
  state.user = user;
  state.unsubVendas?.();
  state.unsubVisits?.();
  state.unsubVendas = state.unsubVisits = null;
  state.vendas = [];
  state.vendasCarregadas = false;
  renderVendas();
  showLogin(false);
  setAdminMode(Boolean(user));
  $("user-email").textContent = user?.email || "";
  $("login-password").value = "";
  if (!user) return;

  state.unsubVendas = onSnapshot(
    collection(db, COL_VENDAS),
    (snap) => { state.vendas = sortDocs(snap); state.vendasCarregadas = true; renderVendas(); agendarSync(); },
    (err) => toast(`Erro ao carregar vendas: ${errText(err)}`, true));
  state.unsubVisits = onSnapshot(
    ADMIN_VISITS_DOC,
    (snap) => { $("admin-visits-count").textContent = fmtNum(snap.data()?.visitas); },
    () => { $("admin-visits-count").textContent = "—"; });
});

/* ---------- Catálogo ---------- */
onSnapshot(PUBLIC_SALES_DOC,
  (snap) => {
    state.totalPublico = int(snap.data()?.vendasRealizadas);
    $("public-sales-count").textContent = fmtNum(state.totalPublico);
    agendarSync();
  },
  () => { $("public-sales-count").textContent = "—"; });

onSnapshot(collection(db, COL_CATALOGO), (snap) => {
  state.catalogo = sortDocs(snap);
  renderFilters();
  renderCatalogo();
  renderProductSelect();
  updateSalePreview();
  agendarSync();
}, (err) => toast(`Erro ao carregar catálogo: ${errText(err)}`, true));

function fillSelect(id, key, values, allLabel) {
  const list = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  $(id).innerHTML = `<option value="">${allLabel}</option>` + list.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
  if (!list.includes(state.filters[key])) state.filters[key] = "";
  $(id).value = state.filters[key];
}

function renderFilters() {
  fillSelect("catalog-category-filter", "category", state.catalogo.map(categoriaDe), "Todas as categorias");
  fillSelect("catalog-material-filter", "material", state.catalogo.map((p) => String(p.material || "").trim()), "Todos os materiais");
  $("category-list").innerHTML = [...new Set(state.catalogo.map((p) => p.categoria).filter(Boolean))]
    .map((c) => `<option value="${esc(c)}"></option>`).join("");
}

function renderCatalogo() {
  const { query: q, category, material, stock } = state.filters;
  const filtered = state.catalogo.filter((p) => {
    if (stock === "in-stock" && !int(p.estoque)) return false;
    if (stock === "out-of-stock" && int(p.estoque)) return false;
    if (category && categoriaDe(p) !== category) return false;
    if (material && String(p.material || "").trim() !== material) return false;
    return normalize(`${p.nome} ${categoriaDe(p)} ${p.material} ${p.descricao}`).includes(normalize(q));
  });

  $("catalog-empty").hidden = state.catalogo.length > 0;
  $("catalog-no-results").hidden = !state.catalogo.length || filtered.length > 0;

  $("catalog-grid").innerHTML = filtered.map((p) => {
    const estoque = int(p.estoque);
    const vendidos = int(p.vendidos);
    const preco = Number(p.precoSugerido) || 0;
    let admin = "";
    if (state.user) {
      const custo = calcular(p, preco).custoTotal;
      const lucro = preco - custo;
      admin = `
        <div class="metrics">
          <div><span>Peso</span><strong>${fmtNum(p.peso)} g</strong></div>
          <div><span>Tempo</span><strong>${fmtNum(p.horas)} h</strong></div>
          <div><span>Custo</span><strong>${fmtMoney(custo)}</strong></div>
          <div><span>Lucro</span><strong class="${lucro >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucro)}</strong></div>
        </div>
        <div class="product-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${esc(p.id)}">Editar</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${esc(p.id)}">Excluir</button>
        </div>`;
    }
    return `
      <article class="product-card">
        <div class="product-media">
          <img src="${esc(safeImageUrl(p.imagem) || PLACEHOLDER)}" alt="${esc(p.nome)}" loading="lazy" referrerpolicy="no-referrer">
          <span class="tag">${esc(categoriaDe(p))}</span>
          <span class="stock-badge ${estoque ? "" : "out"}">${estoque ? `${estoque} un.` : "Esgotado"}</span>
          <span class="sold-badge">🛒 ${vendidos} ${vendidos === 1 ? "vendido" : "vendidos"}</span>
        </div>
        <div class="product-body">
          <h3 class="product-title">${esc(p.nome || "Sem nome")}</h3>
          <span class="muted">Material: ${esc(p.material || "—")}</span>
          <p class="product-desc">${esc(p.descricao)}</p>
          <div class="product-price">${fmtMoney(preco)}</div>
          ${admin}
        </div>
      </article>`;
  }).join("");

  $("catalog-grid").querySelectorAll("img").forEach((img) =>
    img.addEventListener("error", () => { img.src = PLACEHOLDER; }, { once: true }));
}

for (const [id, key, event] of [["catalog-search", "query", "input"], ["catalog-category-filter", "category", "change"],
  ["catalog-material-filter", "material", "change"], ["catalog-stock-filter", "stock", "change"]]) {
  $(id).addEventListener(event, (e) => { state.filters[key] = e.target.value; renderCatalogo(); });
}
$("catalog-clear-filters").addEventListener("click", () => {
  state.filters = { query: "", category: "", material: "", stock: "all" };
  $("catalog-search").value = $("catalog-category-filter").value = $("catalog-material-filter").value = "";
  $("catalog-stock-filter").value = "all";
  renderCatalogo();
});

$("catalog-grid").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  const p = btn && state.catalogo.find((x) => x.id === btn.dataset.id);
  if (!p || !state.user) return;
  if (btn.dataset.action === "edit") return startEdit(p);
  if (!confirm(`Excluir "${p.nome}" do catálogo?`)) return;
  try {
    await deleteDoc(doc(db, COL_CATALOGO, p.id));
    if (state.editingId === p.id) exitEditMode();
    toast("Produto removido.");
  } catch (err) {
    toast(`Erro ao excluir: ${errText(err)}`, true);
  }
});

/* ---------- Cadastro ---------- */
const FIELDS = {
  nome: "cat-nome", categoria: "cat-categoria", material: "cat-material", estoque: "cat-estoque",
  peso: "cat-peso", precoRolo: "cat-rolo", horas: "cat-horas", valorHoraEnergia: "cat-valor-hora-energia",
  extras: "cat-extras", taxaPct: "cat-taxa", precoSugerido: "cat-preco", imagem: "cat-imagem", descricao: "cat-descricao",
};
const TEXT_FIELDS = ["nome", "categoria", "material", "imagem", "descricao"];

const readForm = () => Object.fromEntries(Object.entries(FIELDS).map(([key, id]) =>
  [key, TEXT_FIELDS.includes(key) ? readText(id) : readNum(id)]));

function updatePreview() {
  const f = readForm();
  const r = calcular(f, f.precoSugerido);
  $("pv-filamento").textContent = fmtMoney(r.custoFilamento);
  $("pv-energia").textContent = fmtMoney(r.custoEnergia);
  $("pv-taxa").textContent = fmtMoney(r.custoTaxa);
  $("pv-custo").textContent = fmtMoney(r.custoTotal);
  $("pv-lucro").textContent = fmtMoney(r.lucro);
  $("pv-margem").textContent = fmtPct(r.margem);
  $("pv-lucro").className = $("pv-margem").className = r.lucro >= 0 ? "profit-pos" : "profit-neg";
}

function startEdit(p) {
  state.editingId = p.id;
  for (const [key, id] of Object.entries(FIELDS)) $(id).value = p[key] ?? $(id).defaultValue;
  $("catalog-form-title").textContent = `Editando: ${p.nome}`;
  $("catalog-submit-btn").textContent = "Salvar alterações";
  $("catalog-cancel-edit").hidden = false;
  showError("catalog-error", "");
  updatePreview();
  $("catalog-form-card").scrollIntoView({ behavior: "smooth" });
}

function exitEditMode() {
  state.editingId = null;
  $("catalog-form").reset();
  $("catalog-form-title").textContent = "Novo produto (Dados, Custos e Estoque)";
  $("catalog-submit-btn").textContent = "Salvar no catálogo";
  $("catalog-cancel-edit").hidden = true;
  showError("catalog-error", "");
  updatePreview();
}

$("catalog-form").addEventListener("input", updatePreview);
$("catalog-cancel-edit").addEventListener("click", exitEditMode);
$("catalog-reset").addEventListener("click", exitEditMode);

$("catalog-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.saving || !state.user) return;
  const f = readForm();
  if (!f.nome || !f.categoria || !f.material) return showError("catalog-error", "Preencha nome, categoria e material.");
  if (Object.values(f).some((v) => typeof v === "number" && v < 0)) return showError("catalog-error", "Não use valores negativos.");
  if (f.imagem && !safeImageUrl(f.imagem)) return showError("catalog-error", "URL de imagem inválida.");

  const { custoFilamento, custoEnergia, custoTaxa, custoTotal } = calcular(f, f.precoSugerido);
  const payload = { ...f, estoque: int(f.estoque), custoFilamento, custoEnergia, custoTaxa, custoTotal };
  state.saving = true;
  try {
    if (state.editingId) {
      await updateDoc(doc(db, COL_CATALOGO, state.editingId), { ...payload, updatedAt: serverTimestamp() });
    } else {
      await addDoc(collection(db, COL_CATALOGO), { ...payload, vendidos: 0, uid: state.user.uid, createdAt: serverTimestamp() });
    }
    toast("Produto salvo!");
    exitEditMode();
  } catch (err) {
    showError("catalog-error", `Erro ao salvar: ${errText(err)}`);
  } finally {
    state.saving = false;
  }
});

/* ---------- Vendas ---------- */
const selectedProduct = () => state.catalogo.find((p) => p.id === $("sale-product-select").value);

function renderProductSelect() {
  const current = $("sale-product-select").value;
  $("sale-product-select").innerHTML = '<option value="">— Selecione um produto —</option>' +
    state.catalogo.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)} (${int(p.estoque)} un.)</option>`).join("");
  $("sale-product-select").value = state.catalogo.some((p) => p.id === current) ? current : "";
}

function updateSalePreview() {
  const p = selectedProduct();
  const qtd = int(readNum("sale-qtd"));
  const preco = readNum("sale-preco");
  const total = p ? preco * qtd : 0;
  const custo = p ? calcular(p, preco).custoTotal * qtd : 0;
  $("sale-estoque-info").value = p ? `${int(p.estoque)} un.` : "—";
  $("pv-venda-total").textContent = fmtMoney(total);
  $("pv-venda-custo").textContent = fmtMoney(custo);
  $("pv-venda-lucro").textContent = fmtMoney(total - custo);
  $("pv-venda-estoque").textContent = p ? `${int(p.estoque) - qtd} un.` : "—";
}

$("sale-product-select").addEventListener("change", () => {
  $("sale-preco").value = selectedProduct()?.precoSugerido ?? "";
  updateSalePreview();
});
$("sale-form").addEventListener("input", updateSalePreview);
$("sale-reset").addEventListener("click", () => {
  $("sale-form").reset();
  showError("sale-error", "");
  updateSalePreview();
});

$("sale-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.saving || !state.user) return;
  showError("sale-error", "");
  const p = selectedProduct();
  const cliente = readText("sale-cliente");
  const quantidade = Number(readText("sale-qtd"));
  const preco = readNum("sale-preco");
  if (!p || !cliente || !Number.isInteger(quantidade) || quantidade < 1 || preco <= 0) {
    return showError("sale-error", "Informe produto, cliente, quantidade inteira e preço.");
  }
  state.saving = true;
  try {
    const productRef = doc(db, COL_CATALOGO, p.id);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists()) throw new Error("Produto não encontrado.");
      const data = snap.data();
      if (int(data.estoque) < quantidade) throw new Error("Estoque insuficiente.");
      const custoTotal = calcular(data, preco).custoTotal * quantidade;
      const total = preco * quantidade;
      tx.update(productRef, { estoque: int(data.estoque) - quantidade, vendidos: increment(quantidade) });
      tx.set(doc(collection(db, COL_VENDAS)), {
        uid: state.user.uid, produtoId: p.id, nome: data.nome, cliente, quantidade,
        precoUnitario: preco, precoVenda: total, custoTotal, lucro: total - custoTotal, createdAt: serverTimestamp(),
      });
      tx.set(PUBLIC_SALES_DOC, { vendasRealizadas: increment(quantidade), atualizadoEm: serverTimestamp() }, { merge: true });
    });
    toast("Venda registrada e estoque atualizado.");
    $("sale-form").reset();
    updateSalePreview();
  } catch (err) {
    showError("sale-error", err.message);
  } finally {
    state.saving = false;
  }
});

function renderVendas() {
  const soma = (key) => state.vendas.reduce((s, v) => s + (Number(v[key]) || 0), 0);
  const faturamento = soma("precoVenda");
  const custo = soma("custoTotal");
  const lucro = faturamento - custo;
  $("kpi-faturamento").textContent = fmtMoney(faturamento);
  $("kpi-custo").textContent = fmtMoney(custo);
  $("kpi-lucro").textContent = fmtMoney(lucro);
  $("kpi-margem").textContent = fmtPct(faturamento ? (lucro / faturamento) * 100 : 0);
  $("sales-empty").hidden = state.vendas.length > 0;
  $("sales-body").innerHTML = state.vendas.map((v) => `
    <tr>
      <td>${new Date(v._ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
      <td>${esc(v.cliente || "—")}</td>
      <td>${esc(v.nome)}</td>
      <td class="num">${qtdVenda(v)}</td>
      <td class="num">${fmtMoney(Number(v.custoTotal))}</td>
      <td class="num">${fmtMoney(Number(v.precoVenda))}</td>
      <td class="num ${Number(v.lucro) >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(Number(v.lucro))}</td>
      <td><button type="button" class="btn btn-danger btn-sm" data-del="${esc(v.id)}">Excluir</button></td>
    </tr>`).join("");
}

// Excluir venda devolve o estoque e desconta os contadores
$("sales-body").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-del]");
  if (!btn || !state.user || !confirm("Excluir esta venda? O estoque será devolvido.")) return;
  btn.disabled = true;
  try {
    const saleRef = doc(db, COL_VENDAS, btn.dataset.del);
    await runTransaction(db, async (tx) => {
      const sale = await tx.get(saleRef);
      if (!sale.exists()) return;
      const { produtoId } = sale.data();
      const qtd = qtdVenda(sale.data());
      const productRef = produtoId ? doc(db, COL_CATALOGO, produtoId) : null;
      const product = productRef ? await tx.get(productRef) : null;
      const resumo = await tx.get(PUBLIC_SALES_DOC);
      if (product?.exists()) {
        tx.update(productRef, {
          estoque: int(product.data().estoque) + qtd,
          vendidos: Math.max(0, int(product.data().vendidos) - qtd),
        });
      }
      tx.set(PUBLIC_SALES_DOC, { vendasRealizadas: Math.max(0, int(resumo.data()?.vendasRealizadas) - qtd) }, { merge: true });
      tx.delete(saleRef);
    });
    toast("Venda excluída.");
  } catch (err) {
    btn.disabled = false;
    toast(`Erro ao excluir venda: ${errText(err)}`, true);
  }
});

// Contadores sempre derivados do histórico de vendas (inclui as antigas)
let syncTimer;
function agendarSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sincronizar(false), 800);
}

async function sincronizar(manual) {
  if (!state.user || !state.vendasCarregadas || !state.catalogo.length) {
    if (manual) toast("Aguarde o carregamento das vendas e do catálogo.", true);
    return;
  }
  const totais = {};
  let geral = 0;
  let semProduto = 0;
  for (const v of state.vendas) {
    const qtd = qtdVenda(v);
    geral += qtd;
    // Liga pelo ID; se não existir, tenta pelo nome do produto
    const nome = normalize(v.nome || v.produto);
    const produto = state.catalogo.find((p) => p.id === v.produtoId) ||
      state.catalogo.find((p) => nome && normalize(p.nome) === nome);
    if (produto) totais[produto.id] = (totais[produto.id] || 0) + qtd;
    else semProduto += qtd;
  }
  const mudaram = state.catalogo.filter((p) => p.vendidos !== (totais[p.id] || 0));
  try {
    if (mudaram.length || state.totalPublico !== geral) {
      const batch = writeBatch(db);
      mudaram.forEach((p) => batch.update(doc(db, COL_CATALOGO, p.id), { vendidos: totais[p.id] || 0 }));
      batch.set(PUBLIC_SALES_DOC, { vendasRealizadas: geral, atualizadoEm: serverTimestamp() }, { merge: true });
      await batch.commit();
    }
    if (manual) toast(`${geral} un. no total; ${semProduto} sem produto correspondente.`);
  } catch (err) {
    toast(`Erro ao atualizar contadores: ${errText(err)}`, true);
  }
}
$("sync-counters-btn").addEventListener("click", () => sincronizar(true));

$("vitrine-btn").addEventListener("click", () => {
  const ativo = $("vitrine-btn").getAttribute("aria-pressed") !== "true";
  $("vitrine-btn").setAttribute("aria-pressed", String(ativo));
  document.body.classList.toggle("vitrine", ativo);
});

/* ---------- Contador de acessos ---------- */
async function trackVisit() {
  try {
    if (sessionStorage.getItem(VISIT_KEY)) return;
    await setDoc(ADMIN_VISITS_DOC, { visitas: increment(1), atualizadoEm: serverTimestamp() }, { merge: true });
    sessionStorage.setItem(VISIT_KEY, "1");
  } catch {
    // o contador não pode atrapalhar o catálogo
  }
}

trackVisit();
updatePreview();

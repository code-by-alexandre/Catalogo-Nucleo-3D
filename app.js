/* =========================================================
   Gestão 3D — app.js
   Firebase v10 (SDK modular via CDN) + JavaScript Vanilla
   ========================================================= */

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
  deleteDoc,
  doc,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

/* ---------------------------------------------------------
   1. CONFIGURAÇÃO DO FIREBASE
   Substitua pelos valores do seu projeto:
   Console Firebase → Configurações do projeto → Seus apps → Config
   --------------------------------------------------------- */
const firebaseConfig = {
  apiKey: "SUA_API_KEY",
  authDomain: "SEU_PROJETO.firebaseapp.com",
  projectId: "SEU_PROJETO",
  storageBucket: "SEU_PROJETO.appspot.com",
  messagingSenderId: "SEU_SENDER_ID",
  appId: "SEU_APP_ID",
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const COL_VENDAS = "vendas_3d";
const COL_CATALOGO = "catalogo_3d";

/* ---------------------------------------------------------
   2. UTILITÁRIOS
   --------------------------------------------------------- */
const $ = (id) => document.getElementById(id);

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const fmtMoney = (v) => brl.format(Number.isFinite(v) ? v : 0);
const fmtPct = (v) =>
  `${(Number.isFinite(v) ? v : 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** Converte o valor de um input em número (aceita vírgula decimal). */
function readNum(id) {
  const raw = String($(id).value ?? "").trim().replace(",", ".");
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
}

/** Escapa texto para uso seguro em innerHTML. */
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

/** Aceita apenas URLs http(s) para imagens. */
function safeImageUrl(url) {
  try {
    const u = new URL(String(url || "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : "";
  } catch {
    return "";
  }
}

/** Imagem de fallback (SVG embutido) para produtos sem foto ou com erro. */
const PLACEHOLDER_IMG =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <rect width="400" height="300" fill="#1e222d"/>
      <g fill="none" stroke="#6c8cff" stroke-width="6" stroke-linejoin="round" opacity="0.8">
        <path d="M200 90 L260 125 L260 185 L200 220 L140 185 L140 125 Z"/>
        <path d="M200 155 L260 125 M200 155 L140 125 M200 155 L200 220"/>
      </g>
      <text x="200" y="262" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#8b92a5">Sem imagem</text>
    </svg>`
  );

let toastTimer = null;
function toast(message, isError = false) {
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 3500);
}

function showError(id, message) {
  const el = $(id);
  el.textContent = message;
  el.hidden = !message;
}

/* ---------------------------------------------------------
   3. CÁLCULOS (fórmulas obrigatórias)
   --------------------------------------------------------- */
function calcular({ peso, precoRolo, horas, watts, tarifa, extras, taxaPct, precoVenda }) {
  const custoFilamento = (peso / 1000) * precoRolo;
  const custoEnergia = (watts / 1000) * horas * tarifa;
  const custoTaxa = precoVenda * (taxaPct / 100);
  const custoTotal = custoFilamento + custoEnergia + extras + custoTaxa;
  const lucro = precoVenda - custoTotal;
  const margem = precoVenda > 0 ? (lucro / precoVenda) * 100 : 0;
  return { custoFilamento, custoEnergia, custoTaxa, custoTotal, lucro, margem };
}

/* ---------------------------------------------------------
   4. ESTADO
   --------------------------------------------------------- */
const state = {
  user: null,
  vendas: [],
  catalogo: [],
  unsubVendas: null,
  unsubCatalogo: null,
};

/* ---------------------------------------------------------
   5. AUTENTICAÇÃO
   --------------------------------------------------------- */
const AUTH_ERRORS = {
  "auth/invalid-email": "E-mail inválido.",
  "auth/missing-password": "Informe a senha.",
  "auth/invalid-credential": "E-mail ou senha incorretos.",
  "auth/user-not-found": "Usuário não encontrado.",
  "auth/wrong-password": "E-mail ou senha incorretos.",
  "auth/user-disabled": "Esta conta foi desativada.",
  "auth/too-many-requests": "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
  "auth/network-request-failed": "Falha de conexão. Verifique sua internet.",
  "auth/operation-not-allowed": "Login por e-mail/senha não está habilitado no Firebase.",
  "auth/invalid-api-key": "Configuração do Firebase inválida (apiKey).",
};

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("login-error", "");

  const email = $("login-email").value.trim();
  const password = $("login-password").value;
  if (!email || !password) {
    showError("login-error", "Preencha e-mail e senha.");
    return;
  }

  const btn = $("login-btn");
  btn.disabled = true;
  btn.textContent = "Entrando…";
  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showError("login-error", AUTH_ERRORS[err.code] || `Erro ao entrar (${err.code || err.message}).`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Entrar";
  }
});

$("logout-btn").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, (user) => {
  state.user = user;
  if (user) {
    $("login-screen").hidden = true;
    $("app").hidden = false;
    $("user-email").textContent = user.email || "";
    $("login-password").value = "";
    startListeners(user.uid);
  } else {
    stopListeners();
    state.vendas = [];
    state.catalogo = [];
    $("app").hidden = true;
    $("login-screen").hidden = false;
  }
});

/* ---------------------------------------------------------
   6. FIRESTORE — listeners em tempo real (sempre filtrando por uid)
   A ordenação é feita no cliente, o que dispensa índice composto.
   --------------------------------------------------------- */
function toMillis(ts) {
  return ts && typeof ts.toMillis === "function" ? ts.toMillis() : Date.now();
}

function startListeners(uid) {
  stopListeners();

  state.unsubVendas = onSnapshot(
    query(collection(db, COL_VENDAS), where("uid", "==", uid)),
    (snap) => {
      state.vendas = snap.docs
        .map((d) => {
          const data = d.data({ serverTimestamps: "estimate" });
          return { id: d.id, ...data, _ms: toMillis(data.createdAt) };
        })
        .sort((a, b) => b._ms - a._ms);
      renderVendas();
    },
    (err) => toast(`Erro ao carregar vendas: ${err.code || err.message}`, true)
  );

  state.unsubCatalogo = onSnapshot(
    query(collection(db, COL_CATALOGO), where("uid", "==", uid)),
    (snap) => {
      state.catalogo = snap.docs
        .map((d) => {
          const data = d.data({ serverTimestamps: "estimate" });
          return { id: d.id, ...data, _ms: toMillis(data.createdAt) };
        })
        .sort((a, b) => b._ms - a._ms);
      renderCatalogo();
      renderProductSelect();
    },
    (err) => toast(`Erro ao carregar catálogo: ${err.code || err.message}`, true)
  );
}

function stopListeners() {
  if (state.unsubVendas) state.unsubVendas();
  if (state.unsubCatalogo) state.unsubCatalogo();
  state.unsubVendas = null;
  state.unsubCatalogo = null;
}

/* ---------------------------------------------------------
   7. NAVEGAÇÃO ENTRE ABAS
   --------------------------------------------------------- */
function switchTab(name) {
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

/* ---------------------------------------------------------
   8. ABA 1 — DASHBOARD DE VENDAS
   --------------------------------------------------------- */
const SALE_DEFAULTS = {
  nome: "", peso: "0", rolo: "110.00", horas: "0",
  watts: "150", tarifa: "0.95", extras: "0.00", taxa: "0", preco: "0",
};

/** Lê o formulário de venda como objeto numérico. */
function readSaleForm() {
  return {
    nome: $("sale-nome").value.trim(),
    peso: readNum("sale-peso"),
    precoRolo: readNum("sale-rolo"),
    horas: readNum("sale-horas"),
    watts: readNum("sale-watts"),
    tarifa: readNum("sale-tarifa"),
    extras: readNum("sale-extras"),
    taxaPct: readNum("sale-taxa"),
    precoVenda: readNum("sale-preco"),
  };
}

/** Atualiza o painel de pré-visualização do cálculo. */
function updatePreview() {
  const r = calcular(readSaleForm());
  $("pv-filamento").textContent = fmtMoney(r.custoFilamento);
  $("pv-energia").textContent = fmtMoney(r.custoEnergia);
  $("pv-taxa").textContent = fmtMoney(r.custoTaxa);
  $("pv-custo").textContent = fmtMoney(r.custoTotal);
  $("pv-lucro").textContent = fmtMoney(r.lucro);
  $("pv-margem").textContent = fmtPct(r.margem);
  $("pv-lucro").className = r.lucro >= 0 ? "profit-pos" : "profit-neg";
  $("pv-margem").className = r.lucro >= 0 ? "profit-pos" : "profit-neg";
}

$("sale-form").addEventListener("input", () => {
  updatePreview();
  renderCatalogo(); // custo estimado do catálogo depende de rolo/watts/tarifa
});

/** Preenche o formulário ao escolher um produto do dropdown. */
$("sale-product-select").addEventListener("change", (e) => {
  const produto = state.catalogo.find((p) => p.id === e.target.value);
  if (produto) fillSaleFromProduct(produto);
});

function fillSaleFromProduct(p) {
  $("sale-nome").value = p.nome || "";
  $("sale-peso").value = p.peso ?? 0;
  $("sale-horas").value = p.horas ?? 0;
  $("sale-preco").value = p.precoSugerido ?? 0;
  $("sale-product-select").value = p.id;
  updatePreview();
  renderCatalogo();
}

function renderProductSelect() {
  const select = $("sale-product-select");
  const current = select.value;
  select.innerHTML =
    `<option value="">— Digitar manualmente —</option>` +
    state.catalogo.map((p) => `<option value="${esc(p.id)}">${esc(p.nome)} (${esc(p.material || "—")})</option>`).join("");
  select.value = state.catalogo.some((p) => p.id === current) ? current : "";
}

function resetSaleForm() {
  $("sale-product-select").value = "";
  $("sale-nome").value = SALE_DEFAULTS.nome;
  $("sale-peso").value = SALE_DEFAULTS.peso;
  $("sale-rolo").value = SALE_DEFAULTS.rolo;
  $("sale-horas").value = SALE_DEFAULTS.horas;
  $("sale-watts").value = SALE_DEFAULTS.watts;
  $("sale-tarifa").value = SALE_DEFAULTS.tarifa;
  $("sale-extras").value = SALE_DEFAULTS.extras;
  $("sale-taxa").value = SALE_DEFAULTS.taxa;
  $("sale-preco").value = SALE_DEFAULTS.preco;
  showError("sale-error", "");
  updatePreview();
  renderCatalogo();
}

$("sale-reset").addEventListener("click", resetSaleForm);

/** Salva um registro de venda no Firestore. */
$("sale-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("sale-error", "");

  const user = auth.currentUser;
  if (!user) return showError("sale-error", "Sessão expirada. Faça login novamente.");

  const f = readSaleForm();
  if (!f.nome) return showError("sale-error", "Informe o nome do produto.");
  if (f.taxaPct < 0 || f.taxaPct > 100) return showError("sale-error", "A taxa deve estar entre 0 e 100%.");
  if ([f.peso, f.precoRolo, f.horas, f.watts, f.tarifa, f.extras, f.precoVenda].some((n) => n < 0)) {
    return showError("sale-error", "Os valores não podem ser negativos.");
  }

  const r = calcular(f);
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  btn.disabled = true;

  try {
    await addDoc(collection(db, COL_VENDAS), {
      uid: user.uid,
      produtoId: $("sale-product-select").value || null,
      nome: f.nome,
      peso: f.peso,
      precoRolo: f.precoRolo,
      horas: f.horas,
      watts: f.watts,
      tarifa: f.tarifa,
      extras: f.extras,
      taxaPct: f.taxaPct,
      precoVenda: f.precoVenda,
      custoFilamento: r.custoFilamento,
      custoEnergia: r.custoEnergia,
      custoTaxa: r.custoTaxa,
      custoTotal: r.custoTotal,
      lucro: r.lucro,
      createdAt: serverTimestamp(),
    });
    toast("Venda registrada com sucesso!");
    resetSaleForm();
  } catch (err) {
    showError("sale-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

/** Renderiza KPIs e tabela de histórico. */
function renderVendas() {
  const vendas = state.vendas;

  // ---- KPIs ----
  const faturamento = vendas.reduce((s, v) => s + (v.precoVenda || 0), 0);
  const custo = vendas.reduce((s, v) => s + (v.custoTotal || 0), 0);
  const lucro = faturamento - custo;

  const comPreco = vendas.filter((v) => (v.precoVenda || 0) > 0);
  const margemMedia = comPreco.length
    ? comPreco.reduce((s, v) => s + ((v.precoVenda - v.custoTotal) / v.precoVenda) * 100, 0) / comPreco.length
    : 0;

  $("kpi-faturamento").textContent = fmtMoney(faturamento);
  $("kpi-custo").textContent = fmtMoney(custo);
  $("kpi-lucro").textContent = fmtMoney(lucro);
  $("kpi-lucro").className = `kpi-value ${lucro >= 0 ? "profit-pos" : "profit-neg"}`;
  $("kpi-margem").textContent = fmtPct(margemMedia);
  $("kpi-margem").className = `kpi-value ${margemMedia >= 0 ? "profit-pos" : "profit-neg"}`;

  // ---- Tabela ----
  $("sales-empty").hidden = vendas.length > 0;
  $("sales-body").innerHTML = vendas
    .map((v) => {
      const lucroVenda = (v.precoVenda || 0) - (v.custoTotal || 0);
      const extrasTaxas = (v.extras || 0) + (v.custoTaxa || 0);
      const data = new Date(v._ms).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
      return `
        <tr>
          <td>${esc(data)}</td>
          <td class="name">${esc(v.nome)}</td>
          <td class="num">${fmtMoney(v.custoFilamento)}</td>
          <td class="num">${fmtMoney(v.custoEnergia)}</td>
          <td class="num">${fmtMoney(extrasTaxas)}</td>
          <td class="num">${fmtMoney(v.custoTotal)}</td>
          <td class="num">${fmtMoney(v.precoVenda)}</td>
          <td class="num ${lucroVenda >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroVenda)}</td>
          <td><button class="btn btn-danger btn-sm" data-action="delete-sale" data-id="${esc(v.id)}">Excluir</button></td>
        </tr>`;
    })
    .join("");
}

$("sales-body").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action='delete-sale']");
  if (!btn) return;
  if (!window.confirm("Excluir este registro de venda? Essa ação não pode ser desfeita.")) return;
  try {
    await deleteDoc(doc(db, COL_VENDAS, btn.dataset.id));
    toast("Registro excluído.");
  } catch (err) {
    toast(`Erro ao excluir: ${err.code || err.message}`, true);
  }
});

/* ---------------------------------------------------------
   9. ABA 2 — CATÁLOGO DE PRODUTOS
   --------------------------------------------------------- */

/** Cadastra um novo produto no catálogo. */
$("catalog-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("catalog-error", "");

  const user = auth.currentUser;
  if (!user) return showError("catalog-error", "Sessão expirada. Faça login novamente.");

  const nome = $("cat-nome").value.trim();
  const material = $("cat-material").value.trim();
  const peso = readNum("cat-peso");
  const horas = readNum("cat-horas");
  const precoSugerido = readNum("cat-preco");
  const imagem = $("cat-imagem").value.trim();
  const descricao = $("cat-descricao").value.trim();

  if (!nome) return showError("catalog-error", "Informe o nome do modelo.");
  if (!material) return showError("catalog-error", "Informe o material/categoria.");
  if (peso < 0 || horas < 0 || precoSugerido < 0) return showError("catalog-error", "Os valores não podem ser negativos.");
  if (imagem && !safeImageUrl(imagem)) return showError("catalog-error", "A URL da imagem deve começar com http:// ou https://.");

  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  btn.disabled = true;
  try {
    await addDoc(collection(db, COL_CATALOGO), {
      uid: user.uid,
      nome,
      material,
      peso,
      horas,
      precoSugerido,
      imagem: safeImageUrl(imagem),
      descricao,
      createdAt: serverTimestamp(),
    });
    e.target.reset();
    toast("Produto adicionado ao catálogo!");
  } catch (err) {
    showError("catalog-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    btn.disabled = false;
  }
});

/** Renderiza a grade de produtos. O custo base usa rolo/watts/tarifa do formulário de vendas. */
function renderCatalogo() {
  const grid = $("catalog-grid");
  $("catalog-empty").hidden = state.catalogo.length > 0;

  const precoRolo = readNum("sale-rolo");
  const watts = readNum("sale-watts");
  const tarifa = readNum("sale-tarifa");

  grid.innerHTML = state.catalogo
    .map((p) => {
      const custoBase = (p.peso / 1000) * precoRolo + (watts / 1000) * p.horas * tarifa;
      const lucroEst = (p.precoSugerido || 0) - custoBase;
      const img = safeImageUrl(p.imagem) || PLACEHOLDER_IMG;
      return `
        <article class="product-card">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome)}" loading="lazy" referrerpolicy="no-referrer" />
            <span class="tag">${esc(p.material || "—")}</span>
          </div>
          <div class="product-body">
            <h3 class="product-title">${esc(p.nome)}</h3>
            <p class="product-desc">${esc(p.descricao || "")}</p>
            <div class="product-price">${fmtMoney(p.precoSugerido)}</div>

            <div class="metrics">
              <div><span>Peso</span><strong>${(p.peso || 0).toLocaleString("pt-BR")} g</strong></div>
              <div><span>Tempo</span><strong>${(p.horas || 0).toLocaleString("pt-BR")} h</strong></div>
              <div><span>Custo base est.</span><strong>${fmtMoney(custoBase)}</strong></div>
              <div><span>Lucro est.</span><strong class="${lucroEst >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroEst)}</strong></div>
            </div>

            <div class="product-actions">
              <button class="btn btn-primary btn-sm" data-action="sell" data-id="${esc(p.id)}">Vender</button>
              <button class="btn btn-danger btn-sm" data-action="delete-product" data-id="${esc(p.id)}">Excluir</button>
            </div>
          </div>
        </article>`;
    })
    .join("");
}

// Fallback automático quando a imagem falha ao carregar (evento 'error' não propaga → captura)
$("catalog-grid").addEventListener(
  "error",
  (e) => {
    const el = e.target;
    if (el.tagName === "IMG" && el.src !== PLACEHOLDER_IMG) el.src = PLACEHOLDER_IMG;
  },
  true
);

$("catalog-grid").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn) return;
  const produto = state.catalogo.find((p) => p.id === btn.dataset.id);
  if (!produto) return;

  if (btn.dataset.action === "sell") {
    fillSaleFromProduct(produto);
    switchTab("vendas");
    $("sale-form").scrollIntoView({ behavior: "smooth", block: "start" });
    toast(`"${produto.nome}" carregado no formulário de venda.`);
  }

  if (btn.dataset.action === "delete-product") {
    if (!window.confirm(`Excluir "${produto.nome}" do catálogo?`)) return;
    try {
      await deleteDoc(doc(db, COL_CATALOGO, produto.id));
      toast("Produto removido do catálogo.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.code || err.message}`, true);
    }
  }
});

/** Modo Vitrine: oculta cadastro e métricas internas (via classe no <body>). */
$("vitrine-btn").addEventListener("click", () => {
  const ativo = document.body.classList.toggle("vitrine");
  const btn = $("vitrine-btn");
  btn.setAttribute("aria-pressed", String(ativo));
  btn.textContent = ativo ? "✖ Sair do Modo Vitrine" : "🖼️ Modo Vitrine";
});

/* ---------------------------------------------------------
   10. INICIALIZAÇÃO
   --------------------------------------------------------- */
updatePreview();

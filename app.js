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
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// Coloque aqui o seu número do WhatsApp (55 + DDD + número, apenas dígitos)
const WHATSAPP_NUMERO = "5583999999999";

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
  const raw = String(el.value ?? "").trim().replace(",", ".");
  const n = parseFloat(raw);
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

function buildWhatsAppUrl(produto) {
  const phone = String(WHATSAPP_NUMERO || "").replace(/\D/g, "");
  if (!phone) return "";
  const precoTexto = fmtMoney(produto.precoSugerido || 0);
  const texto = `Olá! Tenho interesse no item *${produto.nome}* (${precoTexto}) do catálogo da Núcleo 3D.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(texto)}`;
}

const PLACEHOLDER_IMG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
      <rect width="400" height="300" fill="#eaf0f7"/>
      <g fill="none" stroke="#143d5e" stroke-width="6" stroke-linejoin="round" opacity="0.85">
        <path d="M200 90 L260 125 L260 185 L200 220 L140 185 L140 125 Z"/>
        <path d="M200 155 L260 125 M200 155 L140 125 M200 155 L200 220"/>
      </g>
      <text x="200" y="262" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#5a6d82">Sem imagem</text>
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
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3500);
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
  watts = 0,
  tarifa = 0,
  extras = 0,
  taxaPct = 0,
  precoVenda = 0,
}) {
  const custoFilamento = (peso / 1000) * precoRolo;
  const custoEnergia = (watts / 1000) * horas * tarifa;
  const custoTaxa = precoVenda * (taxaPct / 100);
  const custoTotal = custoFilamento + custoEnergia + extras + custoTaxa;
  const lucro = precoVenda - custoTotal;
  const margem = precoVenda > 0 ? (lucro / precoVenda) * 100 : 0;
  return { custoFilamento, custoEnergia, custoTaxa, custoTotal, lucro, margem };
}

const state = {
  user: null,
  vendas: [],
  catalogo: [],
  filters: {
    query: "",
    material: "",
    stock: "all",
  },
  unsubVendas: null,
  unsubCatalogo: null,
  savingVenda: false,
  savingCatalogo: false,
  editingProductId: null,
};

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
  const vitrineBtn = $("vitrine-btn");
  const vitrineAtivo = vitrineBtn?.getAttribute("aria-pressed") === "true";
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
  if (!email || !password) {
    showError("login-error", "Preencha e-mail e senha.");
    return;
  }

  const btn = $("login-btn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Entrando…";
  }

  try {
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    showError(
      "login-error",
      AUTH_ERRORS[err.code] || `Erro ao entrar (${err.code || err.message}).`
    );
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Entrar";
    }
  }
});

$("logout-btn")?.addEventListener("click", () => signOut(auth));

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (typeof ts.seconds === "number") return ts.seconds * 1000;
  return 0;
}

function startPublicCatalogListener() {
  if (state.unsubCatalogo) return;
  state.unsubCatalogo = onSnapshot(
    collection(db, COL_CATALOGO),
    (snap) => {
      state.catalogo = snap.docs
        .map((d) => {
          const data = d.data() || {};
          return { id: d.id, ...data, _ms: toMillis(data.createdAt) };
        })
        .sort((a, b) => b._ms - a._ms);
      renderMaterialFilter();
      renderCatalogo();
      renderProductSelect();
      updateSalePreview();
    },
    (err) => {
      console.error("Erro no listener do catálogo:", err);
      toast(`Erro ao carregar catálogo: ${err.code || err.message}`, true);
      renderCatalogo();
    }
  );
}

function startPrivateSalesListener(uid) {
  if (state.unsubVendas) state.unsubVendas();
  state.unsubVendas = onSnapshot(
    query(collection(db, COL_VENDAS), where("uid", "==", uid)),
    (snap) => {
      state.vendas = snap.docs
        .map((d) => {
          const data = d.data() || {};
          return { id: d.id, ...data, _ms: toMillis(data.createdAt) };
        })
        .sort((a, b) => b._ms - a._ms);
      renderVendas();
    },
    (err) => {
      console.error("Erro no listener de vendas:", err);
      toast(`Erro ao carregar vendas: ${err.code || err.message}`, true);
    }
  );
}

function stopPrivateSalesListener() {
  if (state.unsubVendas) state.unsubVendas();
  state.unsubVendas = null;
}

onAuthStateChanged(auth, (user) => {
  state.user = user;

  if ($("login-screen")) $("login-screen").hidden = true;
  if ($("app")) $("app").hidden = false;

  if (user) {
    if ($("user-email")) $("user-email").textContent = user.email || "";
    if ($("login-password")) $("login-password").value = "";
    setAdminMode(true);
    switchTab("vendas");
    startPrivateSalesListener(user.uid);
  } else {
    stopPrivateSalesListener();
    state.vendas = [];
    if ($("vitrine-btn")) {
      $("vitrine-btn").setAttribute("aria-pressed", "false");
      $("vitrine-btn").textContent = "🖼️ Modo Vitrine";
    }
    setAdminMode(false);
  }
});

function switchTab(name) {
  if (name === "vendas" && !state.user) {
    name = "catalogo";
  }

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

/* =========================================================
   CATÁLOGO: CADASTRO, EDIÇÃO, FILTROS E ESTOQUE (ADMIN)
   ========================================================= */
function readCatalogForm() {
  return {
    nome: $("cat-nome")?.value.trim() || "",
    material: $("cat-material")?.value.trim() || "",
    estoque: readInt("cat-estoque"),
    peso: readNum("cat-peso"),
    precoRolo: readNum("cat-rolo"),
    horas: readNum("cat-horas"),
    watts: readNum("cat-watts"),
    tarifa: readNum("cat-tarifa"),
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
    watts: f.watts,
    tarifa: f.tarifa,
    extras: f.extras,
    taxaPct: f.taxaPct,
    precoVenda: f.precoSugerido,
  });

  if ($("pv-filamento")) $("pv-filamento").textContent = fmtMoney(r.custoFilamento);
  if ($("pv-energia")) $("pv-energia").textContent = fmtMoney(r.custoEnergia);
  if ($("pv-taxa")) $("pv-taxa").textContent = fmtMoney(r.custoTaxa);
  if ($("pv-custo")) $("pv-custo").textContent = fmtMoney(r.custoTotal);
  if ($("pv-lucro")) {
    $("pv-lucro").textContent = fmtMoney(r.lucro);
    $("pv-lucro").className = r.lucro >= 0 ? "profit-pos" : "profit-neg";
  }
  if ($("pv-margem")) {
    $("pv-margem").textContent = fmtPct(r.margem);
    $("pv-margem").className = r.lucro >= 0 ? "profit-pos" : "profit-neg";
  }
}

function startEditProduct(p) {
  state.editingProductId = p.id;
  if ($("cat-nome")) $("cat-nome").value = p.nome || "";
  if ($("cat-material")) $("cat-material").value = p.material || "";
  if ($("cat-estoque")) $("cat-estoque").value = Number.isFinite(Number(p.estoque)) ? p.estoque : 0;
  if ($("cat-peso")) $("cat-peso").value = p.peso ?? 0;
  if ($("cat-rolo")) $("cat-rolo").value = p.precoRolo ?? 110;
  if ($("cat-horas")) $("cat-horas").value = p.horas ?? 0;
  if ($("cat-watts")) $("cat-watts").value = p.watts ?? 150;
  if ($("cat-tarifa")) $("cat-tarifa").value = p.tarifa ?? 0.95;
  if ($("cat-extras")) $("cat-extras").value = p.extras ?? 0;
  if ($("cat-taxa")) $("cat-taxa").value = p.taxaPct ?? 0;
  if ($("cat-preco")) $("cat-preco").value = p.precoSugerido ?? 0;
  if ($("cat-imagem")) $("cat-imagem").value = p.imagem || "";
  if ($("cat-descricao")) $("cat-descricao").value = p.descricao || "";

  if ($("catalog-form-title")) $("catalog-form-title").textContent = `Editando: ${p.nome}`;
  if ($("catalog-submit-btn")) $("catalog-submit-btn").textContent = "Salvar alterações";
  if ($("catalog-cancel-edit")) $("catalog-cancel-edit").hidden = false;

  showError("catalog-error", "");
  updateCatalogPreview();
  $("catalog-form-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function exitEditMode() {
  state.editingProductId = null;
  $("catalog-form")?.reset();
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
  if (state.savingCatalogo) return;
  showError("catalog-error", "");

  const user = auth.currentUser;
  if (!user) return showError("catalog-error", "Sessão expirada. Faça login novamente.");

  const f = readCatalogForm();
  if (!f.nome) return showError("catalog-error", "Informe o nome do modelo.");
  if (!f.material) return showError("catalog-error", "Informe o material/categoria.");
  if (f.estoque < 0) return showError("catalog-error", "O estoque não pode ser negativo.");
  if (f.taxaPct < 0 || f.taxaPct > 100) {
    return showError("catalog-error", "A taxa deve estar entre 0 e 100%.");
  }
  if ([f.peso, f.precoRolo, f.horas, f.watts, f.tarifa, f.extras, f.precoSugerido].some((n) => n < 0)) {
    return showError("catalog-error", "Os valores não podem ser negativos.");
  }
  if (f.imagem && !safeImageUrl(f.imagem)) {
    return showError("catalog-error", "A URL da imagem deve começar com http:// ou https://.");
  }

  const r = calcularCustosUnitario({
    peso: f.peso,
    precoRolo: f.precoRolo,
    horas: f.horas,
    watts: f.watts,
    tarifa: f.tarifa,
    extras: f.extras,
    taxaPct: f.taxaPct,
    precoVenda: f.precoSugerido,
  });

  const payload = {
    nome: f.nome,
    material: f.material,
    estoque: f.estoque,
    peso: f.peso,
    precoRolo: f.precoRolo,
    horas: f.horas,
    watts: f.watts,
    tarifa: f.tarifa,
    extras: f.extras,
    taxaPct: f.taxaPct,
    custoFilamento: r.custoFilamento,
    custoEnergia: r.custoEnergia,
    custoTaxa: r.custoTaxa,
    custoTotal: r.custoTotal,
    precoSugerido: f.precoSugerido,
    imagem: safeImageUrl(f.imagem),
    descricao: f.descricao,
  };

  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  state.savingCatalogo = true;
  if (btn) btn.disabled = true;

  try {
    if (state.editingProductId) {
      await updateDoc(doc(db, COL_CATALOGO, state.editingProductId), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      toast("Produto atualizado com sucesso!");
    } else {
      await addDoc(collection(db, COL_CATALOGO), {
        uid: user.uid,
        ...payload,
        createdAt: serverTimestamp(),
      });
      toast("Produto adicionado ao catálogo!");
    }
    exitEditMode();
  } catch (err) {
    showError("catalog-error", `Não foi possível salvar: ${err.code || err.message}`);
  } finally {
    state.savingCatalogo = false;
    if (btn) btn.disabled = false;
  }
});

function renderMaterialFilter() {
  const select = $("catalog-material-filter");
  if (!select) return;

  const materiais = Array.from(
    new Set(
      state.catalogo
        .map((p) => String(p.material || "").trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b, "pt-BR"));

  const current = state.filters.material;
  select.innerHTML =
    `<option value="">Todos os materiais</option>` +
    materiais
      .map((m) => `<option value="${esc(m)}">${esc(m)}</option>`)
      .join("");

  select.value = materiais.includes(current) ? current : "";
  state.filters.material = select.value;
}

function getFilteredCatalog() {
  const q = normalizeText(state.filters.query);
  const materialFilter = normalizeText(state.filters.material);
  const stockFilter = state.filters.stock;

  return state.catalogo.filter((p) => {
    const estoque = Number.isFinite(Number(p.estoque))
      ? Math.max(0, Math.floor(Number(p.estoque)))
      : 0;

    if (stockFilter === "in-stock" && estoque <= 0) return false;
    if (stockFilter === "out-of-stock" && estoque > 0) return false;

    if (materialFilter && normalizeText(p.material) !== materialFilter) {
      return false;
    }

    if (q) {
      const haystack = normalizeText(
        `${p.nome || ""} ${p.material || ""} ${p.descricao || ""}`
      );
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

  if ($("catalog-empty")) $("catalog-empty").hidden = hasCatalogItems;
  if ($("catalog-no-results")) {
    $("catalog-no-results").hidden = !hasCatalogItems || filtered.length > 0;
  }

  grid.innerHTML = filtered
    .map((p) => {
      const estoque = Number.isFinite(Number(p.estoque)) ? Math.max(0, Math.floor(Number(p.estoque))) : 0;
      const semEstoque = estoque <= 0;
      const img = safeImageUrl(p.imagem) || PLACEHOLDER_IMG;
      const waUrl = buildWhatsAppUrl(p);

      const r = calcularCustosUnitario({
        peso: Number(p.peso) || 0,
        precoRolo: Number(p.precoRolo) || 0,
        horas: Number(p.horas) || 0,
        watts: Number(p.watts) || 0,
        tarifa: Number(p.tarifa) || 0,
        extras: Number(p.extras) || 0,
        taxaPct: Number(p.taxaPct) || 0,
        precoVenda: Number(p.precoSugerido) || 0,
      });

      const custoUnit = Number.isFinite(Number(p.custoTotal)) ? Number(p.custoTotal) : r.custoTotal;
      const lucroUnit = (Number(p.precoSugerido) || 0) - custoUnit;

      return `
        <article class="product-card">
          <div class="product-media">
            <img src="${esc(img)}" alt="${esc(p.nome || "Produto")}" loading="lazy" referrerpolicy="no-referrer" />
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
              ${waUrl && !semEstoque ? `<a class="btn btn-whatsapp btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">💬 Pedir no WhatsApp</a>` : ""}
              <button type="button" class="btn btn-secondary btn-sm admin-product-btn" data-action="edit-product" data-id="${esc(p.id)}">Editar</button>
              <button type="button" class="btn btn-primary btn-sm admin-product-btn" data-action="sell" data-id="${esc(p.id)}" ${semEstoque ? "disabled" : ""}>Vender</button>
              <button type="button" class="btn btn-danger btn-sm admin-product-btn" data-action="delete-product" data-id="${esc(p.id)}">Excluir</button>
            </div>
          </div>
        </article>`;
    })
    .join("");
}

$("catalog-search")?.addEventListener("input", (e) => {
  state.filters.query = e.target.value || "";
  renderCatalogo();
});

$("catalog-material-filter")?.addEventListener("change", (e) => {
  state.filters.material = e.target.value || "";
  renderCatalogo();
});

$("catalog-stock-filter")?.addEventListener("change", (e) => {
  state.filters.stock = e.target.value || "all";
  renderCatalogo();
});

$("catalog-clear-filters")?.addEventListener("click", () => {
  state.filters.query = "";
  state.filters.material = "";
  state.filters.stock = "all";
  if ($("catalog-search")) $("catalog-search").value = "";
  if ($("catalog-material-filter")) $("catalog-material-filter").value = "";
  if ($("catalog-stock-filter")) $("catalog-stock-filter").value = "all";
  renderCatalogo();
});

$("catalog-grid")?.addEventListener(
  "error",
  (e) => {
    const el = e.target;
    if (el && el.tagName === "IMG" && el.src !== PLACEHOLDER_IMG) {
      el.src = PLACEHOLDER_IMG;
    }
  },
  true
);

$("catalog-grid")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action]");
  if (!btn || !state.user) return;
  const produto = state.catalogo.find((p) => p.id === btn.dataset.id);
  if (!produto) return;

  if (btn.dataset.action === "edit-product") {
    startEditProduct(produto);
  }

  if (btn.dataset.action === "sell") {
    fillSaleFromProduct(produto);
    switchTab("vendas");
    $("sale-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
    toast(`"${produto.nome}" selecionado para venda.`);
  }

  if (btn.dataset.action === "delete-product") {
    if (!window.confirm(`Excluir "${produto.nome}" do catálogo?`)) return;
    try {
      if (state.editingProductId === produto.id) {
        exitEditMode();
      }
      await deleteDoc(doc(db, COL_CATALOGO, produto.id));
      toast("Produto removido do catálogo.");
    } catch (err) {
      toast(`Erro ao excluir: ${err.code || err.message}`, true);
    }
  }
});

/* =========================================================
   VENDAS: REGISTRO SIMPLES COM CLIENTE E BAIXA DE ESTOQUE
   ========================================================= */
function renderProductSelect() {
  const select = $("sale-product-select");
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    `<option value="">— Selecione um produto —</option>` +
    state.catalogo
      .map((p) => {
        const estoque = Number.isFinite(Number(p.estoque)) ? Math.max(0, Math.floor(Number(p.estoque))) : 0;
        const status = estoque > 0 ? `${estoque} un.` : "ESGOTADO";
        return `<option value="${esc(p.id)}">${esc(p.nome)} — ${status}</option>`;
      })
      .join("");
  select.value = state.catalogo.some((p) => p.id === current) ? current : "";
}

function getSelectedProduct() {
  const id = $("sale-product-select")?.value;
  return state.catalogo.find((p) => p.id === id) || null;
}

function fillSaleFromProduct(p) {
  if ($("sale-product-select")) $("sale-product-select").value = p.id;
  if ($("sale-preco")) $("sale-preco").value = p.precoSugerido ?? 0;
  if ($("sale-qtd")) $("sale-qtd").value = 1;
  updateSalePreview();
}

function updateSalePreview() {
  const produto = getSelectedProduct();
  const qtd = Math.max(0, readInt("sale-qtd"));
  const precoUnit = readNum("sale-preco");

  if (!produto) {
    if ($("sale-estoque-info")) $("sale-estoque-info").value = "—";
    if ($("pv-venda-total")) $("pv-venda-total").textContent = "R$ 0,00";
    if ($("pv-venda-custo")) $("pv-venda-custo").textContent = "R$ 0,00";
    if ($("pv-venda-lucro")) {
      $("pv-venda-lucro").textContent = "R$ 0,00";
      $("pv-venda-lucro").className = "";
    }
    if ($("pv-venda-estoque")) {
      $("pv-venda-estoque").textContent = "—";
      $("pv-venda-estoque").className = "";
    }
    return;
  }

  const estoqueAtual = Number.isFinite(Number(produto.estoque))
    ? Math.max(0, Math.floor(Number(produto.estoque)))
    : 0;
  const r = calcularCustosUnitario({
    peso: Number(produto.peso) || 0,
    precoRolo: Number(produto.precoRolo) || 0,
    horas: Number(produto.horas) || 0,
    watts: Number(produto.watts) || 0,
    tarifa: Number(produto.tarifa) || 0,
    extras: Number(produto.extras) || 0,
    taxaPct: Number(produto.taxaPct) || 0,
    precoVenda: precoUnit,
  });

  const vendaTotal = precoUnit * qtd;
  const custoTotal = r.custoTotal * qtd;
  const lucroTotal = vendaTotal - custoTotal;
  const estoqueApos = estoqueAtual - qtd;

  if ($("sale-estoque-info")) $("sale-estoque-info").value = `${estoqueAtual} un.`;
  if ($("pv-venda-total")) $("pv-venda-total").textContent = fmtMoney(vendaTotal);
  if ($("pv-venda-custo")) $("pv-venda-custo").textContent = fmtMoney(custoTotal);
  if ($("pv-venda-lucro")) {
    $("pv-venda-lucro").textContent = fmtMoney(lucroTotal);
    $("pv-venda-lucro").className = lucroTotal >= 0 ? "profit-pos" : "profit-neg";
  }
  if ($("pv-venda-estoque")) {
    $("pv-venda-estoque").textContent = `${estoqueApos} un.`;
    $("pv-venda-estoque").className = estoqueApos >= 0 ? "profit-pos" : "profit-neg";
  }
}

$("sale-product-select")?.addEventListener("change", () => {
  const produto = getSelectedProduct();
  if (produto && $("sale-preco")) {
    $("sale-preco").value = produto.precoSugerido ?? 0;
  }
  updateSalePreview();
});

$("sale-form")?.addEventListener("input", updateSalePreview);

function resetSaleForm() {
  $("sale-form")?.reset();
  if ($("sale-qtd")) $("sale-qtd").value = 1;
  if ($("sale-estoque-info")) $("sale-estoque-info").value = "—";
  showError("sale-error", "");
  updateSalePreview();
}

$("sale-reset")?.addEventListener("click", resetSaleForm);

$("sale-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.savingVenda) return;
  showError("sale-error", "");

  const user = auth.currentUser;
  if (!user) return showError("sale-error", "Sessão expirada. Faça login novamente.");

  const produto = getSelectedProduct();
  const cliente = $("sale-cliente")?.value.trim() || "";
  const quantidade = readInt("sale-qtd");
  const precoUnit = readNum("sale-preco");

  if (!produto) return showError("sale-error", "Selecione um produto do catálogo.");
  if (!cliente) return showError("sale-error", "Informe o nome do cliente.");
  if (quantidade < 1) return showError("sale-error", "A quantidade deve ser pelo menos 1.");
  if (precoUnit < 0) return showError("sale-error", "O preço unitário não pode ser negativo.");

  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  state.savingVenda = true;
  if (btn) btn.disabled = true;

  try {
    const productRef = doc(db, COL_CATALOGO, produto.id);
    const saleRef = doc(collection(db, COL_VENDAS));

    await runTransaction(db, async (tx) => {
      const snap = await tx.get(productRef);
      if (!snap.exists()) {
        throw new Error("PRODUTO_NAO_ENCONTRADO");
      }

      const data = snap.data() || {};
      const estoqueAtual = Number.isFinite(Number(data.estoque))
        ? Math.max(0, Math.floor(Number(data.estoque)))
        : 0;

      if (estoqueAtual < quantidade) {
        throw new Error(`ESTOQUE_INSUFICIENTE:${estoqueAtual}`);
      }

      const r = calcularCustosUnitario({
        peso: Number(data.peso) || 0,
        precoRolo: Number(data.precoRolo) || 0,
        horas: Number(data.horas) || 0,
        watts: Number(data.watts) || 0,
        tarifa: Number(data.tarifa) || 0,
        extras: Number(data.extras) || 0,
        taxaPct: Number(data.taxaPct) || 0,
        precoVenda: precoUnit,
      });

      const totalVenda = precoUnit * quantidade;
      const custoTotal = r.custoTotal * quantidade;
      const lucro = totalVenda - custoTotal;

      tx.update(productRef, { estoque: estoqueAtual - quantidade });
      tx.set(saleRef, {
        uid: user.uid,
        produtoId: produto.id,
        nome: data.nome || produto.nome,
        cliente,
        quantidade,
        precoUnitario: precoUnit,
        precoVenda: totalVenda,
        custoTotal,
        lucro,
        createdAt: serverTimestamp(),
      });
    });

    toast("Venda registrada! Estoque atualizado.");
    resetSaleForm();
  } catch (err) {
    if (err.message === "PRODUTO_NAO_ENCONTRADO") {
      showError("sale-error", "Este produto não existe mais no catálogo.");
    } else if (err.message && err.message.startsWith("ESTOQUE_INSUFICIENTE:")) {
      const disp = err.message.split(":")[1];
      showError("sale-error", `Estoque insuficiente. Disponível: ${disp} un.`);
    } else {
      showError("sale-error", `Não foi possível registrar a venda: ${err.code || err.message}`);
    }
  } finally {
    state.savingVenda = false;
    if (btn) btn.disabled = false;
  }
});

function renderVendas() {
  const vendas = state.vendas;

  const faturamento = vendas.reduce((s, v) => s + (Number(v.precoVenda) || 0), 0);
  const custo = vendas.reduce((s, v) => s + (Number(v.custoTotal) || 0), 0);
  const lucro = faturamento - custo;

  const comPreco = vendas.filter((v) => (Number(v.precoVenda) || 0) > 0);
  const margemMedia = comPreco.length
    ? comPreco.reduce(
        (s, v) =>
          s +
          (((Number(v.precoVenda) || 0) - (Number(v.custoTotal) || 0)) /
            (Number(v.precoVenda) || 1)) *
            100,
        0
      ) / comPreco.length
    : 0;

  if ($("kpi-faturamento")) $("kpi-faturamento").textContent = fmtMoney(faturamento);
  if ($("kpi-custo")) $("kpi-custo").textContent = fmtMoney(custo);
  if ($("kpi-lucro")) {
    $("kpi-lucro").textContent = fmtMoney(lucro);
    $("kpi-lucro").className = `kpi-value ${lucro >= 0 ? "profit-pos" : "profit-neg"}`;
  }
  if ($("kpi-margem")) {
    $("kpi-margem").textContent = fmtPct(margemMedia);
    $("kpi-margem").className = `kpi-value ${margemMedia >= 0 ? "profit-pos" : "profit-neg"}`;
  }

  if ($("sales-empty")) $("sales-empty").hidden = vendas.length > 0;
  if ($("sales-body")) {
    $("sales-body").innerHTML = vendas
      .map((v) => {
        const lucroVenda = (Number(v.precoVenda) || 0) - (Number(v.custoTotal) || 0);
        const qtd = Number.isFinite(Number(v.quantidade)) ? Number(v.quantidade) : 1;
        const data = new Date(v._ms || Date.now()).toLocaleString("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
        });
        return `
          <tr>
            <td>${esc(data)}</td>
            <td class="name">${esc(v.cliente || "—")}</td>
            <td class="name">${esc(v.nome)}</td>
            <td class="num">${qtd}</td>
            <td class="num">${fmtMoney(Number(v.custoTotal) || 0)}</td>
            <td class="num">${fmtMoney(Number(v.precoVenda) || 0)}</td>
            <td class="num ${lucroVenda >= 0 ? "profit-pos" : "profit-neg"}">${fmtMoney(lucroVenda)}</td>
            <td><button type="button" class="btn btn-danger btn-sm" data-action="delete-sale" data-id="${esc(v.id)}">Excluir</button></td>
          </tr>`;
      })
      .join("");
  }
}

$("sales-body")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action='delete-sale']");
  if (!btn || !state.user) return;
  if (!window.confirm("Excluir este registro de venda? (O estoque não será revertido automaticamente.)")) return;
  try {
    await deleteDoc(doc(db, COL_VENDAS, btn.dataset.id));
    toast("Registro excluído.");
  } catch (err) {
    toast(`Erro ao excluir: ${err.code || err.message}`, true);
  }
});

$("vitrine-btn")?.addEventListener("click", () => {
  const btn = $("vitrine-btn");
  if (!btn) return;
  const ativo = btn.getAttribute("aria-pressed") !== "true";
  btn.setAttribute("aria-pressed", String(ativo));
  btn.textContent = ativo ? "✖ Sair do Modo Vitrine" : "🖼️ Modo Vitrine";
  document.body.classList.toggle("vitrine", ativo);
});

// Inicializa o listener público imediatamente (não depende de Auth)
startPublicCatalogListener();
updateCatalogPreview();
updateSalePreview();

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

// Coloque aqui o seu número do WhatsApp (55 + DDD + número, apenas dígitos)
const WHATSAPP_NUMERO = "5583993182508";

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

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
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

function calcular({ peso, precoRolo, horas, watts, tarifa, extras, taxaPct, precoVenda }) {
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
  unsubVendas: null,
  unsubCatalogo: null,
  savingVenda: false,
  savingCatalogo: false,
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
    switchTab("catalogo");
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("#open-login-btn")) {
    openLoginScreen();
  } else if (e.target.closest("#back-catalog-btn")) {
    closeLoginScreen();
  }
});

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
  return ts && typeof ts.toMillis === "function" ? ts.toMillis() : Date.now();
}

function startPublicCatalogListener() {
  if (state.unsubCatalogo) return;
  state.unsubCatalogo = onSnapshot(
    collection(db, COL_CATALOGO),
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

function startPrivateSalesListener(uid) {
  if (state.unsubVendas) state.unsubVendas();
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
}

function stopPrivateSalesListener() {
  if (state.unsubVendas) state.unsubVendas();
  state.unsubVendas = null;
}

onAuthStateChanged(auth, (user) => {
  state.user = user;
  startPublicCatalogListener();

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

const SALE_DEFAULTS = {
  nome: "",
  peso: "0",
  rolo: "110.00",
  horas: "0",
  watts: "150",
  tarifa: "0.95",
  extras: "0.00",
  taxa: "0",
  preco: "0",
};

function readSaleForm() {
  return {
    nome: $("sale-nome")?.value.trim() || "",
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

function updatePreview() {
  const r = calcular(readSaleForm());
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

$("sale-form")?.addEventListener("input", (e) => {
  updatePreview();
  if (["sale-rolo", "sale-watts", "sale-tarifa"].includes(e.target?.id)) {
    renderCatalogo();
  }
});

$("sale-product-select")?.addEventListener("change", (e) => {
  const produto = state.catalogo.find((p) => p.id === e.target.value);
  if (produto) fillSaleFromProduct(produto);
});

function fillSaleFromProduct(p) {
  if ($("sale-nome")) $("sale-nome").value = p.nome || "";
  if ($("sale-peso")) $("sale-peso").value = p.peso ?? 0;
  if ($("sale-horas")) $("sale-horas").value = p.horas ?? 0;
  if ($("sale-preco")) $("sale-preco").value = p.precoSugerido ?? 0;
  if ($("sale-product-select")) $("sale-product-select").value = p.id;
  updatePreview();
}

function renderProductSelect() {
  const select = $("sale-product-select");
  if (!select) return;
  const current = select.value;
  select.innerHTML =
    `<option value="">— Digitar manualmente —</option>` +
    state.catalogo
      .map(
        (p) =>
          `<option value="${esc(p.id)}">${esc(p.nome)} (${esc(p.material || "—")})</option>`
      )
      .join("");
  select.value = state.catalogo.some((p) => p.id === current) ? current : "";
}

function resetSaleForm() {
  if ($("sale-product-select")) $("sale-product-select").value = "";
  if ($("sale-nome")) $("sale-nome").value = SALE_DEFAULTS.nome;
  if ($("sale-peso")) $("sale-peso").value = SALE_DEFAULTS.peso;
  if ($("sale-rolo")) $("sale-rolo").value = SALE_DEFAULTS.rolo;
  if ($("sale-horas")) $("sale-horas").value = SALE_DEFAULTS.horas;
  if ($("sale-watts")) $("sale-watts").value = SALE_DEFAULTS.watts;
  if ($("sale-tarifa")) $("sale-tarifa").value = SALE_DEFAULTS.tarifa;
  if ($("sale-extras")) $("sale-extras").value = SALE_DEFAULTS.extras;
  if ($("sale-taxa")) $("sale-taxa").value = SALE_DEFAULTS.taxa;
  if ($("sale-preco")) $("sale-preco").value = SALE_DEFAULTS.preco;
  showError("sale-error", "");
  updatePreview();
  renderCatalogo();
}

$("sale-reset")?.addEventListener("click", resetSaleForm);

$("sale-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.savingVenda) return;
  showError("sale-error", "");

  const user = auth.currentUser;
  if (!user) return showError("sale-error", "Sessão expirada. Faça login novamente.");

  const f = readSaleForm();
  if (!f.nome) return showError("sale-error", "Informe o nome do produto.");
  if (f.taxaPct < 0 || f.taxaPct > 100) {
    return showError("sale-error", "A taxa deve estar entre 0 e 100%.");
  }
  if ([f.peso, f.precoRolo, f.horas, f.watts, f.tarifa, f.extras, f.precoVenda].some((n) => n < 0)) {
    return showError("sale-error", "Os valores não podem ser negativos.");
  }

  const r = calcular(f);
  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  state.savingVenda = true;
  if (btn) btn.disabled = true;

  try {
    await addDoc(collection(db, COL_VENDAS), {
      uid: user.uid,
      produtoId: $("sale-product-select")?.value || null,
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
    state.savingVenda = false;
    if (btn) btn.disabled = false;
  }
});

function renderVendas() {
  const vendas = state.vendas;

  const faturamento = vendas.reduce((s, v) => s + (v.precoVenda || 0), 0);
  const custo = vendas.reduce((s, v) => s + (v.custoTotal || 0), 0);
  const lucro = faturamento - custo;

  const comPreco = vendas.filter((v) => (v.precoVenda || 0) > 0);
  const margemMedia = comPreco.length
    ? comPreco.reduce((s, v) => s + ((v.precoVenda - v.custoTotal) / v.precoVenda) * 100, 0) /
      comPreco.length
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
        const lucroVenda = (v.precoVenda || 0) - (v.custoTotal || 0);
        const extrasTaxas = (v.extras || 0) + (v.custoTaxa || 0);
        const data = new Date(v._ms).toLocaleString("pt-BR", {
          dateStyle: "short",
          timeStyle: "short",
        });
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
            <td><button type="button" class="btn btn-danger btn-sm" data-action="delete-sale" data-id="${esc(v.id)}">Excluir</button></td>
          </tr>`;
      })
      .join("");
  }
}

$("sales-body")?.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-action='delete-sale']");
  if (!btn || !state.user) return;
  if (!window.confirm("Excluir este registro de venda? Essa ação não pode ser desfeita.")) return;
  try {
    await deleteDoc(doc(db, COL_VENDAS, btn.dataset.id));
    toast("Registro excluído.");
  } catch (err) {
    toast(`Erro ao excluir: ${err.code || err.message}`, true);
  }
});

$("catalog-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (state.savingCatalogo) return;
  showError("catalog-error", "");

  const user = auth.currentUser;
  if (!user) return showError("catalog-error", "Sessão expirada. Faça login novamente.");

  const nome = $("cat-nome")?.value.trim() || "";
  const material = $("cat-material")?.value.trim() || "";
  const peso = readNum("cat-peso");
  const horas = readNum("cat-horas");
  const precoSugerido = readNum("cat-preco");
  const imagem = $("cat-imagem")?.value.trim() || "";
  const descricao = $("cat-descricao")?.value.trim() || "";

  if (!nome) return showError("catalog-error", "Informe o nome do modelo.");
  if (!material) return showError("catalog-error", "Informe o material/categoria.");
  if (peso < 0 || horas < 0 || precoSugerido < 0) {
    return showError("catalog-error", "Os valores não podem ser negativos.");
  }
  if (imagem && !safeImageUrl(imagem)) {
    return showError("catalog-error", "A URL da imagem deve começar com http:// ou https://.");
  }

  const btn = e.submitter || e.target.querySelector("button[type=submit]");
  state.savingCatalogo = true;
  if (btn) btn.disabled = true;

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
    state.savingCatalogo = false;
    if (btn) btn.disabled = false;
  }
});

function renderCatalogo() {
  const grid = $("catalog-grid");
  if (!grid) return;
  if ($("catalog-empty")) $("catalog-empty").hidden = state.catalogo.length > 0;

  const precoRolo = readNum("sale-rolo");
  const watts = readNum("sale-watts");
  const tarifa = readNum("sale-tarifa");

  grid.innerHTML = state.catalogo
    .map((p) => {
      const custoBase = ((p.peso || 0) / 1000) * precoRolo + ((watts || 0) / 1000) * (p.horas || 0) * tarifa;
      const lucroEst = (p.precoSugerido || 0) - custoBase;
      const img = safeImageUrl(p.imagem) || PLACEHOLDER_IMG;
      const waUrl = buildWhatsAppUrl(p);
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
              ${waUrl ? `<a class="btn btn-whatsapp btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener noreferrer">💬 Pedir no WhatsApp</a>` : ""}
              <button type="button" class="btn btn-primary btn-sm admin-product-btn" data-action="sell" data-id="${esc(p.id)}">Vender</button>
              <button type="button" class="btn btn-danger btn-sm admin-product-btn" data-action="delete-product" data-id="${esc(p.id)}">Excluir</button>
            </div>
          </div>
        </article>`;
    })
    .join("");
}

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

  if (btn.dataset.action === "sell") {
    fillSaleFromProduct(produto);
    switchTab("vendas");
    $("sale-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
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

$("vitrine-btn")?.addEventListener("click", () => {
  const btn = $("vitrine-btn");
  if (!btn) return;
  const ativo = btn.getAttribute("aria-pressed") !== "true";
  btn.setAttribute("aria-pressed", String(ativo));
  btn.textContent = ativo ? "✖ Sair do Modo Vitrine" : "🖼️ Modo Vitrine";
  document.body.classList.toggle("vitrine", ativo);
});

updatePreview();

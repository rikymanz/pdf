import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import { registerSW } from "virtual:pwa-register";
import pdfUrl from "../SPIGOLO.pdf?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const PDF_URL = pdfUrl;
const state = {
  pdf: null,
  page: 1,
  zoom: 1,
  fitScale: 1,
  renderTask: null,
  renderSequence: 0,
  installPrompt: null,
  touchStartX: 0,
  touchStartY: 0,
};

const ui = Object.fromEntries(
  [
    "viewer", "pageStage", "pdfCanvas", "loadingPanel", "loadingTitle", "loadingDetail",
    "errorPanel", "pageNumber", "pageCount", "prevPage", "nextPage", "zoomOut",
    "zoomIn", "zoomLabel", "installButton", "moreButton", "menuCard", "statusDot",
    "connectionLabel", "offlineLabel", "showInstallHelp", "installDialog",
    "installInstructions", "closeDialog",
  ].map((id) => [id, document.getElementById(id)])
);

document.querySelectorAll("[data-pdf-link]").forEach((link) => {
  link.href = PDF_URL;
});

function setConnectionStatus() {
  const online = navigator.onLine;
  ui.statusDot.classList.toggle("offline", !online);
  ui.connectionLabel.textContent = online ? "Online" : "Offline";
}

async function setOfflineStatus() {
  if (!("caches" in window)) {
    ui.offlineLabel.textContent = "Cache offline non disponibile";
    return;
  }

  const cached = await caches.match(PDF_URL);
  ui.offlineLabel.textContent = cached ? "Pronta offline" : "Preparazione dell’uso offline…";
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    ui.offlineLabel.textContent = "Uso offline non supportato";
    return;
  }

  registerSW({
    immediate: true,
    onRegisteredSW() {
      navigator.serviceWorker.ready.then(setOfflineStatus);
    },
    onRegisterError(error) {
      console.error("Service worker registration failed", error);
      ui.offlineLabel.textContent = "Salvataggio offline non riuscito";
    }
  });
}

function updateControls() {
  const pages = state.pdf?.numPages ?? 0;
  ui.pageNumber.value = state.page;
  ui.pageNumber.max = pages || 1;
  ui.pageCount.textContent = pages || "—";
  ui.prevPage.disabled = !pages || state.page <= 1;
  ui.nextPage.disabled = !pages || state.page >= pages;
  ui.zoomOut.disabled = !pages || state.zoom <= .7;
  ui.zoomIn.disabled = !pages || state.zoom >= 2.5;
  ui.zoomLabel.textContent = state.zoom === 1 ? "Adatta" : `${Math.round(state.zoom * 100)}%`;
}

function getAvailableWidth() {
  const style = getComputedStyle(ui.pageStage);
  return Math.max(
    280,
    ui.viewer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  );
}

async function renderPage() {
  if (!state.pdf) return;
  const sequence = ++state.renderSequence;
  const page = await state.pdf.getPage(state.page);
  if (sequence !== state.renderSequence) return;

  const baseViewport = page.getViewport({ scale: 1 });
  state.fitScale = Math.min(getAvailableWidth() / baseViewport.width, 1.55);
  const viewport = page.getViewport({ scale: state.fitScale * state.zoom });
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const canvas = ui.pdfCanvas;
  const context = canvas.getContext("2d", { alpha: false });

  canvas.width = Math.floor(viewport.width * pixelRatio);
  canvas.height = Math.floor(viewport.height * pixelRatio);
  canvas.style.width = `${Math.floor(viewport.width)}px`;
  canvas.style.height = `${Math.floor(viewport.height)}px`;
  canvas.setAttribute("aria-label", `Pagina ${state.page} di ${state.pdf.numPages}`);

  state.renderTask?.cancel();
  state.renderTask = page.render({
    canvasContext: context,
    viewport,
    transform: pixelRatio === 1 ? null : [pixelRatio, 0, 0, pixelRatio, 0, 0],
  });

  try {
    await state.renderTask.promise;
    if (sequence !== state.renderSequence) return;
    ui.loadingPanel.hidden = true;
    ui.errorPanel.hidden = true;
    ui.pageStage.hidden = false;
    ui.viewer.scrollTo({ top: 0, left: 0, behavior: "instant" });
  } catch (error) {
    if (error?.name !== "RenderingCancelledException") throw error;
  }
  updateControls();
}

async function loadPdf() {
  try {
    const loadingTask = pdfjsLib.getDocument({
      url: PDF_URL,
      disableRange: true,
      disableStream: true,
    });
    loadingTask.onProgress = ({ loaded, total }) => {
      if (!total) return;
      ui.loadingDetail.textContent = `Caricamento ${Math.round((loaded / total) * 100)}%`;
    };
    state.pdf = await loadingTask.promise;
    updateControls();
    await renderPage();
  } catch (error) {
    console.error("PDF loading failed", error);
    ui.loadingPanel.hidden = true;
    ui.pageStage.hidden = true;
    ui.errorPanel.hidden = false;
  }
}

async function goToPage(pageNumber) {
  if (!state.pdf) return;
  const next = Math.min(state.pdf.numPages, Math.max(1, Number(pageNumber) || 1));
  if (next === state.page && !ui.pageStage.hidden) return;
  state.page = next;
  updateControls();
  await renderPage();
}

function changeZoom(delta) {
  state.zoom = Math.min(2.5, Math.max(.7, Math.round((state.zoom + delta) * 10) / 10));
  updateControls();
  renderPage();
}

function showInstallInstructions() {
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isAndroid = /android/i.test(navigator.userAgent);
  if (isIos) {
    ui.installInstructions.innerHTML = "<ol><li>Apri questo sito in <strong>Safari</strong>.</li><li>Tocca il pulsante <strong>Condividi</strong>.</li><li>Scegli <strong>Aggiungi alla schermata Home</strong>, poi conferma.</li></ol>";
  } else if (isAndroid) {
    ui.installInstructions.innerHTML = "<ol><li>Apri il menu del browser.</li><li>Scegli <strong>Installa app</strong> o <strong>Aggiungi a schermata Home</strong>.</li><li>Conferma l’installazione.</li></ol>";
  } else {
    ui.installInstructions.innerHTML = "<p>Apri il menu del browser e scegli <strong>Installa app</strong>. Nei browser compatibili puoi usare anche il pulsante “Installa” in alto.</p>";
  }
  ui.menuCard.hidden = true;
  ui.moreButton.setAttribute("aria-expanded", "false");
  ui.installDialog.showModal();
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  state.installPrompt = event;
  ui.installButton.hidden = false;
});

window.addEventListener("appinstalled", () => {
  state.installPrompt = null;
  ui.installButton.hidden = true;
});

ui.installButton.addEventListener("click", async () => {
  if (!state.installPrompt) {
    showInstallInstructions();
    return;
  }
  state.installPrompt.prompt();
  await state.installPrompt.userChoice;
  state.installPrompt = null;
  ui.installButton.hidden = true;
});

ui.moreButton.addEventListener("click", () => {
  const open = ui.menuCard.hidden;
  ui.menuCard.hidden = !open;
  ui.moreButton.setAttribute("aria-expanded", String(open));
});

document.addEventListener("click", (event) => {
  if (ui.menuCard.hidden || ui.menuCard.contains(event.target) || ui.moreButton.contains(event.target)) return;
  ui.menuCard.hidden = true;
  ui.moreButton.setAttribute("aria-expanded", "false");
});

ui.prevPage.addEventListener("click", () => goToPage(state.page - 1));
ui.nextPage.addEventListener("click", () => goToPage(state.page + 1));
ui.pageNumber.addEventListener("change", () => goToPage(ui.pageNumber.value));
ui.pageNumber.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    goToPage(ui.pageNumber.value);
    ui.pageNumber.blur();
  }
});
ui.zoomOut.addEventListener("click", () => changeZoom(-.2));
ui.zoomIn.addEventListener("click", () => changeZoom(.2));
ui.showInstallHelp.addEventListener("click", showInstallInstructions);
ui.closeDialog.addEventListener("click", () => ui.installDialog.close());
ui.installDialog.addEventListener("click", (event) => {
  if (event.target === ui.installDialog) ui.installDialog.close();
});

ui.viewer.addEventListener("touchstart", (event) => {
  if (state.zoom !== 1 || event.touches.length !== 1) return;
  state.touchStartX = event.touches[0].clientX;
  state.touchStartY = event.touches[0].clientY;
}, { passive: true });

ui.viewer.addEventListener("touchend", (event) => {
  if (state.zoom !== 1 || !state.touchStartX || !event.changedTouches.length) return;
  const dx = event.changedTouches[0].clientX - state.touchStartX;
  const dy = event.changedTouches[0].clientY - state.touchStartY;
  state.touchStartX = 0;
  state.touchStartY = 0;
  if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.4) {
    goToPage(state.page + (dx < 0 ? 1 : -1));
  }
}, { passive: true });

let resizeTimer;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => renderPage(), 180);
});
window.addEventListener("online", setConnectionStatus);
window.addEventListener("offline", setConnectionStatus);

setConnectionStatus();
updateControls();
registerServiceWorker();
loadPdf();

if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches) {
  ui.installButton.hidden = false;
}

const $ = (id) => document.getElementById(id);
const state = {
  config: null,
  properties: [],
  filters: { destination: "All", checkIn: "", checkOut: "", guests: 2, type: "All" },
  booking: null,
  pendingOrder: null,
  creatingOrder: false,
  lastGuest: null
};
let availabilitySeq = 0;

const inr = (value) => "₹" + Math.round(Number(value) || 0).toLocaleString("en-IN");
const pad = (value) => String(value).padStart(2, "0");
const isoDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const todayISO = () => isoDate(new Date());
function addDaysISO(days, from) {
  const date = from ? new Date(`${from}T12:00:00`) : new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}
const nightsBetween = (start, end) => Math.max(0, Math.round((new Date(`${end}T12:00:00`) - new Date(`${start}T12:00:00`)) / 86400000));
const formatDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const formatDateFull = (value) => new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const formatDateShort = (value) => new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
const phoneDigits = (value) => String(value || "").replace(/\D/g, "").replace(/^0+/, "");

async function api(url, options = {}) {
  const response = await fetch(url, { headers: { "Content-Type": "application/json" }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// Static preview fallback: on GitHub Pages there is no Node server, so we load a
// snapshot of the catalogue (docs/demo-api.json) to keep the showcase populated.
let demoBundle = null;
async function demoData() {
  if (!demoBundle) demoBundle = await fetch("demo-api.json").then((response) => response.json());
  return demoBundle;
}

function toast(message, type = "") {
  const node = document.createElement("div");
  node.className = `toast ${type}`.trim();
  node.textContent = message;
  $("toastWrap").appendChild(node);
  setTimeout(() => node.remove(), 3600);
}

function setError(id, message) {
  const node = $(id);
  node.textContent = message || "";
  node.hidden = !message;
}

/* ------------------------------- setup ------------------------------- */

function setDefaultDates() {
  const checkIn = addDaysISO(5);
  const checkOut = addDaysISO(8);
  state.filters.checkIn = checkIn;
  state.filters.checkOut = checkOut;
  $("searchCheckIn").min = todayISO();
  $("searchCheckIn").value = checkIn;
  $("searchCheckOut").min = addDaysISO(1, checkIn);
  $("searchCheckOut").value = checkOut;
  $("searchGuests").value = "2";
}

function whatsappLinks() {
  const number = state.config?.hostWhatsApp || "919999999999";
  const text = encodeURIComponent("Hi Lumai Ghar Concierge, I'd like help planning a stay.");
  const href = `https://wa.me/${number}?text=${text}`;
  ["conciergeWhatsApp", "floatingWhatsApp", "footerWhatsApp"].forEach((id) => {
    const node = $(id);
    if (node) node.href = href;
  });
  const phone = $("conciergePhone");
  if (phone) {
    phone.textContent = "+" + number.replace(/^(\d{2})(\d{5})(\d{5})$/, "$1 $2 $3");
  }
}

async function loadConfig() {
  try {
    state.config = await api("/api/config");
  } catch (error) {
    try {
      state.config = (await demoData()).config;
      state.staticDemo = true;
    } catch (fallbackError) {
      console.error(fallbackError);
    }
  }
  if (!state.config) return;
  whatsappLinks();
  if (!state.config.demoPayment) {
    $("demoPaymentNote").innerHTML = `<strong>Razorpay secure checkout</strong><span>You'll be redirected to Razorpay to complete payment securely.</span>`;
  }
}

function showSkeletons(count = 6) {
  $("emptyState").hidden = true;
  $("propertyGrid").innerHTML = Array.from({ length: count }).map(() => `
    <article class="property-card skeleton">
      <div class="card-media"></div>
      <div class="card-body">
        <div class="sk-line short"></div><div class="sk-line wide"></div><div class="sk-line"></div><div class="sk-line short"></div>
      </div>
    </article>`).join("");
}

function readSearchFields() {
  return {
    destination: $("searchDestination").value,
    checkIn: $("searchCheckIn").value,
    checkOut: $("searchCheckOut").value,
    guests: Number($("searchGuests").value),
    type: $("searchType").value
  };
}

function validateStayDates(checkIn, checkOut) {
  if (!checkIn || !checkOut) return "Please choose check-in and check-out dates.";
  if (checkIn < todayISO()) return "Check-in cannot be in the past.";
  if (nightsBetween(checkIn, checkOut) < 1) return "Check-out must be after check-in.";
  return "";
}

async function fetchStays() {
  showSkeletons();
  const params = new URLSearchParams({
    checkIn: state.filters.checkIn,
    checkOut: state.filters.checkOut,
    guests: state.filters.guests,
    type: state.filters.type
  });
  try {
    const data = await api(`/api/properties?${params}`);
    let list = data.properties;
    if (state.filters.destination !== "All") list = list.filter((property) => property.region === state.filters.destination);
    state.properties = list;
    renderProperties();
  } catch (error) {
    try {
      state.staticDemo = true;
      let list = (await demoData()).properties;
      if (state.filters.destination !== "All") list = list.filter((property) => property.region === state.filters.destination);
      state.properties = list;
      renderProperties();
    } catch (fallbackError) {
      $("propertyGrid").innerHTML = "";
      $("emptyState").hidden = false;
      toast(error.message, "error");
    }
  }
}

/* ----------------------------- the collection ----------------------------- */

function propertyCard(property) {
  const availability = property.availability;
  const tooMany = state.filters.guests > property.maxGuests;
  const unavailable = availability && !availability.available && !tooMany;
  const nights = nightsBetween(state.filters.checkIn, state.filters.checkOut);
  const quote = property.sampleQuote;
  const badge = tooMany ? `Sleeps ${property.maxGuests}` : availability ? (availability.available ? "Available" : "Not available") : `Sleeps ${property.maxGuests}`;
  const label = unavailable ? "Change dates" : "Reserve";
  return `
    <article class="property-card">
      <div class="card-media">
        <img src="${escapeHtml(property.image)}" alt="${escapeHtml(property.name)} — ${escapeHtml(property.location)}" loading="lazy" />
        <span class="card-badge">${escapeHtml(property.badge)}</span>
        <span class="card-availability ${unavailable ? "unavailable" : ""}" title="${escapeHtml(availability?.reason || "")}">${badge}</span>
      </div>
      <div class="card-body">
        <div class="card-location">
          <span><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 18s6-5.1 6-10a6 6 0 1 0-12 0c0 4.9 6 10 6 10Z" stroke="currentColor" stroke-width="1.4"/><circle cx="10" cy="8" r="2.2" stroke="currentColor" stroke-width="1.4"/></svg>${escapeHtml(property.location)}</span>
          <span class="card-rating"><em>★</em> ${property.rating.toFixed(2)}</span>
        </div>
        <div class="card-title-row"><h3 class="card-title">${escapeHtml(property.name)}</h3></div>
        <p class="card-desc">${escapeHtml(property.description)}</p>
        <div class="card-specs">
          <span>${property.bedrooms} bedrooms</span><span>·</span><span>${property.bathrooms} baths</span><span>·</span><span>Up to ${property.maxGuests} guests</span>
        </div>
        <div class="card-footer">
          <div class="card-price">
            <strong>${inr(property.basePrice)}</strong> <span>/ night</span>
            <small>${quote && nights ? `${inr(quote.total)} total · ${nights} night${nights > 1 ? "s" : ""}` : "Best rate, direct"}</small>
          </div>
          <div class="card-actions">
            <button class="btn ${unavailable ? "btn-outline" : "btn-primary"}" type="button" data-book="${property.id}">${label} <span aria-hidden="true">→</span></button>
          </div>
        </div>
      </div>
    </article>`;
}

function renderProperties() {
  const grid = $("propertyGrid");
  const list = state.properties;
  grid.innerHTML = list.map(propertyCard).join("");
  $("emptyState").hidden = list.length > 0;
  const nights = nightsBetween(state.filters.checkIn, state.filters.checkOut);
  const where = state.filters.destination === "All" ? "across India" : `in ${state.filters.destination}`;
  const available = list.filter((property) => property.availability?.available).length;
  $("resultsSummary").textContent = list.length
    ? `${available} of ${list.length} homes available · ${nights} night${nights > 1 ? "s" : ""} · ${state.filters.guests} guest${state.filters.guests > 1 ? "s" : ""} ${where}`
    : `No homes ${where} for this selection`;
}

$("propertyGrid").addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-book]");
  if (!trigger) return;
  const property = state.properties.find((item) => item.id === trigger.dataset.book);
  if (property) openBooking(property);
});

/* -------------------------------- search -------------------------------- */

$("searchForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = readSearchFields();
  const error = validateStayDates(fields.checkIn, fields.checkOut);
  if (error) return toast(error, "error");
  state.filters = fields;
  document.querySelectorAll(".chip").forEach((chip) => chip.classList.toggle("active", chip.dataset.type === fields.type));
  await fetchStays();
  $("stays").scrollIntoView({ behavior: "smooth", block: "start" });
});

$("searchCheckIn").addEventListener("change", () => {
  const checkIn = $("searchCheckIn").value;
  $("searchCheckOut").min = addDaysISO(1, checkIn);
  if (!$("searchCheckOut").value || $("searchCheckOut").value <= checkIn) $("searchCheckOut").value = addDaysISO(1, checkIn);
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", async () => {
    const fields = readSearchFields();
    const dateError = validateStayDates(fields.checkIn, fields.checkOut);
    if (dateError) return toast(dateError, "error");
    state.filters = { ...fields, type: chip.dataset.type };
    $("searchType").value = chip.dataset.type;
    document.querySelectorAll(".chip").forEach((item) => item.classList.toggle("active", item === chip));
    await fetchStays();
  });
});

/* ------------------------------- booking ------------------------------- */

function bookingHome(property) {
  return `
    <img class="booking-home-img" src="${escapeHtml(property.image)}" alt="${escapeHtml(property.name)}" />
    <div class="booking-home-content">
      <p class="booking-home-loc">${escapeHtml(property.location)}</p>
      <h2 class="booking-home-title">${escapeHtml(property.name)}</h2>
      <p class="booking-home-desc">${escapeHtml(property.description)}</p>
      <div class="booking-home-specs">
        <div><svg viewBox="0 0 20 20" fill="none"><path d="M3 15V6m0 6h14v4M3 12h14M6 12V9h5v3M14 12V9h3v3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>${property.bedrooms} bedrooms</div>
        <div><svg viewBox="0 0 20 20" fill="none"><path d="M4 4v5h12V4M4 9v7M16 9v7M6 16v2M14 16v2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>${property.bathrooms} bathrooms</div>
        <div><svg viewBox="0 0 20 20" fill="none"><circle cx="7.5" cy="7" r="2.5" stroke="currentColor" stroke-width="1.3"/><path d="M3 16c.4-2.7 2-4.2 4.2-4.2s3.8 1.5 4.2 4.2M13.5 5.2a2.3 2.3 0 0 1 0 4.5M14.4 12c1.5.5 2.4 1.8 2.6 3.7" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>Up to ${property.maxGuests} guests</div>
        <div><svg viewBox="0 0 20 20" fill="none"><path d="m10 2.8 2.2 4.5 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5L2.8 8l5-.7L10 2.8Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>${property.rating} · ${property.reviews} reviews</div>
      </div>
      <div class="booking-amenities">${property.amenities.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    </div>
    <div class="booking-home-foot">Professionally managed by Lumai Ghar.</div>`;
}

function openBooking(property) {
  const checkIn = state.filters.checkIn;
  const checkOut = state.filters.checkOut;
  state.booking = {
    property,
    checkIn,
    checkOut,
    guests: Math.max(1, Math.min(state.filters.guests, property.maxGuests)),
    addons: {},
    guest: state.lastGuest || { name: "", phone: "", email: "", notes: "" },
    quote: null
  };
  $("bookingHome").innerHTML = bookingHome(property);
  $("bookCheckIn").min = todayISO();
  $("bookCheckIn").value = checkIn;
  $("bookCheckOut").min = addDaysISO(1, checkIn);
  $("bookCheckOut").value = checkOut;
  $("guestCount").textContent = state.booking.guests;
  $("guestName").value = state.booking.guest.name || "";
  $("guestPhone").value = state.booking.guest.phone || "";
  $("guestEmail").value = state.booking.guest.email || "";
  $("guestNotes").value = state.booking.guest.notes || "";
  document.querySelectorAll(".addon input").forEach((input) => { input.checked = false; });
  setError("bookingError", "");
  setError("paymentError", "");
  showBookingStep(1);
  $("bookingModal").hidden = false;
  document.body.classList.add("locked");
  $("bookingSteps").querySelectorAll(".step").forEach((step) => {
    step.classList.toggle("active", step.dataset.step === "1");
    step.classList.remove("done");
  });
  refreshAvailability();
  setTimeout(() => $("bookingModal").querySelector(".booking-dialog")?.focus(), 50);
}

function closeBooking() {
  if (!$("paymentModal").hidden) return;
  $("bookingModal").hidden = true;
  state.booking = null;
  state.pendingOrder = null;
  if ($("paymentModal").hidden) document.body.classList.remove("locked");
}

function showBookingStep(number) {
  [1, 2, 3].forEach((step) => { $(`bookingStep${step}`).hidden = step !== number; });
  $("bookingSteps").querySelectorAll(".step").forEach((step) => {
    const value = Number(step.dataset.step);
    step.classList.toggle("active", value === number);
    step.classList.toggle("done", value < number);
  });
  $("bookingModal").querySelector(".booking-main").scrollTop = 0;
}

function addonFlags() {
  const flags = {};
  document.querySelectorAll(".addon input").forEach((input) => { flags[input.name] = input.checked; });
  return flags;
}

function renderPriceSummary(quote) {
  const node = $("priceSummary");
  if (!quote) {
    node.innerHTML = `<p class="price-empty">Choose your dates to see the total.</p>`;
    return;
  }
  const rows = [
    [`${inr(quote.nightlyRate)} × ${quote.nights} night${quote.nights > 1 ? "s" : ""}`, quote.roomTotal],
    ...(quote.weekendTotal ? [["Weekend rate", quote.weekendTotal]] : []),
    ["Cleaning fee", quote.cleaningFee],
    ...quote.addonLines.map((line) => [line.label, line.amount]),
    ["Service fee", quote.serviceFee],
    ["Taxes", quote.taxes]
  ];
  node.innerHTML = `
    <p class="price-nights">${quote.nights} night${quote.nights > 1 ? "s" : ""} · ${state.booking.guests} guest${state.booking.guests > 1 ? "s" : ""}</p>
    ${rows.map(([label, amount]) => `<div class="price-row"><span>${escapeHtml(label)}</span><span>${inr(amount)}</span></div>`).join("")}
    <div class="price-row total"><span>Total</span><strong>${inr(quote.total)}</strong></div>`;
}

async function refreshAvailability() {
  const booking = state.booking;
  if (!booking) return;
  const { checkIn, checkOut, guests, property } = booking;
  const requestId = ++availabilitySeq;
  const banner = $("availabilityBanner");
  const dateError = validateStayDates(checkIn, checkOut);
  if (dateError) {
    banner.className = "availability-banner unavailable";
    banner.innerHTML = `<span class="availability-dot"></span><p>${escapeHtml(dateError)}</p>`;
    booking.quote = null;
    renderPriceSummary(null);
    $("continueToPayment").disabled = true;
    return;
  }
  banner.className = "availability-banner checking";
  banner.innerHTML = `<span class="availability-dot"></span><p>Checking the calendar…</p>`;
  const params = new URLSearchParams({
    propertyId: property.id,
    checkIn,
    checkOut,
    guests,
    addons: Object.keys(addonFlags()).filter((key) => addonFlags()[key]).join(",")
  });
  try {
    const data = await api(`/api/availability?${params}`);
    if (requestId !== availabilitySeq || !state.booking) return;
    if (data.available) {
      booking.quote = data.quote;
      banner.className = "availability-banner";
      banner.innerHTML = `<span class="availability-dot"></span><p>${escapeHtml(data.reason)} · ${data.quote.nights} night${data.quote.nights > 1 ? "s" : ""}</p>`;
      $("continueToPayment").disabled = false;
      renderPriceSummary(data.quote);
    } else {
      booking.quote = null;
      banner.className = "availability-banner unavailable";
      banner.innerHTML = `<span class="availability-dot"></span><p>${escapeHtml(data.reason)}</p>`;
      $("continueToPayment").disabled = true;
      renderPriceSummary(null);
    }
  } catch (error) {
    if (requestId !== availabilitySeq) return;
    const message = state.staticDemo
      ? "Live availability runs on the full site. This preview shows the complete UI."
      : error.message;
    banner.className = "availability-banner unavailable";
    banner.innerHTML = `<span class="availability-dot"></span><p>${escapeHtml(message)}</p>`;
    $("continueToPayment").disabled = true;
  }
}

function updateGuestStepper() {
  const booking = state.booking;
  if (!booking) return;
  $("guestCount").textContent = booking.guests;
  $("guestMinus").disabled = booking.guests <= 1;
  $("guestPlus").disabled = booking.guests >= booking.property.maxGuests;
}

$("bookCheckIn").addEventListener("change", () => {
  if (!state.booking) return;
  const checkIn = $("bookCheckIn").value;
  $("bookCheckOut").min = addDaysISO(1, checkIn);
  if (!$("bookCheckOut").value || $("bookCheckOut").value <= checkIn) $("bookCheckOut").value = addDaysISO(1, checkIn);
  state.booking.checkIn = checkIn;
  state.booking.checkOut = $("bookCheckOut").value;
  refreshAvailability();
});
$("bookCheckOut").addEventListener("change", () => {
  if (!state.booking) return;
  state.booking.checkOut = $("bookCheckOut").value;
  refreshAvailability();
});
$("guestMinus").addEventListener("click", () => {
  if (!state.booking || state.booking.guests <= 1) return;
  state.booking.guests -= 1;
  updateGuestStepper();
  refreshAvailability();
});
$("guestPlus").addEventListener("click", () => {
  if (!state.booking || state.booking.guests >= state.booking.property.maxGuests) return;
  state.booking.guests += 1;
  updateGuestStepper();
  refreshAvailability();
});
document.querySelectorAll(".addon input").forEach((input) => input.addEventListener("change", refreshAvailability));

$("continueToPayment").addEventListener("click", () => {
  const booking = state.booking;
  if (!booking) return;
  if (!booking.quote) {
    setError("bookingError", "Please choose available dates before continuing.");
    return;
  }
  const name = $("guestName").value.trim();
  const phone = phoneDigits($("guestPhone").value);
  const email = $("guestEmail").value.trim();
  if (name.length < 2) return setError("bookingError", "Please enter your full name.");
  if (phone.length !== 10) return setError("bookingError", "Please enter a valid 10-digit mobile number.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError("bookingError", "Please enter a valid email address.");
  setError("bookingError", "");
  booking.guest = { name, phone, email, notes: $("guestNotes").value.trim() };
  state.lastGuest = booking.guest;
  booking.addons = addonFlags();
  renderPaymentStep();
  showBookingStep(2);
});

$("backToStay").addEventListener("click", () => showBookingStep(1));

function renderPaymentStep() {
  const booking = state.booking;
  if (!booking?.quote) return;
  const quote = booking.quote;
  $("payAmount").textContent = inr(quote.total);
  $("payButtonAmount").textContent = inr(quote.total);
  $("payBreakdown").innerHTML = [
    [`${quote.nights} night${quote.nights > 1 ? "s" : ""} · ${booking.guests} guest${booking.guests > 1 ? "s" : ""}`, inr(quote.roomTotal + quote.weekendTotal)],
    ...(quote.addonLines.length ? [["Extras", inr(quote.addonsTotal)]] : []),
    ["Cleaning + service + taxes", inr(quote.cleaningFee + quote.serviceFee + quote.taxes)],
    ["Total paid today", inr(quote.total)]
  ].map(([label, amount]) => `<div><span>${escapeHtml(label)}</span><span>${amount}</span></div>`).join("");
}

document.querySelectorAll('input[name="paymentMethod"]').forEach((input) => {
  input.addEventListener("change", () => {
    document.querySelectorAll(".method").forEach((method) => method.classList.toggle("active", method.contains(input) && input.checked));
  });
});

/* -------------------------------- payment -------------------------------- */

$("payNow").addEventListener("click", async () => {
  if (state.creatingOrder || !state.booking) return;
  const booking = state.booking;
  const button = $("payNow");
  state.creatingOrder = true;
  button.disabled = true;
  button.innerHTML = `Creating secure order…`;
  setError("paymentError", "");
  try {
    const order = await api("/api/payments/create-order", {
      method: "POST",
      body: JSON.stringify({
        propertyId: booking.property.id,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        guests: booking.guests,
        addons: booking.addons,
        guest: booking.guest
      })
    });
    state.pendingOrder = order;
    if (order.demo) {
      openDemoCheckout(order);
    } else {
      openRazorpay(order);
    }
  } catch (error) {
    setError("paymentError", error.message);
    toast(error.message, "error");
  } finally {
    state.creatingOrder = false;
    button.disabled = false;
    button.innerHTML = `Pay <span id="payButtonAmount">${inr(state.booking?.quote?.total || 0)}</span> securely <span aria-hidden="true">→</span>`;
  }
});

function openDemoCheckout(order) {
  $("paymentAmount").textContent = inr(order.amount);
  $("demoPayAmount").textContent = inr(order.amount);
  $("paymentOrderRef").textContent = `Order ${String(order.orderId).slice(-8)}`;
  $("confirmDemoPay").classList.remove("loading");
  $("confirmDemoPay").disabled = false;
  $("confirmDemoPay").querySelector(".pay-label").innerHTML = `Pay <span id="demoPayAmount">${inr(order.amount)}</span>`;
  $("demoUpi").value = "demo@razorpay";
  $("paymentModal").hidden = false;
  document.body.classList.add("locked");
}

function closePayment() {
  if ($("confirmDemoPay").classList.contains("loading")) return;
  $("paymentModal").hidden = true;
  if ($("bookingModal").hidden) document.body.classList.remove("locked");
}

$("confirmDemoPay").addEventListener("click", () => {
  if (!state.pendingOrder) return;
  const button = $("confirmDemoPay");
  button.classList.add("loading");
  button.disabled = true;
  setTimeout(() => {
    verifyDemoPayment(false);
  }, 1300);
});

$("simulateFailure").addEventListener("click", () => {
  if (!state.pendingOrder) return;
  verifyDemoPayment(true);
});

async function verifyDemoPayment(simulateFailure) {
  const order = state.pendingOrder;
  if (!order) return;
  try {
    const data = await api("/api/payments/verify", {
      method: "POST",
      body: JSON.stringify({ demoOrderId: order.orderId, simulateFailure })
    });
    state.pendingOrder = null;
    $("paymentModal").hidden = true;
    showConfirmation(data.booking);
  } catch (error) {
    $("confirmDemoPay").classList.remove("loading");
    $("confirmDemoPay").disabled = false;
    $("paymentModal").hidden = true;
    setError("paymentError", error.message);
    toast(error.message, "error");
  }
}

function loadRazorpayScript() {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = resolve;
    script.onerror = () => reject(new Error("Could not load Razorpay checkout."));
    document.body.appendChild(script);
  });
}

async function openRazorpay(order) {
  try {
    await loadRazorpayScript();
    const booking = state.booking;
    const checkout = new window.Razorpay({
      key: order.keyId,
      amount: order.amount * 100,
      currency: "INR",
      name: "Lumai Ghar",
      description: `${booking.property.name} · ${booking.checkIn} to ${booking.checkOut}`,
      order_id: order.orderId,
      prefill: { name: booking.guest.name, email: booking.guest.email, contact: booking.guest.phone },
      theme: { color: "#20392d" },
      handler: async (response) => {
        try {
          const data = await api("/api/payments/verify", {
            method: "POST",
            body: JSON.stringify(response)
          });
          state.pendingOrder = null;
          showConfirmation(data.booking);
        } catch (error) {
          setError("paymentError", error.message);
          toast(error.message, "error");
        }
      },
      modal: { ondismiss: () => toast("Payment window closed. Your dates are not booked yet.") }
    });
    checkout.open();
  } catch (error) {
    setError("paymentError", error.message);
    toast(error.message, "error");
  }
}

/* ------------------------------ confirmation ------------------------------ */

function notificationLabel(notification) {
  if (!notification) return "Not sent";
  if (notification.status === "sent") return "Sent";
  if (notification.status === "simulated") return "Preview ready";
  if (notification.status === "failed") return "Failed";
  return "Skipped";
}

function showConfirmation(booking) {
  const guestWa = booking.whatsapp?.guest;
  const adminWa = booking.whatsapp?.admin;
  const extras = booking.quote.addonLines.map((line) => line.label).join(" · ");
  $("confirmationPanel").innerHTML = `
    <div class="confirm-hero">
      <span class="confirm-mark"><svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="23" stroke="currentColor" stroke-width="1.5"/><path d="m15 24.5 6 6 12-13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
      <h2>Booking confirmed.</h2>
      <p>Your stay at ${escapeHtml(booking.propertyName)} is confirmed. A copy is saved for our team and ready for WhatsApp.</p>
      <span class="confirm-ref"><span>Booking</span> ${escapeHtml(booking.id)}</span>
    </div>
    <div class="confirm-card">
      <div class="confirm-stay">
        <img src="${escapeHtml(booking.propertyImage)}" alt="${escapeHtml(booking.propertyName)}" />
        <div><h3>${escapeHtml(booking.propertyName)}</h3><p>${escapeHtml(booking.propertyLocation)}</p></div>
      </div>
      <div class="confirm-grid">
        <div><span>Check-in</span><strong>${formatDate(booking.checkIn)} · 2pm</strong></div>
        <div><span>Check-out</span><strong>${formatDate(booking.checkOut)} · 11am</strong></div>
        <div><span>Guests</span><strong>${booking.guests} guest${booking.guests > 1 ? "s" : ""}</strong></div>
        <div><span>Nights</span><strong>${booking.nights} night${booking.nights > 1 ? "s" : ""}</strong></div>
      </div>
      ${extras ? `<div class="confirm-total" style="border-top:0;margin-top:8px;padding-top:0"><span>Extras</span><strong style="font-family:var(--sans);font-size:10px;font-weight:600">${escapeHtml(extras)}</strong></div>` : ""}
      <div class="confirm-total"><span>Total paid · ${booking.payment.provider === "demo" ? "Demo payment" : "Razorpay"}</span><strong>${inr(booking.quote.total)}</strong></div>
    </div>
    <div class="whatsapp-status">
      <div class="wa-status-head">
        <svg viewBox="0 0 24 24" fill="none"><path d="M20.2 11.9a8.2 8.2 0 0 1-12.1 7.2L3.7 20.3l1.2-4.3A8.2 8.2 0 1 1 20.2 11.9Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>
        WhatsApp confirmations
      </div>
      <div class="wa-status-grid">
        <div class="wa-status-item"><span>Guest · ${notificationLabel(guestWa)}</span>${guestWa?.waLink ? `<a href="${guestWa.waLink}" target="_blank" rel="noopener">Open chat</a>` : ""}</div>
        <div class="wa-status-item"><span>Host · ${notificationLabel(adminWa)}</span>${adminWa?.waLink ? `<a href="${adminWa.waLink}" target="_blank" rel="noopener">Open chat</a>` : ""}</div>
      </div>
      <p class="wa-note">${guestWa?.status === "sent" ? "Confirmation messages were sent via WhatsApp Cloud API." : "Demo mode: messages are simulated and ready as WhatsApp previews. Add WhatsApp Cloud API credentials in .env to send them automatically."}</p>
    </div>
    <div class="confirm-actions">
      <button class="btn btn-primary" type="button" id="downloadBill">Download bill (PDF)</button>
      <button class="btn btn-outline" type="button" id="newBooking">Book another stay</button>
    </div>
    <p class="confirm-fineprint">The bill opens as a print-ready A4 receipt — choose “Save as PDF” in the print dialog.</p>
    <p class="confirm-fineprint">Need to change something? Reply to your WhatsApp confirmation and our concierge will help. Free cancellation up to 48 hours before check-in.</p>`;
  showBookingStep(3);
  $("downloadBill").addEventListener("click", () => downloadBill(booking));
  $("newBooking").addEventListener("click", () => {
    closeBooking();
    $("stays").scrollIntoView({ behavior: "smooth", block: "start" });
    fetchStays();
  });
  state.booking = null;
  state.pendingOrder = null;
  if (!$("paymentModal").hidden) $("paymentModal").hidden = true;
}

function downloadBill(booking) {
  const property = state.properties.find((item) => item.id === booking.propertyId);
  const quote = booking.quote;
  const phone = "+91 " + phoneDigits(booking.guest.phone).slice(-10);
  const issued = new Date(booking.createdAt || Date.now());
  const issuedStr = issued.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  const receiptNo = `INV-${booking.id.replace(/^NV-/, "")}`;
  const paymentLabel = booking.payment.provider === "demo" ? "Demo payment (test mode)" : "Razorpay";
  const hostNumber = state.config?.hostWhatsApp || "919999999999";

  const rows = [];
  rows.push({
    label: `${property?.name || booking.propertyName} — stay`,
    sub: property?.basePrice ? `${inr(property.basePrice)} × ${quote.nights} night${quote.nights > 1 ? "s" : ""}` : `${quote.nights} night${quote.nights > 1 ? "s" : ""}`,
    amount: quote.roomTotal
  });
  if (quote.weekendTotal) {
    rows.push({ label: "Weekend surcharge", sub: "Friday & Saturday nights", amount: quote.weekendTotal });
  }
  quote.addonLines.forEach((line) => {
    rows.push({ label: line.label, sub: "Optional extra", amount: line.amount });
  });
  rows.push({ label: "Cleaning fee", sub: "One-time", amount: quote.cleaningFee });
  rows.push({ label: "Service fee", sub: "5% of booking value", amount: quote.serviceFee });

  const rowHtml = rows.map((row) => `
        <tr>
          <td><strong>${escapeHtml(row.label)}</strong><span>${escapeHtml(row.sub)}</span></td>
          <td class="num">${inr(row.amount)}</td>
        </tr>`).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Lumai-Ghar-Bill-${escapeHtml(booking.id)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :root { --ink: #26332b; --muted: #6d746c; --line: #e3ded3; --forest: #22382c; --clay: #b0603f; --paper: #fbf8f2; }
  body { font-family: "Segoe UI", Arial, sans-serif; color: var(--ink); background: #fff; font-size: 12px; line-height: 1.45; }
  .page { width: 100%; max-width: 720px; margin: 0 auto; padding: 8px 6px; }
  .screen-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 12px 16px; margin-bottom: 22px; }
  .screen-bar p { font-size: 12.5px; color: var(--muted); }
  .screen-bar button { border: 0; background: var(--forest); color: #fff; font-size: 13px; font-weight: 600; padding: 10px 18px; border-radius: 6px; cursor: pointer; }
  .head { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; padding-bottom: 12px; border-bottom: 2px solid var(--forest); }
  .brand { font-family: Georgia, "Times New Roman", serif; font-size: 28px; letter-spacing: -0.02em; color: var(--forest); }
  .brand span { font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: var(--muted); margin-left: 7px; }
  .head-note { font-size: 11px; color: var(--muted); margin-top: 4px; }
  .doc-title { text-align: right; }
  .doc-title h1 { font-family: Georgia, serif; font-size: 20px; font-weight: 400; color: var(--forest); }
  .doc-title p { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
  .badge { display: inline-block; margin-top: 7px; background: #e8f0e7; color: #2f6d45; font-size: 10.5px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; padding: 4px 10px; border-radius: 999px; }
  .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; padding: 12px 0; border-bottom: 1px solid var(--line); }
  .meta h2 { font-size: 10px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--muted); margin-bottom: 7px; }
  .meta strong { display: block; font-size: 14px; color: var(--ink); margin-bottom: 2px; }
  .meta p { font-size: 11.5px; color: var(--muted); }
  .meta .row { display: flex; justify-content: space-between; gap: 16px; font-size: 11.5px; padding: 1px 0; }
  .meta .row span { color: var(--muted); }
  .meta .row b { font-weight: 600; text-align: right; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  thead th { font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); text-align: left; padding: 8px 0; border-bottom: 1px solid var(--line); }
  thead th.num { text-align: right; }
  tbody td { padding: 5.5px 0; border-bottom: 1px solid #f0ece3; vertical-align: top; }
  tbody td strong { display: block; font-weight: 600; font-size: 12px; }
  tbody td span { font-size: 10.5px; color: var(--muted); }
  tbody td.num { text-align: right; font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .totals { margin-left: auto; width: 58%; margin-top: 6px; }
  .totals .line { display: flex; justify-content: space-between; gap: 20px; padding: 4px 0; font-size: 12px; color: var(--muted); }
  .totals .line b { color: var(--ink); font-weight: 600; }
  .totals .grand { display: flex; justify-content: space-between; align-items: baseline; gap: 20px; margin-top: 6px; padding: 10px 14px; background: var(--forest); color: #fff; border-radius: 6px; }
  .totals .grand span { font-size: 12px; letter-spacing: 0.04em; }
  .totals .grand strong { font-size: 20px; font-weight: 600; }
  .payment { margin-top: 12px; padding: 12px 14px; background: var(--paper); border: 1px solid var(--line); border-radius: 6px; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; }
  .payment div { display: flex; justify-content: space-between; gap: 14px; font-size: 11px; }
  .payment span { color: var(--muted); }
  .payment b { font-weight: 600; text-align: right; word-break: break-all; }
  .footer { margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--line); display: grid; grid-template-columns: 1.3fr 1fr; gap: 20px; }
  .footer h3 { font-size: 12.5px; margin-bottom: 3px; }
  .footer p { font-size: 11px; color: var(--muted); }
  .footer .right { text-align: right; }
  .fine { margin-top: 10px; font-size: 9.5px; color: #949a93; text-align: center; line-height: 1.5; }
  @media (max-width: 640px) {
    .screen-bar { flex-direction: column; align-items: stretch; gap: 10px; }
    .screen-bar button { width: 100%; }
    .page { padding: 4px 0; }
    .head { flex-direction: column; gap: 14px; }
    .doc-title { text-align: left; }
    .meta { grid-template-columns: 1fr; gap: 16px; }
    .payment { grid-template-columns: 1fr; }
    .totals { width: 100%; }
    .footer { grid-template-columns: 1fr; gap: 12px; }
    .footer .right { text-align: left; }
  }
  @media print {
    body { background: #fff; }
    .screen-bar { display: none; }
    .page { padding: 0; max-width: none; }
  }
</style>
</head>
<body>
  <div class="page">
    <div class="screen-bar">
      <p>Your bill is ready. In the print dialog choose <strong>Save as PDF</strong> as the destination.</p>
      <button type="button" onclick="window.print()">Save as PDF</button>
    </div>

    <header class="head">
      <div>
        <div class="brand">lumai<span>ghar</span></div>
        <p class="head-note">Private homes, thoughtfully hosted.<br />hello@lumaighar.in · +${escapeHtml(hostNumber.replace(/^(\d{2})(\d{5})(\d{5})$/, "$1 $2 $3"))}</p>
      </div>
      <div class="doc-title">
        <h1>Payment receipt</h1>
        <p>${escapeHtml(receiptNo)}</p>
        <span class="badge">Paid</span>
      </div>
    </header>

    <section class="meta">
      <div>
        <h2>Billed to</h2>
        <strong>${escapeHtml(booking.guest.name)}</strong>
        <p>${escapeHtml(phone)}</p>
        <p>${escapeHtml(booking.guest.email)}</p>
        <p style="margin-top:6px">Booking ref: <b>${escapeHtml(booking.id)}</b></p>
        <p>Issued: ${escapeHtml(issuedStr)}</p>
      </div>
      <div>
        <h2>Stay details</h2>
        <strong>${escapeHtml(booking.propertyName)}</strong>
        <p>${escapeHtml(booking.propertyLocation)}</p>
        <div style="margin-top:7px">
          <div class="row"><span>Check-in</span><b>${escapeHtml(formatDateFull(booking.checkIn))} · 2:00 PM</b></div>
          <div class="row"><span>Check-out</span><b>${escapeHtml(formatDateFull(booking.checkOut))} · 11:00 AM</b></div>
          <div class="row"><span>Guests</span><b>${booking.guests} guest${booking.guests > 1 ? "s" : ""}</b></div>
          <div class="row"><span>Nights</span><b>${quote.nights}</b></div>
        </div>
      </div>
    </section>

    <table>
      <thead><tr><th>Description</th><th class="num">Amount (INR)</th></tr></thead>
      <tbody>${rowHtml}
      </tbody>
    </table>

    <div class="totals">
      <div class="line"><span>Subtotal</span><b>${inr(quote.total - quote.taxes)}</b></div>
      <div class="line"><span>GST (12%)</span><b>${inr(quote.taxes)}</b></div>
      <div class="grand"><span>Total paid</span><strong>${inr(quote.total)}</strong></div>
    </div>

    <section class="payment">
      <div><span>Payment method</span><b>${escapeHtml(paymentLabel)}</b></div>
      <div><span>Payment ID</span><b>${escapeHtml(booking.payment.paymentId)}</b></div>
      <div><span>Order ID</span><b>${escapeHtml(booking.payment.orderId)}</b></div>
      <div><span>Amount paid</span><b>${inr(booking.payment.amount)}</b></div>
    </section>

    <footer class="footer">
      <div>
        <h3>Need anything before your stay?</h3>
        <p>Reply to your WhatsApp confirmation or write to hello@lumaighar.in. Our concierge is available 9am–9pm IST, every day.</p>
        <p style="margin-top:6px">Free cancellation up to 48 hours before check-in.</p>
      </div>
      <div class="right">
        <h3>Lumai Ghar</h3>
        <p>Private holiday homes across India<br />lumaighar.in</p>
      </div>
    </footer>

    <p class="fine">This is a computer-generated payment receipt, not a tax invoice. ${booking.payment.provider === "demo" ? "This booking was completed in demo mode; no real money was charged." : "Payment processed securely by Razorpay."}</p>
  </div>
  <script>window.addEventListener("load", function () { setTimeout(function () { window.print(); }, 400); });</script>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (!win) {
    toast("Please allow pop-ups to download your bill.", "error");
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
}

/* ------------------------------- inquiries ------------------------------- */

$("inquiryForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const payload = Object.fromEntries(new FormData(form).entries());
  setError("inquiryError", "");
  button.disabled = true;
  button.innerHTML = "Sending…";
  try {
    const data = await api("/api/inquiries", { method: "POST", body: JSON.stringify(payload) });
    form.querySelector("#inquiryFormInner").hidden = true;
    $("inquirySuccess").hidden = false;
    $("inquirySuccessText").textContent = `Inquiry ${data.inquiry.id} is with our team. Continue on WhatsApp for a faster reply.`;
    if (data.whatsapp?.waLink) $("inquiryWhatsApp").href = data.whatsapp.waLink;
    form.reset();
  } catch (error) {
    setError("inquiryError", error.message);
  } finally {
    button.disabled = false;
    button.innerHTML = 'Send inquiry <span aria-hidden="true">→</span>';
  }
});

$("sendAnotherInquiry").addEventListener("click", () => {
  $("inquirySuccess").hidden = true;
  $("inquiryFormInner").hidden = false;
  setError("inquiryError", "");
});

/* -------------------------------- chrome -------------------------------- */

function setMenu(open) {
  $("siteNav").classList.toggle("open", open);
  $("menuToggle").setAttribute("aria-expanded", String(open));
  $("menuToggle").setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.classList.toggle("menu-open", open);
  $("navScrim").hidden = !open;
}

$("menuToggle").addEventListener("click", () => setMenu(!$("siteNav").classList.contains("open")));
$("navScrim").addEventListener("click", () => setMenu(false));
document.querySelectorAll(".site-nav a").forEach((link) => link.addEventListener("click", () => setMenu(false)));
window.addEventListener("resize", () => {
  if (window.innerWidth > 900 && $("siteNav").classList.contains("open")) setMenu(false);
});

document.querySelectorAll("[data-close-booking]").forEach((node) => node.addEventListener("click", closeBooking));
document.querySelectorAll("[data-close-payment]").forEach((node) => node.addEventListener("click", closePayment));

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (!$("paymentModal").hidden) closePayment();
  else if (!$("bookingModal").hidden) closeBooking();
  else if ($("siteNav").classList.contains("open")) setMenu(false);
});

$("searchCheckOut").addEventListener("change", () => {
  const checkIn = $("searchCheckIn").value;
  if ($("searchCheckOut").value <= checkIn) {
    $("searchCheckOut").value = addDaysISO(1, checkIn);
    toast("Check-out moved forward to keep your stay valid.");
  }
});

/* --------------------------------- init --------------------------------- */
setDefaultDates();
loadConfig().then(fetchStays);
